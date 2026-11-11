# Events Portal Frontend

Next.js 15 + React frontend for the dedicated events portal. This is an event-focused destination linked from the main ICE website, not a copy of the institutional website.

## Requirements

Node.js 22.12.0 or newer. Use the repository root `.nvmrc` to select the supported runtime.

## Local setup

```bash
cd frontend
cp .env.example .env.local
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

The frontend calls the API at `NEXT_PUBLIC_API_URL`, defaulting to `http://localhost:4000/api/v1`.

## Connected areas

- Public event portal and searchable live event listing
- Public event details and registration forms
- Event calendar with category filters
- Admin dashboard with live event and venue metrics
- Event creation and lifecycle management
- Venue template library, visual seat-layout editor and template editing
- Registration review, ticket issuance and attendee details
- Ticket roster, attendance statistics and check-in
- USB/manual ticket identifier input and camera QR scanning
- Event-specific theme designer and email-template settings
- Platform settings for university, faculty and academic-level registration configuration

The frontend is designed Arabic-first with RTL layout and ICE / OUST colors. Public event registration pages apply the theme saved for the selected event.

## Camera QR scanning

Camera scanning requires HTTPS (or localhost during development), browser permission, and native `BarcodeDetector` support. If the browser does not support it, staff can use a USB QR scanner that types the ticket identifier or enter the ticket code manually.

## Build

```bash
npm run build
```

The admin routes require a signed-in ICE account with the corresponding event-management permissions. Create the initial administrator using the backend seed process.

Do not connect this frontend to the ICPC OUST production API or database.
