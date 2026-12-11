// Banco de dados standalone: Drizzle + libsql.
//
// - Turso (nuvem, usado na Vercel): defina TURSO_DATABASE_URL e
//   TURSO_AUTH_TOKEN nas variáveis de ambiente. Nesse caso o cliente usado é
//   o `@libsql/client/web` (só APIs web/HTTP, sem binário nativo), que é o
//   que funciona dentro de uma função serverless.
// - Local (desenvolvimento no PC): sem essas variáveis, usa o arquivo
//   SQLite `./data/pk-garagem.db` (criado na primeira execução, nunca
//   versionado — ver .gitignore). DATABASE_URL também é aceito como
//   alternativa (ex.: `file:./data/outro.db` ou `libsql://...`, com o token
//   em DATABASE_AUTH_TOKEN ou TURSO_AUTH_TOKEN).
// - Na Vercel (variável VERCEL presente) sem Turso configurado, o servidor
//   recusa subir com uma mensagem clara em vez de gravar num arquivo
//   temporário que sumiria no próximo deploy.
// - As migrations vão embutidas em `migrations.ts` (gerado de `drizzle/` por
//   `bun run generate:migrations`), porque a função serverless não pode
//   depender de ler os SQL do disco. São aplicadas na ordem e registradas
//   na tabela `__drizzle_migrations`, como o drizzle-kit faz.

import type { Client } from "@libsql/client";
import { createClient as createWebClient } from "@libsql/client/web";
// Driver "web" do Drizzle de propósito: o driver padrão importa o cliente
// nativo do libsql mesmo quando recebe um cliente pronto, o que quebraria
// a função serverless da Vercel. Este aqui só usa o cliente web.
import type { LibSQLDatabase } from "drizzle-orm/libsql/driver-core";
import { drizzle } from "drizzle-orm/libsql/web";
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { MIGRATIONS } from "./migrations";
import * as schema from "./schema";

export const projectRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const dataDir = join(projectRoot, "data");

type DatabaseConfig = { url: string; authToken?: string; remote: boolean };

function resolveDatabaseConfig(): DatabaseConfig {
  const tursoUrl = process.env.TURSO_DATABASE_URL?.trim();
  if (tursoUrl) {
    return {
      url: tursoUrl,
      authToken: process.env.TURSO_AUTH_TOKEN?.trim() || undefined,
      remote: true,
    };
  }
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (databaseUrl) {
    const remote = !databaseUrl.startsWith("file:");
    return {
      url: databaseUrl,
      authToken: remote
        ? process.env.DATABASE_AUTH_TOKEN?.trim() ||
          process.env.TURSO_AUTH_TOKEN?.trim() ||
          undefined
        : undefined,
      remote,
    };
  }
  if (process.env.VERCEL) {
    throw new Error(
      "Banco de dados não configurado: defina TURSO_DATABASE_URL e TURSO_AUTH_TOKEN nas variáveis de ambiente da Vercel (veja DEPLOY-VERCEL.md).",
    );
  }
  mkdirSync(dataDir, { recursive: true });
  return { url: `file:${join(dataDir, "pk-garagem.db")}`, remote: false };
}

const config = resolveDatabaseConfig();

// Remoto (Turso): cliente web, sem dependência nativa — é o que roda na
// função serverless da Vercel, importado estaticamente para entrar no
// bundle da função. Local (arquivo): cliente Node/Bun completo, importado
// por um caminho montado em tempo de execução de propósito — se ele fosse
// um import estático, o bundler incluiria o binário nativo do libsql na
// função da Vercel e ela quebraria ao subir, mesmo usando o Turso.
const createClient = config.remote
  ? createWebClient
  : (
      await import(
        /* @vite-ignore */ ["@libsql", "client"].join("/")
      )
    ).createClient;

export const libsqlClient: Client = createClient({
  url: config.url,
  authToken: config.authToken,
});

export const db: LibSQLDatabase<typeof schema> = drizzle(libsqlClient, {
  schema,
});

function splitStatements(sql: string): string[] {
  return sql
    .split("--> statement-breakpoint")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

let migratePromise: Promise<void> | null = null;

/**
 * Aplica as migrations que ainda não foram aplicadas. É seguro rodar toda
 * vez que o servidor sobe; chamadas simultâneas (ex.: várias requisições
 * chegando numa função serverless recém-acordada) compartilham a mesma
 * execução, e uma falha libera para tentar de novo na próxima requisição.
 */
export function migrate(): Promise<void> {
  if (!migratePromise) {
    migratePromise = runMigrations().catch((e) => {
      migratePromise = null;
      throw e;
    });
  }
  return migratePromise;
}

async function runMigrations(): Promise<void> {
  await libsqlClient.execute(
    "CREATE TABLE IF NOT EXISTS `__drizzle_migrations` (`id` INTEGER PRIMARY KEY AUTOINCREMENT, `hash` TEXT NOT NULL, `created_at` INTEGER)",
  );
  const applied = await libsqlClient.execute(
    "SELECT `hash` FROM `__drizzle_migrations`",
  );
  const appliedHashes = new Set(
    applied.rows.map((r) => String(r["hash"])),
  );
  for (const migration of MIGRATIONS) {
    const hash = createHash("sha256").update(migration.sql).digest("hex");
    if (appliedHashes.has(hash)) continue;
    for (const statement of splitStatements(migration.sql)) {
      await libsqlClient.execute(statement);
    }
    await libsqlClient.execute({
      sql: "INSERT INTO `__drizzle_migrations` (`hash`, `created_at`) VALUES (?, ?)",
      args: [hash, Date.now()],
    });
    console.log(`[db] migração aplicada: ${migration.tag}.sql`);
  }
}
