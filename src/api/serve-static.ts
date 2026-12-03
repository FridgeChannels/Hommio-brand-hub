import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { join, normalize, extname, resolve } from "node:path";
import type { ServerResponse } from "node:http";

const DASHBOARD_ROOT = resolve(process.cwd(), "src/dashboard");

const BRAND_UI_ROOT = resolve(process.cwd(), "docs/design/brand-hub-v1.1");
const BRAND_UI_ASSETS = "/brand-ui-assets/";

const BUILT_DASHBOARD = resolve(process.cwd(), "dist/dashboard");

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".jsx": "text/babel; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

/**
 * 托管 dashboard 静态前端，使 API 与前端共用同一个服务/端口。
 * 返回 true 表示已处理该请求。
 */
export async function serveStatic(
  pathname: string,
  res: ServerResponse,
): Promise<boolean> {
  if (/^\/brand(?:\/[a-z0-9_-]+)*\/?$/i.test(pathname)) {
    const html = await readFile(join(BRAND_UI_ROOT, "index.html"), "utf8");
    res.writeHead(200, { "Content-Type": MIME_TYPES[".html"], "Cache-Control": "no-store" });
    const route = pathname.replace(/\/$/, "");
    const firstRead = (["/brand/resources/products", "/brand/resources/quikr", "/brand/resources/community", "/brand/analytics"].includes(route)
      || /^\/brand\/magnets\/campaigns(?:\/|$)/.test(route)
      || route.startsWith("/brand/analytics/"))
      ? `<script src="${BRAND_UI_ASSETS}first-resource-read.js"></script>` : "";
    res.end(html.replace("<head>", `<head><base href="${BRAND_UI_ASSETS}">${firstRead}`)
      .replace('href="#content"', `href="${pathname}#content"`));
    return true;
  }
  const brandAsset = pathname.startsWith(BRAND_UI_ASSETS)
    ? /^(?:palette\/)?[a-z0-9_-]+\.(?:js|css|webp|png)$/i.exec(pathname.slice(BRAND_UI_ASSETS.length))
    : null;
  let relativePath = pathname;
  if (pathname === "/login") relativePath = "/login.html";
  else if (
    pathname === "/" ||
    pathname === "/onboarding" ||
    pathname === "/dashboard" ||
    pathname === "/campaigns" ||
    pathname === "/analytics" ||
    pathname === "/setup-status" ||
    pathname === "/preview-publish" ||
    pathname === "/magnets" ||
    pathname === "/customers" ||
    pathname === "/customer-intelligence" ||
    pathname === "/customer-insights" ||
    pathname === "/orders-delivery" ||
    pathname === "/brand-config" ||
    pathname === "/segment-config" ||
    pathname === "/survey-campaigns" ||
    pathname === "/brand-collect" ||
    pathname === "/product-add" ||
    pathname === "/hommio-intelligence" ||
    pathname === "/batches" ||
    pathname === "/campaign-editor" ||
    pathname === "/recipes" ||
    pathname === "/community" ||
    pathname === "/points" ||
    pathname === "/membership" ||
    pathname === "/quikr" ||
    pathname === "/tracking" ||
    pathname === "/discounts"
  ) relativePath = "/admin.html";
  const safePath = normalize(relativePath).replace(/^(\.\.[/\\])+/, "");
  const bundle = /^\/dashboard-assets\/((?:admin|login)-[A-Z0-9]+\.js)$/.exec(pathname);
  const compiled = bundle || safePath === "/admin.html" || safePath === "/login.html";
  const root = brandAsset ? BRAND_UI_ROOT : compiled ? BUILT_DASHBOARD : DASHBOARD_ROOT;
  const filePath = join(root, brandAsset?.[0] ?? (bundle ? bundle[1] : safePath));

  if (!filePath.startsWith(root + "/")) {
    res.writeHead(403);
    res.end("Forbidden");
    return true;
  }

  try {
    const fileStat = await stat(filePath);
    if (!fileStat.isFile()) return false;
  } catch {
    return false;
  }

  const ext = extname(filePath);
  const contentType = MIME_TYPES[ext] ?? "application/octet-stream";
  const headers: Record<string, string> = { "Content-Type": contentType };
  if (bundle) {
    headers["Cache-Control"] = "public, max-age=31536000, immutable";
  } else if (ext === ".html" || ext === ".jsx" || ext === ".js") {
    headers["Cache-Control"] = "no-store";
  }
  res.writeHead(200, headers);
  createReadStream(filePath).pipe(res);
  return true;
}
