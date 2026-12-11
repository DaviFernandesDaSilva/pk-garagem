// Handler HTTP compartilhado do PK Garagem (Request -> Response, APIs web).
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

import { Actions } from "./actions";
import { readBlob } from "./blobs";
import { createCtx } from "./ctx";
import { migrate } from "./db";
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
