import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

it("ships local precompiled scripts for admin deep links and sign-in", () => {
  const out = mkdtempSync(join(tmpdir(), "dashboard-build-"));
  try {
    execFileSync(process.execPath, ["scripts/build-dashboard.mjs", out]);
    for (const page of ["admin", "login"]) {
      const html = readFileSync(join(out, page + ".html"), "utf8");
      expect(html).not.toMatch(/text\/babel|@babel\/standalone|unpkg\.com|src="[^"]*\.jsx/);
      const asset = html.match(/src="\/dashboard-assets\/([^"]+\.js)"/)?.[1];
      expect(asset).toBeTruthy();
      expect(readFileSync(join(out, asset!), "utf8").length).toBeGreaterThan(1000);
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
