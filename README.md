# ICE Events Portal

A standalone portal dedicated to event discovery, registration, ticketing and attendance operations. It is intended to be linked from the main ICE website; it is not a replacement or replica of the institution's website.

The public experience is intentionally event-focused: browse published events, open event details, register and view the event calendar. Organizers use a separate administration area to manage events, venues, registrations, tickets and check-in. The interface is Arabic-first with RTL support.

## Brand palette

| Token | Color |
|---|---|
| Deep petrol | `#073F40` |
| ICE teal | `#08777B` |
| OUST gold | `#D6A943` |
| Warm ivory | `#F7F5EE` |
| Main text | `#193B3C` |

## Current product areas

- Public event portal with searchable event listing, event details, registration and event calendar
- Event creation, lifecycle management and configurable public registration forms
- Registration review, acceptance/rejection and ticket issuance
- Invitations and event-specific acceptance, rejection and invitation email templates
- QR tickets, manual/USB scanner check-in and browser-camera QR scanning
- Reusable venue templates with visual seat maps, irregular rows and aisle gaps
- Automatic seating allocation and optional gender-separated seat assignment
- Event-specific public-page theme designer (colors, imagery, typography and form layout)
- Ticket and attendance operations, admin dashboard, reports and exports
- Platform registration settings for university details, faculties and academic levels

The public calendar and event listing load from the ICE API. Public registration pages use the theme saved for each event.

## Architecture

```
frontend/   Next.js 15 + React
backend/    NestJS + Prisma
database    MySQL
queues      Redis / BullMQ
```

The app must run with its **own MySQL database, Redis namespace, credentials, storage and deployment settings**. Do not point it at the ICPC OUST production database and do not copy ICPC users, students, applications, attendance or event records.

The event-domain code was adapted from the private ICPC OUST Community repository. The Prisma schema is still a transitional compatibility schema and contains legacy models; further schema hardening should remove unrelated community modules before production launch.

## Local development

Requirements: **Node.js 22.12.0 or newer**, MySQL, and Redis. The required Node version is pinned in `.nvmrc`.

### 1. Backend

Create an empty database (default name: `ice_events`), then:

```bash
cd backend
cp .env.example .env
```

Edit `backend/.env` and set at least `DATABASE_URL`, `REDIS_URL`, `SESSION_SECRET`, `FRONTEND_URL`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD`. Use a unique secret and an admin password of at least 12 characters.

Install and initialize the development database:

```bash
npm install
npm run prisma:generate
npm run prisma:push
npm run seed
npm run start:dev
```

The API defaults to `http://localhost:4000/api/v1`; Swagger is at `http://localhost:4000/api/docs`.

### 2. Frontend

In another terminal:

```bash
cd frontend
cp .env.example .env.local
npm install
npm run dev
```

The default API URL is `http://localhost:4000/api/v1`. Change `NEXT_PUBLIC_API_URL` in `frontend/.env.local` when your API runs elsewhere. Open `http://localhost:3000`.

### 3. Email and file storage

Development email transport defaults to `file`, so outgoing messages are written to a local development outbox rather than sent to recipients. Configure SMTP variables in `backend/.env` for real delivery.

File storage defaults to local disk. Google Drive storage can be configured separately; do not commit OAuth credentials or refresh tokens.

## Production checklist

- Provision a new, empty ICE database and separate Redis instance/namespace.
- Set strong environment secrets and production frontend/API URLs.
- Configure SMTP and persistent file storage.
- Run the seed once to create the ICE Administrator and its permissions. Existing administrators may need the seed rerun after permission changes.
- Use a production database migration workflow; `prisma:push` is for initial development setup, not a substitute for a reviewed production migration.
- Serve the app over HTTPS. Camera QR scanning requires a secure context and a browser that supports `BarcodeDetector`; USB/manual ticket-code entry remains available as a fallback.
- Exercise registration, approval, invitation, email delivery, seating allocation, camera/manual check-in and exports against the new database before launch.

Never commit real credentials, production environment files, database dumps or personal attendee data.
