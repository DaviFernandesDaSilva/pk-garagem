// Tipos do bundle gerado `api/_handler.js` (build: `bun run build:api`,
// a partir de `server/src/http-handler.ts`). O .js é gerado a cada build
// e não vai pro Git; este .d.ts é o que o typecheck enxerga.
export declare function handleHttpRequest(req: Request): Promise<Response>;
