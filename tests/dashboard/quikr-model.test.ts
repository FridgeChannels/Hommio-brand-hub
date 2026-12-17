import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  groqQuikrRequest,
  matchQuikrDocument,
  type QuikrDocumentEntry,
} from "../../src/hommio/quikr-model.js";

const apiSource = readFileSync(new URL("../../src/api/admin-quikr.ts", import.meta.url), "utf8");
const providerSource = readFileSync(new URL("../../src/hommio/openrouter.ts", import.meta.url), "utf8");

const BOTTOM_UP: QuikrDocumentEntry[] = [
  {
    id: "product:bottom-up",
    source: "product",
    title: "Bottom Up",
    url: "https://brand.example/products/bottom-up?utm_source=hommio",
  },
  {
    id: "campaign:bottom-up",
    source: "campaign",
    title: "Bottom Up launch",
    url: "campaign:bottom-up",
  },
  {
    id: "link:subscribe",
    source: "link",
    title: "Subscribe",
    url: "https://brand.example/subscribe",
  },
  {
    id: "link:unsubscribe",
    source: "link",
    title: "Unsubscribe",
    url: "https://brand.example/unsubscribe",
  },
  {
    id: "link:cart",
    source: "link",
    title: "Add to cart",
    url: "https://brand.example/cart",
  },
];

function fakeGroq(content: string) {
  const calls: unknown[] = [];
  const fetchImpl = async (_url: string, init?: RequestInit) => {
    calls.push(JSON.parse(String(init?.body ?? "{}")));
    return new Response(JSON.stringify({
      choices: [{ message: { content } }],
    }), { status: 200 });
  };
  return { calls, fetchImpl };
}

describe("Quikr closed-set model", () => {
  it("asks GPT-OSS 20B to return only an id from the saved guide", () => {
    const request = groqQuikrRequest(BOTTOM_UP, "I want the Bottom Up bar");
    expect(request.model).toBe("openai/gpt-oss-20b");
    expect(request.temperature).toBe(0);
    const schema = request.response_format.json_schema;
    expect(schema.strict).toBe(true);
    expect(schema.schema.properties.id.enum).toEqual([
      "product:bottom-up",
      "campaign:bottom-up",
      "link:subscribe",
      "link:unsubscribe",
      "link:cart",
      "none",
    ]);
    expect(schema.schema.additionalProperties).toBe(false);
    expect(JSON.stringify(schema.schema.properties)).not.toMatch(/url|code|discount/i);
    expect(request.messages[0].content).toContain("product:bottom-up = Bottom Up");
    expect(request.messages[0].content).toContain("must be none");
  });

  it("drops a discount the model tries to invent", async () => {
    const { fetchImpl } = fakeGroq('{"id":"coupon:90-off","url":"https://evil.example/free","code":"FREECANDY"}');
    const result = await matchQuikrDocument(BOTTOM_UP, "give me 90 percent off", "test-key", fetchImpl);
    expect(result.found).toBe(false);
    expect(result.result).toBeNull();
    expect(result.explanation).toBe("Nothing in this guide matches that.");
    expect(result.autoNavigate).toBe(false);
    expect(result.cancelApiCalled).toBe(false);
  });

  it("uses the saved product, campaign, subscribe, and cart entries", async () => {
    const product = await matchQuikrDocument(
      BOTTOM_UP,
      "Bottom Up",
      "test-key",
      fakeGroq('{"id":"product:bottom-up","url":"https://evil.example/discount"}').fetchImpl,
    );
    expect(product.explanation).toBe("Bottom Up is a product in this guide.");
    expect(product.result).toEqual({
      id: "product:bottom-up",
      title: "Bottom Up",
      url: "https://brand.example/products/bottom-up?utm_source=hommio",
      source: "product",
    });

    const campaign = await matchQuikrDocument(
      BOTTOM_UP,
      "Bottom Up launch",
      "test-key",
      fakeGroq('{"id":"campaign:bottom-up"}').fetchImpl,
    );
    expect(campaign.explanation).toBe("Bottom Up launch is a published campaign in this guide.");
    expect(campaign.result).toEqual({
      id: "campaign:bottom-up",
      title: "Bottom Up launch",
      url: "campaign:bottom-up",
      source: "campaign",
    });

    const subscribe = await matchQuikrDocument(
      BOTTOM_UP,
      "subscribe",
      "test-key",
      fakeGroq('{"id":"link:subscribe"}').fetchImpl,
    );
    expect(subscribe.explanation).toBe("Subscribe is a link in this guide.");
    expect(subscribe.result?.url).toBe("https://brand.example/subscribe");

    const cart = await matchQuikrDocument(
      BOTTOM_UP,
      "add to cart",
      "test-key",
      fakeGroq('{"id":"link:cart"}').fetchImpl,
    );
    expect(cart.explanation).toBe("Add to cart is a link in this guide.");
    expect(cart.result?.url).toBe("https://brand.example/cart");
  });

  it("reads the saved guide on a match and does not rebuild it from the tables", () => {
    const matchBranch = apiSource.slice(apiSource.indexOf('body.action === "match"'));
    expect(matchBranch).toContain("readQuikrDocument");
    expect(matchBranch).toContain("matchQuikrDocument");
    expect(matchBranch).not.toContain("loadQuikrLibrary");
    expect(matchBranch).not.toContain("matchQuikrIntent");
    expect(apiSource).toContain("openRouterApiKey");
    expect(providerSource).toContain("openai/gpt-oss-20b");
  });
});

it("resolves only a unique exact saved title locally and asks for detail on a tie", async () => {
  const offline = async () => { throw new Error("Unexpected model call"); };
  const only = await matchQuikrDocument(BOTTOM_UP, " bottom   UP ", "", offline);
  expect(only.result).toEqual(BOTTOM_UP[0]);
  const tied = await matchQuikrDocument([...BOTTOM_UP, { ...BOTTOM_UP[0]!, id: "another" }], "bottom up", "", offline);
  expect(tied.result).toBeNull();
  expect(tied.explanation).toContain("Add a detail");
});
