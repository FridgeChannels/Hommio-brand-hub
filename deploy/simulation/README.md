# Shared simulation entry

The active endpoint is `https://tapnext.hommio.ai/sim/p/{SN}`. Use the existing Supabase project's `sim_access.control.enabled` switch (one row). Only the simulation gateway can dispatch the private RPC using its dedicated credential. Apply the shared access, gateway scope, parity and Quikr origin migrations in timestamp order. For operator queries use sim_access.consumer_event for counts and sim_access.timeline for original receipts. Both contain sensitive metadata. The archived reports at the former host are separate.

1. In the existing consumer repository build with `VITE_HOMMIO_SIMULATION=1 VITE_HOMMIO_P0A_ENABLED=1 ./node_modules/.bin/vite build --base=/sim/ --outDir=<release>/web`. Use an empty output directory.
2. In Brand Hub run `python3 deploy/simulation/package-shared.py <release>`. This bundles the gateway and the ordinary validators, initializes the transport before the consumer app, and preloads static assets on the form without reading a household.
3. Install web, gateway and start-shared.py under a new release name. Check that the configured loopback port is unused and that publish-shared.py expects the current upstream. Reuse the existing dedicated gateway credential. Only its verification digest goes into sim_access.gateway_access at first provisioning. Start the new service and check the registered card and disabled/invalid entry responses before switching /sim/*. The publish script compares the live configuration and makes a rollback copy. Keep the previous service until acceptance. To roll back, restore only the previous /sim/* upstream in the current configuration and validate before reload. Retain historical rows.
4. Run shared-simulation.sql and simulation-parity.sql in a rollback transaction on a test fixture. Run `node --test tests/intelligence/simulation-entry.check.cjs` and the simulation-parity Vitest suite. For a registered QA card with the documented B03 catalog use `SIM_QA_SN=<SN> SIM_ADD_INGREDIENTS=1 node tests/intelligence/simulation-journey.cjs`. This toggles a simulation bookmark and can add ingredients to the simulated household. The normal comparison tab blocks writes. See docs/intelligence/household-year-simulation.md for evidence and limits.

## Archived dedicated-host release (historical)

Deploy the gateway only alongside a separate registered-card API, a fresh PostgreSQL database named `hommio_simulation`, and a private REST endpoint. The deployed consumer bundle is the normal consumer app with the visit clock loaded before its first request. Production card sites do not load the clock. The gateway stores action metadata and links actual business rows; it does not generate orders or synthesize successful events.

1. Export **schema only** (public and hi, no ownership or ACL) from the local fixture database. Build the consumer with `VITE_HOMMIO_P0A_ENABLED=1`. Run `prepare-release.py SCHEMA_FILE CONSUMER_DIST NEW_RELEASE_DIRECTORY`. The output includes only schema, synthetic seed SQL, and runtime files.
2. Use a new deployment directory with private random `SIM_PG_PASSWORD`, `SIM_REST_PASSWORD`, and `SIM_REPORT_KEY` in a mode-600 environment file. Start the database. In the empty database run `setup-db.sql` with psql variable `rest_password`, followed by `install.sql` with error-stop. The base Brand Hub and consumer runtime images are listed in `compose.yaml`. Keep gateway, database, REST, and business API on the internal network. Only the static front end joins the ingress network. Expose its port on loopback to the HTTPS proxy; never expose its internal REST adapter on port 8081.
3. Validate the two registered SNs, the real card API, and a 401 at the report before routing a dedicated TLS hostname. Roll back by removing just that hostname's route and reloading the validated proxy configuration. Preserve the dedicated data volume for audit.
4. Open `/sim/p/SIM-HOME-0001` or `/sim/p/SIM-HOME-0002`. Each form submission opens a visit in the current tab. Consumer activities retain normal server timestamps. The separate simulation timeline applies each action’s original elapsed time to the visit’s New York time anchor. Legacy and Intelligence events may describe one click; use their individual source and ID instead of summing both channels.
5. Brand operators read `/sim/report?date=2026-03-16` over HTTPS with Basic username `brand` and the simulation-only report password. Date is optional and interpreted in America/New_York. Results have UTC timestamps and a next offset for the next 200 rows. `client_executed_at` is the browser-reported actual instant, `received_at` the gateway's first receipt, and `processed_at` the latest recorded response. A null verified_source is not evidence of a completed business action. Delayed external operations without a verified simulated source time are not reported as purchases.
6. Run `node --test tests/intelligence/simulation-entry.check.cjs` and, against the isolated database only, `tests/intelligence/simulation-store.sql` (rolled back). Run `SIM_TEST_ORIGIN=https://sim.hommio.ai node tests/intelligence/simulation-browser.cjs` for a real pair of mobile browser sessions on card 0002. This last check adds synthetic shopping items and leaves QA events identified by their device prefix.

### Product and checkout QA (2026-12-21)

Run `SIM_QA_SN=<registered QA SN> SIM_QA_BANNER=<published product banner key> node tests/intelligence/simulation-product.cjs` with Chrome. The ordinary card is read-only. This creates a qa-store- simulation visit, exercises a published, available product and intercepts both Shopify cart navigations before the network. For the component error branch add `SIM_FAIL_COMPONENT=1`. An intercepted URL proves the selected destination only. Separately verify the Shopify summary in a test browser. The shared product document must work without dynamic JavaScript evaluation. Check the displayed SKU, amount, photos and add action along with the product title.

Only the approved Hommio test-store cart and published product fallback may leave the simulation. The checkout destination rule does not monitor the Shopify Payments mode. Verify test mode before each payment run, use test cards only and disable simulation before changing to live payments. Do not treat checkout clicks as orders. Retain both the entry form and app shell versions when rolling back an asset change.

### B02 feature parity check (local only)

The shared candidate needs migration 20261221082000, the matching Brand Hub account controller, the Quikr service with visit verification, and the packaged simulation browser. Keep the ordinary customer cookie out of the simulation transport. The additional external navigation is the verified Shopify account authorization URL. Never substitute a normal card session if a visit fails. The browser test uses a local PostgreSQL transaction and local provider responses. See [local B02 checks](../../docs/intelligence/2026-12-21/simulation-time-device-review.md) for build and rollback instructions.

### Shared deployment with separate Shopify callbacks

In the ordered TapNext route put the simulation callback before the ordinary Shopify callback. The simulation and ordinary services must still validate state, browser proof and expiry. Caddy 2.6.2 routed the query matcher `state=sim_*` to the ordinary service during B02 verification. The deployed matcher is below. Use the upstream of the matching account API for the current release.

```caddy
@hommioSimCallback {
    path /api/consumer/shopify/callback
    expression `{http.request.uri.query}.matches("(^|&)state=sim_[A-Za-z0-9_-]+(&|$)")`
}
reverse_proxy @hommioSimCallback 127.0.0.1:18508
```

Verify a cancellation through the initiating browser, then verify sign-in and disconnection on that same simulated visit. Do not log authorization query parameters, session cookies or verification codes. See [B02 release evidence](../../docs/intelligence/2026-12-21/journey-live.md).
