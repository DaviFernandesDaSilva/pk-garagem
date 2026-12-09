// Monta o `Ctx` que as ações recebem: o banco, o armazenamento de arquivos
// (logo) e o executor das operações do Google Drive. `invalidateQueries`
// não faz nada aqui — o cliente (React Query) se vira com as invalidações
// que já existem nas telas.

import type { Ctx } from "@hatch/space-sdk";
import { blobs } from "./blobs";
import { db } from "./db";
import { driveStatus, uploadBackupToDrive } from "./drive";
import { Privileged } from "./privileged-contracts";

export function createCtx(): Ctx {
  return {
    db,
    blobs,
    invalidateQueries: () => {},
    executePrivileged: (async (contract: unknown, args: unknown) => {
      if (contract === Privileged.driveStatus) {
        return driveStatus();
      }
      if (contract === Privileged.uploadBackupToDrive) {
        return uploadBackupToDrive(
          args as { fileName: string; contentBase64: string },
        );
      }
      throw new Error("Operação do Google Drive desconhecida.");
    }) as Ctx["executePrivileged"],
  };
}
