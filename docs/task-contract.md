# Project Contract: SG Bus Arrival PWA
- Scope: Only create or modify files inside this `sg_bus/` folder.
- Architecture: Static LTA stops/routes in `static-data/`; live arrivals via `proxy-worker/` (15s cache); mobile-first UI in `web-app/`.
- Security: Never read `.dev.vars` or hardcode `LTA_ACCOUNT_KEY`.
- Compliance: Display LTA DataMall attribution in the app footer.
