import { Injectable, OnModuleInit, OnModuleDestroy } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";

function sanitizeDatabaseUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  // On Windows/Node.js, 'localhost' resolves to IPv6 '::1' first,
  // which causes connection failures if MySQL only accepts IPv4 loopback (127.0.0.1).
  try {
    const parsed = new URL(url);
    if (parsed.hostname === "localhost") {
      parsed.hostname = "127.0.0.1";
      return parsed.toString();
    }
  } catch {
    return url.replace("@localhost:", "@127.0.0.1:").replace("@localhost/", "@127.0.0.1/");
  }
  return url;
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    const dbUrl = sanitizeDatabaseUrl(process.env.DATABASE_URL);
    super({
      datasources: dbUrl
        ? {
            db: {
              url: dbUrl,
            },
          }
        : undefined,
    });
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
