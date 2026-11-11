import { Module } from "@nestjs/common";
import { BullModule } from "@nestjs/bullmq";
import { ConfigModule, ConfigService } from "@nestjs/config";

@Module({
  imports: [
    BullModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const parsed = new URL(config.get<string>("redisUrl") || "redis://127.0.0.1:6379");
        return {
          connection: {
            host: parsed.hostname || "127.0.0.1",
            port: Number(parsed.port || 6379),
            username: parsed.username || undefined,
            password: parsed.password || undefined,
            db: parsed.pathname.length > 1 ? Number(parsed.pathname.slice(1)) : undefined,
            maxRetriesPerRequest: null,
          },
        };
      },
    }),
  ],
  exports: [BullModule],
})
export class QueuesModule {}
