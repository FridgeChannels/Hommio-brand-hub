import { pilotWorkspaceEnabled } from "./intelligence-pilot.js";
import { localQuikrTraceEnabled } from "./local-quikr-trace.js";
import { consumerOrigin } from "./registered-card.js";
import { brandWorkspaceDestination } from "./brand-workspace-routes.js";
import { groupWorkspaceAssets } from "./workspace-assets.js";
import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { join, extname, resolve } from "node:path";
import { workspaceAccount } from "./tenant-context.js";
import { getSupabase } from "../clients/supabase.client.js";
import { getCurrentCustomer, loadCustomer } from "../lib/auth/getCurrentCustomer.js";
import { appendSetCookies } from "../lib/supabase/cookies.js";
import { brandChannelCookie, brandChannels, isBrandChannel } from "./brand-channel.js";
import type { IncomingMessage, ServerResponse } from "node:http";

const BRAND_UI_ROOT = resolve(process.cwd(), "docs/design/brand-hub-v1.1");
const BRAND_UI_ASSETS = "/brand-ui-assets/";

let productionGroups: ReturnType<typeof groupWorkspaceAssets> | undefined;
function groupedWorkspace() {
  return productionGroups ??= readFile(join(BRAND_UI_ROOT, "index.html"), "utf8")
    .then(template => groupWorkspaceAssets(BRAND_UI_ROOT, template))
    .catch(error => { productionGroups = undefined; throw error; });
}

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
  req?: IncomingMessage,
): Promise<boolean> {
  // The merchant handbook is loaded on demand, outside the public workspace bundle.
  if (pathname.toLowerCase() === BRAND_UI_ASSETS + "help-guide.js") {
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Vary", "Cookie");
    try {
      const current = req && await getCurrentCustomer(req, res);
      if (!current) {
        res.writeHead(401).end();
        return true;
      }
      const channels = brandChannels(current.customer.product_line);
      const saved = /(?:^|;\s*)hommio_channel=([^;]*)/.exec(req.headers.cookie ?? "")?.[1];
      const active = isBrandChannel(saved) && channels.includes(saved) ? saved : channels[0];
      if (active !== "dtc") {
        res.writeHead(403).end();
        return true;
      }
      const guide = await readFile(join(BRAND_UI_ROOT, "help-guide.js"), "utf8");
      res.setHeader("Content-Type", MIME_TYPES[".js"]);
      res.end(guide);
    } catch {
      res.writeHead(503).end();
    }
    return true;
  }
  const destination = brandWorkspaceDestination(pathname, query);
  if (destination || /^\/brand(?:\/[a-z0-9_-]+)*\/?$/i.test(pathname)) {
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Vary", "Cookie");
    const cleanQuery = new URLSearchParams(query);
    cleanQuery.delete("channel");
    const path = destination?.path ?? pathname + (cleanQuery.size ? "?" + cleanQuery : "");
    const requestedChannel = destination?.channel ?? query.get("channel");
    const route = pathname.replace(/\/$/, "");
    const savedChannel = /(?:^|;\s*)hommio_channel=([^;]*)/.exec(req?.headers.cookie ?? "")?.[1];
    const editorChannel = savedChannel === "amazon" ? "amazon" : "dtc";
    const editorId = !destination && !query.has("channel") && query.get("preview") !== "local" &&
      ["audience","creative","experience","review"].includes(query.get("step") || "") &&
      /^\/brand\/magnets\/campaigns\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.exec(route)?.[1];
    let initialCampaign: {detailId:string; channel:string; campaigns:unknown[]} | undefined;
    const lookupEditorCustomer = async (authUserId: string) => {
      const {data,error} = await getSupabase().rpc("hommio_banner_editor_first_read", {
        p_auth_user:authUserId, p_channel:editorChannel, p_id:editorId,
      });
      if(error)return loadCustomer(authUserId);
      if(data?.customer?.auth_user_id === authUserId && editorId) {
        initialCampaign = {detailId:editorId, channel:editorChannel, campaigns:data.campaigns};
      }
      return data?.customer || null;
    };
    let current;
    try {
      current = req && await getCurrentCustomer(req, res, editorId ? lookupEditorCustomer : undefined);
      if (!current) {
        if (isBrandChannel(requestedChannel)) appendSetCookies(res, [brandChannelCookie(requestedChannel)]);
        res.writeHead(302, { Location: "/login?" + new URLSearchParams({ next: path }) });
        res.end();
        return true;
      }
    } catch {
      res.writeHead(503, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Brand Hub could not verify your session. Please try again.");
      return true;
    }
    const channels = brandChannels(current.customer.product_line);
    const bookmarkChannel = isBrandChannel(requestedChannel) && channels.includes(requestedChannel) ? requestedChannel : undefined;
    const cookieChannel = isBrandChannel(savedChannel) && channels.includes(savedChannel) ? savedChannel : undefined;
    const activeChannel = bookmarkChannel ?? cookieChannel ?? channels[0];
    if (activeChannel !== savedChannel && (bookmarkChannel || savedChannel !== undefined || channels.length === 1)) {
      appendSetCookies(res, [brandChannelCookie(activeChannel)]);
    }
    if (destination || query.has("channel")) {
      res.writeHead(302, { Location: path });
      res.end();
      return true;
    }
    if (activeChannel === "amazon" && route === "/brand/settings/preview" && query.get("mode") === "recipe") {
      res.writeHead(302, { Location: route }).end();
      return true;
    }
    const recipePreview = route === "/brand/settings/preview" && query.get("mode") === "recipe";
    const profilePreview = route === "/brand/settings/preview" && !recipePreview;
    const prefetch = (route === "/brand/settings/preview" || ["/brand/settings/for-you", "/brand/settings/amazon-for-you", "/brand/magnets/context-preview", "/brand/resources/products", "/brand/resources/quikr", "/brand/resources/community", "/brand/resources/surveys", "/brand/resources/points", "/brand/resources/segments", "/brand/resources/membership", "/brand/analytics"].includes(route)
      || route === "/brand/setup-status" || route === "/brand/magnets/publications" || route === "/brand/resources/recipes" || /^\/brand\/resources\/recipes\/[^/]+\/edit$/.test(route) || route === "/brand/resources/rewards"
      || route === "/brand/resources/rewards/import/shopify"
      || /^\/brand\/magnets\/campaigns(?:\/|$)/.test(route)
      || /^\/brand\/(?:orders|magnets\/batches)(?:\/|$)/.test(route)
      || /^\/brand\/settings\/(?:integrations(?:\/(?:shopify|klaviyo|toki|amazon))?|tracking)$/.test(route)
      || route.startsWith("/brand/analytics/") || route.startsWith("/brand/resources/surveys/")
      || /^\/brand\/resources\/community\/(?:discovery|library|preview)$/.test(route));
    const [html, context, firstRead] = await Promise.all([
      readFile(join(BRAND_UI_ROOT, "index.html"), "utf8"),
      readFile(join(BRAND_UI_ROOT, "workspace-context.js"), "utf8"),
      prefetch ? readFile(join(BRAND_UI_ROOT, "first-resource-read.js"), "utf8") : "",
    ]);
    const account = JSON.stringify({ ...workspaceAccount(current), channels }).replace(/</g, "\\u003c");
    res.writeHead(200, { "Content-Type": MIME_TYPES[".html"] });
    let previewOrigin = "";
    try { previewOrigin = consumerOrigin(); } catch { /* Preview reports missing deployment configuration. */ }
    // The default For You preview uses a lightweight shell. Recipe previews use
    // the shared contextual preview renderer from the complete workspace.
    const pageHtml = profilePreview ? html
      .replace(/<script (?:defer|type="module") src="\.\/(?!hub\.js"|profile-preview\.js")[^"]+"><\/script>/g, "")
      .replace(/<link rel="stylesheet" href="\.\/(?!tokens\.css"|hub\.css"|profile-preview\.css")[^"]+">/g, "")
      .replace(/<script defer src="\.\/(?:hub|profile-preview)\.js"><\/script>/g,"")
      .replace("<body>", '<body data-preview-document>')
      .replace("</body>", '<script src="./hub.js"></script><script src="./profile-preview.js"></script><script>window.Hub.startPreviewDocument()</script></body>') : html;
    const initialCampaignScript = initialCampaign?.channel === activeChannel
      ? `<script id="initial-banner-detail" type="application/json">${JSON.stringify(initialCampaign).replace(/</g,"\\u003c")}</script>` : "";
    const bannerMockEntry = process.env.NODE_ENV !== "production" && process.env.HOMMIO_BANNER_MOCK === "1";
    const cardEvidence = localQuikrTraceEnabled() && Number(current.customer.status) === 1 &&
      current.customer.auth_user_id === current.authUser.id && channels.includes("dtc");
    const workspaceHtml = cardEvidence ? pageHtml.replace('<script defer src="./insights.js"></script>',
      '<script defer src="./insights.js"></script><script defer src="./card-groups.js"></script><script defer src="./card-evidence.js"></script><script defer src="./shop-order-evidence.js"></script><script defer src="./list-product-demand.js"></script>') : pageHtml;
    const profileHtml = pilotWorkspaceEnabled(current.customer.id) && Number(current.customer.status) === 1 && current.customer.auth_user_id === current.authUser.id && channels.includes("dtc")
      ? workspaceHtml.replace('<script defer src="./insights.js"></script>', '<script defer src="./insights.js"></script><script defer src="./intelligence-profile.js"></script>' +
        (!cardEvidence ? '<script defer src="./card-groups.js"></script>' : '')) : workspaceHtml;
    const publicShell = process.env.NODE_ENV === "production" && !profilePreview && profileHtml === html
      ? await groupedWorkspace().then(group => group.html, () => html) : profileHtml;
    const localSandbox = process.env.NODE_ENV !== "production" && req?.socket?.remoteAddress === "127.0.0.1" &&
      ["127.0.0.1:4180", "localhost:4180"].includes(req.headers.host ?? "") &&
      channels.includes("amazon") && Number(current.customer.status) === 1;
    const shell = publicShell.replace('<script defer src="./amazon-resources.js"></script>', match =>
      localSandbox ? match + '<link rel="stylesheet" href="./sandbox-catalog.css"><script defer src="./sandbox-catalog.js"></script>' : match)
      .replace("<head>", `<head><base href="${BRAND_UI_ASSETS}"><meta name="hommio-consumer-origin" content="${previewOrigin}">${cardEvidence && route === "/brand/analytics/card-evidence" ? '<meta name="hommio-card-evidence" content="local">' : ''}${bannerMockEntry ? '<meta name="hommio-banner-mock" content="entry">' : ''}`)
      .replace('<script src="./workspace-context.js"></script>', () =>
        `<script id="brand-account" type="application/json">${account}</script><script>${context}</script>`)
      .replace("<!-- first business read -->", () => firstRead && `${initialCampaignScript}<script>${firstRead}</script>`)
      .replace('href="#content"', `href="${pathname}#content"`);
    res.end(shell);
    return true;
  }
  if (process.env.NODE_ENV === "production" && pathname.startsWith(BRAND_UI_ASSETS + "workspace-")) {
    const name = pathname.slice(BRAND_UI_ASSETS.length);
    if (/^workspace-[0-9a-f]{16,64}\.(?:js|css)$/.test(name)) {
      const content = (await groupedWorkspace()).assets.get(name);
      if (!content) return false;
      res.writeHead(200, {"Content-Type": MIME_TYPES[extname(name)], "Cache-Control": "public, max-age=31536000, immutable"});
      res.end(content);
      return true;
    }
  }
  const brandAsset = pathname.startsWith(BRAND_UI_ASSETS)
    ? /^(?:(?:palette\/)?[a-z0-9_-]+\.(?:js|css|webp|png)|shopify-inter\.woff2|platform-icons\/[a-z0-9_-]+\.(?:svg|png|webp)|(?:community-samples|recipe-ingredients)\/[a-z0-9_-]+\.webp)$/i.exec(pathname.slice(BRAND_UI_ASSETS.length))
    : null;
  const bundle = /^\/dashboard-assets\/(login-[A-Z0-9]+\.js)$/.exec(pathname);
  const loginPage = pathname === "/login" || pathname === "/login.html";
  if (!loginPage && !bundle && !brandAsset) return false;
  const recipePresentation = pathname === BRAND_UI_ASSETS + "recipe-presentation.js";
  const workspaceTime = pathname === BRAND_UI_ASSETS + "workspace-time.js";
  const sourceRoot = process.env.NODE_ENV === "production" ? "dist" : "src";
  const filePath = workspaceTime ? resolve(process.cwd(), sourceRoot, "lib/workspace-time.cjs")
    : recipePresentation ? resolve(process.cwd(), sourceRoot, "hommio/recipe-presentation.js") : brandAsset
    ? join(BRAND_UI_ROOT, brandAsset[0])
    : join(BUILT_DASHBOARD, bundle?.[1] ?? "login.html");

  try {
    const fileStat = await stat(filePath);
    if (!fileStat.isFile()) return false;
  } catch {
    return false;
  }

  const ext = workspaceTime ? ".js" : extname(filePath);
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
