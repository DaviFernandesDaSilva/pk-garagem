// Entrypoint serverless da Vercel.
//
// A Vercel transforma cada arquivo de `api/` numa função. Esta é a única
// função do projeto: os rewrites do `vercel.json` mandam `/api/*` e
// `/blobs/*` pra cá, e o front compilado (`client/dist/`) é servido como
// arquivo estático. O handler em si é o mesmo do servidor do PC
// (`server/src/http-handler.ts`), no formato web `fetch` que a Vercel
// aceita no runtime Node.js.
//
// ATENÇÃO: importa o bundle `./_handler.js`, gerado no build
// (`bun run build:api`), e NÃO `../server/src/http-handler` direto.
// O runtime Node da Vercel não resolve import relativo sem extensão
// (ERR_MODULE_NOT_FOUND — foi o HTTP 500 do primeiro deploy) e o shim
// `@hatch/space-sdk` é TypeScript puro; o bundle elimina os dois
// problemas de uma vez, virando um único JS autossuficiente.

import { handleHttpRequest } from "./_handler.js";

export default {
  fetch(request: Request): Promise<Response> {
    return handleHttpRequest(request);
  },
};
