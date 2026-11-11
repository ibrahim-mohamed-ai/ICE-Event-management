import { Logger, Inject, forwardRef, Optional } from "@nestjs/common";
import { Processor, WorkerHost } from "@nestjs/bullmq";
import { Job } from "bullmq";
import { randomUUID } from "crypto";
import { PrismaService } from "../database/prisma.service";
import { MailService } from "../mail/mail.service";
import { QrService } from "./qr.service";
import { EVENT_EMAILS_QUEUE, EventsService } from "./events.service";
import { EventNotificationStatus, EventNotificationType, EventStatus, EventTicketStatus } from "@prisma/client";
import { escapeHtml, sanitizeHtml } from "../emails/email.renderer";
import { renderSeatMapHtml } from "./venues/seat-map-renderer";
import { appendEventEmailFooterText, wrapEventEmailHtml } from "./event-theme";

@Processor(EVENT_EMAILS_QUEUE, { concurrency: 5 })
export class EventEmailWorker extends WorkerHost {
  private readonly logger = new Logger(EventEmailWorker.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly qr: QrService,
    @Optional()
    @Inject(forwardRef(() => EventsService))
    private readonly eventsService?: EventsService,
  ) {
    super();
  }

  async process(job: Job<any, any, string>): Promise<any> {
    this.logger.log(`Processing event email job: ${job.name} (id: ${job.id})`);

    switch (job.name) {
      case "send-acceptance-email":
        return this.handleSendAcceptanceEmail(job.data);
      case "send-rejection-email":
        return this.handleSendRejectionEmail(job.data);
      case "send-invitation-email":
        return this.handleSendInvitationEmail(job.data);
      case "send-seat-assigned-email":
        return this.handleSendSeatAssignedEmail(job.data);
      case "reconcile-pending-notifications":
        if (this.eventsService) {
          return this.eventsService.reconcilePendingNotifications();
        }
        return null;
      default:
        this.logger.warn(`Unknown job name: ${job.name}`);
        return null;
    }
  }

  private static readonly CLAIM_LEASE_MS = 60000; // 60 seconds lease

  private async releaseClaim(
    notificationId: string | undefined,
    workerClaimToken: string,
  ) {
    if (!notificationId || !workerClaimToken) return;
    try {
      await this.prisma.eventNotification.updateMany({
        where: {
          id: notificationId,
          deliveryClaimToken: workerClaimToken,
        },
        data: {
          deliveryClaimToken: null,
          deliveryClaimExpiresAt: null,
        },
      });
    } catch (err: any) {
      this.logger.warn(`Failed to release claim for notification ${notificationId}: ${err.message}`);
    }
  }

  private async updateNotification(
    notificationId: string | undefined,
    criteria: {
      eventId: string;
      submissionId?: string;
      ticketId?: string;
      type: EventNotificationType;
    },
    update: {
      status: EventNotificationStatus;
      sentAt?: Date | null;
      lastError?: string | null;
      incrementAttempts?: boolean;
    },
    ownership?: {
      dispatchToken?: string;
      workerClaimToken?: string;
    },
  ) {
    let id = notificationId;
    if (!id) {
      const notif = await this.prisma.eventNotification.findFirst({
        where: {
          eventId: criteria.eventId,
          ...(criteria.submissionId ? { submissionId: criteria.submissionId } : {}),
          ...(criteria.ticketId ? { ticketId: criteria.ticketId } : {}),
          type: criteria.type,
        },
        orderBy: { createdAt: "desc" },
      });
      id = notif?.id;
    }
    if (!id) return;

    try {
      if (update.status === EventNotificationStatus.SENT) {
        // Ownership-aware SENT update:
        // Must match expected workerClaimToken and dispatchToken if provided
        const res = await this.prisma.eventNotification.updateMany({
          where: {
            id,
            ...(ownership?.workerClaimToken ? { deliveryClaimToken: ownership.workerClaimToken } : {}),
            ...(ownership?.dispatchToken ? { dispatchToken: ownership.dispatchToken } : {}),
          },
          data: {
            status: EventNotificationStatus.SENT,
            sentAt: update.sentAt ?? new Date(),
            lastError: null,
            deliveryClaimToken: null,
            deliveryClaimExpiresAt: null,
            ...(update.incrementAttempts ? { attempts: { increment: 1 } } : {}),
          },
        });
        if (res.count === 0) {
          this.logger.error(
            `Ambiguous delivery outcome for notification ${id}: SMTP succeeded but persisting SENT failed due to ownership mismatch or missing row!`,
          );
          throw new Error(
            `Ambiguous delivery outcome: SMTP email delivered, but failed to persist SENT for notification ${id} due to ownership mismatch.`,
          );
        }
      } else {
        // Non-SENT update (FAILED/DISPATCHED) MUST NEVER overwrite an existing SENT status!
        // Also must respect workerClaimToken and dispatchToken ownership if provided
        const res = await this.prisma.eventNotification.updateMany({
          where: {
            id,
            status: { not: EventNotificationStatus.SENT },
            ...(ownership?.workerClaimToken ? { deliveryClaimToken: ownership.workerClaimToken } : {}),
            ...(ownership?.dispatchToken ? { dispatchToken: ownership.dispatchToken } : {}),
          },
          data: {
            status: update.status,
            ...(update.sentAt !== undefined ? { sentAt: update.sentAt } : {}),
            ...(update.lastError !== undefined ? { lastError: update.lastError } : {}),
            deliveryClaimToken: null,
            deliveryClaimExpiresAt: null,
            ...(update.incrementAttempts ? { attempts: { increment: 1 } } : {}),
          },
        });
        if (res.count === 0) {
          this.logger.warn(
            `Notification ${id} update to ${update.status} was atomically ignored: row missing, ownership mismatch, or has already reached SENT.`,
          );
        }
      }
    } catch (err: any) {
      this.logger.error(`Failed to update EventNotification ${id}: ${err.message}`);
      throw err;
    }
  }

  private async handleSendAcceptanceEmail(data: {
    eventId: string;
    submissionId: string;
    ticketId?: string;
    email: string;
    fullName: string;
    studentId?: string;
    notificationId?: string;
    forceResend?: boolean;
    dispatchToken?: string;
  }) {
    // Duplicate delivery guard: If not forceResend, check if already SENT
    let existingNotif = null;
    if (data.notificationId) {
      existingNotif = await this.prisma.eventNotification.findUnique({ where: { id: data.notificationId } });
    } else {
      existingNotif = await this.prisma.eventNotification.findFirst({
        where: {
          eventId: data.eventId,
          submissionId: data.submissionId,
          type: EventNotificationType.ACCEPTANCE,
        },
        orderBy: { createdAt: "desc" },
      });
    }

    if (!data.forceResend && existingNotif?.status === EventNotificationStatus.SENT) {
      this.logger.log(`Acceptance notification for submission ${data.submissionId} is already SENT. Skipping duplicate delivery.`);
      return;
    }

    if (data.dispatchToken && existingNotif?.dispatchToken && existingNotif.dispatchToken !== data.dispatchToken) {
      this.logger.warn(`Acceptance notification ${existingNotif.id} dispatchToken mismatch (stale job). Skipping.`);
      return;
    }

    const notifId = existingNotif?.id || data.notificationId;
    const workerClaimToken = randomUUID();
    const leaseExpiresAt = new Date(Date.now() + EventEmailWorker.CLAIM_LEASE_MS);
    const now = new Date();
    let claimAcquired = false;

    if (notifId) {
      // Atomic worker-claim predicate:
      // Must match expected dispatchToken (fencing against retry/resend/reconcile),
      // and either deliveryClaimToken is null OR previous claim lease has expired.
      const claimRes = await this.prisma.eventNotification.updateMany({
        where: {
          id: notifId,
          ...(data.dispatchToken ? { dispatchToken: data.dispatchToken } : {}),
          OR: [
            { deliveryClaimToken: null },
            { deliveryClaimExpiresAt: { lte: now } },
          ],
          ...(!data.forceResend ? { status: { not: EventNotificationStatus.SENT } } : {}),
        },
        data: {
          deliveryClaimToken: workerClaimToken,
          deliveryClaimExpiresAt: leaseExpiresAt,
        },
      });

      if (claimRes.count === 0) {
        this.logger.warn(
          `Acceptance notification ${notifId} could not acquire delivery lock (already locked, dispatchToken mismatch, or already SENT). Aborting delivery.`,
        );
        return;
      }
      claimAcquired = true;
    }

    const ownership = {
      dispatchToken: data.dispatchToken,
      workerClaimToken,
    };

    let deliveredOutcomeRecorded = false;

    try {
      const [event, settings, ticket] = await Promise.all([
        this.prisma.event.findUnique({ where: { id: data.eventId } }),
        this.prisma.eventEmailSettings.findUnique({ where: { eventId: data.eventId } }),
        data.ticketId ? this.prisma.eventTicket.findUnique({ where: { id: data.ticketId } }) : null,
      ]);

      if (!event) {
        this.logger.error(`Event ${data.eventId} not found for acceptance notification.`);
        await this.updateNotification(
          notifId,
          { eventId: data.eventId, submissionId: data.submissionId, type: EventNotificationType.ACCEPTANCE },
          { status: EventNotificationStatus.FAILED, lastError: "Event not found" },
          ownership,
        );
        deliveredOutcomeRecorded = true;
        return;
      }

      if (!settings) {
        this.logger.error(`EventEmailSettings not found for event ${data.eventId}.`);
        await this.updateNotification(
          notifId,
          { eventId: data.eventId, submissionId: data.submissionId, type: EventNotificationType.ACCEPTANCE },
          { status: EventNotificationStatus.FAILED, lastError: "Event email settings not found" },
          ownership,
        );
        deliveredOutcomeRecorded = true;
        return;
      }

      if (data.ticketId && !ticket) {
        this.logger.error(`EventTicket ${data.ticketId} not found for acceptance notification.`);
        await this.updateNotification(
          notifId,
          { eventId: data.eventId, submissionId: data.submissionId, type: EventNotificationType.ACCEPTANCE },
          { status: EventNotificationStatus.FAILED, lastError: "Associated ticket not found" },
          ownership,
        );
        deliveredOutcomeRecorded = true;
        return;
      }

      // Queued job state validation: check event status
      if (event.status !== EventStatus.Published && event.status !== EventStatus.Ended) {
        this.logger.warn(`Event ${event.id} is not Published or Ended (status: ${event.status}). Skipping acceptance email.`);
        if (ticket) {
          await this.prisma.eventTicket.update({
            where: { id: ticket.id },
            data: { invitationError: `Cannot deliver acceptance email while event is ${event.status}` },
          });
        }
        await this.updateNotification(
          notifId,
          {
            eventId: data.eventId,
            submissionId: data.submissionId,
            ticketId: ticket?.id,
            type: EventNotificationType.ACCEPTANCE,
          },
          {
            status: EventNotificationStatus.FAILED,
            lastError: `Cannot deliver acceptance email while event is ${event.status}`,
          },
          ownership,
        );
        deliveredOutcomeRecorded = true;
        return;
      }

      // Queued job state validation: check ticket status
      if (ticket && ticket.status !== EventTicketStatus.Active) {
        this.logger.warn(`Ticket ${ticket.id} status is ${ticket.status}. Skipping acceptance email.`);
        await this.updateNotification(
          notifId,
          {
            eventId: data.eventId,
            submissionId: data.submissionId,
            ticketId: ticket.id,
            type: EventNotificationType.ACCEPTANCE,
          },
          {
            status: EventNotificationStatus.FAILED,
            lastError: `Ticket status is ${ticket.status}`,
          },
          ownership,
        );
        deliveredOutcomeRecorded = true;
        return;
      }

      // Settings toggle check
      if (!settings.sendAcceptanceEmail) {
        this.logger.log(`Acceptance email disabled for event ${event.id}.`);
        if (ticket) {
          await this.prisma.eventTicket.update({
            where: { id: ticket.id },
            data: { invitationError: "Email delivery disabled for event" },
          });
        }
        await this.updateNotification(
          notifId,
          {
            eventId: data.eventId,
            submissionId: data.submissionId,
            ticketId: ticket?.id,
            type: EventNotificationType.ACCEPTANCE,
          },
          {
            status: EventNotificationStatus.FAILED,
            lastError: "Email delivery disabled for event",
          },
          ownership,
        );
        deliveredOutcomeRecorded = true;
        return;
      }

      const ticketCode = ticket?.ticketCode || data.studentId || "TICKET";
      const qrBuffer = await this.qr.generateBuffer(ticketCode);

      const qrTag = settings.includeQrInAcceptanceEmail
        ? `<div style="text-align: center; margin: 24px 0;"><img src="cid:ticket-qr-code" alt="Ticket QR" style="width: 220px; height: 220px; border-radius: 8px; border: 1px solid #e2e8f0; display: inline-block;"/><p style="font-family: monospace; font-size: 14px; font-weight: bold; margin-top: 8px; color: #334155;">${escapeHtml(ticketCode)}</p></div>`
        : "";

      const seatNumber = ticket?.seatNumber || (data as any).seatNumber;
      const seatMapHtml = renderSeatMapHtml(event.venueSnapshot, seatNumber);
      const htmlSubstitutions = this.buildSubstitutions(event, {
        name: data.fullName,
        studentId: data.studentId,
        ticketCode,
        seatNumber,
        qrHtml: qrTag,
        seatMapHtml,
        status: "Accepted",
      }, true);

      const textSubstitutions = this.buildSubstitutions(event, {
        name: data.fullName,
        studentId: data.studentId,
        ticketCode,
        seatNumber,
        status: "Accepted",
      }, false);

      const subject = this.replaceVars(settings.acceptanceSubject || "Registration Approved", textSubstitutions)
        .replace(/[\r\n]+/g, " ")
        .trim();
      const acceptanceTemplate = settings.acceptanceHtml || "<p>Your registration is approved.</p>";
      const rawHtml = this.replaceVars(acceptanceTemplate, htmlSubstitutions);
      const html = sanitizeHtml(wrapEventEmailHtml(rawHtml, event, settings));
      const text = appendEventEmailFooterText(this.replaceVars(settings.acceptanceText || "Your registration is approved.", textSubstitutions), event);

      let deliveryResult: { delivered: boolean; messageId?: string; mode?: string; outboxPath?: string };
      try {
        deliveryResult = await this.mail.sendOutboundEmail({
          to: data.email,
          subject,
          html,
          text,
          attachments: settings.includeQrInAcceptanceEmail
            ? [
                {
                  filename: `ticket-${ticketCode}.png`,
                  content: qrBuffer,
                  contentType: "image/png",
                  cid: "ticket-qr-code",
                },
              ]
            : [],
        });
      } catch (smtpErr: any) {
        this.logger.error(`SMTP delivery failed for acceptance email to ${data.email}: ${smtpErr.message}`, smtpErr.stack);
        if (ticket) {
          await this.prisma.eventTicket.update({
            where: { id: ticket.id },
            data: { invitationError: smtpErr.message },
          });
        }
        await this.updateNotification(
          notifId,
          {
            eventId: data.eventId,
            submissionId: data.submissionId,
            ticketId: ticket?.id,
            type: EventNotificationType.ACCEPTANCE,
          },
          {
            status: EventNotificationStatus.FAILED,
            lastError: smtpErr.message,
            incrementAttempts: true,
          },
          ownership,
        );
        deliveredOutcomeRecorded = true;
        throw smtpErr;
      }

      if (deliveryResult.delivered) {
        if (ticket) {
          await this.prisma.eventTicket.update({
            where: { id: ticket.id },
            data: { invitationSentAt: new Date(), invitationError: null },
          });
        }
        await this.updateNotification(
          notifId,
          {
            eventId: data.eventId,
            submissionId: data.submissionId,
            ticketId: ticket?.id,
            type: EventNotificationType.ACCEPTANCE,
          },
          {
            status: EventNotificationStatus.SENT,
            sentAt: new Date(),
            lastError: null,
            incrementAttempts: true,
          },
          ownership,
        );
        deliveredOutcomeRecorded = true;
      } else {
        if (ticket) {
          await this.prisma.eventTicket.update({
            where: { id: ticket.id },
            data: {
              invitationSentAt: null,
              invitationError: "Prepared in local development outbox (file mode)",
            },
          });
        }
        await this.updateNotification(
          notifId,
          {
            eventId: data.eventId,
            submissionId: data.submissionId,
            ticketId: ticket?.id,
            type: EventNotificationType.ACCEPTANCE,
          },
          {
            status: EventNotificationStatus.FAILED,
            sentAt: null,
            lastError: "Prepared in local development outbox (file mode)",
            incrementAttempts: true,
          },
          ownership,
        );
        deliveredOutcomeRecorded = true;
      }
    } catch (err: any) {
      if (!deliveredOutcomeRecorded && notifId) {
        try {
          await this.updateNotification(
            notifId,
            {
              eventId: data.eventId,
              submissionId: data.submissionId,
              ticketId: data.ticketId,
              type: EventNotificationType.ACCEPTANCE,
            },
            {
              status: EventNotificationStatus.FAILED,
              lastError: err.message,
              incrementAttempts: true,
            },
            ownership,
          );
        } catch {}
      }
      throw err;
    } finally {
      if (claimAcquired && notifId) {
        await this.releaseClaim(notifId, workerClaimToken);
      }
    }
  }

  private async handleSendRejectionEmail(data: {
    eventId: string;
    submissionId: string;
    email: string;
    fullName: string;
    studentId?: string;
    notificationId?: string;
    forceResend?: boolean;
    dispatchToken?: string;
  }) {
    // Duplicate delivery guard: If not forceResend, check if already SENT
    let existingNotif = null;
    if (data.notificationId) {
      existingNotif = await this.prisma.eventNotification.findUnique({ where: { id: data.notificationId } });
    } else {
      existingNotif = await this.prisma.eventNotification.findFirst({
        where: {
          eventId: data.eventId,
          submissionId: data.submissionId,
          type: EventNotificationType.REJECTION,
        },
        orderBy: { createdAt: "desc" },
      });
    }

    if (!data.forceResend && existingNotif?.status === EventNotificationStatus.SENT) {
      this.logger.log(`Rejection notification for submission ${data.submissionId} is already SENT. Skipping duplicate delivery.`);
      return;
    }

    if (data.dispatchToken && existingNotif?.dispatchToken && existingNotif.dispatchToken !== data.dispatchToken) {
      this.logger.warn(`Rejection notification ${existingNotif.id} dispatchToken mismatch (stale job). Skipping.`);
      return;
    }

    const notifId = existingNotif?.id || data.notificationId;
    const workerClaimToken = randomUUID();
    const leaseExpiresAt = new Date(Date.now() + EventEmailWorker.CLAIM_LEASE_MS);
    const now = new Date();
    let claimAcquired = false;

    if (notifId) {
      // Atomic worker-claim predicate:
      // Must match expected dispatchToken (fencing against retry/resend/reconcile),
      // and either deliveryClaimToken is null OR previous claim lease has expired.
      const claimRes = await this.prisma.eventNotification.updateMany({
        where: {
          id: notifId,
          ...(data.dispatchToken ? { dispatchToken: data.dispatchToken } : {}),
          OR: [
            { deliveryClaimToken: null },
            { deliveryClaimExpiresAt: { lte: now } },
          ],
          ...(!data.forceResend ? { status: { not: EventNotificationStatus.SENT } } : {}),
        },
        data: {
          deliveryClaimToken: workerClaimToken,
          deliveryClaimExpiresAt: leaseExpiresAt,
        },
      });

      if (claimRes.count === 0) {
        this.logger.warn(
          `Rejection notification ${notifId} could not acquire delivery lock (already locked, dispatchToken mismatch, or already SENT). Aborting delivery.`,
        );
        return;
      }
      claimAcquired = true;
    }

    const ownership = {
      dispatchToken: data.dispatchToken,
      workerClaimToken,
    };

    let deliveredOutcomeRecorded = false;

    try {
      const [event, settings] = await Promise.all([
        this.prisma.event.findUnique({ where: { id: data.eventId } }),
        this.prisma.eventEmailSettings.findUnique({ where: { eventId: data.eventId } }),
      ]);

      if (!event) {
        this.logger.error(`Event ${data.eventId} not found for rejection notification.`);
        await this.updateNotification(
          notifId,
          { eventId: data.eventId, submissionId: data.submissionId, type: EventNotificationType.REJECTION },
          { status: EventNotificationStatus.FAILED, lastError: "Event not found" },
          ownership,
        );
        deliveredOutcomeRecorded = true;
        return;
      }

      if (!settings) {
        this.logger.error(`EventEmailSettings not found for event ${data.eventId}.`);
        await this.updateNotification(
          notifId,
          { eventId: data.eventId, submissionId: data.submissionId, type: EventNotificationType.REJECTION },
          { status: EventNotificationStatus.FAILED, lastError: "Event email settings not found" },
          ownership,
        );
        deliveredOutcomeRecorded = true;
        return;
      }

      // Queued job state validation: check event status
      if (event.status !== EventStatus.Published && event.status !== EventStatus.Ended) {
        this.logger.warn(`Event ${event.id} is not Published or Ended (status: ${event.status}). Skipping rejection email.`);
        await this.updateNotification(
          notifId,
          {
            eventId: data.eventId,
            submissionId: data.submissionId,
            type: EventNotificationType.REJECTION,
          },
          {
            status: EventNotificationStatus.FAILED,
            lastError: `Cannot deliver rejection email while event is ${event.status}`,
          },
          ownership,
        );
        deliveredOutcomeRecorded = true;
        return;
      }

      if (!settings.sendRejectionEmail) {
        this.logger.log(`Rejection email disabled for event ${event.id}.`);
        await this.updateNotification(
          notifId,
          {
            eventId: data.eventId,
            submissionId: data.submissionId,
            type: EventNotificationType.REJECTION,
          },
          {
            status: EventNotificationStatus.FAILED,
            lastError: "Email delivery disabled for event",
          },
          ownership,
        );
        deliveredOutcomeRecorded = true;
        return;
      }

      const htmlSubstitutions = this.buildSubstitutions(event, {
        name: data.fullName,
        studentId: data.studentId,
        status: "Rejected",
      }, true);

      const textSubstitutions = this.buildSubstitutions(event, {
        name: data.fullName,
        studentId: data.studentId,
        status: "Rejected",
      }, false);

      const subject = this.replaceVars(settings.rejectionSubject || "Event Registration Update", textSubstitutions)
        .replace(/[\r\n]+/g, " ")
        .trim();
      const rawHtml = this.replaceVars(settings.rejectionHtml || "<p>Registration status update.</p>", htmlSubstitutions);
      const html = sanitizeHtml(wrapEventEmailHtml(rawHtml, event, settings));
      const text = appendEventEmailFooterText(this.replaceVars(settings.rejectionText || "Registration status update.", textSubstitutions), event);

      let deliveryResult: { delivered: boolean; messageId?: string; mode?: string; outboxPath?: string };
      try {
        deliveryResult = await this.mail.sendOutboundEmail({
          to: data.email,
          subject,
          html,
          text,
        });
      } catch (smtpErr: any) {
        this.logger.error(`SMTP delivery failed for rejection email to ${data.email}: ${smtpErr.message}`, smtpErr.stack);
        await this.updateNotification(
          notifId,
          {
            eventId: data.eventId,
            submissionId: data.submissionId,
            type: EventNotificationType.REJECTION,
          },
          {
            status: EventNotificationStatus.FAILED,
            lastError: smtpErr.message,
            incrementAttempts: true,
          },
          ownership,
        );
        deliveredOutcomeRecorded = true;
        throw smtpErr;
      }

      if (deliveryResult.delivered) {
        await this.updateNotification(
          notifId,
          {
            eventId: data.eventId,
            submissionId: data.submissionId,
            type: EventNotificationType.REJECTION,
          },
          {
            status: EventNotificationStatus.SENT,
            sentAt: new Date(),
            lastError: null,
            incrementAttempts: true,
          },
          ownership,
        );
        deliveredOutcomeRecorded = true;
      } else {
        await this.updateNotification(
          notifId,
          {
            eventId: data.eventId,
            submissionId: data.submissionId,
            type: EventNotificationType.REJECTION,
          },
          {
            status: EventNotificationStatus.FAILED,
            sentAt: null,
            lastError: "Prepared in local development outbox (file mode)",
            incrementAttempts: true,
          },
          ownership,
        );
        deliveredOutcomeRecorded = true;
      }
    } catch (err: any) {
      if (!deliveredOutcomeRecorded && notifId) {
        try {
          await this.updateNotification(
            notifId,
            {
              eventId: data.eventId,
              submissionId: data.submissionId,
              type: EventNotificationType.REJECTION,
            },
            {
              status: EventNotificationStatus.FAILED,
              lastError: err.message,
              incrementAttempts: true,
            },
            ownership,
          );
        } catch {}
      }
      throw err;
    } finally {
      if (claimAcquired && notifId) {
        await this.releaseClaim(notifId, workerClaimToken);
      }
    }
  }

  private async handleSendInvitationEmail(data: {
    eventId: string;
    ticketId: string;
    email: string;
    fullName: string;
    studentId?: string | null;
    ticketCode: string;
    customSubject?: string;
    customHtml?: string;
    notificationId?: string;
    forceResend?: boolean;
    dispatchToken?: string;
  }) {
    // Duplicate delivery guard: If not forceResend, check if already SENT or invitationSentAt is set
    let existingNotif = null;
    if (data.notificationId) {
      existingNotif = await this.prisma.eventNotification.findUnique({ where: { id: data.notificationId } });
    } else {
      existingNotif = await this.prisma.eventNotification.findFirst({
        where: {
          eventId: data.eventId,
          ticketId: data.ticketId,
          type: EventNotificationType.INVITATION,
        },
        orderBy: { createdAt: "desc" },
      });
    }

    if (!data.forceResend && (existingNotif?.status === EventNotificationStatus.SENT)) {
      this.logger.log(`Invitation notification ${existingNotif?.id} is already SENT. Skipping duplicate delivery.`);
      return;
    }

    if (data.dispatchToken && existingNotif?.dispatchToken && existingNotif.dispatchToken !== data.dispatchToken) {
      this.logger.warn(`Invitation notification ${existingNotif.id} dispatchToken mismatch (stale job). Skipping.`);
      return;
    }

    const notifId = existingNotif?.id || data.notificationId;
    const workerClaimToken = randomUUID();
    const leaseExpiresAt = new Date(Date.now() + EventEmailWorker.CLAIM_LEASE_MS);
    const now = new Date();
    let claimAcquired = false;

    if (notifId) {
      // Atomic worker-claim predicate:
      // Must match expected dispatchToken (fencing against retry/resend/reconcile),
      // and either deliveryClaimToken is null OR previous claim lease has expired.
      const claimRes = await this.prisma.eventNotification.updateMany({
        where: {
          id: notifId,
          ...(data.dispatchToken ? { dispatchToken: data.dispatchToken } : {}),
          OR: [
            { deliveryClaimToken: null },
            { deliveryClaimExpiresAt: { lte: now } },
          ],
          ...(!data.forceResend ? { status: { not: EventNotificationStatus.SENT } } : {}),
        },
        data: {
          deliveryClaimToken: workerClaimToken,
          deliveryClaimExpiresAt: leaseExpiresAt,
        },
      });

      if (claimRes.count === 0) {
        this.logger.warn(
          `Invitation notification ${notifId} could not acquire delivery lock (already locked, dispatchToken mismatch, or already SENT). Aborting delivery.`,
        );
        return;
      }
      claimAcquired = true;
    }

    const ownership = {
      dispatchToken: data.dispatchToken,
      workerClaimToken,
    };

    let deliveredOutcomeRecorded = false;

    try {
      const [event, settings, ticket] = await Promise.all([
        this.prisma.event.findUnique({ where: { id: data.eventId } }),
        this.prisma.eventEmailSettings.findUnique({ where: { eventId: data.eventId } }),
        this.prisma.eventTicket.findUnique({ where: { id: data.ticketId } }),
      ]);

      if (!event) {
        this.logger.error(`Event ${data.eventId} not found for invitation notification.`);
        await this.updateNotification(
          notifId,
          { eventId: data.eventId, ticketId: data.ticketId, type: EventNotificationType.INVITATION },
          { status: EventNotificationStatus.FAILED, lastError: "Event not found" },
          ownership,
        );
        deliveredOutcomeRecorded = true;
        return;
      }

      if (!ticket) {
        this.logger.error(`Ticket ${data.ticketId} not found for invitation notification.`);
        await this.updateNotification(
          notifId,
          { eventId: data.eventId, ticketId: data.ticketId, type: EventNotificationType.INVITATION },
          { status: EventNotificationStatus.FAILED, lastError: "Associated ticket not found" },
          ownership,
        );
        deliveredOutcomeRecorded = true;
        return;
      }

      if (!settings && !data.customSubject) {
        this.logger.error(`EventEmailSettings not found for event ${data.eventId}.`);
        await this.updateNotification(
          notifId,
          { eventId: data.eventId, ticketId: data.ticketId, type: EventNotificationType.INVITATION },
          { status: EventNotificationStatus.FAILED, lastError: "Event email settings not found" },
          ownership,
        );
        deliveredOutcomeRecorded = true;
        return;
      }

      if (!data.forceResend && ticket.invitationSentAt) {
        this.logger.log(`Invitation for ticket ${ticket.id} is already sent. Skipping duplicate delivery.`);
        return;
      }

      // Queued job state validation: check event status
      if (event.status !== EventStatus.Published) {
        this.logger.warn(`Event ${event.id} is not Published (status: ${event.status}). Skipping invitation email.`);
        await this.prisma.eventTicket.update({
          where: { id: ticket.id },
          data: { invitationError: `Cannot deliver invitations while event is ${event.status}` },
        });
        await this.updateNotification(
          notifId,
          {
            eventId: data.eventId,
            ticketId: ticket.id,
            type: EventNotificationType.INVITATION,
          },
          {
            status: EventNotificationStatus.FAILED,
            lastError: `Cannot deliver invitations while event is ${event.status}`,
          },
          ownership,
        );
        deliveredOutcomeRecorded = true;
        return;
      }

      // Queued job state validation: check ticket status
      if (ticket.status !== EventTicketStatus.Active) {
        this.logger.warn(`Ticket ${ticket.id} status is ${ticket.status}. Skipping invitation email.`);
        await this.updateNotification(
          notifId,
          {
            eventId: data.eventId,
            ticketId: ticket.id,
            type: EventNotificationType.INVITATION,
          },
          {
            status: EventNotificationStatus.FAILED,
            lastError: `Ticket status is ${ticket.status}`,
          },
          ownership,
        );
        deliveredOutcomeRecorded = true;
        return;
      }

      // Settings toggle check: sendInvitationEmail = false must prevent email dispatch
      if (settings && !settings.sendInvitationEmail) {
        this.logger.log(`Invitation email disabled for event ${event.id}.`);
        await this.prisma.eventTicket.update({
          where: { id: ticket.id },
          data: { invitationError: "Email delivery disabled for event" },
        });
        await this.updateNotification(
          notifId,
          {
            eventId: data.eventId,
            ticketId: ticket.id,
            type: EventNotificationType.INVITATION,
          },
          {
            status: EventNotificationStatus.FAILED,
            lastError: "Email delivery disabled for event",
          },
          ownership,
        );
        deliveredOutcomeRecorded = true;
        return;
      }

      const ticketCode = data.ticketCode;
      const qrBuffer = await this.qr.generateBuffer(ticketCode);

      const qrTag = `<div style="text-align: center; margin: 24px 0;"><img src="cid:ticket-qr-code" alt="Ticket QR" style="width: 220px; height: 220px; border-radius: 8px; border: 1px solid #e2e8f0; display: inline-block;"/><p style="font-family: monospace; font-size: 14px; font-weight: bold; margin-top: 8px; color: #334155;">${escapeHtml(ticketCode)}</p></div>`;

      const seatNumber = ticket?.seatNumber || (data as any).seatNumber;
      const seatMapHtml = renderSeatMapHtml(event.venueSnapshot, seatNumber);
      const htmlSubstitutions = this.buildSubstitutions(event, {
        name: data.fullName,
        studentId: data.studentId || undefined,
        ticketCode,
        seatNumber,
        qrHtml: qrTag,
        seatMapHtml,
        status: "Invited",
      }, true);

      const textSubstitutions = this.buildSubstitutions(event, {
        name: data.fullName,
        studentId: data.studentId || undefined,
        ticketCode,
        seatNumber,
        status: "Invited",
      }, false);

      const rawSubject = data.customSubject || settings?.invitationSubject || "You're Invited!";
      const rawHtml = data.customHtml || settings?.invitationHtml || "<p>You are invited.</p>";
      const rawText = settings?.invitationText || "You are invited.";

      const subject = this.replaceVars(rawSubject, textSubstitutions).replace(/[\r\n]+/g, " ").trim();
      const html = sanitizeHtml(wrapEventEmailHtml(this.replaceVars(rawHtml, htmlSubstitutions), event, settings));
      const text = appendEventEmailFooterText(this.replaceVars(rawText, textSubstitutions), event);

      let deliveryResult: { delivered: boolean; messageId?: string; mode?: string; outboxPath?: string };
      try {
        deliveryResult = await this.mail.sendOutboundEmail({
          to: data.email,
          subject,
          html,
          text,
          attachments: [
            {
              filename: `ticket-${ticketCode}.png`,
              content: qrBuffer,
              contentType: "image/png",
              cid: "ticket-qr-code",
            },
          ],
        });
      } catch (smtpErr: any) {
        this.logger.error(`SMTP delivery failed for invitation email to ${data.email}: ${smtpErr.message}`, smtpErr.stack);
        await this.prisma.eventTicket.update({
          where: { id: ticket.id },
          data: { invitationError: smtpErr.message },
        });
        await this.updateNotification(
          notifId,
          {
            eventId: data.eventId,
            ticketId: ticket.id,
            type: EventNotificationType.INVITATION,
          },
          {
            status: EventNotificationStatus.FAILED,
            lastError: smtpErr.message,
            incrementAttempts: true,
          },
          ownership,
        );
        deliveredOutcomeRecorded = true;
        throw smtpErr;
      }

      if (deliveryResult.delivered) {
        await this.prisma.eventTicket.update({
          where: { id: ticket.id },
          data: { invitationSentAt: new Date(), invitationError: null },
        });
        await this.updateNotification(
          notifId,
          {
            eventId: data.eventId,
            ticketId: ticket.id,
            type: EventNotificationType.INVITATION,
          },
          {
            status: EventNotificationStatus.SENT,
            sentAt: new Date(),
            lastError: null,
            incrementAttempts: true,
          },
          ownership,
        );
        deliveredOutcomeRecorded = true;
      } else {
        await this.prisma.eventTicket.update({
          where: { id: ticket.id },
          data: {
            invitationSentAt: null,
            invitationError: "Prepared in local development outbox (file mode)",
          },
        });
        await this.updateNotification(
          notifId,
          {
            eventId: data.eventId,
            ticketId: ticket.id,
            type: EventNotificationType.INVITATION,
          },
          {
            status: EventNotificationStatus.FAILED,
            sentAt: null,
            lastError: "Prepared in local development outbox (file mode)",
            incrementAttempts: true,
          },
          ownership,
        );
        deliveredOutcomeRecorded = true;
      }
    } catch (err: any) {
      if (!deliveredOutcomeRecorded && notifId) {
        try {
          await this.updateNotification(
            notifId,
            {
              eventId: data.eventId,
              ticketId: data.ticketId,
              type: EventNotificationType.INVITATION,
            },
            {
              status: EventNotificationStatus.FAILED,
              lastError: err.message,
              incrementAttempts: true,
            },
            ownership,
          );
        } catch {}
      }
      throw err;
    } finally {
      if (claimAcquired && notifId) {
        await this.releaseClaim(notifId, workerClaimToken);
      }
    }
  }

  private buildSubstitutions(
    event: any,
    recipient: {
      name: string;
      studentId?: string;
      ticketCode?: string;
      seatNumber?: string;
      qrHtml?: string;
      seatMapHtml?: string;
      status?: string;
    },
    isHtml: boolean,
  ): Record<string, string> {
    const fmt = (val: string | undefined | null) => {
      const s = val || "";
      return isHtml ? escapeHtml(s) : s;
    };

    const timeZone = (event as any)?.timeZone || "Africa/Cairo";
    const startDate = event.startDate ? new Date(event.startDate) : new Date();
    const dateStr = startDate.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone,
    });
    const timeStr = startDate.toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone,
    });

    const name = fmt(recipient.name);
    const studentId = fmt(recipient.studentId);
    const title = fmt(event.title);
    const description = fmt(event.description);
    const location = fmt(event.location);
    const ticketCode = fmt(recipient.ticketCode);
    const seatNumber = fmt(recipient.seatNumber);
    const status = fmt(recipient.status);
    const qrHtml = recipient.qrHtml || "";
    const seatMapHtml = recipient.seatMapHtml || "";

    const seatBadgeHtml = recipient.seatNumber
      ? `<div style="display: inline-block; padding: 6px 16px; background: #2563eb; color: #ffffff; border-radius: 20px; font-weight: bold; font-size: 14px; margin-top: 8px;">Seat: ${escapeHtml(recipient.seatNumber)}</div>`
      : "";

    return {
      "{{recipient_name}}": name,
      "{{fullName}}": name,
      "{{student_id}}": studentId,
      "{{studentId}}": studentId,
      "{{event_title}}": title,
      "{{eventName}}": title,
      "{{event_description}}": description,
      "{{event_location}}": location,
      "{{location}}": location,
      "{{event_date}}": dateStr,
      "{{date}}": dateStr,
      "{{event_time}}": timeStr,
      "{{time}}": timeStr,
      "{{seat_number}}": seatNumber,
      "{{seatNumber}}": seatNumber,
      "{{seat_badge}}": seatBadgeHtml,
      "{{seatBadge}}": seatBadgeHtml,
      "{{seat_map}}": seatMapHtml,
      "{{seatMap}}": seatMapHtml,
      "{{ticket_qr}}": qrHtml + (recipient.seatNumber ? `<div style="text-align: center;">${seatBadgeHtml}</div>` : ""),
      "{{qrCode}}": qrHtml + (recipient.seatNumber ? `<div style="text-align: center;">${seatBadgeHtml}</div>` : ""),
      "{{ticket_code}}": ticketCode,
      "{{ticketCode}}": ticketCode,
      "{{submission_status}}": status,
      "{{status}}": status,
    };
  }

  private replaceVars(template: string, vars: Record<string, string>): string {
    let res = template;
    for (const [k, v] of Object.entries(vars)) {
      res = res.split(k).join(v);
    }
    return res;
  }

  private async handleSendSeatAssignedEmail(data: {
    eventId: string;
    ticketId: string;
    submissionId?: string;
    email: string;
    fullName: string;
    studentId?: string;
    ticketCode: string;
    seatNumber?: string | null;
    notificationId?: string;
    forceResend?: boolean;
    dispatchToken?: string;
  }) {
    let existingNotif = null;
    if (data.notificationId) {
      existingNotif = await this.prisma.eventNotification.findUnique({ where: { id: data.notificationId } });
    } else {
      existingNotif = await this.prisma.eventNotification.findFirst({
        where: {
          eventId: data.eventId,
          ticketId: data.ticketId,
          type: EventNotificationType.SEAT_ASSIGNED,
        },
        orderBy: { createdAt: "desc" },
      });
    }

    if (!data.forceResend && existingNotif?.status === EventNotificationStatus.SENT) {
      this.logger.log(`Seat assignment notification for ticket ${data.ticketId} is already SENT. Skipping duplicate delivery.`);
      return;
    }

    if (data.dispatchToken && existingNotif?.dispatchToken && existingNotif.dispatchToken !== data.dispatchToken) {
      this.logger.warn(`Seat assignment notification ${existingNotif.id} dispatchToken mismatch (stale job). Skipping.`);
      return;
    }

    const notifId = existingNotif?.id || data.notificationId;
    const workerClaimToken = randomUUID();
    const leaseExpiresAt = new Date(Date.now() + EventEmailWorker.CLAIM_LEASE_MS);
    const now = new Date();
    let claimAcquired = false;

    if (notifId) {
      const claimRes = await this.prisma.eventNotification.updateMany({
        where: {
          id: notifId,
          ...(data.dispatchToken ? { dispatchToken: data.dispatchToken } : {}),
          OR: [
            { deliveryClaimToken: null },
            { deliveryClaimExpiresAt: { lte: now } },
          ],
          ...(!data.forceResend ? { status: { not: EventNotificationStatus.SENT } } : {}),
        },
        data: {
          deliveryClaimToken: workerClaimToken,
          deliveryClaimExpiresAt: leaseExpiresAt,
        },
      });

      if (claimRes.count === 0) {
        this.logger.warn(
          `Seat assignment notification ${notifId} could not acquire delivery lock. Aborting delivery.`,
        );
        return;
      }
      claimAcquired = true;
    }

    const ownership = {
      dispatchToken: data.dispatchToken,
      workerClaimToken,
    };

    let deliveredOutcomeRecorded = false;

    try {
      const [event, ticket, emailSettings] = await Promise.all([
        this.prisma.event.findUnique({ where: { id: data.eventId } }),
        this.prisma.eventTicket.findUnique({ where: { id: data.ticketId } }),
        this.prisma.eventEmailSettings.findUnique({ where: { eventId: data.eventId } }),
      ]);

      if (!event) {
        this.logger.error(`Event ${data.eventId} not found for seat assignment notification.`);
        await this.updateNotification(
          notifId,
          { eventId: data.eventId, ticketId: data.ticketId, type: EventNotificationType.SEAT_ASSIGNED },
          { status: EventNotificationStatus.FAILED, lastError: "Event not found" },
          ownership,
        );
        deliveredOutcomeRecorded = true;
        return;
      }

      if (!ticket) {
        this.logger.error(`Ticket ${data.ticketId} not found for seat assignment notification.`);
        await this.updateNotification(
          notifId,
          { eventId: data.eventId, ticketId: data.ticketId, type: EventNotificationType.SEAT_ASSIGNED },
          { status: EventNotificationStatus.FAILED, lastError: "Ticket not found" },
          ownership,
        );
        deliveredOutcomeRecorded = true;
        return;
      }

      const assignedSeat = ticket.seatNumber || data.seatNumber || "Assigned Seat";
      const subject = `Your Seat Assignment for ${event.title} — Seat ${assignedSeat}`;
      const seatMapHtml = renderSeatMapHtml(event.venueSnapshot, assignedSeat);
      const html = `
<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 580px; margin: 0 auto; padding: 24px; color: #1e293b; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px;">
  <h2 style="font-size: 20px; font-weight: 700; color: #0f172a; margin-top: 0; margin-bottom: 8px;">Check-In Confirmed!</h2>
  <p style="font-size: 15px; line-height: 1.6; margin-bottom: 16px; color: #334155;">
    Hello <strong>${escapeHtml(ticket.fullName)}</strong>, your check-in for <strong>${escapeHtml(event.title)}</strong> has been recorded.
  </p>
  <div style="background: #f0fdf4; border: 2px solid #86efac; border-radius: 10px; padding: 16px; text-align: center; margin: 16px 0;">
    <p style="font-size: 12px; text-transform: uppercase; letter-spacing: 0.08em; color: #166534; margin: 0 0 4px 0; font-weight: 700;">Your Assigned Seat</p>
    <p style="font-size: 34px; font-weight: 900; color: #15803d; margin: 0; font-family: monospace;">${escapeHtml(assignedSeat)}</p>
  </div>
  ${seatMapHtml}
  <p style="font-size: 14px; color: #64748b; line-height: 1.5; margin-top: 16px; margin-bottom: 0;">Please proceed to your seat inside the auditorium. Enjoy the event!</p>
</div>
      `;
      const text = appendEventEmailFooterText(`Hello ${ticket.fullName},\n\nYou are checked in for ${event.title}!\nYour assigned seat: ${assignedSeat}\n\nPlease proceed to your seat inside the auditorium.`, event);

      const deliveryResult = await this.mail.sendOutboundEmail({
        to: ticket.email,
        subject,
        html: sanitizeHtml(wrapEventEmailHtml(html, event, emailSettings)),
        text,
      });

      if (deliveryResult.delivered || deliveryResult.mode === "file") {
        await this.updateNotification(
          notifId,
          {
            eventId: data.eventId,
            ticketId: ticket.id,
            type: EventNotificationType.SEAT_ASSIGNED,
          },
          {
            status: EventNotificationStatus.SENT,
            sentAt: new Date(),
            lastError: null,
          },
          ownership,
        );
        deliveredOutcomeRecorded = true;
      } else {
        await this.updateNotification(
          notifId,
          {
            eventId: data.eventId,
            ticketId: ticket.id,
            type: EventNotificationType.SEAT_ASSIGNED,
          },
          {
            status: EventNotificationStatus.FAILED,
            sentAt: null,
            lastError: "Delivery failed",
          },
          ownership,
        );
        deliveredOutcomeRecorded = true;
      }
    } catch (err: any) {
      if (!deliveredOutcomeRecorded && notifId) {
        try {
          await this.updateNotification(
            notifId,
            {
              eventId: data.eventId,
              ticketId: data.ticketId,
              type: EventNotificationType.SEAT_ASSIGNED,
            },
            {
              status: EventNotificationStatus.FAILED,
              lastError: err.message,
              incrementAttempts: true,
            },
            ownership,
          );
        } catch {}
      }
      throw err;
    } finally {
      if (claimAcquired && notifId) {
        await this.releaseClaim(notifId, workerClaimToken);
      }
    }
  }
}
