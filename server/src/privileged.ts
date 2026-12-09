// Handlers privilegiados do PK Garagem — rodam no host (fora da sandbox
// das actions) porque precisam executar o CLI do Google Workspace
// (hatch_gws_cli) pra falar com o Google Drive da conta conectada.
//
// Os contratos (descritores) são gerados daqui pra `@space/privileged`,
// que é o que as actions importam; a implementação fica só neste arquivo.

import { definePrivilegedContracts, definePrivilegedHandlers, z } from "@hatch/space-sdk";
import { execFile } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

export const Privileged = definePrivilegedContracts({
  driveStatus: {
    request: z.object({}),
    response: z.object({ connected: z.boolean() }),
    timeoutMs: 60_000,
  },
  uploadBackupToDrive: {
    request: z.object({
      fileName: z.string().min(1).max(200),
      contentBase64: z.string().min(1).max(30_000_000),
    }),
    response: z.object({
      fileId: z.string(),
      fileName: z.string(),
      folderId: z.string(),
      folderName: z.string(),
      webViewLink: z.string().nullable(),
    }),
    timeoutMs: 300_000,
  },
});

const GWS_CLI = "/opt/hatch/bin/hatch_gws_cli";
const DRIVE_FOLDER_NAME = "PK Garagem - Backups";

function runCli(args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      GWS_CLI,
      args,
      { timeout: 120_000, maxBuffer: 16 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) {
          const detail = (stderr || stdout || err.message || "")
            .toString()
            .trim()
            .slice(0, 300);
          reject(new Error(detail || "O comando do Google Drive falhou."));
          return;
        }
        resolve(stdout.toString());
      },
    );
  });
}

function parseJsonOutput(raw: string): Record<string, unknown> {
  const text = raw.trim();
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
    }
    throw new Error("Resposta inesperada do Google Drive.");
  }
}

async function driveConnected(): Promise<boolean> {
  try {
    const out = parseJsonOutput(await runCli(["drive", "status"]));
    return out["status"] === "connected";
  } catch {
    return false;
  }
}

async function ensureDriveFolder(): Promise<{ id: string; name: string }> {
  const query =
    `name = '${DRIVE_FOLDER_NAME}' and ` +
    `mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const listOut = parseJsonOutput(
    await runCli([
      "drive",
      "files",
      "list",
      "--params",
      JSON.stringify({ q: query, fields: "files(id,name)", pageSize: 5 }),
    ]),
  );
  const files = Array.isArray(listOut["files"]) ? listOut["files"] : [];
  const first = files[0] as { id?: unknown; name?: unknown } | undefined;
  if (first && typeof first.id === "string") {
    return {
      id: first.id,
      name: typeof first.name === "string" ? first.name : DRIVE_FOLDER_NAME,
    };
  }
  const created = parseJsonOutput(
    await runCli([
      "drive",
      "files",
      "create",
      "--params",
      JSON.stringify({ ignoreDefaultVisibility: true }),
      "--json",
      JSON.stringify({
        name: DRIVE_FOLDER_NAME,
        mimeType: "application/vnd.google-apps.folder",
        parents: ["root"],
      }),
    ]),
  );
  if (typeof created["id"] !== "string") {
    throw new Error("Não foi possível criar a pasta de backups no Google Drive.");
  }
  return { id: created["id"], name: DRIVE_FOLDER_NAME };
}

export const PrivilegedHandlers = definePrivilegedHandlers(Privileged, {
  async driveStatus() {
    return { connected: await driveConnected() };
  },

  async uploadBackupToDrive(args) {
    if (!(await driveConnected())) {
      throw new Error(
        "O Google Drive não está conectado. Conecte a conta do Google e tente de novo.",
      );
    }
    const folder = await ensureDriveFolder();
    // O upload do CLI exige um arquivo local dentro do diretório do
    // usuário: grava o JSON num arquivo temporário, envia e apaga.
    const tmpDir = join(homedir(), ".pk-garagem-backup-tmp");
    await mkdir(tmpDir, { recursive: true });
    const tmpPath = join(tmpDir, args.fileName);
    try {
      await writeFile(tmpPath, Buffer.from(args.contentBase64, "base64"));
      const uploaded = parseJsonOutput(
        await runCli([
          "drive",
          "+upload",
          tmpPath,
          "--parent",
          folder.id,
          "--name",
          args.fileName,
        ]),
      );
      const fileId = uploaded["id"];
      if (typeof fileId !== "string") {
        throw new Error("O Google Drive não confirmou o envio do backup.");
      }
      let webViewLink: string | null = null;
      try {
        const meta = parseJsonOutput(
          await runCli([
            "drive",
            "files",
            "get",
            "--params",
            JSON.stringify({
              fileId,
              fields: "id,name,webViewLink",
            }),
          ]),
        );
        webViewLink =
          typeof meta["webViewLink"] === "string" ? meta["webViewLink"] : null;
      } catch {
        webViewLink = null;
      }
      return {
        fileId,
        fileName: args.fileName,
        folderId: folder.id,
        folderName: folder.name,
        webViewLink,
      };
    } finally {
      await rm(tmpPath, { force: true }).catch(() => undefined);
    }
  },
});
