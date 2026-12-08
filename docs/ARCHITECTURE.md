# Architecture

The React and TypeScript app uses Vite, React Router, TanStack Query, Tailwind CSS, Vaul and Radix, and Motion. The same-origin development proxy forwards `/api` HTTP and WebSocket requests to FastAPI. Station and point data come from the SQLAlchemy models. The website never seeds a duplicate copy of the charger dataset.

The backend is a modular service with SQLAlchemy, Alembic and a versioned API. A deterministic seed initializes the fictional stations. One process advances charging point status and records each accepted operator or simulation transition in the same database transaction as the state change.

Authentication lives in `backend/app/auth`. FastAPI endpoints call the shared session and account service for browser cookies, future native bearer clients, and the existing operator flow. Argon2id hashes the stored passwords. SMTP delivers account links, and Mailpit captures development messages. The React authentication forms use React Hook Form, Zod, TanStack Query, Motion, and a shadcn-style Button built with Radix Slot and CVA.

The public feed sends complete snapshots every three seconds. Each payload includes a server time and the latest event sequence. The client retries with backoff and replaces stale availability labels when the feed is disconnected. One backend worker owns writes and snapshot ordering. Multiple workers require a shared clock and feed publisher.

PostgreSQL/PostGIS is configured for Docker Compose. SQLite allows local development when the database service is unavailable. React Leaflet is absent from the local package cache and package registry access is restricted. The explorer currently renders configurable map tiles, accessible markers and clusters, and a labelled fallback schematic. The browser uses location only for distance sorting and marker placement.
