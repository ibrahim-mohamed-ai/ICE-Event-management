# ICE Frontend

## Run locally

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:3000.

## Current implementation status

The current frontend commit establishes the ICE / OUST visual foundation:
- Arabic-first RTL layout
- Petrol green, teal, gold and ivory palette based on the provided ICE and OUST Calendar references
- Public homepage, event listing, demo event details and interactive monthly calendar
- Initial admin shell and navigation for events, venues, registrations, ticketing and settings

**Important:** Event cards and calendar items currently come from clearly labelled demo data. Admin pages are UI scaffolding; create, save, registration, ticket, seat allocation and check-in operations are not wired yet. The next integration phase will port the event domain, venue-template engine, seating and ticketing services into a separate backend/database. Do not connect this frontend to the ICPC OUST production database.
