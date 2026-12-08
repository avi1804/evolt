# EVOLT requirements

The project brief and Ahmedabad simulation plan define the functionality. EVOLT is the current product name. Earlier ChargeSense references describe the same project. The first website milestone centers on confirming charger availability and discovering a station before departure.

| Requirement | Status |
| --- | --- |
| Public landing page with direct entry to charger discovery | Implemented |
| Mobile bottom navigation, map/list switch, desktop split view, and station detail sheet | Implemented |
| Search by station, operator, or area and filter by availability, CCS2 fast charge, or Type 2 | Implemented |
| Optional browser location and straight-line distance sorting | Implemented |
| Synthetic Ahmedabad data with 20 stations, four operators and 80 charging points | Implemented |
| Dated charger states, simulation events, WebSocket snapshots, and reconnection | Implemented |
| Operator sign-in and updates scoped to the assigned charging network | Implemented |
| PostgreSQL/PostGIS and Docker Compose setup | Implemented configuration. Runtime verification pending |
| React Leaflet, routing, power and tariff ranges, and distance radius | Pending. Interactive tile map and schematic fallback are available |
| Separate operators, equipment and property owners, and multiple connector options per charging point | Planned |
| Vehicle profiles, virtual drivers, queues, reservations, sessions, shared load, and outage scenarios | Planned |
| Compatible and reachable station ranking, estimated cost and ETA, and alternatives | Planned |
| Driver authentication, account recovery, account verification, optional EV profile and role-based dashboards | Implemented for email and password accounts |
| Favourites, reports, notifications and extended operator and admin dashboards | Planned |
| Test payments, commissions, subscriptions, settlement and refunds | Planned |
| Evaluated prediction models, installable PWA, deployment and Flutter client | Planned |

The first implementation uses seeded transitions in Python. SimPy scenarios and the fuller charger state machine follow when driver arrivals, sessions and queues enter the model. Public discovery is anonymous and every location and tariff is presented as simulated.
