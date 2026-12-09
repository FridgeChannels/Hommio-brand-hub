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


export function packInteger(value: number) {
  return Number.isInteger(value) && value > 0 && value <= 2_147_483_647 ? value : null;
}

export function labeledPackSize(value: string, numericOption = false) {
  const normalized = value.trim();
  const label = normalized.match(/^(?:(?:box|pack) of (\d+)|(\d+)[ -]?(?:pack|count|ct|pcs))(?:\s+[–—-]\s+\S.*)?$/i);
  return packInteger(Number(label?.[1] ?? label?.[2] ?? (numericOption && /^\d+$/.test(normalized) ? normalized : NaN)));
}

export function storedShopifyPackSize(details: unknown) {
  if (!Array.isArray(details)) return null;
  const sizes = new Set<number>();
  for (const line of details) {
    if (typeof line !== "string") continue;
    const option = line.match(/^(size|pack(?: size)?|package size|box size|count):\s*(.+)$/i);
    if (!option) continue;
    const counts = option[2].split(/,\s*/).map(value => labeledPackSize(value, option[1].toLowerCase() !== "size"));
    if (counts.every(count => count === null)) continue;
    for (const count of counts) {
      if (count === null) return null;
      sizes.add(count);
    }
  }
  return sizes.size === 1 ? sizes.values().next().value ?? null : null;
}
