// Armazenamento de arquivos do sistema (a logo da oficina).
//
// Os arquivos ficam guardados no próprio banco de dados (tabela
// `blob_store`, conteúdo em base64) — assim a logo sobrevive na Vercel,
// onde o disco da função serverless é temporário, e vai junto com o Turso.
// No PC, logos antigas que ainda estejam em `./data/blobs/` continuam sendo
// lidas de lá como reserva (só leitura); uploads novos vão sempre pro banco.
// Os arquivos são servidos em `/blobs/<chave>` pelo handler HTTP.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { dataDir, libsqlClient } from "./db";

const blobsDir = join(dataDir, "blobs");

const SAFE_KEY = /^[A-Za-z0-9._-]+$/;

export function isSafeBlobKey(key: string): boolean {
  return SAFE_KEY.test(key) && !key.includes("..");
}

let ensureTablePromise: Promise<void> | null = null;

function ensureBlobTable(): Promise<void> {
  if (!ensureTablePromise) {
    ensureTablePromise = libsqlClient
      .execute(
        "CREATE TABLE IF NOT EXISTS `blob_store` (`key` TEXT PRIMARY KEY, `content_type` TEXT NOT NULL, `data_base64` TEXT NOT NULL, `updated_at` INTEGER NOT NULL)",
      )
      .then(() => undefined)
      .catch((e) => {
        ensureTablePromise = null;
        throw e;
      });
  }
  return ensureTablePromise;
}

export const blobs = {
  async put(
    key: string,
    bytes: Uint8Array,
    opts?: { contentType?: string },
  ): Promise<void> {
    if (!isSafeBlobKey(key)) throw new Error("Chave de arquivo inválida.");
    await ensureBlobTable();
    await libsqlClient.execute({
      sql: "INSERT INTO `blob_store` (`key`, `content_type`, `data_base64`, `updated_at`) VALUES (?, ?, ?, ?) ON CONFLICT(`key`) DO UPDATE SET `content_type` = excluded.`content_type`, `data_base64` = excluded.`data_base64`, `updated_at` = excluded.`updated_at`",
      args: [
        key,
        opts?.contentType ?? "application/octet-stream",
        Buffer.from(bytes).toString("base64"),
        Date.now(),
      ],
    });
  },

  async getUrl(key: string): Promise<string> {
    return `/blobs/${encodeURIComponent(key)}`;
  },
};

export async function readBlob(
  key: string,
): Promise<{ bytes: Buffer; contentType: string } | null> {
  if (!isSafeBlobKey(key)) return null;
  try {
    await ensureBlobTable();
    const result = await libsqlClient.execute({
      sql: "SELECT `content_type`, `data_base64` FROM `blob_store` WHERE `key` = ?",
      args: [key],
    });
    const row = result.rows[0];
    if (row) {
      return {
        bytes: Buffer.from(String(row["data_base64"]), "base64"),
        contentType: String(row["content_type"]),
      };
    }
  } catch {
    // Banco indisponível: tenta o arquivo local antigo abaixo.
  }
  // Reserva local: logo enviada antes desta mudança, em ./data/blobs/.
  try {
    const bytes = await readFile(join(blobsDir, key));
    let contentType = "application/octet-stream";
    try {
      const meta = JSON.parse(
        await readFile(join(blobsDir, `${key}.meta.json`), "utf8"),
      ) as { contentType?: unknown };
      if (typeof meta.contentType === "string") contentType = meta.contentType;
    } catch {
      // sem meta: serve com o tipo genérico mesmo assim
    }
    return { bytes, contentType };
  } catch {
    return null;
  }
}
