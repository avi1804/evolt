# Development roadmap

1. **Website foundation.** Finish PostgreSQL/PostGIS runtime verification and integrate React Leaflet when dependencies are available. Expand browser verification to physical phones and Safari.
2. **Simulation.** Introduce SimPy, seed the vehicle and driver populations, and model arrivals, queued drivers, shared electricity, session lifecycles, faults and recoveries. Add playback controls and separate heartbeat and status-event times.
3. **Decision support.** Add vehicle compatibility, battery input, range reserves, expected wait at arrival, pricing estimates, route time, transparent ranking and a reachable backup.
4. **Operations.** Expand the role-based dashboards with user and station management, analytics, issue reporting and audit views.
5. **Commerce.** Add transactional reservations, Razorpay Test Mode, idempotent payment and refund handling, commissions and settlement. Keep all charges simulated during the academic project.
6. **Evaluation and release.** Benchmark prediction against rules and held-out simulation runs. Harden the application, add accessibility and performance checks and validate PWA behavior. The future Flutter app can consume the versioned APIs.
