// Entrypoint serverless da Vercel.
//
// A Vercel transforma cada arquivo de `api/` numa função. Esta é a única
// função do projeto: os rewrites do `vercel.json` mandam `/api/*` e
// `/blobs/*` pra cá, e o front compilado (`client/dist/`) é servido como
// arquivo estático. O handler em si é o mesmo do servidor do PC
// (`server/src/http-handler.ts`), no formato web `fetch` que a Vercel
// aceita no runtime Node.js.

import { handleHttpRequest } from "../server/src/http-handler";

export default {
  fetch(request: Request): Promise<Response> {
    return handleHttpRequest(request);
  },
};
