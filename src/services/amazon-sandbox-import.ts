import type { DatabaseSync } from "node:sqlite";
import { readAmazonSandbox } from "./amazon-catalog.service.js";

type Credentials = Parameters<typeof readAmazonSandbox>[0];
type Product = Awaited<ReturnType<typeof readAmazonSandbox>>;

// One US fixture per workspace and operator. No live product or campaign IDs.
export function sandboxCatalog(db: DatabaseSync, read = readAmazonSandbox) {
  db.exec(`CREATE TABLE IF NOT EXISTS sandbox_catalog (
    scope TEXT PRIMARY KEY, product TEXT NOT NULL, synced_at TEXT NOT NULL,
    banner INTEGER NOT NULL DEFAULT 0, quikr INTEGER NOT NULL DEFAULT 0
  )`);
  const lookup = db.prepare("SELECT * FROM sandbox_catalog WHERE scope = ?");
  const save = db.prepare(`INSERT INTO sandbox_catalog(scope, product, synced_at) VALUES (?, ?, ?)
    ON CONFLICT(scope) DO UPDATE SET product=excluded.product, synced_at=excluded.synced_at`);
  const sessions = new Map<string, { credentials: Credentials; timer: NodeJS.Timeout }>();
  const pending = new Set<string>();
  function disconnect(scope: string) {
    clearTimeout(sessions.get(scope)?.timer);
    sessions.delete(scope);
  }
  async function exclusive<T>(scope: string, run: () => Promise<T>) {
    if (pending.has(scope)) throw Error("Request in progress");
    pending.add(scope);
    try { return await run(); } finally { pending.delete(scope); }
  }
  return {
    disconnect,
    status(scope: string) {
      const row = lookup.get(scope);
      return {
        connected: sessions.has(scope),
        product: row ? JSON.parse(String(row.product)) as Product : null,
        syncedAt: row?.synced_at ?? null, banner: !!row?.banner, quikr: !!row?.quikr,
      };
    },
    connect(scope: string, credentials: Credentials) {
      return exclusive(scope, async () => {
        await read(credentials);
        disconnect(scope);
        const timer = setTimeout(() => disconnect(scope), 3600000);
        timer.unref();
        sessions.set(scope, { credentials, timer });
      });
    },
    sync(scope: string) {
      return exclusive(scope, async () => {
        const session = sessions.get(scope);
        if (!session) throw Error("Connect the sandbox first.");
        const product = await read(session.credentials);
        if (sessions.get(scope) !== session) throw Error("Sandbox disconnected.");
        const previous = lookup.get(scope);
        save.run(scope, JSON.stringify(product), new Date().toISOString());
        return previous ? "updated" : "added";
      });
    },
    select(scope: string, target: "banner" | "quikr", selected: boolean) {
      const sql = target === "banner" ? "UPDATE sandbox_catalog SET banner=? WHERE scope=?"
        : "UPDATE sandbox_catalog SET quikr=? WHERE scope=?";
      if (!db.prepare(sql).run(Number(selected), scope).changes) throw Error("Import a sample first.");
    },
  };
}
