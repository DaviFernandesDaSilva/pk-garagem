// Roteador HTTP das ações: cada ação do `server/src/actions.ts` vira um
// POST em `/api/<nome-da-ação>` com o corpo em JSON. A entrada é validada
// com o schema zod da ação antes de rodar o handler, e a saída também é
// conferida — erro de validação ou de regra de negócio volta como
// `{ ok: false, error }` com a mensagem em pt-BR que a tela já exibe.

import type { ActionDef } from "@hatch/space-sdk";
import { Actions } from "./actions";
import { createCtx } from "./ctx";

export async function handleApiAction(
  name: string,
  body: unknown,
): Promise<{ status: number; payload: unknown }> {
  const action = (Actions as Record<string, ActionDef>)[name];
  if (!action) {
    return {
      status: 404,
      payload: { ok: false, error: "Ação não encontrada." },
    };
  }
  const parsed = action.request.safeParse(body ?? {});
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return {
      status: 400,
      payload: {
        ok: false,
        error: first?.message ?? "Dados inválidos.",
      },
    };
  }
  try {
    const data = await action.handler(createCtx(), parsed.data);
    const checked = action.response.safeParse(data);
    if (!checked.success) {
      return {
        status: 500,
        payload: { ok: false, error: "Resposta inválida do servidor." },
      };
    }
    return { status: 200, payload: { ok: true, data: checked.data } };
  } catch (e) {
    return {
      status: 200,
      payload: {
        ok: false,
        error: e instanceof Error ? e.message : "Erro desconhecido.",
      },
    };
  }
}
