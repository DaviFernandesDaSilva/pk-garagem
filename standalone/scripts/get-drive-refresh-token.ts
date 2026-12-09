// Gera o refresh_token do Google Drive para o backup automático.
//
// Passos antes de rodar:
// 1. No Google Cloud Console (console.cloud.google.com), crie um projeto.
// 2. Em "APIs e serviços" > "Biblioteca", ative a "Google Drive API".
// 3. Em "APIs e serviços" > "Credenciais" > "Criar credenciais" >
//    "ID do cliente OAuth", escolha o tipo "Aplicativo para computador"
//    (Desktop app) e crie. Copie o ID e o segredo pro `.env`:
//    GOOGLE_DRIVE_CLIENT_ID e GOOGLE_DRIVE_CLIENT_SECRET.
// 4. Rode `bun run drive:token`, abra o link impresso, faça login com a
//    conta do Google que vai receber os backups e autorize o acesso.
//    O navegador vai voltar pra http://127.0.0.1 com um código — o script
//    captura o código sozinho e imprime o refresh_token no final.
// 5. Copie o refresh_token pro `.env` como GOOGLE_DRIVE_REFRESH_TOKEN.
//
// O token de atualização não expira sozinho (só se for revogado); guarde
// o `.env` como um documento sensível — quem tiver esses três valores
// consegue enviar arquivos pro seu Drive.

import { createServer } from "node:http";

const clientId = process.env.GOOGLE_DRIVE_CLIENT_ID?.trim();
const clientSecret = process.env.GOOGLE_DRIVE_CLIENT_SECRET?.trim();

if (!clientId || !clientSecret) {
  console.error(
    "Falta GOOGLE_DRIVE_CLIENT_ID e/ou GOOGLE_DRIVE_CLIENT_SECRET no .env.\n" +
      "Crie o cliente OAuth no Google Cloud Console (tipo \"Aplicativo para computador\") e preencha o .env antes de rodar de novo.",
  );
  process.exit(1);
}

const scope = "https://www.googleapis.com/auth/drive.file";

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  const code = url.searchParams.get("code");
  const error = url.searchParams.get("error");
  if (error) {
    res.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
    res.end(`Autorização negada ou erro: ${error}`);
    console.error(`\nO Google devolveu um erro: ${error}`);
    process.exit(1);
  }
  if (!code) {
    res.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
    res.end("Faltou o código de autorização.");
    return;
  }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(
    "<h1>Autorizado!</h1><p>Pode fechar esta aba e voltar pro terminal.</p>",
  );
  server.close();
  const redirectUri = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
    });
    const data = (await tokenRes.json()) as {
      refresh_token?: unknown;
      error?: unknown;
      error_description?: unknown;
    };
    if (!tokenRes.ok || typeof data.refresh_token !== "string") {
      console.error(
        `\nFalha ao trocar o código por tokens: ${String(data.error ?? tokenRes.status)} — ${String(data.error_description ?? "")}`,
      );
      process.exit(1);
    }
    console.log("\nPronto! Copie esta linha pro seu .env:\n");
    console.log(`GOOGLE_DRIVE_REFRESH_TOKEN=${data.refresh_token}\n`);
  } catch (e) {
    console.error(
      "\nErro de rede ao trocar o código:",
      e instanceof Error ? e.message : e,
    );
    process.exit(1);
  }
});

server.listen(0, "127.0.0.1", () => {
  const port = (server.address() as { port: number }).port;
  const redirectUri = `http://127.0.0.1:${port}`;
  const authUrl =
    "https://accounts.google.com/o/oauth2/v2/auth?" +
    new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope,
      access_type: "offline",
      prompt: "consent",
    });
  console.log("\nAbra este link no navegador e autorize o acesso:\n");
  console.log(authUrl);
  console.log("\nAguardando a autorização (não feche este terminal)...");
});
