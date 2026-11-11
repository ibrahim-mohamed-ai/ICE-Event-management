export default () => {
  const nodeEnv = process.env.NODE_ENV || "development";
  const isProd = nodeEnv === "production";

  if (isProd && !process.env.SESSION_SECRET) {
    throw new Error(
      "SESSION_SECRET environment variable is required in production mode.",
    );
  }

  if (isProd && !process.env.FRONTEND_URL) {
    throw new Error(
      "FRONTEND_URL environment variable is required in production mode.",
    );
  }

  return {
    port: parseInt(process.env.PORT, 10) || 4000,
    nodeEnv,
    databaseUrl:
      process.env.DATABASE_URL ||
      (isProd ? "" : "mysql://root:password@127.0.0.1:3306/ice_events"),
    redisUrl:
      process.env.REDIS_URL ||
      (isProd ? "" : "redis://127.0.0.1:6379"),
    sessionSecret:
      process.env.SESSION_SECRET ||
      (isProd
        ? ""
        : "dev-insecure-session-secret-change-in-production"),
    frontendUrl: process.env.FRONTEND_URL || "http://localhost:3000",
    mail: {
      transport: process.env.MAIL_TRANSPORT || (isProd ? "smtp" : "file"),
      host: process.env.MAIL_HOST || "",
      port: parseInt(process.env.MAIL_PORT || "587", 10),
      user: process.env.MAIL_USER || "",
      password: process.env.MAIL_PASSWORD || "",
      from: process.env.MAIL_FROM || "ICE OUST <no-reply@oust.edu.eg>",
      secure: process.env.MAIL_SECURE === "true",
      authMethod: process.env.MAIL_AUTH_METHOD || "",
      devOutboxDir: process.env.MAIL_DEV_OUTBOX_DIR || ".mail-outbox",
    },
    email: {
      communityName: process.env.MAIL_COMMUNITY_NAME || "ICE OUST",
      maxRecipients: parseInt(process.env.MAIL_MAX_RECIPIENTS_PER_CAMPAIGN || "5000", 10),
      maxAttachmentSizeBytes: parseInt(process.env.MAIL_MAX_ATTACHMENT_SIZE_MB || "10", 10) * 1024 * 1024,
      maxTotalAttachmentSizeBytes: parseInt(process.env.MAIL_MAX_TOTAL_ATTACHMENT_SIZE_MB || "25", 10) * 1024 * 1024,
      attachmentDir: process.env.MAIL_ATTACHMENT_DIR || "uploads/email-assets",
      recipientLeaseMs: parseInt(process.env.MAIL_RECIPIENT_LEASE_MS || String(10 * 60 * 1000), 10),
    },
    storage: {
      provider: process.env.STORAGE_PROVIDER || "local",
      localRoot: process.env.FILE_STORAGE_LOCAL_ROOT || "uploads",
      legacyIdentityDocsDir: process.env.IDENTITY_DOCS_DIR || "uploads/identity-cards",
      googleDrive: {
        clientId: process.env.GOOGLE_DRIVE_CLIENT_ID || "",
        clientSecret: process.env.GOOGLE_DRIVE_CLIENT_SECRET || "",
        refreshToken: process.env.GOOGLE_DRIVE_REFRESH_TOKEN || "",
        rootFolderId: process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID || "",
        rootFolderName: process.env.GOOGLE_DRIVE_ROOT_FOLDER_NAME || "ICE OUST Event Uploads",
      },
    },
    onlineJudge: {
      enabled: String(process.env.ONLINE_JUDGE_ENABLED || "").trim().toLowerCase() === "true",
    },
  };
};
