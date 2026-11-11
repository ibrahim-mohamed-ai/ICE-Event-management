# ICE Event Management

A standalone event management platform for Obour University for Science and Technology (OUST), based on the event operations already implemented in the ICPC OUST Community platform and restyled for the ICE / OUST identity.

## Brand direction

- Deep petrol green: `#063F3F`
- ICE teal: `#08777B`
- OUST gold: `#D7A83E`
- Warm ivory: `#F7F5EE`
- Arabic-first RTL experience with English support.

## Product scope

- Events lifecycle and public event pages
- Dynamic registration forms and submissions
- Invitations, email notifications, QR tickets and check-in
- Reusable venue templates and visual seating maps
- Seat allocation and attendance operations
- Event-specific public-page themes
- Admin dashboard, audit trail and exports

## Architecture

The new repository is intended to be a standalone application with its own database, authentication, permissions, storage configuration and deployment environment. It must not connect to or reuse the ICPC OUST production database or user records.

## Source reference

The original event and venue implementation lives in the private repository `ibrahim-mohamed-ai/ICPC-OUST-Community`. Event-domain code will be adapted into this repository; community-specific student and ICPC dependencies must be replaced with ICE/OUST-neutral equivalents.

## Development

The frontend and backend will be documented here as their standalone setup is established. Never commit real credentials or production environment files.
