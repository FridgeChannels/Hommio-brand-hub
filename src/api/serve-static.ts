import { brandWorkspaceDestination } from "./brand-workspace-routes.js";
import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { join, extname, resolve } from "node:path";
import type { ServerResponse } from "node:http";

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
  query = new URLSearchParams(),
): Promise<boolean> {
  const destination = brandWorkspaceDestination(pathname, query);
  if (destination) {
    res.writeHead(302, { Location: destination, "Cache-Control": "no-store" });
    res.end();
    return true;
  }
  if (/^\/brand(?:\/[a-z0-9_-]+)*\/?$/i.test(pathname)) {
    const html = await readFile(join(BRAND_UI_ROOT, "index.html"), "utf8");
    res.writeHead(200, { "Content-Type": MIME_TYPES[".html"], "Cache-Control": "no-store" });
    const route = pathname.replace(/\/$/, "");
    const firstRead = (["/brand/resources/products", "/brand/resources/quikr", "/brand/resources/community", "/brand/resources/surveys", "/brand/resources/points", "/brand/resources/segments", "/brand/resources/membership", "/brand/analytics"].includes(route)
      || route === "/brand/magnets/publications" || route === "/brand/resources/recipes" || /^\/brand\/resources\/recipes\/[^/]+\/edit$/.test(route) || route === "/brand/resources/rewards"
      || /^\/brand\/magnets\/campaigns(?:\/|$)/.test(route)
      || /^\/brand\/settings\/(?:integrations(?:\/(?:shopify|klaviyo|toki|amazon))?|tracking)$/.test(route)
      || route.startsWith("/brand/analytics/") || route.startsWith("/brand/resources/surveys/")
      || /^\/brand\/resources\/community\/(?:discovery|library|preview)$/.test(route))
      ? `<script src="${BRAND_UI_ASSETS}first-resource-read.js"></script>` : "";
    res.end(html.replace("<head>", `<head><base href="${BRAND_UI_ASSETS}">${firstRead}`)
      .replace('href="#content"', `href="${pathname}#content"`));
    return true;
  }
  const brandAsset = pathname.startsWith(BRAND_UI_ASSETS)
    ? /^(?:(?:palette\/)?[a-z0-9_-]+\.(?:js|css|webp|png)|platform-icons\/[a-z0-9_-]+\.svg|(?:community-samples|recipe-ingredients)\/[a-z0-9_-]+\.webp)$/i.exec(pathname.slice(BRAND_UI_ASSETS.length))
    : null;
  const bundle = /^\/dashboard-assets\/(login-[A-Z0-9]+\.js)$/.exec(pathname);
  const loginPage = pathname === "/login" || pathname === "/login.html";
  if (!loginPage && !bundle && !brandAsset) return false;
  const recipePresentation = pathname === BRAND_UI_ASSETS + "recipe-presentation.js";
  const filePath = recipePresentation ? resolve(process.cwd(), process.env.NODE_ENV === "production" ? "dist" : "src", "hommio/recipe-presentation.js") : brandAsset
    ? join(BRAND_UI_ROOT, brandAsset[0])
    : join(BUILT_DASHBOARD, bundle?.[1] ?? "login.html");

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
