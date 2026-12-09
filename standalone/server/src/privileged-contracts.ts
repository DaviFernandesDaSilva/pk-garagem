// Contratos das operações do Google Drive (os mesmos que o projeto original
// tinha em `server/.generated/privileged.contract.ts`, gerado pelo Muse).
// Aqui eles são só a descrição dos formatos de entrada/saída; a execução
// vive em `server/src/drive.ts` e o despacho em `server/src/ctx.ts`.

import { definePrivilegedContracts, z } from "@hatch/space-sdk";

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
