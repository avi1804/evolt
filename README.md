# EVOLT

EVOLT is a mobile-first website for an Ahmedabad EV charging simulation. It includes a public station explorer, a live status feed, driver accounts and EV profiles, and an operator console scoped to one of the simulated charging networks.

## Run locally

Use Python 3.12, Node.js 24 and npm. From the project root, start the API terminal:

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --ws-max-size 4096
```

In another terminal, from the project root:

```powershell
cd frontend
npm.cmd install
npm.cmd run dev -- --host 127.0.0.1
```

Open [EVOLT](http://127.0.0.1:5173/) or the [API reference](http://127.0.0.1:8000/api/docs). Vite proxies API and WebSocket requests to the backend. The API seeds 20 fictional stations and 80 charging points in the configured database (MySQL when configured in `.env`, or local SQLite). It advances the simulation every 24 seconds by default. Set `EVOLT_TICK_SECONDS=0` for a manual run. Use `VITE_TILE_URL` and `VITE_TILE_ATTRIBUTION` to configure map tiles and credit. The explorer shows a labelled schematic when tiles are unavailable.

### Enable operator sign-in

Run `python -m app.operator_password` from `backend`. It prompts for a local password and prints its hash. Set `EVOLT_OPERATOR_PASSWORD_HASH` to that value in the API terminal, then start the API. The default operator is `VoltGrid`. Set `EVOLT_OPERATOR` to `LoopCharge`, `Kinetic EV`, or `PulsePoint` to assign the demo login to another seeded network. Public browsing works without an operator login.

If you add the generated hash to the Docker `.env` file, use single quotes around the value so Compose keeps the dollar signs intact.

### Run with MySQL

Copy `.env.example` to `.env` and set `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_DATABASE`, `MYSQL_USER`, and `MYSQL_PASSWORD` (or set `DATABASE_URL=mysql+pymysql://user:password@127.0.0.1:3306/evolt?charset=utf8mb4`). Create the target database in MySQL, then start the API (`uvicorn app.main:app --host 127.0.0.1 --port 8000 --ws-max-size 4096`). The API applies the Alembic migrations if needed and seeds the station data automatically.

### Run with PostgreSQL and PostGIS

From the project root, copy `.env.example` to `.env` and set `POSTGRES_PASSWORD`. Start PostgreSQL, the API, and the local email inbox.

```powershell
docker compose up -d --build
```

Run the frontend separately with the Vite command above. The API applies the Alembic migrations and seeds the station data. Open [Sign Up](http://127.0.0.1:5173/signup), then open [Mailpit](http://127.0.0.1:8025/) for the verification message. Password reset messages appear in the same inbox. With the standalone SQLite API, start Mailpit using `docker run --rm -p 127.0.0.1:1025:1025 -p 127.0.0.1:8025:8025 axllent/mailpit:v1.27.4`.

### Accounts and email

Public registrations create driver accounts. Drivers can save EV details after verification or start browsing immediately. Provision a verified staff account from the project root when the Docker API is running.

```powershell
docker compose exec api python -m app.manage_account --role operator --operator VoltGrid --email operator@example.com --full-name "EVOLT Operator"
```

Use `--role admin` without `--operator` to create an administrator. The command prompts for the password. Sign in with the provisioned email at [Sign In](http://127.0.0.1:5173/signin). The existing local operator password still works through the operator console.

For real email delivery, use the SMTP settings in `.env.example`. Set `EVOLT_SMTP_MODE` to `starttls` or `tls`, choose the provider's host and port, and set the sender address and SMTP credentials. Set `EVOLT_PUBLIC_URL` and `EVOLT_ORIGINS` to the site's HTTPS origin and enable `EVOLT_SECURE_COOKIES=1`. Serve the frontend and API on the same browser origin. This deployment uses email and password sign-in. Google sign-in requires a separate OAuth configuration and integration.

### Verify the build

- Run `python -m pytest -q` and `python -m ruff check app migrations tests` from `backend` with the backend environment active.
- Run `npm.cmd run lint` and `npm.cmd run build` from `frontend`.
- Run `npx.cmd playwright install chromium` and `npm.cmd test` from `frontend`. Browser tests start independent API, SMTP and Vite processes and use a temporary database.

To repeat the authentication API tests against PostgreSQL or MySQL, set `EVOLT_AUTH_TEST_DATABASE_URL` to a disposable database URL and run `python -m pytest -q tests/test_auth.py` from `backend`. The test connection must be able to create schemas/databases and apply the migrations. Each test uses a separate temporary schema or database.

See [project requirements](docs/PROJECT_REQUIREMENTS.md), [architecture](docs/ARCHITECTURE.md), [security](docs/SECURITY.md), and [progress](docs/PROGRESS.md) for the current scope and validation.
