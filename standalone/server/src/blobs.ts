// Armazenamento local de arquivos do sistema (a logo da oficina).
// No Muse, isso era o `ctx.blobs`; aqui os arquivos ficam em
// `./data/blobs/` e são servidos pelo próprio servidor em `/blobs/<chave>`.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { dataDir } from "./db";

const blobsDir = join(dataDir, "blobs");

const SAFE_KEY = /^[A-Za-z0-9._-]+$/;

export function isSafeBlobKey(key: string): boolean {
  return SAFE_KEY.test(key) && !key.includes("..");
}

export const blobs = {
  async put(
    key: string,
    bytes: Uint8Array,
    opts?: { contentType?: string },
  ): Promise<void> {
    if (!isSafeBlobKey(key)) throw new Error("Chave de arquivo inválida.");
    await mkdir(blobsDir, { recursive: true });
    await writeFile(join(blobsDir, key), bytes);
    await writeFile(
      join(blobsDir, `${key}.meta.json`),
      JSON.stringify({ contentType: opts?.contentType ?? "application/octet-stream" }),
    );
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
