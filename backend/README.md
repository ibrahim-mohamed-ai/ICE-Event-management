# ICE Event Management API

Standalone NestJS API for ICE / OUST event management, registration, invitations, QR tickets, check-in, venue seating and event notifications.

## Requirements

Node.js 22.12.0 or newer, MySQL and Redis. The repository pins Node.js in `.nvmrc`.

## Local setup

1. Copy `.env.example` to `.env`.
2. Create a new, empty MySQL database named `ice_events` (or update `DATABASE_URL`).
3. Start Redis.
4. Set a unique `SESSION_SECRET`, the frontend URL, and initial administrator credentials.
5. Install and initialize:

```bash
npm install
npm run prisma:generate
npm run prisma:push
npm run seed
npm run start:dev
```

The seed requires `ADMIN_EMAIL` and `ADMIN_PASSWORD` (minimum 12 characters). It creates an ICE Administrator role and grants the event-management and platform-settings permissions.

The API listens on `/api/v1` (default: `http://localhost:4000/api/v1`); Swagger is available at `/api/docs`.

## Environment

See `.env.example` for the supported variables. Important settings include:

- `DATABASE_URL`: ICE's own MySQL database.
- `REDIS_URL`: ICE's own Redis instance/namespace for sessions and background queues.
- `SESSION_SECRET`: unique, high-entropy secret; required in production.
- `FRONTEND_URL`: allowed frontend origin; required in production.
- `MAIL_TRANSPORT`, `MAIL_HOST`, `MAIL_USER`, `MAIL_PASSWORD`: use `file` for local development or configure SMTP for delivery.
- `STORAGE_PROVIDER`: local by default; Google Drive credentials are optional.

## Data isolation and schema status

This API must use a new, empty ICE database. Never point `DATABASE_URL` at the ICPC OUST production database and do not import ICPC users, student profiles, applications, attendance or event records.

The Prisma schema is currently a transitional compatibility copy and still contains legacy community models. Before a production launch, complete schema hardening to retain only event-domain, authentication/authorization, settings, audit and required storage models.

`prisma:push` is intended for initial local development. Use a reviewed and versioned migration process for production deployments.
