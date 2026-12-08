# Progress

## First website milestone

- Reviewed the project brief, the Ahmedabad simulation plan, the local design resources and `SORRY-STEVE-apple-design-skill.pdf`.
- Built the EVOLT landing page, responsive discovery UI, map, status sheet and operator console. Existing reference folders were kept in place.
- Added an authoritative database-backed simulation with 20 stations, 80 charging points, seeded status changes, a WebSocket feed and protected operator updates.
- Added PostgreSQL/PostGIS configuration and Alembic migration, together with a local SQLite mode. See the [setup instructions](../README.md).

## Validation status

- Frontend TypeScript, Vite build and ESLint passed. Three Chromium tests passed, covering seven widths from 320px through 1440px, driver discovery, operator-to-driver live updates, and disconnected feed labels.
- Two backend tests passed, covering the initial dataset, the WebSocket feed, persisted state changes and operator authorization. The SQLite migration applied successfully and Alembic generated the PostgreSQL/PostGIS migration SQL.
- PostgreSQL/PostGIS service and real-device Safari checks are pending. Map tiles depend on provider connectivity. The local preview uses the schematic fallback.

## Next milestone

Verify PostgreSQL/PostGIS with Docker and extend the current status simulation into queued charging sessions with the SimPy engine. See the [roadmap](DEVELOPMENT_ROADMAP.md) for remaining application phases.

## Authentication milestone

- Added sign in, sign up, email verification and resend, forgot password, and reset password. The responsive forms use the existing EVOLT assets.
- Added driver, network-scoped operator, and administrator access. Public sign-up creates a driver account. The optional EV profile is available after authentication.
- The backend added Argon2id hashes, opaque sessions, expiring single-use email links, database rate limits, branded SMTP messages, and authentication audit events. The previous operator login and public explorer remain available.
- Six backend tests and five Chromium tests passed. They cover local SMTP delivery, signup and recovery in the browser, session revocation, role isolation, and mobile and desktop layouts. ESLint, TypeScript, and the Vite production build passed.
- Applied the auth schema and exercised its rate-limit SQL in embedded PostgreSQL 17. The full local application test used SQLite. Docker/PostGIS service verification and a network-enabled dependency audit are pending because this environment lacks Docker and cannot reach the npm advisory endpoint.
- See the [setup instructions](../README.md) for the PostgreSQL and Mailpit configuration, staff provisioning, and optional PostgreSQL integration tests.
