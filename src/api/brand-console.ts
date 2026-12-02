import type { IncomingMessage, ServerResponse } from "node:http";
import { addBrandRecipe, addListItem, brandView, createWorkspace, importKlaviyoEvent, membership, quikrMatch, setMembershipMount } from "../brand-console/workflows.js";
import type { Channel } from "../hommio/brand-console.js";
import { getRequestCustomerId } from "./tenant-context.js";
import { loadTokiStatus } from "./membership-premises.js";
import { AuthError } from "../lib/auth/errors.js";
import { adminConnectionsWorkspace } from "./admin-connections.js";

export const brandConsoleWorkspace = createWorkspace();
const workspace = brandConsoleWorkspace;
const walletMounts = new Map<number, { shopDomain: string | null; membershipDesignId: string | null }>();

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}

function channelOf(value: unknown): Channel {
  return value === "amazon" ? "amazon" : "dtc";
}

function linkedMembership(channel: Channel) {
  const previous = workspace.console.tokiConnected;
  workspace.console.tokiConnected = adminConnectionsWorkspace.console.tokiConnected;
  try {
    return membership(workspace, channel);
  } finally {
    workspace.console.tokiConnected = previous;
  }
}

function withLinkedToki(channel: Channel, run: () => void) {
  const previous = workspace.console.tokiConnected;
  workspace.console.tokiConnected = adminConnectionsWorkspace.console.tokiConnected;
  try {
    run();
  } finally {
    workspace.console.tokiConnected = previous;
  }
  const view = brandView(workspace, channel);
  view.membership = linkedMembership(channel);
  return view;
}

export async function handleBrandConsoleApi(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean> {
  if (pathname !== "/api/brand-console") return false;
  const url = new URL(req.url ?? "/", "http://localhost");
  if (url.searchParams.get("view") === "membership") {
    try {
      const id = await getRequestCustomerId(req, res);
      const current = createWorkspace();
      Object.assign(current, walletMounts.get(id));
      await loadTokiStatus(current, id);
      let channel = channelOf(url.searchParams.get("channel"));
      if (req.method === "POST") {
        const body = JSON.parse(await readBody(req));
        if (body.action !== "set-membership-mount") throw new Error("Unknown membership action");
        channel = channelOf(body.channel);
        setMembershipMount(current, { shopDomain: String(body.shopDomain ?? ""), designId: body.designId ?? null });
        walletMounts.set(id, { shopDomain: current.shopDomain, membershipDesignId: current.membershipDesignId });
      } else if (req.method !== "GET") {
        json(res, 405, { error: "Method not allowed" });
        return true;
      }
      json(res, 200, { membership: membership(current, channel) });
    } catch (error) {
      json(res, error instanceof AuthError ? error.statusCode : 400, { error: error instanceof Error ? error.message : "Could not load membership" });
    }
    return true;
  }
  if (req.method === "GET") {
    const channel = channelOf(url.searchParams.get("channel"));
    const view = brandView(workspace, channel);
    view.membership = linkedMembership(channel);
    json(res, 200, view);
    return true;
  }
  if (req.method === "POST") {
    const body = JSON.parse((await readBody(req)) || "{}") as {
      action?: string;
      channel?: Channel;
      title?: string;
      text?: string;
      eventName?: string;
      sn?: string;
      label?: string;
      shopDomain?: string;
      designId?: string | null;
    };
    const channel = channelOf(body.channel);
    if (body.action === "add-recipe" && body.title) addBrandRecipe(workspace, body.title);
    if (body.action === "add-list-item" && body.sn && body.label) addListItem(workspace, body.sn, body.label);
    if (body.action === "import-klaviyo-event" && body.eventName) importKlaviyoEvent(workspace, body.eventName);
    if (body.action === "set-membership-mount") {
      try {
        json(res, 200, withLinkedToki(channel, () => {
          setMembershipMount(workspace, { shopDomain: body.shopDomain ?? "", designId: body.designId ?? null });
        }));
      } catch (error) {
        json(res, 400, { error: error instanceof Error ? error.message : "Could not save the wallet" });
      }
      return true;
    }
    if (body.action === "quikr") {
      json(res, 200, { candidates: quikrMatch(workspace, channel, body.text ?? ""), autoNavigate: false });
      return true;
    }
    json(res, 200, brandView(workspace, channel));
    return true;
  }
  json(res, 405, { error: "Method not allowed" });
  return true;
}
