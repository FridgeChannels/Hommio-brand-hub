import { matchQuikrDocument, type QuikrDocumentEntry } from "../src/hommio/quikr-model.js";

const sample: QuikrDocumentEntry[] = [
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
  { id: "link:subscribe", source: "link", title: "Subscribe", url: "https://brand.example/subscribe" },
  { id: "link:unsubscribe", source: "link", title: "Unsubscribe", url: "https://brand.example/unsubscribe" },
  { id: "link:cart", source: "link", title: "Add to cart", url: "https://brand.example/cart" },
];

const apiKey = process.env.OPENROUTER_API_KEY?.trim();
if (!apiKey) {
  console.log("还不能测模型。把 OPENROUTER_API_KEY 放进 .env 后再运行。没有密钥时，页面上的匹配不会调用模型。");
  process.exit(0);
}

const text = process.argv[2] ?? "I want the Bottom Up bar";
const result = await matchQuikrDocument(sample, text, apiKey);
console.log(result.explanation);
if (result.result) console.log(`${result.result.title} ${result.result.url}`);
