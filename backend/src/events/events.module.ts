import { Module } from "@nestjs/common";
import { BullModule } from "@nestjs/bullmq";
import { PrismaModule } from "../database/prisma.module";
import { AuditModule } from "../audit/audit.module";
import { MailModule } from "../mail/mail.module";
import { SettingsModule } from "../settings/settings.module";
import { EventsController } from "./events.controller";
import { EventsService, EVENT_EMAILS_QUEUE } from "./events.service";
import { QrService } from "./qr.service";
import { EventEmailWorker } from "./event-email.worker";
import { VenueTemplatesController } from "./venues/venue-templates.controller";
import { VenueTemplatesService } from "./venues/venue-templates.service";
import { SeatAllocationService } from "./venues/seat-allocation.service";
import { IdentityDocumentsService } from "./documents/identity-documents.service";
import { StorageModule } from "../storage/storage.module";
import { GoogleDriveImageService } from "./google-drive-image.service";

@Module({
  imports: [
    PrismaModule,
    StorageModule,
    AuditModule,
    MailModule,
    SettingsModule,
    BullModule.registerQueue({
      name: EVENT_EMAILS_QUEUE,
      defaultJobOptions: { removeOnComplete: true, removeOnFail: false },
    }),
  ],
  controllers: [EventsController, VenueTemplatesController],
  providers: [
    EventsService,
    QrService,
    EventEmailWorker,
    VenueTemplatesService,
    SeatAllocationService,
    IdentityDocumentsService,
    GoogleDriveImageService,
  ],
  exports: [
    EventsService,
    QrService,
    VenueTemplatesService,
    SeatAllocationService,
    IdentityDocumentsService,
    GoogleDriveImageService,
  ],
})
export class EventsModule {}
