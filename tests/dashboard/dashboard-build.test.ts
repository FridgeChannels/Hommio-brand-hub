import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

it("ships only the precompiled sign-in entry alongside the native Brand Hub menu", () => {
  const out = mkdtempSync(join(tmpdir(), "dashboard-build-"));
  try {
    execFileSync(process.execPath, ["scripts/build-dashboard.mjs", out]);
    expect(() => readFileSync(join(out, "admin.html"))).toThrow();
    const html = readFileSync(join(out, "login.html"), "utf8");
    expect(html).not.toMatch(/text\/babel|@babel\/standalone|unpkg\.com|src="[^"]*\.jsx/);
    const asset = html.match(/src="\/dashboard-assets\/([^"]+\.js)"/)?.[1];
    expect(asset).toBeTruthy();
    expect(readFileSync(join(out, asset!), "utf8").length).toBeGreaterThan(1000);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

it("includes the only Brand Hub menu shell and its assets in the release image", () => {
  const docker = readFileSync("Dockerfile", "utf8");
  const ignore = readFileSync(".dockerignore", "utf8");
  expect(docker).toContain("COPY docs/design/brand-hub-v1.1 ./docs/design/brand-hub-v1.1");
  expect(ignore).toContain("!docs/design/brand-hub-v1.1/index.html");
});
