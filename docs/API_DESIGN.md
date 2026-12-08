# API design

All application routes are under `/api/v1`. The OpenAPI document is available from `/api/openapi.json`.

| Method | Path | Result |
| --- | --- | --- |
| GET | `/health` | Database check and simulation flag |
| GET | `/stations` | Snapshot with stations, points, server time and latest event sequence |
| GET | `/stations/{station_id}` | Station with charging points |
| WS | `/stream` | Immediate snapshot and another every three seconds, including after reconnect |
| POST | `/auth/signup` | Accept driver registration and request a verification message |
| POST | `/auth/signin` | Authenticate a verified account and start a session |
| GET | `/auth/me` | Return the account, role, network and optional vehicle profile |
| POST | `/auth/logout` | Revoke the current session |
| POST | `/auth/verification/resend` | Accept a verification resend request |
| POST | `/auth/verification/confirm` | Consume a verification link |
| POST | `/auth/password/forgot` | Accept a password recovery request |
| POST | `/auth/password/reset/check` | Check if a reset token can still be used |
| POST | `/auth/password/reset` | Consume a reset token and revoke all account sessions |
| PUT | `/auth/vehicle` | Save the signed-in driver's optional EV profile |
| GET | `/auth/admin/summary` | Return aggregate account counts to an administrator |
| POST | `/auth/operator` | Sign in with the configured legacy operator password |
| DELETE | `/auth/operator` | Sign out of the operator console |
| GET | `/operator/stations` | Assigned stations and valid point transitions |
| PATCH | `/operator/points/{point_id}` | Set point status for an assigned station and record the event |

An unauthenticated operator request receives 401. An invalid origin receives 403. A point outside the operator scope receives 404. Illegal state transitions return 409 and malformed payloads return 422. Timestamps use UTC in the API.

Browser sign-in uses an HTTP-only cookie. Native clients can request `transport: "bearer"` in the JSON sign-in body from outside a browser and then send `Authorization: Bearer <access_token>`. The response includes the session lifetime. Normal sessions expire after four hours and remembered sessions expire after 30 days. Sign in again when a session expires.

Registration, recovery and resend return a generic 202 for eligible requests. Verification and reset links are sent by email with tokens in URL fragments. The website submits them in JSON request bodies. Invalid, expired and previously used links return 400. Rate-limited requests return 429 with `Retry-After`.
