import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { checkReadiness } from "../../scripts/check-dtc-readiness.mjs";

const readinessUrl = "https://candidate.example.test/ready";
const alertUrl = "https://receiver.example.test/messages?key=test-token";
let directory: string;
const received: { headers: Headers; event: Record<string, unknown> }[] = [];
let replies: Array<Response | Error>;
let acknowledgements: number[];

const transport: typeof fetch = vi.fn(async (input, init) => {
  expect(init?.redirect).toBe("error");
  expect(init?.signal).toBeInstanceOf(AbortSignal);
  if (String(input) === readinessUrl) {
    const response = replies.shift();
    if (response instanceof Error) throw response;
    if (!response) throw new Error("Unexpected readiness probe");
    return response;
  }
  expect(String(input)).toBe(alertUrl);
  expect(init?.method).toBe("POST");
  received.push({ headers: new Headers(init?.headers), event: JSON.parse(String(init?.body)) });
  const status = acknowledgements.shift();
  if (!status) throw new Error("Unexpected alert delivery");
  return new Response(null, { status });
});

const ready = () => Response.json({ status: "ready" });
const unavailable = () => Response.json({ status: "unavailable", detail: "internal test detail" }, { status: 503 });
const poll = () => checkReadiness({
  readinessUrl, alertUrl, statePath: join(directory, "dtc.json"), target: "dtc-qa",
}, transport);

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "hommio-readiness-"));
  received.length = 0;
  replies = [];
  acknowledgements = [];
});

afterEach(async () => rm(directory, { recursive: true, force: true }));

it("alerts once after two failed checks and once on recovery, filtering private details", async () => {
  replies.push(ready(), unavailable(), ready(), new Error("internal handshake detail"), unavailable(), unavailable(), ready(), ready());
  acknowledgements.push(204, 200);
  for (let i = 0; i < 8; i++) await poll();

  expect(received.map(({ event }) => [event.status, event.httpStatus])).toEqual([["unavailable", 503], ["recovered", 200]]);
  for (const { headers, event } of received) {
    expect(event).toMatchObject({ target: "dtc-qa", observedAt: expect.any(String), id: expect.any(String) });
    expect(headers.get("Idempotency-Key")).toBe(event.id);
  }
  expect(JSON.stringify(received)).not.toMatch(/internal|test-token|candidate\.example/);
});

it("keeps notification identity and order if the receiver is down while the service recovers", async () => {
  replies.push(unavailable(), new Response("<html>Wrong service</html>", { status: 200 }), ready());
  acknowledgements.push(503, 204, 204);

  await poll();
  expect(await poll()).toEqual({ pending: 1 });
  expect(await poll()).toEqual({ pending: 0 });
  expect(received.map(({ event }) => event.status)).toEqual(["unavailable", "unavailable", "recovered"]);
  expect(received[0]!.event.httpStatus).toBe(200);
  expect(received[1]).toEqual(received[0]);
  expect(received[2]!.event.id).not.toBe(received[0]!.event.id);
});
