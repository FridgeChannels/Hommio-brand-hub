import { parseFragment, type DefaultTreeAdapterMap } from "parse5";

type HtmlNode = DefaultTreeAdapterMap["childNode"];
function publicText(node: HtmlNode): string {
  if (node.nodeName === "#text" && "value" in node) return node.value;
  if (!("childNodes" in node) || ["script","style","template"].includes(node.nodeName)) return "";
  const content = node.childNodes.map(publicText).join("");
  return ["p","div","li","tr","br","h2","h3"].includes(node.nodeName) ? content + "\n" :
    ["td","th"].includes(node.nodeName) ? content + " " : content;
}

interface PublicProduct {
  descriptionHtml?: string;
  options?: { name: string; values: string[] }[];
  publicSpecs?: { type: string; value: string } | null;
  variants: { nodes: { title?: string; sku: string | null }[] };
}
export function shopifyDetails(product: PublicProduct) {
  const description = parseFragment(product.descriptionHtml || "").childNodes.map(publicText).join("");
  const facts = product.publicSpecs && ["single_line_text_field","multi_line_text_field"].includes(product.publicSpecs.type)
    ? product.publicSpecs.value : "";
  return [...new Set([
    ...description.split(/\r?\n/), ...facts.split(/\r?\n/),
    ...(product.options || []).map(option => option.name + ": " + option.values.join(", ")),
    ...product.variants.nodes.map(v => [v.title, v.sku && "SKU " + v.sku].filter(Boolean).join(" · ")),
  ].map(s => s.replace(/\s+/gu," ").trim()).filter(Boolean))];
}
