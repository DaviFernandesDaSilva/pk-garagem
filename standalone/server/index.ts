// Servidor standalone do PK Garagem (Bun).
//
// - Serve o front compilado (`client/dist/`) e a API em `/api/<ação>`.
// - Banco SQLite local (`./data/pk-garagem.db`) ou Turso via .env.
// - A cada hora, verifica se o backup automático pro Google Drive está
//   ligado e devido (a ação `runScheduledDriveBackup` decide isso).
// - Em modo dev (`NODE_ENV` diferente de `production`), recompila o front
//   sozinho quando um arquivo de `client/` muda.
//
// Subir: `bun run dev` (desenvolvimento) ou `bun run start` (produção,
// depois de `bun run build`).

import { watch } from "node:fs";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { buildClient, projectRoot } from "../scripts/build-client";
import { readBlob } from "./src/blobs";
import { Actions } from "./src/actions";
import { createCtx } from "./src/ctx";
import { migrate } from "./src/db";
import { handleApiAction } from "./src/router";

const PORT = Number(process.env.PORT ?? 3000);
const isProd = process.env.NODE_ENV === "production";
const distDir = join(projectRoot, "client", "dist");

await migrate();

const distIndex = Bun.file(join(distDir, "index.html"));
if (!(await distIndex.exists())) {
  console.log("[web] compilando o front-end...");
  await buildClient();
}

// ---------- backup automático (agendamento dentro do processo) ----------

async function runScheduledBackup(): Promise<void> {
  try {
    const res = await Actions.runScheduledDriveBackup.handler(createCtx(), {});
    if (res.ran) {
      console.log(`[backup automático] enviado. ok=${res.ok}`);
    }
  } catch (e) {
    console.error(
      "[backup automático] erro:",
      e instanceof Error ? e.message : e,
    );
  }
}

// Primeira verificação 30 s depois de subir, depois a cada hora. A ação
// respeita a configuração da aba Backups (desligado não faz nada; semanal
// só envia na segunda-feira).
setTimeout(runScheduledBackup, 30_000);
setInterval(runScheduledBackup, 60 * 60 * 1000);

// ---------- recompilação automática do front em modo dev ----------

async function collectDirs(dir: string): Promise<string[]> {
  const out: string[] = [dir];
  let entries: Array<{ name: string; isDirectory(): boolean }> = [];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    if (e.name === "dist" || e.name === "node_modules") continue;
    out.push(...(await collectDirs(join(dir, e.name))));
  }
  return out;
}

if (!isProd) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  for (const dir of await collectDirs(join(projectRoot, "client"))) {
    try {
      watch(dir, (_event, filename) => {
        if (!filename || String(filename).endsWith("~")) return;
        clearTimeout(timer);
        timer = setTimeout(() => {
          buildClient()
            .then(() => console.log("[web] front recompilado."))
            .catch((e) =>
              console.error(
                "[web] erro no build:",
                e instanceof Error ? e.message : e,
              ),
            );
        }, 300);
      });
    } catch {
      // Observador de arquivos indisponível — o dev continua, só sem
      // recompilação automática (rode `bun run build:client` na mão).
    }
  }
}

// ---------- servidor HTTP ----------

const server = Bun.serve({
  port: PORT,
  hostname: "0.0.0.0",
  development: !isProd,
  async fetch(req) {
    const url = new URL(req.url);

    if (url.pathname === "/api/health" && req.method === "GET") {
      return Response.json({ ok: true, time: new Date().toISOString() });
    }

    if (url.pathname.startsWith("/api/") && req.method === "POST") {
      const name = url.pathname.slice("/api/".length);
      let body: unknown = {};
      try {
        body = await req.json();
      } catch {
        body = {};
      }
      const { status, payload } = await handleApiAction(name, body);
      return Response.json(payload, { status });
    }

    if (url.pathname.startsWith("/blobs/") && req.method === "GET") {
      const key = decodeURIComponent(url.pathname.slice("/blobs/".length));
      const blob = await readBlob(key);
      if (!blob) return new Response("Arquivo não encontrado.", { status: 404 });
      return new Response(blob.bytes, {
        headers: { "content-type": blob.contentType },
      });
    }

    if (req.method === "GET") {
      const rel =
        url.pathname === "/" ? "index.html" : url.pathname.slice(1);
      if (!rel.includes("..")) {
        const file = Bun.file(join(distDir, rel));
        if (await file.exists()) return new Response(file);
      }
      // Qualquer outro caminho abre o app (o sistema não usa rotas).
      return new Response(Bun.file(join(distDir, "index.html")));
    }

    return new Response("Não encontrado.", { status: 404 });
  },
});

console.log(`[pk-garagem] rodando em http://localhost:${server.port}`);
console.log(
  `[pk-garagem] banco: ${process.env.TURSO_DATABASE_URL ? "Turso (nuvem)" : `SQLite local (${process.env.DATABASE_URL ?? "./data/pk-garagem.db"})`}`,
);
