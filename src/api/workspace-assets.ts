import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

// Only the checked-in template is shared. Account, channel and first-read data
// are injected after grouping and are never part of the static response.
export async function groupWorkspaceAssets(root: string, template: string) {
  const assets = new Map<string, string>();
  const styles = /<link rel="stylesheet" href="\.\/([\w-]+\.css)">/g;
  const scripts = /<script defer src="\.\/((?:palette\/)?[\w-]+\.js)"><\/script>/g;
  async function combine(source: string, matcher: RegExp, type: "js" | "css") {
    const matches = [...source.matchAll(matcher)];
    if (!matches.length) return source;
    const parts = await Promise.all(matches.map(m => readFile(join(root, m[1]), "utf8")));
    const body = parts.join(type === "js" ? "\n;\n" : "\n");
    const hash = createHash("sha256").update(body).digest("hex").slice(0, 24);
    const file = "workspace-" + hash + "." + type;
    assets.set(file, body);
    let first = true;
    return source.replace(matcher, (tag, name) => {
      if (!first) return "";
      first = false;
      return tag.replace(name, file);
    });
  }

  // The editor is a module. Keep both sets of deferred scripts on their
  // original sides of the module and preload its relative dependencies.
  const marker = '<script type="module" src="./recipe-editor.js"></script>';
  const sections = (await combine(template, styles, "css")).split(marker);
  if (sections.length !== 2) return { html: template, assets: new Map<string,string>() };
  const grouped = await Promise.all(sections.map(section => combine(section, scripts, "js")));
  const imports = ["recipe-presentation.js","recipe-preview.js"]
    .map(name => '<link rel="modulepreload" href="./' + name + '">').join("");
  return { html: grouped.join(imports + marker), assets };
}
