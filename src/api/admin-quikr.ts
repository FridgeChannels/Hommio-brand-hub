import type { IncomingMessage, ServerResponse } from "node:http";
import {
  addBrandLink,
  createAdminQuikr,
  openQuikr,
} from "../brand-console/admin-quikr.js";
import type { Channel } from "../hommio/brand-console.js";
import { matchQuikrGuide as matchQuikrDocument } from "../hommio/quikr-interpret.js";
import { AuthError } from "../lib/auth/errors.js";
import { isUuid } from "../repositories/hommio-brand.repo.js";
import { errorJson, json, readJsonBody, toErrorMessage } from "./http.js";
import { assertRequestCanWriteConfig, getRequestCustomerId } from "./tenant-context.js";
import { getCardQuikrShortcuts, parseQuikrKeywords, readQuikrDocumentForSearch, saveQuikrShortcut } from "./card-quikr-shortcuts.js";
import { cardOutbound, publicUrl } from "./card-outbound.js";
import { invalidateQuikrSnapshot, listQuikrLinks, readQuikrDocument, refreshQuikrSnapshot, saveCustomQuikrLink, saveQuikrDocument } from "../repositories/hommio-quikr.repo.js";
import { loadQuikrLibrary, storeQuikrLink } from "./quikr-library.js";

function channelOf(value: unknown): Channel {
  return value === "amazon" ? "amazon" : "dtc";
}

function quikrModelState() {
  return {
    model: "openai/gpt-oss-20b" as const,
    modelConnected: Boolean(process.env.GROQ_API_KEY?.trim()),
  };
}

export async function handleAdminQuikrApi(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  url: URL,
): Promise<boolean> {
  if (pathname !== "/api/admin/quikr") return false;

  let customerId: number;
  try {
    customerId = await getRequestCustomerId(req, res);
  } catch (error) {
    const status = error instanceof AuthError ? error.statusCode : 401;
    errorJson(res, status, toErrorMessage(error, "Unauthorized"));
    return true;
  }

  async function configuration(channel: Channel, withLinks = url.searchParams.get("links") === "1") {
    const resolveDelivery = withLinks || url.searchParams.get("delivery") === "1";
    const [shortcuts, resolve, links] = await Promise.all([
      getCardQuikrShortcuts(customerId, channel),
      resolveDelivery ? cardOutbound({ customer_id: customerId }) : undefined,
      withLinks ? listQuikrLinks(customerId, channel) : undefined,
    ]);
    return {
      shortcuts: resolve ? shortcuts.map(shortcut => ({ ...shortcut, cardUrl: resolve(shortcut.url) })) : shortcuts,
      ...(links && resolve && { links: links.map(link => ({
        id: link.id, title: link.title, description: link.purpose, url: link.url, cardUrl: resolve(link.url),
        keywords: link.keywords ?? [],
      })) }),
    };
  }

  function refreshAfterResponse(channel: Channel) {
    setImmediate(() => refreshQuikrSnapshot(customerId, channel, () => readQuikrDocumentForSearch(customerId, channel)));
  }

  const session = createAdminQuikr();
  try {
    if (req.method === "GET") {
      const channel = channelOf(url.searchParams.get("channel"));
      if (url.searchParams.get("view") === "shortcuts") {
        json(res, 200, await configuration(channel));
        if (url.searchParams.get("links") === "1") refreshAfterResponse(channel);
        return true;
      }
      const [stored, guide] = await Promise.all([
        readQuikrDocument(customerId, channel),
        readQuikrDocumentForSearch(customerId, channel),
        loadQuikrLibrary(session.workspace, customerId),
      ]);
      const view = openQuikr(session.workspace, channel);
      if (stored.body !== guide.body) await saveQuikrDocument(customerId, channel, guide.body, guide.entries);
      json(res, 200, { ...view, document: guide.body, ...quikrModelState() });
      return true;
    }
    if (req.method === "POST") {
      const body = await readJsonBody<Record<string, unknown>>(req);
      const channel = channelOf(body.channel);
      if (body.action === "save-shortcut") {
        await assertRequestCanWriteConfig(req, res);
        if (body.channel !== "dtc" && body.channel !== "amazon") throw new Error("Choose DTC or Amazon.");
        await saveQuikrShortcut(customerId, channel, body);
        invalidateQuikrSnapshot(customerId, channel);
        json(res, 200, await configuration(channel));
        refreshAfterResponse(channel);
        return true;
      }
      if (body.action === "save-link") {
        await assertRequestCanWriteConfig(req, res);
        if (body.channel !== "dtc" && body.channel !== "amazon") throw new Error("Choose DTC or Amazon.");
        const id = typeof body.id === "string" ? body.id : "";
        const title = typeof body.title === "string" ? body.title.trim() : "";
        const purpose = typeof body.description === "string" ? body.description.trim() : "";
        const raw = typeof body.url === "string" ? body.url.trim() : "";
        const url = raw.length <= 2048 && publicUrl(raw);
        if (!isUuid(id) || typeof body.create !== "boolean" || !title || title.length > 100 ||
          !purpose || purpose.length > 500 || !url) {
          throw new Error("Enter a name, description and public HTTPS address.");
        }
        const destination = new URL(url);
        const recurring = /\/tools\/recurring(?:\/|$)/i.test(destination.pathname);
        const privateLink = [...destination.searchParams.keys()].some(key => /^(?:token|access_token|customer_hash|rc_campaign_token)$/i.test(key) || recurring && /^code$/i.test(key)) ||
          recurring && /\/(?:portal|quick_actions)\/[a-f0-9]{16,}(?:\/|$)/i.test(destination.pathname);
        if (privateLink) throw new Error("Use a public portal sign-in URL. Customer-specific links cannot be published.");
        const keywords = parseQuikrKeywords(body.keywords);
        await saveCustomQuikrLink(customerId, id, { channel, title, purpose, url, keywords }, body.create);
        invalidateQuikrSnapshot(customerId, channel);
        json(res, 200, await configuration(channel, true));
        refreshAfterResponse(channel);
        return true;
      }
      if (body.action === "add-link") {
        await assertRequestCanWriteConfig(req, res);
        await loadQuikrLibrary(session.workspace, customerId);
        const link = {
          channel,
          purpose: String(body.purpose ?? ""),
          title: String(body.title ?? ""),
          url: String(body.url ?? ""),
        };
        const saved = addBrandLink(session.workspace, link);
        const added = saved[saved.length - 1];
        if (added) {
          await storeQuikrLink(customerId, {
            channel,
            purpose: added.purpose,
            title: added.title,
            url: added.url,
          });
        }
        const guide = await readQuikrDocumentForSearch(customerId, channel);
        await saveQuikrDocument(customerId, channel, guide.body, guide.entries);
        json(res, 200, { ...openQuikr(session.workspace, channel), document: guide.body, ...quikrModelState() });
        return true;
      }
      if (body.action === "refresh-products") {
        await loadQuikrLibrary(session.workspace, customerId);
        await assertRequestCanWriteConfig(req, res);
        const guide = await readQuikrDocumentForSearch(customerId, channel);
        await saveQuikrDocument(customerId, channel, guide.body, guide.entries);
        json(res, 200, { ...openQuikr(session.workspace, channel), document: guide.body, ...quikrModelState() });
        return true;
      }
      if (body.action === "match") {
        const stored = await readQuikrDocumentForSearch(customerId, channel);
        const matched = await matchQuikrDocument(
          stored.body, stored.entries,
          String(body.text ?? ""),
          process.env.GROQ_API_KEY ?? "",
        );
        json(res, 200, {
          channel,
          document: stored.body,
          found: matched.found,
          explanation: matched.explanation,
          result: matched.result,
          results: matched.results,
          autoNavigate: matched.autoNavigate,
          cancelApiCalled: matched.cancelApiCalled,
          ...quikrModelState(),
        });
        return true;
      }
      errorJson(res, 400, "Unknown action");
      return true;
    }
    errorJson(res, 405, "Method not allowed");
    return true;
  } catch (error) {
    errorJson(res, error instanceof AuthError ? error.statusCode : 400, toErrorMessage(error, "Request failed"));
    return true;
  }
}
