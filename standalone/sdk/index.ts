// Substituto local do `@hatch/space-sdk` — só a superfície que o PK Garagem
// usa. No Muse, esse pacote é interno e vem de um caminho local que não
// existe fora de lá; aqui ele é implementado com zod + drizzle puro, sem
// nenhuma dependência do ambiente do Muse.
//
// - `defineAction` só guarda a definição da ação (descrição, schemas zod de
//   entrada/saída e o handler). O roteamento HTTP vive em `server/src/router.ts`.
// - `Ctx` é o contexto que o servidor monta por requisição: o banco drizzle,
//   o armazenamento local de arquivos (logo) e o executor das operações do
//   Google Drive.

import type { LibSQLDatabase } from "drizzle-orm/libsql";
import { z } from "zod";

export { z };

export interface BlobStore {
  put(
    key: string,
    bytes: Uint8Array,
    opts?: { contentType?: string },
  ): Promise<void>;
  getUrl(key: string): Promise<string>;
}

export interface PrivilegedContract {
  request: z.ZodType<any, any, any>;
  response: z.ZodType<any, any, any>;
  timeoutMs?: number;
}

export interface Ctx {
  db: LibSQLDatabase<any>;
  blobs: BlobStore;
  executePrivileged(
    contract: PrivilegedContract,
    args: unknown,
  ): Promise<any>;
  invalidateQueries(): void;
}

export interface ActionDef {
  description: string;
  request: z.ZodType<any, any, any>;
  response: z.ZodType<any, any, any>;
  privileged?: unknown[];
  handler: (ctx: Ctx, args: any) => Promise<any>;
}

export type ActionsModule = Record<string, ActionDef>;

export function defineAction<
  R extends z.ZodType,
  S extends z.ZodType,
>(def: {
  description: string;
  request: R;
  response: S;
  privileged?: unknown[];
  // Os args do handler são os valores JÁ VALIDADOS (tipo de saída do
  // schema): campos com .default() chegam preenchidos, nunca undefined.
  handler: (ctx: Ctx, args: z.output<R>) => Promise<z.output<S>>;
}): {
  description: string;
  request: R;
  response: S;
  privileged?: unknown[];
  handler: (ctx: Ctx, args: z.output<R>) => Promise<z.output<S>>;
} {
  return def;
}

export function definePrivilegedContracts<
  const C extends Record<string, PrivilegedContract>,
>(contracts: C): C {
  return contracts;
}

export function definePrivilegedHandlers<
  const C extends Record<string, PrivilegedContract>,
  H extends Record<keyof C, (args: any) => Promise<any>>,
>(contracts: C, handlers: H): H {
  void contracts;
  return handlers;
}
