import type { IncomingMessage, ServerResponse } from "node:http";
import {
  addBrandLink,
  createAdminQuikr,
  openQuikr,
} from "../brand-console/admin-quikr.js";
import type { Channel } from "../hommio/brand-console.js";
import { OPENROUTER_CHAT_MODEL, openRouterApiKey } from "../hommio/openrouter.js";
import { matchQuikrGuide as matchQuikrDocument } from "../hommio/quikr-interpret.js";
import { AuthError } from "../lib/auth/errors.js";
import { isReadonlyWorkspaceRequest } from "../lib/auth/getCurrentCustomer.js";
import { isUuid } from "../repositories/hommio-brand.repo.js";
import { errorJson, json, readJsonBody, toErrorMessage } from "./http.js";
import { assertRequestCanWriteConfig, getRequestCustomerId } from "./tenant-context.js";
import { getCardQuikrShortcuts, parseQuikrKeywords, quikrDeliveryUrl, readQuikrDocumentForSearch, saveQuikrShortcut } from "./card-quikr-shortcuts.js";
import { cardOutboundPolicy, publicUrl } from "./card-outbound.js";
import { invalidateQuikrSnapshot, listQuikrLinks, readQuikrDocument, refreshQuikrSnapshot, saveCustomQuikrLink, saveQuikrDocument } from "../repositories/hommio-quikr.repo.js";
import { loadQuikrLibrary, storeQuikrLink } from "./quikr-library.js";

function channelOf(value: unknown): Channel {
  return value === "amazon" ? "amazon" : "dtc";
}

const issueMessages = {
  invalid_url: "Enter a public HTTPS URL.",
  private_url: "Use a public portal sign-in URL. Customer-specific links cannot be published.",
  redirect_not_allowed: "Enter the direct destination URL.",
  domain_not_verified: "This domain isn’t verified for your store.",
  tracking_not_configured: "DTC tracking isn’t configured. Contact Hommio to set it up.",
  destination_not_supported: "Use a supported card destination.",
  verification_unavailable: "Could not verify this link. Try again.",
};

function inspectDelivery(policy: Awaited<ReturnType<typeof cardOutboundPolicy>>, address: unknown) {
  if (typeof address !== "string" || address.length > 2048 ||
    !/^https:\/\/[^/?#]/i.test(address) || /[\s\\\u0000-\u001f\u007f]/u.test(address) || !publicUrl(address)) {
    return { cardUrl: null, linkIssue: "invalid_url" } as const;
  }
  const url = quikrDeliveryUrl(address);
  return url ? policy.inspect(url) : { cardUrl: null, linkIssue: "private_url" } as const;
}

function quikrModelState() {
  return {
    model: OPENROUTER_CHAT_MODEL,
    modelConnected: Boolean(openRouterApiKey()),
  };
}

export async function handleAdminQuikrApi(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  url: URL,
): Promise<boolean> {
  if (pathname !== "/api/admin/quikr") return false;
  res.setHeader("Cache-Control", "private, no-store");

  let customerId: number;
  try {
    customerId = await getRequestCustomerId(req, res);
  } catch (error) {
    const status = error instanceof AuthError ? error.statusCode : 401;
    errorJson(res, status, toErrorMessage(error, "Unauthorized"));
    return true;
  }

  let policy: ReturnType<typeof cardOutboundPolicy> | undefined;
  const loadPolicy = (channel: Channel = "dtc") => policy ??= cardOutboundPolicy(channel === "amazon" ? { customer_id: customerId, channel } : { customer_id: customerId });

  async function assessLink(address: unknown) {
    try {
      return inspectDelivery(await loadPolicy(), typeof address === "string" ? address.trim() : address);
    } catch {
      return { cardUrl: null, linkIssue: "verification_unavailable" } as const;
    }
  }

  async function allowsWrite(address: unknown) {
    const { linkIssue } = await assessLink(address);
    if (!linkIssue) return true;
    json(res, linkIssue === "verification_unavailable" ? 503 : 400, {
      field: "url", linkIssue, error: issueMessages[linkIssue],
    });
    return false;
  }

  async function configuration(channel: Channel, withLinks = url.searchParams.get("links") === "1") {
    const resolveDelivery = withLinks || url.searchParams.get("delivery") === "1";
    const [shortcuts, storePolicy, links] = await Promise.all([
      getCardQuikrShortcuts(customerId, channel),
      resolveDelivery && channel === "dtc" ? loadPolicy() : undefined,
      withLinks ? listQuikrLinks(customerId, channel) : undefined,
    ]);
    const hasLinks = shortcuts.some(item => item.url) || links?.some(item => item.url);
    const deliveryPolicy = storePolicy ?? (resolveDelivery && hasLinks ? await loadPolicy(channel) : undefined);
    const delivery = (address: string | null) => {
      if (!address || !deliveryPolicy) return { cardUrl: null };
      if (channel !== "dtc") return { cardUrl: deliveryPolicy.resolve(quikrDeliveryUrl(address), "amazon_quikr") };
      const { cardUrl, linkIssue } = inspectDelivery(deliveryPolicy, address);
      return { cardUrl, ...(linkIssue && { linkIssue }) };
    };
    return {
      shortcuts: resolveDelivery ? shortcuts.map(shortcut => ({ ...shortcut, ...delivery(shortcut.url) })) : shortcuts,
      ...(links && resolveDelivery && { links: links.map(link => ({
        id: link.id, title: link.title, description: link.purpose, url: link.url, ...delivery(link.url),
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
      const readonly = isReadonlyWorkspaceRequest(req);
      if (url.searchParams.get("view") === "shortcuts") {
        json(res, 200, await configuration(channel));
        if (!readonly && url.searchParams.get("links") === "1") refreshAfterResponse(channel);
        return true;
      }
      const [stored, guide] = await Promise.all([
        readQuikrDocument(customerId, channel),
        readQuikrDocumentForSearch(customerId, channel),
        loadQuikrLibrary(session.workspace, customerId),
      ]);
      const view = openQuikr(session.workspace, channel);
      if (!readonly && stored.body !== guide.body) await saveQuikrDocument(customerId, channel, guide.body, guide.entries);
      json(res, 200, { ...view, document: guide.body, ...quikrModelState() });
      return true;
    }
    if (req.method === "POST") {
      const body = await readJsonBody<Record<string, unknown>>(req);
      const channel = channelOf(body.channel);
      if (body.action === "validate-link") {
        if (body.channel !== "dtc") throw new Error("Choose DTC.");
        const result = await assessLink(body.url);
        json(res, result.linkIssue === "verification_unavailable" ? 503 : 200, result);
        return true;
      }
      if (body.action === "save-shortcut") {
        await assertRequestCanWriteConfig(req, res);
        if (body.channel !== "dtc" && body.channel !== "amazon") throw new Error("Choose DTC or Amazon.");
        if (channel === "amazon" && body.id === "coupons") throw new Error("Choose an Amazon service.");
        const address = typeof body.url === "string" ? body.url.trim() : body.url;
        if (channel === "dtc" && address && !await allowsWrite(address)) return true;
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
        if (channel === "dtc" && !await allowsWrite(raw)) return true;
        const url = raw.length <= 2048 && publicUrl(raw);
        if (!isUuid(id) || typeof body.create !== "boolean" || !title || title.length > 100 ||
          !purpose || purpose.length > 500 || !url) {
          throw new Error("Enter a name, description and public HTTPS address.");
        }
        if (!quikrDeliveryUrl(url)) throw new Error("Use a public portal sign-in URL. Customer-specific links cannot be published.");
        const keywords = parseQuikrKeywords(body.keywords);
        await saveCustomQuikrLink(customerId, id, { channel, title, purpose, url, keywords }, body.create);
        invalidateQuikrSnapshot(customerId, channel);
        json(res, 200, await configuration(channel, true));
        refreshAfterResponse(channel);
        return true;
      }
      if (body.action === "add-link") {
        await assertRequestCanWriteConfig(req, res);
        const link = {
          channel,
          purpose: String(body.purpose ?? ""),
          title: String(body.title ?? ""),
          url: String(body.url ?? ""),
        };
        if (channel === "dtc" && !await allowsWrite(link.url)) return true;
        await loadQuikrLibrary(session.workspace, customerId);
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
          openRouterApiKey(),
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
