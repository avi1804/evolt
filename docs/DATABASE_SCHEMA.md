# Database schema

| Table | Role and constraints |
| --- | --- |
| `stations` | Stable station ID, operator, location, example tariff and site power cap. Operator index and PostgreSQL geography index |
| `charging_points` | Parent station reference, connector, rated kW, current status and status-change time. Indexed station ID and checks for state and power |
| `status_events` | Ordered status history containing point reference, source and UTC time. Created with the corresponding point update |
| `accounts` | Unique normalized email, Argon2id password hash, role, network scope, verification time, terms acceptance and optional EV details |
| `auth_sessions` | Hash of the opaque token, associated account or bootstrap operator, and indexed expiry |
| `auth_email_tokens` | Hash of the verification or recovery token, purpose, account, issuance time and indexed expiry |
| `auth_rate_windows` | Per-action counters with hashed scope keys and indexed window expiry |
| `auth_events` | Authentication and email audit events with optional account or network reference and indexed UTC time |
| `operator_sessions` | Compatibility storage for operator sessions issued before the account upgrade |

The migration enables PostGIS on PostgreSQL and uses a geography expression index for future distance queries. The initial explorer downloads the compact demo dataset and filters locally. A charging point contains one connector in this milestone. The next schema change should model hardware, points, multiple plug options, separate ownership entities and active sessions.

Revision `002_auth_accounts` adds the authentication tables to the existing station schema. Existing station data and legacy operator credentials remain usable. Reset and verification consume links while holding an account lock. SQLite uses an immediate write transaction for the same ordering during local development.
