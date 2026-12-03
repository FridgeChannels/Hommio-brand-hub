import type { IncomingMessage, ServerResponse } from "node:http";
import {
  addBrandLink,
  createAdminQuikr,
  openQuikr,
  quikrEntries,
  refreshProducts,
  type CatalogProduct,
} from "../brand-console/admin-quikr.js";
import type { Channel } from "../hommio/brand-console.js";
import { matchQuikrDocument } from "../hommio/quikr-model.js";
import { AuthError } from "../lib/auth/errors.js";
import { errorJson, json, readJsonBody, toErrorMessage } from "./http.js";
import { assertRequestCanWriteConfig, getRequestCustomerId } from "./tenant-context.js";
import { getCardQuikrShortcuts, readQuikrDocumentForSearch, saveQuikrShortcut } from "./card-quikr-shortcuts.js";
import { cardOutbound } from "./card-outbound.js";
import { readQuikrDocument } from "../repositories/hommio-quikr.repo.js";
import { loadQuikrLibrary, storeQuikrDocument, storeQuikrLink } from "./quikr-library.js";

function channelOf(value: unknown): Channel {
  return value === "amazon" ? "amazon" : "dtc";
}

function catalogFrom(value: unknown): CatalogProduct[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => {
    const row = item && typeof item === "object" ? item as Record<string, unknown> : {};
    return {
      id: String(row.id ?? ""),
      title: String(row.title ?? ""),
      tags: Array.isArray(row.tags) ? row.tags.map((tag) => String(tag)) : [],
      url: row.url == null ? undefined : String(row.url),
    };
  });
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

  async function shortcutsFor(channel: Channel) {
    if (url.searchParams.get("delivery") !== "1") return getCardQuikrShortcuts(customerId, channel);
    const [shortcuts, resolve] = await Promise.all([
      getCardQuikrShortcuts(customerId, channel), cardOutbound({ customer_id: customerId }),
    ]);
    return shortcuts.map(shortcut => ({ ...shortcut, cardUrl: resolve(shortcut.url) }));
  }

  const session = createAdminQuikr();
  try {
    if (req.method === "GET") {
      const channel = channelOf(url.searchParams.get("channel"));
      if (url.searchParams.get("view") === "shortcuts") {
        json(res, 200, { shortcuts: await shortcutsFor(channel) });
        return true;
      }
      const [stored] = await Promise.all([
        readQuikrDocument(customerId, channel),
        loadQuikrLibrary(session.workspace, customerId),
      ]);
      const view = openQuikr(session.workspace, channel);
      const entries = quikrEntries(session.workspace, channel);
      if (stored.body !== view.document || JSON.stringify(stored.entries) !== JSON.stringify(entries)) {
        await storeQuikrDocument(session.workspace, customerId, channel);
      }
      json(res, 200, { ...view, ...quikrModelState() });
      return true;
    }
    if (req.method === "POST") {
      const body = await readJsonBody<Record<string, unknown>>(req);
      const channel = channelOf(body.channel);
      if (body.action === "save-shortcut") {
        await assertRequestCanWriteConfig(req, res);
        if (body.channel !== "dtc" && body.channel !== "amazon") throw new Error("Choose DTC or Amazon.");
        await saveQuikrShortcut(customerId, channel, body);
        json(res, 200, { shortcuts: await shortcutsFor(channel) });
        return true;
      }
      if (body.action === "add-link") {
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
        await storeQuikrDocument(session.workspace, customerId, channel);
        json(res, 200, { ...openQuikr(session.workspace, channel), ...quikrModelState() });
        return true;
      }
      if (body.action === "refresh-products") {
        await loadQuikrLibrary(session.workspace, customerId);
        refreshProducts(session.workspace, channel, catalogFrom(body.products));
        await storeQuikrDocument(session.workspace, customerId, channel);
        json(res, 200, { ...openQuikr(session.workspace, channel), ...quikrModelState() });
        return true;
      }
      if (body.action === "match") {
        const stored = await readQuikrDocumentForSearch(customerId, channel);
        const matched = await matchQuikrDocument(
          stored.entries,
          String(body.text ?? ""),
          process.env.GROQ_API_KEY ?? "",
        );
        json(res, 200, {
          channel,
          document: stored.body,
          found: matched.found,
          explanation: matched.explanation,
          result: matched.result,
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
