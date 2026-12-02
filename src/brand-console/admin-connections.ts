import { connectToki, type Actor } from "../hommio/brand-console.js";
import { probeToki, TOKI_API_ORIGIN } from "../integrations/toki-client.js";
import type { Workspace } from "./workflows.js";

/**
 * Brand Connections for Shopify, Klaviyo, and Toki.
 * Toki becomes connected only after its probe accepts the pasted API key.
 */

export type ProbeOutcome = { ok: true } | { ok: false; error: string };

export type ConnectionProbes = {
  toki: (apiKey: string) => Promise<ProbeOutcome>;
};

export interface ConnectionsView {
  shopify: { manageHref: string };
  klaviyo: { manageHref: string };
  toki: { connected: boolean; error: string | null };
}

const SHOPIFY_HREF = "/brand-config?section=shopify";
const KLAVIYO_HREF = "/brand-config?section=klaviyo";

const defaultProbes: ConnectionProbes = {
  async toki(apiKey) {
    const result = await probeToki({
      apiKey,
      apiUrl: (process.env.TOKI_API_URL?.trim() || TOKI_API_ORIGIN).replace(/\/$/, ""),
    });
    if (result.ok) return { ok: true };
    const detail = result.body.trim().slice(0, 180);
    return { ok: false, error: detail ? `Toki ${result.status}: ${detail}` : `Toki ${result.status}` };
  },
};

let probes: ConnectionProbes = defaultProbes;

interface ConnectionNotes {
  tokiAccepted: boolean;
  tokiError: string | null;
}

const notes = new WeakMap<Workspace, ConnectionNotes>();

export function setConnectionProbes(next: ConnectionProbes): void {
  probes = next;
}

export function resetConnectionProbes(): void {
  probes = defaultProbes;
}

export function rememberTokiReady(workspace: Workspace): void {
  const note = notesFor(workspace);
  note.tokiAccepted = workspace.console.tokiConnected;
  note.tokiError = null;
}

export function openConnections(workspace: Workspace): ConnectionsView {
  const note = notesFor(workspace);
  return {
    shopify: { manageHref: SHOPIFY_HREF },
    klaviyo: { manageHref: KLAVIYO_HREF },
    toki: {
      connected: workspace.console.tokiConnected && note.tokiAccepted,
      error: note.tokiError,
    },
  };
}

export async function connectTokiKey(
  workspace: Workspace,
  apiKey: string,
  actor: Actor = "brand",
): Promise<ConnectionsView> {
  assertActor(actor);
  const note = notesFor(workspace);
  const key = apiKey.trim();
  if (!key) {
    note.tokiError = "Enter a Toki API key.";
    return openConnections(workspace);
  }
  const probe = await probes.toki(key);
  if (!probe.ok) {
    note.tokiError = probe.error || "Toki did not accept this API key.";
    return openConnections(workspace);
  }
  connectToki(workspace.console);
  note.tokiAccepted = true;
  note.tokiError = null;
  return openConnections(workspace);
}

export function disconnectTokiConnection(workspace: Workspace): ConnectionsView {
  const note = notesFor(workspace);
  workspace.console.tokiConnected = false;
  note.tokiAccepted = false;
  note.tokiError = null;
  return openConnections(workspace);
}

function notesFor(workspace: Workspace): ConnectionNotes {
  let note = notes.get(workspace);
  if (!note) {
    note = {
      tokiAccepted: false,
      tokiError: null,
    };
    notes.set(workspace, note);
  }
  return note;
}

function assertActor(actor: Actor): void {
  if (actor !== "hommio" && actor !== "brand") {
    throw new Error("Unknown actor");
  }
}
