import { NestFactory } from "@nestjs/core";
import { ValidationPipe } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { Logger } from "nestjs-pino";
import helmet from "helmet";
import * as cookieParser from "cookie-parser";
import * as session from "express-session";
import RedisStore from "connect-redis";
import { AppModule } from "./app.module";
import { PrismaService } from "./database/prisma.service";
import { createSwaggerAuthMiddleware } from "./common/middleware/swagger-auth.middleware";
import { RedisService, SESSION_STORE_PREFIX } from "./redis/redis.service";
import {
  createUploadRateLimiters,
  registerUploadRateLimiters,
  resolveTrustProxy,
} from "./common/rate-limit/upload-rate-limiters";

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });

  const configService = app.get(ConfigService);
  const redisService = app.get(RedisService);
  const logger = app.get(Logger);
  const prismaService = app.get(PrismaService);

  app.useLogger(logger);

  // Security headers
  // CSP is enabled with a permissive script/style policy only where Swagger UI
  // requires it.  In production Swagger is still reachable at /api/docs, but
  // the directives are explicit rather than absent.  If Swagger is removed from
  // production in the future, tighten scriptSrc to ["'self'"].
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          // Swagger UI inlines scripts and styles; 'unsafe-inline' is required
          // for it to render.  This is acceptable because the API does not serve
          // user-controlled HTML — all data is returned as JSON.
          scriptSrc: ["'self'", "'unsafe-inline'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", "data:", "https:"],
          connectSrc: ["'self'"],
          fontSrc: ["'self'", "data:"],
          objectSrc: ["'none'"],
          frameSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
      crossOriginResourcePolicy: { policy: "cross-origin" },
    }),
  );

  app.use(cookieParser(configService.get<string>("sessionSecret")));

  // Session middleware backed by Redis
  const redisStore = new RedisStore({
    client: redisService.getClient(),
    prefix: SESSION_STORE_PREFIX,
  });

  const isProd = configService.get<string>("nodeEnv") === "production";

  app.use(
    session({
      store: redisStore,
      secret: configService.get<string>("sessionSecret"),
      resave: false,
      saveUninitialized: false,
      cookie: {
        httpOnly: true,
        secure: isProd,
        sameSite: isProd ? "none" : "lax",
        maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
      },
    }),
  );

  // Authorize Swagger documentation routes server-side before SwaggerModule serves any assets
  app.use(createSwaggerAuthMiddleware(prismaService));

  // CORS configuration for frontend.
  // Localhost origins are only added in non-production environments so that the
  // local HTTPS development workflow remains functional.  In production only the
  // explicit FRONTEND_URL is accepted, preventing any localhost page from making
  // credentialed cross-origin requests against the live API.
  const frontendUrl = configService.get<string>("frontendUrl");
  const allowedOrigins: string[] = [frontendUrl];
  if (!isProd) {
    allowedOrigins.push("http://localhost:3000", "http://127.0.0.1:3000");
  }
  app.enableCors({
    origin: allowedOrigins,
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "Accept", "X-Requested-With"],
  });

  // Global prefix: /api/v1
  app.setGlobalPrefix("api/v1");

  const trustProxySetting = resolveTrustProxy(process.env.TRUST_PROXY);
  if (trustProxySetting !== undefined) {
    const httpAdapter = app.getHttpAdapter();
    if (httpAdapter && typeof (httpAdapter.getInstance() as any)?.set === "function") {
      (httpAdapter.getInstance() as any).set("trust proxy", trustProxySetting);
    }
  }

  // Rate Limiting (disabled in test)
  if (process.env.NODE_ENV !== "test") {
    const rateLimit = require("express-rate-limit");
    const validateOptions = { xForwardedForHeader: false, default: true };
    const authMax = parseInt(
      process.env.AUTH_RATE_LIMIT_MAX ||
        (process.env.NODE_ENV === "production" ? "5" : "100"),
      10,
    );
    const authLimiter = rateLimit({
      windowMs: 15 * 60 * 1000, // 15 minutes
      max: authMax, // 5 attempts per 15 minutes
      standardHeaders: true,
      legacyHeaders: false,
      message: { statusCode: 429, message: "Too many authentication attempts. Please try again later." },
      validate: validateOptions,
    });

    const emailVerificationLimiter = rateLimit({
      windowMs: 10 * 60 * 1000,
      max: parseInt(process.env.EMAIL_VERIFICATION_RATE_LIMIT_MAX || (process.env.NODE_ENV === "production" ? "20" : "100"), 10),
      standardHeaders: true,
      legacyHeaders: false,
      message: { statusCode: 429, message: "Too many verification attempts. Please try again later." },
      validate: validateOptions,
    });

    const emailResendLimiter = rateLimit({
      windowMs: 60 * 60 * 1000,
      max: parseInt(process.env.EMAIL_VERIFICATION_RESEND_RATE_LIMIT_MAX || (process.env.NODE_ENV === "production" ? "5" : "20"), 10),
      standardHeaders: true,
      legacyHeaders: false,
      message: { statusCode: 429, message: "Too many verification emails requested. Please try again later." },
      validate: validateOptions,
    });

    const forgotPasswordLimiter = rateLimit({
      windowMs: 60 * 60 * 1000,
      max: parseInt(process.env.FORGOT_PASSWORD_RATE_LIMIT_MAX || (process.env.NODE_ENV === "production" ? "5" : "20"), 10),
      standardHeaders: true,
      legacyHeaders: false,
      message: { statusCode: 429, message: "Too many password reset requests. Please try again later." },
      validate: validateOptions,
    });

    const resetPasswordLimiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      max: parseInt(process.env.RESET_PASSWORD_RATE_LIMIT_MAX || (process.env.NODE_ENV === "production" ? "10" : "50"), 10),
      standardHeaders: true,
      legacyHeaders: false,
      message: { statusCode: 429, message: "Too many password reset attempts. Please try again later." },
      validate: validateOptions,
    });

    const generalLimiter = rateLimit({
      windowMs: 1 * 60 * 1000, // 1 minute
      max: 500,
      standardHeaders: true,
      legacyHeaders: false,
      message: { statusCode: 429, message: "Too many requests. Please slow down." },
      validate: validateOptions,
    });

    const groupSelectionLimiter = rateLimit({
      windowMs: 1 * 60 * 1000, // 1 minute
      max: parseInt(
        process.env.GROUP_SELECTION_RATE_LIMIT_MAX ||
          (process.env.NODE_ENV === "production" ? "60" : "300"),
        10,
      ),
      standardHeaders: true,
      legacyHeaders: false,
      message: { statusCode: 429, message: "Too many group selection requests. Please try again shortly." },
      validate: validateOptions,
    });

    const uploadLimiters = createUploadRateLimiters();

    app.use("/api/v1/auth/login", authLimiter);
    app.use("/api/v1/auth/register", authLimiter);
    app.use("/api/v1/auth/forgot-password", forgotPasswordLimiter);
    app.use("/api/v1/auth/reset-password", resetPasswordLimiter);
    app.use("/api/v1/auth/verify-email", emailVerificationLimiter);
    app.use("/api/v1/auth/resend-verification", emailResendLimiter);
    app.use("/api/v1/group-selection/public", groupSelectionLimiter);
    app.use("/api/v1/group-selection/links", groupSelectionLimiter);
    registerUploadRateLimiters(app, uploadLimiters);
    app.use("/api/v1", generalLimiter);
  }

  // Global Validation
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: false,
    }),
  );

  // Swagger Documentation: /api/docs
  const config = new DocumentBuilder()
    .setTitle("ICE OUST Event Management API")
    .setDescription("API for ICE OUST Event Management")
    .setVersion("1.0")
    .addCookieAuth("connect.sid")
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup("api/docs", app, document);

  const port = configService.get<number>("port");
  await app.listen(port);
  logger.log(`Server listening on http://localhost:${port}/api/v1`);
  logger.log(`Swagger documentation available at http://localhost:${port}/api/docs`);
}

bootstrap();
