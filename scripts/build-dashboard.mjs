import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";

const root = resolve("src/dashboard");

// The inline module in each HTML template lists its dependencies in startup order.
export async function buildDashboard(outdir = resolve("dist/dashboard")) {
  await mkdir(outdir, { recursive: true });
  await Promise.all(["admin", "login"].map(async (page) => {
    const template = await readFile(join(root, page + ".html"), "utf8");
    const entry = template.match(/<script type="module">([\s\S]*?)<\/script>/);
    if (!entry) throw new Error("Dashboard entry missing in " + page + ".html");
    const { metafile } = await build({
      stdin: { contents: entry[1], resolveDir: root, sourcefile: page + ".js" },
      bundle: true,
      minify: true,
      target: "es2020",
      define: { "process.env.NODE_ENV": '"production"' },
      outdir,
      entryNames: page + "-[hash]",
      metafile: true,
      legalComments: "inline",
    });
    const asset = basename(Object.keys(metafile.outputs)[0]);
    const html = template.replace(entry[0], '<script defer src="/dashboard-assets/' + asset + '"></script>');
    const file = join(outdir, page + ".html");
    await writeFile(file + ".tmp", html);
    await rename(file + ".tmp", file);
  }));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await buildDashboard(process.argv[2]);
