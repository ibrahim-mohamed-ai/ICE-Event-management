# ICE Event Management API

Standalone NestJS API for ICE / OUST events, registrations, tickets, QR check-in and venue seating.

## Local setup

1. Copy `.env.example` to `.env` and set your own secrets.
2. Create an empty MySQL database named `ice_events` (or update `DATABASE_URL`).
3. Start Redis.
4. Install and initialize:

```bash
npm install
npm run prisma:generate
npm run prisma:push
npm run seed
npm run start:dev
```

The seed requires `ADMIN_EMAIL` and `ADMIN_PASSWORD` (minimum 12 characters) and creates an ICE Administrator role with event-management permissions.

The API listens on `/api/v1`; Swagger is available at `/api/docs`.

## Data isolation

The API must use its own empty database. Never point `DATABASE_URL` to the ICPC OUST production database and do not import user or event records from the original system. The current Prisma schema is a transitional compatibility copy and still contains legacy community models; the next schema-hardening phase will reduce it to event-domain and authentication models only.
