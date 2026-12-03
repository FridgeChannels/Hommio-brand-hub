import type { IncomingMessage, ServerResponse } from "node:http";
import { beforeEach, expect, it, vi } from "vitest";
import { handleAdminQuikrApi } from "../../src/api/admin-quikr.js";

const { shortcuts, resolveOutbound } = vi.hoisted(() => ({
  shortcuts: vi.fn(), resolveOutbound: vi.fn(),
}));
vi.mock("../../src/api/tenant-context.js", () => ({
  getRequestCustomerId: async () => 824,
  assertRequestCanWriteConfig: vi.fn(),
}));
vi.mock("../../src/api/card-quikr-shortcuts.js", () => ({
  getCardQuikrShortcuts: shortcuts,
  readQuikrDocumentForSearch: vi.fn(),
  saveQuikrShortcut: vi.fn(),
}));
vi.mock("../../src/api/card-outbound.js", () => ({ cardOutbound: resolveOutbound }));

async function request(query: string) {
  const url = new URL("http://localhost/api/admin/quikr?view=shortcuts&" + query);
  const response = { writeHead: vi.fn(), end: vi.fn() };
  await handleAdminQuikrApi({ method: "GET" } as IncomingMessage,
    response as unknown as ServerResponse, url.pathname, url);
  expect(response.writeHead.mock.calls[0]?.[0]).toBe(200);
  return JSON.parse(response.end.mock.calls[0][0]);
}

const stored = [
  { id: "tracking", label: "Track my order", url: "https://qa.example.com/track" },
  { id: "subscription", label: "Subscription", url: "https://qa.example.com/account" },
];

beforeEach(() => {
  vi.clearAllMocks();
  shortcuts.mockResolvedValue(stored);
  resolveOutbound.mockResolvedValue((url: string) => url.endsWith("/track") ? null : url + "?utm_source=qa");
});

it("compares the saved address to the current brand's formal card resolver", async () => {
  expect(await request("delivery=1&channel=dtc")).toEqual({
    shortcuts: [
      { ...stored[0], cardUrl: null },
      { ...stored[1], cardUrl: "https://qa.example.com/account?utm_source=qa" },
    ],
  });
  expect(shortcuts).toHaveBeenCalledWith(824, "dtc");
  expect(resolveOutbound).toHaveBeenCalledWith({ customer_id: 824 });
});

it("keeps the original channel-specific shortcut response for existing callers", async () => {
  expect(await request("channel=amazon")).toEqual({ shortcuts: stored });
  expect(shortcuts).toHaveBeenCalledWith(824, "amazon");
  expect(resolveOutbound).not.toHaveBeenCalled();
});
