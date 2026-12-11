// Gera `server/src/migrations.ts` a partir dos SQL de `drizzle/`.
//
// Na Vercel, a função serverless não pode depender de ler os arquivos SQL do
// disco (o bundle da função não garante esses arquivos no mesmo caminho).
// Por isso as migrations vão embutidas no código do servidor. Rode
// `bun run generate:migrations` sempre que uma migration nova entrar em
// `drizzle/` e commite o arquivo gerado junto.

import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

type JournalEntry = { idx: number; tag: string };

const journalRaw = await readFile(
  join(projectRoot, "drizzle", "meta", "_journal.json"),
  "utf8",
);
const journal = JSON.parse(journalRaw) as { entries: JournalEntry[] };
const entries = [...journal.entries].sort((a, b) => a.idx - b.idx);

const migrations: Array<{ tag: string; sql: string }> = [];
for (const entry of entries) {
  const sql = await readFile(
    join(projectRoot, "drizzle", `${entry.tag}.sql`),
    "utf8",
  );
  migrations.push({ tag: entry.tag, sql });
}

const out = `// Migrations embutidas — GERADO por scripts/generate-migrations.ts.
// Não edite na mão: altere os SQL em drizzle/ e rode
// \`bun run generate:migrations\` de novo.

export const MIGRATIONS: ReadonlyArray<{ tag: string; sql: string }> = ${JSON.stringify(migrations, null, 2)};
`;

await writeFile(join(projectRoot, "server", "src", "migrations.ts"), out);
console.log(`[migrations] ${migrations.length} migrations embutidas em server/src/migrations.ts`);
