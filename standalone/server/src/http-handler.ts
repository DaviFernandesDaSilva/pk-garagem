// Handler HTTP compartilhado do PK Auto Center (Request -> Response, APIs web).
//
// É o mesmo handler nos dois ambientes:
// - PC (standalone): `server/index.ts` chama este handler dentro do
//   `Bun.serve`, que também serve o front compilado.
// - Vercel: `api/index.ts` exporta este handler como função serverless e o
//   front compilado é servido como arquivo estático pela própria Vercel
//   (ver `vercel.json`).
//
// Rotas:
// - `GET  /api/health`        — teste rápido de vida (não toca no banco).
// - `POST /api/<ação>`        — ações do sistema (JSON), ver router.ts.
// - `GET  /api/cron/backup`   — chamado pelo agendador da Vercel uma vez por
//   dia; exige `Authorization: Bearer <CRON_SECRET>` e respeita a
//   configuração da aba Backups (desligado/semanal não envia fora do dia).
// - `GET  /blobs/<chave>`     — arquivos guardados (a logo da oficina).
// - `GET  /manifest.webmanifest` — manifest do PWA gerado das settings:
//   o nome do app é o nome da oficina das Configurações (fallback
//   "PK Auto Center"), sem cache pra troca de nome refletir na hora.

import { eq } from "drizzle-orm";
import { Actions } from "./actions";
import { readBlob } from "./blobs";
import { createCtx } from "./ctx";
import { db, migrate } from "./db";
import * as schema from "./schema";
import { handleApiAction } from "./router";

function jsonError(status: number, error: string): Response {
  return Response.json({ ok: false, error }, { status });
}

export async function handleHttpRequest(req: Request): Promise<Response> {
  const url = new URL(req.url);

  if (url.pathname === "/api/health" && req.method === "GET") {
    return Response.json({ ok: true, time: new Date().toISOString() });
  }

  // Backup automático na Vercel: o Cron chama esta rota todo dia. Sem
  // CRON_SECRET configurado (ou com segredo errado), ninguém dispara.
  if (url.pathname === "/api/cron/backup" && req.method === "GET") {
    const secret = process.env.CRON_SECRET?.trim();
    if (!secret) {
      return jsonError(
        503,
        "CRON_SECRET não configurado nas variáveis de ambiente.",
      );
    }
    if (req.headers.get("authorization") !== `Bearer ${secret}`) {
      return jsonError(401, "Não autorizado.");
    }
    try {
      await migrate();
      const res = await Actions.runScheduledDriveBackup.handler(
        createCtx(),
        {},
      );
      return Response.json({ ok: true, ran: res.ran, sent: res.ok });
    } catch (e) {
      console.error(
        "[cron backup] erro:",
        e instanceof Error ? e.message : e,
      );
      return jsonError(500, "Erro ao executar o backup automático.");
    }
  }

  if (url.pathname === "/manifest.webmanifest" && req.method === "GET") {
    let appName = "PK Auto Center";
    try {
      await migrate();
      const rows = await db
        .select()
        .from(schema.settings)
        .where(eq(schema.settings.id, 1));
      const saved = rows[0]?.shopName?.trim();
      if (saved) appName = saved;
    } catch {
      // Sem banco acessível, o manifest sai com o nome padrão — instalar
      // o app não pode quebrar por causa disso.
    }
    const manifest = {
      background_color: "#111111",
      description: `Sistema de ordens de serviço da ${appName} — clientes, veículos, ordens, PDF e relatórios.`,
      display: "standalone",
      icons: [
        { purpose: "any", sizes: "192x192", src: "icon-192.png?v=2", type: "image/png" },
        { purpose: "any", sizes: "512x512", src: "icon-512.png?v=2", type: "image/png" },
        { purpose: "maskable", sizes: "512x512", src: "icon-maskable-512.png?v=2", type: "image/png" },
      ],
      lang: "pt-BR",
      name: appName,
      orientation: "portrait",
      prefer_related_applications: false,
      related_applications: [{ platform: "webapp", url: "manifest.webmanifest" }],
      scope: ".",
      short_name: appName.slice(0, 30),
      start_url: ".",
      theme_color: "#111111",
    };
    return new Response(JSON.stringify(manifest), {
      headers: {
        "content-type": "application/manifest+json",
        "cache-control": "no-cache",
      },
    });
  }

  if (url.pathname.startsWith("/api/") && req.method === "POST") {
    const name = url.pathname.slice("/api/".length);
    let body: unknown = {};
    try {
      body = await req.json();
    } catch {
      body = {};
    }
    try {
      await migrate();
    } catch (e) {
      console.error("[db] erro nas migrations:", e);
      return jsonError(
        500,
        "Erro ao preparar o banco de dados. Confira TURSO_DATABASE_URL e TURSO_AUTH_TOKEN.",
      );
    }
    const { status, payload } = await handleApiAction(name, body);
    return Response.json(payload, { status });
  }

  if (url.pathname.startsWith("/blobs/") && req.method === "GET") {
    const key = decodeURIComponent(url.pathname.slice("/blobs/".length));
    try {
      await migrate();
    } catch {
      // Sem banco, readBlob ainda tenta o arquivo local antigo.
    }
    const blob = await readBlob(key);
    if (!blob) return new Response("Arquivo não encontrado.", { status: 404 });
    return new Response(new Uint8Array(blob.bytes), {
      headers: {
        "content-type": blob.contentType,
        "cache-control": "public, max-age=86400",
      },
    });
  }

  return new Response("Não encontrado.", { status: 404 });
}
