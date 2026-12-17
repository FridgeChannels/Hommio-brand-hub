import { OPENROUTER_CHAT_MODEL, OPENROUTER_CHAT_URL } from "./openrouter.js";
import type { QuikrPage } from "./types.js";

/** 一次匹配大约 200 个输入 token、30 个输出 token：页面库说明加一句用户的话。 */
export const QUIRK_CALL_INPUT_TOKENS = 200;
export const QUIRK_CALL_OUTPUT_TOKENS = 30;

export type ModelPrice = { name: string; inputPerMillion: number; outputPerMillion: number; source: string };

/** 价格核对日期 2026-11-24，单位是美元 / 百万 token。 */
export const QUIRK_MODEL_OPTIONS: ModelPrice[] = [
  {
    name: "OpenRouter openai/gpt-oss-20b",
    inputPerMillion: 0.075,
    outputPerMillion: 0.3,
    source: "https://botsdothat.com/ai-pricing/ 核对 Groq 官方价，2026-11-24",
  },
];

export function costPerCall(price: ModelPrice, calls = 1): number {
  const once = (QUIRK_CALL_INPUT_TOKENS / 1_000_000) * price.inputPerMillion
    + (QUIRK_CALL_OUTPUT_TOKENS / 1_000_000) * price.outputPerMillion;
  return once * calls;
}

export type QuikrDocumentEntry = {
  id: string;
  source: "product" | "coupon" | "campaign" | "link";
  title: string;
  url: string;
};

export type QuikrMatchResult = {
  id: string;
  source: QuikrDocumentEntry["source"];
  title: string;
  url: string;
};

export type QuikrDocumentMatch = {
  found: boolean;
  explanation: string;
  result: QuikrMatchResult | null;
  autoNavigate: false;
  cancelApiCalled: false;
};

function presentQuikrMatch(entry: QuikrDocumentEntry | null, disconnected = false): QuikrDocumentMatch {
  if (disconnected) {
    return {
      found: false,
      explanation: "Quikr model is not connected.",
      result: null,
      autoNavigate: false,
      cancelApiCalled: false,
    };
  }
  if (!entry) {
    return {
      found: false,
      explanation: "Nothing in this guide matches that.",
      result: null,
      autoNavigate: false,
      cancelApiCalled: false,
    };
  }
  const explanation = entry.source === "product"
    ? `${entry.title} is a product in this guide.`
    : entry.source === "coupon"
      ? `${entry.title} is a coupon in this guide.`
      : entry.source === "campaign"
        ? `${entry.title} is a published campaign in this guide.`
        : `${entry.title} is a link in this guide.`;
  return {
    found: true,
    explanation,
    result: { id: entry.id, source: entry.source, title: entry.title, url: entry.url },
    autoNavigate: false,
    cancelApiCalled: false,
  };
}

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export function groqQuikrRequest(entries: { id: string; title?: string }[], text: string) {
  const listed = entries.filter((entry) => entry.id && entry.id !== "none");
  const ids = [...new Set(listed.map((entry) => entry.id)), "none"];
  const guide = listed.map((entry) => `${entry.id} = ${entry.title || entry.id}`).join("\n");
  return {
    model: OPENROUTER_CHAT_MODEL,
    temperature: 0 as const,
    messages: [
      {
        role: "system" as const,
        content: `Saved guide entries:\n${guide}\nChoose the id only when the user's words name that entry. A discount, percentage, coupon code, or anything that is not one of these titles must be none. Do not substitute another entry.`,
      },
      { role: "user" as const, content: text },
    ],
    response_format: {
      type: "json_schema" as const,
      json_schema: {
        name: "quikr_choice",
        strict: true,
        schema: {
          type: "object",
          properties: {
            id: { type: "string", enum: ids },
          },
          required: ["id"],
          additionalProperties: false,
        },
      },
    },
  };
}

export function resolveQuikrChoice(entries: QuikrDocumentEntry[], content: string): QuikrDocumentEntry | null {
  const raw = content.trim();
  let id = raw;
  if (raw.startsWith("{")) {
    try {
      const parsed = JSON.parse(raw) as { id?: unknown };
      id = typeof parsed.id === "string" ? parsed.id : "";
    } catch {
      return null;
    }
  }
  if (!id || id === "none" || id !== raw && !raw.startsWith("{")) return null;
  if (!raw.startsWith("{") && raw !== id) return null;
  return entries.find((entry) => entry.id === id) ?? null;
}

export async function matchQuikrDocument(
  entries: QuikrDocumentEntry[],
  text: string,
  apiKey: string,
  fetchImpl: FetchLike = fetch,
): Promise<QuikrDocumentMatch> {
  const normalize = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ");
  const title = normalize(text);
  const exact = entries.filter(entry => title && normalize(entry.title) === title);
  if (exact.length === 1) return presentQuikrMatch(exact[0]!);
  if (exact.length > 1) {
    return { ...presentQuikrMatch(null), explanation: "Several entries share that name. Add a detail to your request." };
  }
  if (!entries.length) return presentQuikrMatch(null);
  if (!apiKey.trim()) return presentQuikrMatch(null, true);
  const request = groqQuikrRequest(entries, text);
  const response = await fetchImpl(OPENROUTER_CHAT_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    signal: AbortSignal.timeout(7_000),
    body: JSON.stringify(request),
  });
  if (!response.ok) throw new Error(`OpenRouter ${response.status}: ${await response.text()}`);
  const body = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
  const chosen = resolveQuikrChoice(entries, body.choices?.[0]?.message?.content ?? "");
  return presentQuikrMatch(chosen);
}

export async function matchQuikrWithGroq(
  pages: QuikrPage[],
  text: string,
  apiKey: string,
  fetchImpl: FetchLike = fetch,
): Promise<{ candidates: QuikrPage[]; autoNavigate: false }> {
  const allowed = pages.map((page) => page.purpose).join("、");
  const response = await fetchImpl(OPENROUTER_CHAT_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: OPENROUTER_CHAT_MODEL,
      temperature: 0,
      messages: [
        {
          role: "system",
          content: `只从这些页面用途里选一个：${allowed}。都不合适就回答 none。只回答用途或 none。`,
        },
        { role: "user", content: text },
      ],
    }),
  });
  if (!response.ok) throw new Error(`OpenRouter ${response.status}: ${await response.text()}`);
  const body = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
  const purpose = (body.choices?.[0]?.message?.content ?? "none").trim();
  const candidates = pages.filter((page) => page.purpose === purpose);
  return { candidates, autoNavigate: false };
}
