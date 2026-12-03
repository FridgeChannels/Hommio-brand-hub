import { buildDashboard } from "./build-dashboard.mjs";

await buildDashboard();
await import("../docs/design/brand-hub-v1.1/serve.mjs");
