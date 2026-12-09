// Client bundle for the space.
//
// Bundling is owned by the SDK so every space produces an identical
// production-mode React bundle. See @hatch/space-sdk/build for the
// canonical Bun.build() configuration (entrypoint, outdir, asset naming,
// tailwind plugin).

import { copyFile, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { buildClient } from "@hatch/space-sdk/build";

await buildClient();

// Os ícones 512 (comum e maskable) só são referenciados DENTRO do
// manifest — o bundler não os enxerga no HTML e não os copia. Copia os
// dois pros assets com os nomes simples, que é como o manifest os chama.
for (const icon of ["icon-512.png", "icon-maskable-512.png"]) {
  await copyFile(join("./client", icon), join("./client/dist/assets", icon));
}

// PWA: o bundler copia manifest.webmanifest e os ícones pros assets com
// nomes com hash (icon-192-<hash>.png), mas dentro do manifest os "src"
// dos ícones continuam com os nomes simples. Aqui a gente reescreve os
// "src" do manifest publicado pros nomes reais emitidos, senão o
// navegador não acha os ícones e o app não instala.
const assetsDir = "./client/dist/assets";
const emitted = await readdir(assetsDir);
const manifestFile = emitted.find((f) => f.endsWith(".webmanifest"));
if (manifestFile) {
  const manifestPath = join(assetsDir, manifestFile);
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  for (const icon of manifest.icons ?? []) {
    const base = String(icon.src).split("/").pop() ?? "";
    const stem = base.replace(/\.png$/, "");
    const real = emitted.find(
      (f) => f === base || (f.startsWith(`${stem}-`) && f.endsWith(".png")),
    );
    if (real) icon.src = real;
  }
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2));
}
