import type { IncomingMessage, ServerResponse } from "node:http";
import { createClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { handleAdminTrackingApi } from "../../src/api/admin-tracking.js";

const { authorize, database } = vi.hoisted(() => ({
  authorize: vi.fn(),
  database: vi.fn(),
}));
vi.mock("../../src/api/tenant-context.js", () => ({ getRequestCustomerId: authorize }));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: database }));

const path = "/api/admin/tracking";
let rows: { tag: string; channel: string; customer_id: number }[];
let requests: URL[];

beforeEach(() => {
  rows = [];
  requests = [];
  authorize.mockReset().mockResolvedValue(42);
  database.mockReturnValue(createClient("https://testing.supabase.co", "test", {
    global: {
      fetch: async (input) => {
        const url = new URL(String(input));
        requests.push(url);
        return Response.json(rows.filter(row =>
          url.searchParams.get("customer_id") === "eq." + row.customer_id &&
          (!url.searchParams.has("channel") || url.searchParams.get("channel") === "eq." + row.channel)
        ));
      },
    },
    auth: { persistSession: false },
  }));
});

function read(channel = "dtc", method = "GET") {
  let result = { status: 0, body: null as unknown };
  const setHeader = vi.fn();
  const res = {
    setHeader,
    writeHead(status: number) { result.status = status; },
    end(data: string) { result.body = JSON.parse(data); },
  } as unknown as ServerResponse;
  const url = new URL("http://localhost" + path + "?view=configuration&channel=" + channel + "&customer_id=99");
  return handleAdminTrackingApi({ method } as IncomingMessage, res, path, url)
    .then(() => ({ ...result, setHeader }));
}

describe("V1.1 live tracking", () => {
  it("reads only the signed-in brand and requested channel, and returns the attribution parameters that cards use", async () => {
    rows = [
      { customer_id: 42, channel: "dtc", tag: "?utm_source=brand&utm_medium=card&unrelated=field" },
      { customer_id: 42, channel: "amazon", tag: "https://www.amazon.com/dp/B0AAAA0001?maas=maas_live&tag=maas" },
      { customer_id: 99, channel: "dtc", tag: "utm_source=other" },
    ];
    const dtc = await read();
    expect(dtc.body).toEqual({ channel: "dtc", label: "UTM", value: "utm_source=brand&utm_medium=card", editable: false });
    expect(dtc.setHeader).toHaveBeenCalledWith("Cache-Control", "private, no-store");
    expect(requests[0].searchParams.get("customer_id")).toBe("eq.42");
    expect(requests[0].searchParams.get("channel")).toBe("eq.dtc");
    expect(requests[0].searchParams.get("select")).toBe("tag");
    expect((await read("amazon")).body).toEqual({
      channel: "amazon", label: "Attribution tag", value: rows[1].tag, editable: false,
    });
  });

  it("reports missing and historical sample tags as unconfigured", async () => {
    expect((await read()).body).toMatchObject({ value: "" });
    rows = [
      { customer_id: 42, channel: "dtc", tag: "utm_source=hommio" },
      { customer_id: 42, channel: "amazon", tag: "tag=hommio-20" },
    ];
    expect((await read()).body).toMatchObject({ value: "" });
    expect((await read("amazon")).body).toMatchObject({ value: "" });
  });

  it("requires a signed-in brand and never queries the database for writes", async () => {
    authorize.mockRejectedValueOnce(new Error("No active session"));
    expect((await read()).status).toBe(401);
    expect((await read("dtc", "POST")).status).toBe(405);
    expect(requests).toHaveLength(0);
  });
});
