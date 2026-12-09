// Substituto local de `@hatch/space-sdk/client` — só o que o PK Garagem usa.
//
// - `createActionClient` virou um cliente fetch direto: cada ação é um
//   POST em `/api/<nome-da-ação>` com o corpo em JSON. O servidor responde
//   `{ ok: true, data }` ou `{ ok: false, error }`. Os tipos das ações vêm
//   direto dos schemas zod de `server/src/actions.ts`, como antes.
// - `spaceQueryClient` é um QueryClient comum do TanStack Query.
// - `SafeAreaTopScrim` reserva o espaço do notch no topo (antes era o SDK
//   que fazia isso); `fileToBase64` e `setFailureNoticeText` são os mesmos
//   utilitários de antes, reimplementados aqui.

import { QueryClient } from "@tanstack/react-query";
import { createElement } from "react";
import type { z } from "zod";
import type { ActionDef } from "./index";

export const spaceQueryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, staleTime: 30_000 },
  },
});

type FailureNoticeFn = (error: unknown, message: string) => string;

let failureNoticeFn: FailureNoticeFn | null = null;

export function setFailureNoticeText(fn: FailureNoticeFn): void {
  failureNoticeFn = fn;
}

export function applyFailureNotice(error: unknown, message: string): string {
  return failureNoticeFn ? failureNoticeFn(error, message) : message;
}

export async function fileToBase64(
  file: File | Blob,
): Promise<{ dataBase64: string; mimeType: string }> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return {
    dataBase64: btoa(binary),
    mimeType: file.type || "application/octet-stream",
  };
}

export function SafeAreaTopScrim({
  backgroundColor,
}: {
  backgroundColor?: string;
}): React.ReactElement {
  return createElement("div", {
    "aria-hidden": true,
    style: {
      height: "env(safe-area-inset-top, 0px)",
      backgroundColor: backgroundColor ?? "#111111",
    },
  });
}

type ActionFn<D> = D extends {
  request: infer RQ extends z.ZodType;
  response: infer RS extends z.ZodType;
}
  ? (args: z.input<RQ>) => Promise<z.output<RS>>
  : never;

export function createActionClient<
  T extends Record<string, ActionDef>,
>(): { [K in keyof T]: ActionFn<T[K]> } {
  const handler: ProxyHandler<object> = {
    get(_target, prop) {
      if (typeof prop !== "string") return undefined;
      return async (args: Record<string, unknown> = {}) => {
        let res: Response;
        try {
          res = await fetch(`/api/${prop}`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(args ?? {}),
          });
        } catch (e) {
          throw new Error(
            applyFailureNotice(
              e,
              e instanceof Error ? e.message : "Falha de rede.",
            ),
          );
        }
        let payload: {
          ok?: boolean;
          data?: unknown;
          error?: unknown;
        } | null = null;
        try {
          const parsed: unknown = await res.json();
          if (parsed !== null && typeof parsed === "object") {
            payload = parsed as {
              ok?: boolean;
              data?: unknown;
              error?: unknown;
            };
          }
        } catch {
          payload = null;
        }
        const data =
          payload !== null && res.ok && payload.ok === true
            ? payload.data
            : undefined;
        if (data === undefined) {
          const msg =
            payload !== null &&
            typeof payload.error === "string" &&
            payload.error
              ? payload.error
              : `Erro do servidor (HTTP ${res.status}).`;
          throw new Error(applyFailureNotice(null, msg));
        }
        return data;
      };
    },
  };
  return new Proxy({}, handler) as {
    [K in keyof T]: ActionFn<T[K]>;
  };
}

export type ApiResponse<Api, Name extends keyof Api> =
  Api[Name] extends (args: any) => Promise<infer R> ? R : never;

export type ApiRequest<Api, Name extends keyof Api> =
  Api[Name] extends (args: infer P) => unknown ? P : never;
