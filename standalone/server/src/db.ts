// Banco de dados standalone: Drizzle + libsql.
//
// - Padrão: arquivo SQLite local em `./data/pk-garagem.db` (criado na
//   primeira execução, nunca versionado — ver .gitignore).
// - Turso (nuvem): defina TURSO_DATABASE_URL e TURSO_AUTH_TOKEN no .env e
//   o mesmo código passa a falar com o banco remoto — é o que a migração
//   pra Vercel + Turso vai usar. DATABASE_URL também é aceito como
//   alternativa (ex.: `file:./data/outro.db` ou `libsql://...`).
// - As migrações SQL de `drizzle/` (as mesmas do projeto original) são
//   aplicadas na ordem do `drizzle/meta/_journal.json` e registradas na
//   tabela `__drizzle_migrations`, como o drizzle-kit faz.

import { createClient, type Client } from "@libsql/client";
import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql";
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as schema from "./schema";

export const projectRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const dataDir = join(projectRoot, "data");

function resolveDatabaseConfig(): { url: string; authToken?: string } {
  if (process.env.TURSO_DATABASE_URL) {
    return {
      url: process.env.TURSO_DATABASE_URL,
      authToken: process.env.TURSO_AUTH_TOKEN,
    };
  }
  if (process.env.DATABASE_URL) {
    return { url: process.env.DATABASE_URL };
  }
  mkdirSync(dataDir, { recursive: true });
  return { url: `file:${join(dataDir, "pk-garagem.db")}` };
}

const config = resolveDatabaseConfig();

export const libsqlClient: Client = createClient({
  url: config.url,
  authToken: config.authToken,
});

export const db: LibSQLDatabase<typeof schema> = drizzle(libsqlClient, {
  schema,
});

type JournalEntry = { idx: number; tag: string };

async function readJournal(): Promise<JournalEntry[]> {
  const raw = await readFile(
    join(projectRoot, "drizzle", "meta", "_journal.json"),
    "utf8",
  );
  const journal = JSON.parse(raw) as { entries: JournalEntry[] };
  return [...journal.entries].sort((a, b) => a.idx - b.idx);
}

function splitStatements(sql: string): string[] {
  return sql
    .split("--> statement-breakpoint")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/** Aplica as migrações que ainda não foram aplicadas. É seguro rodar toda vez que o servidor sobe. */
export async function migrate(): Promise<void> {
  await libsqlClient.execute(
    "CREATE TABLE IF NOT EXISTS `__drizzle_migrations` (`id` INTEGER PRIMARY KEY AUTOINCREMENT, `hash` TEXT NOT NULL, `created_at` INTEGER)",
  );
  const applied = await libsqlClient.execute(
    "SELECT `hash` FROM `__drizzle_migrations`",
  );
  const appliedHashes = new Set(
    applied.rows.map((r) => String(r["hash"])),
  );
  for (const entry of await readJournal()) {
    const fileName = `${entry.tag}.sql`;
    const sql = await readFile(
      join(projectRoot, "drizzle", fileName),
      "utf8",
    );
    const hash = createHash("sha256").update(sql).digest("hex");
    if (appliedHashes.has(hash)) continue;
    for (const statement of splitStatements(sql)) {
      await libsqlClient.execute(statement);
    }
    await libsqlClient.execute({
      sql: "INSERT INTO `__drizzle_migrations` (`hash`, `created_at`) VALUES (?, ?)",
      args: [hash, Date.now()],
    });
    console.log(`[db] migração aplicada: ${fileName}`);
  }
}
