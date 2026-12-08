# Security review

The public API serves fictional station and charger data only. Exact browser location stays in component state. The tile provider receives normal map tile requests. An operator can modify only points whose station belongs to the verified operator in the server-side session.

| Reviewed boundary | Control |
| --- | --- |
| Password handling | Argon2id PHC hashes, 15-character minimum for accounts, comparable verification work for unknown sign-ins, bounded concurrent hashing, and validation errors that omit submitted values |
| Session handling | Hashed opaque tokens, backend expiry, `HttpOnly` and `SameSite=Strict` browser cookies, rotation on login, revocation on logout and password reset, and `Secure` cookies for HTTPS |
| Recovery and verification | Purpose-specific, hashed single-use links, 30-minute reset expiry and 24-hour verification expiry, account locking, resend cooldown, and generic public request confirmations |
| Brute-force and spam limits | Atomic database-backed request counters per account and source address, with a separate limit for token checks and legacy operator sign-in |
| State changes | Exact allowed browser origin for cookie-authenticated changes, backend role checks, validated inputs, network scoping and transactional writes |
| Public stream | Read-only simulated data, browser origin checks, connection limit and bounded receive size in the documented launch command |
| Database and presentation | ORM parameters, React text escaping, fixed email origin, fragment links, no secrets in frontend configuration, and authentication API no-store, no-referrer and CSP headers |

The API suite checks role escalation rejection, expired and reused links, concurrent reset attempts, session revocation and expiry, rate limits, generic recovery responses, cross-origin changes and existing operator isolation. Audit rows record event and account identifiers without credentials or raw tokens. Legacy scrypt credentials are accepted only by the local operator login.

Before public deployment, use a dedicated database account with limited privileges, configure HTTPS and secure cookies, and have the reverse proxy validate its forwarded client address and apply a site-wide Content Security Policy. Configure encrypted SMTP, an audit retention period and network-enabled dependency scanning. The local SMTP capture exercises delivery without a production provider.
