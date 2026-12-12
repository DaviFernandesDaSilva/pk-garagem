// Build do front-end com Bun.build + plugin do Tailwind v4.
//
// Gera `client/dist/` com:
// - o JavaScript compilado (com hash no nome, pra não ficar em cache velho)
// - o CSS compilado (Tailwind + fonte Barlow auto-hospedada)
// - `index.html` apontando pros arquivos gerados
// - os ícones do PWA (o manifest é dinâmico: quem serve é o handler
//   HTTP, com o nome salvo nas Configurações)
//
// Roda com `bun run build:client`. O servidor em modo dev (`bun run dev`)
// chama `buildClient()` sozinho sempre que um arquivo de `client/` muda.

import tailwind from "bun-plugin-tailwind";
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const projectRoot = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
);
const outdir = join(projectRoot, "client", "dist");

export async function buildClient(): Promise<void> {
  // Limpa builds antigos: sem isso os JS/CSS com hash de versões
  // anteriores acumulam em client/dist/ e vão junto no deploy.
  await rm(outdir, { recursive: true, force: true });
  await mkdir(outdir, { recursive: true });
  const result = await Bun.build({
    entrypoints: [join(projectRoot, "client", "src", "main.tsx")],
    outdir,
    target: "browser",
    minify: true,
    naming: {
      entry: "[name]-[hash].[ext]",
      chunk: "[name]-[hash].[ext]",
      asset: "assets/[name]-[hash].[ext]",
    },
    plugins: [tailwind],
  });
  if (!result.success) {
    for (const log of result.logs) console.error(log);
    throw new Error("Falha no build do front-end.");
  }
  const outputs = result.outputs.map((o) => o.path);
  const js = outputs.find((p) => p.endsWith(".js"));
  const css = outputs.find((p) => p.endsWith(".css"));
  if (!js) throw new Error("O build não gerou o JavaScript do front-end.");

  const html = await readFile(join(projectRoot, "client", "index.html"), "utf8");
  const tags = [
    css ? `    <link rel="stylesheet" href="./${basename(css)}">` : "",
    `    <script type="module" src="./${basename(js)}"></script>`,
  ]
    .filter(Boolean)
    .join("\n");
  const builtHtml = html.replace(
    /<script[^>]*src="\.\/src\/main\.tsx"[^>]*><\/script>/,
    tags,
  );
  if (builtHtml === html) {
    throw new Error(
      "Não achei a tag <script src=\"./src/main.tsx\"> no client/index.html.",
    );
  }
  await writeFile(join(outdir, "index.html"), builtHtml);

  for (const file of [
    "sw.js",
    "icon-192.png",
    "icon-512.png",
    "icon-maskable-512.png",
  ]) {
    await copyFile(join(projectRoot, "client", file), join(outdir, file));
  }
}

if (import.meta.main) {
  await buildClient();
  console.log("[web] front compilado em client/dist/");
}
