// Google Drive no projeto standalone: fala direto com a API REST do Google
// Drive usando OAuth 2.0 (client_id + client_secret + refresh_token).
//
// Como configurar (só precisa fazer uma vez):
// 1. No Google Cloud Console, crie um projeto e um cliente OAuth do tipo
//    "Aplicativo para computador" (Desktop app) e ative a API do Google Drive.
// 2. Rode `bun run drive:token` e siga as instruções — ele imprime o
//    refresh_token no final.
// 3. Copie os três valores pro `.env` (veja o `.env.example`).
//
// Sem essas variáveis, o backup pro Drive fica indisponível e o sistema
// avisa isso na aba Backups — o download do backup em JSON continua
// funcionando normalmente. Nenhuma credencial é inventada ou embutida aqui.

const DRIVE_FOLDER_NAME = "PK Garagem - Backups";

function driveEnv(): {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  folderId: string | null;
} | null {
  const clientId = process.env.GOOGLE_DRIVE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_DRIVE_CLIENT_SECRET?.trim();
  const refreshToken = process.env.GOOGLE_DRIVE_REFRESH_TOKEN?.trim();
  if (!clientId || !clientSecret || !refreshToken) return null;
  return {
    clientId,
    clientSecret,
    refreshToken,
    folderId: process.env.GOOGLE_DRIVE_FOLDER_ID?.trim() || null,
  };
}

export function isDriveConfigured(): boolean {
  return driveEnv() !== null;
}

let cachedToken: { accessToken: string; expiresAt: number } | null = null;

async function getAccessToken(): Promise<string> {
  const env = driveEnv();
  if (!env) {
    throw new Error(
      "O Google Drive não está configurado. Configure GOOGLE_DRIVE_CLIENT_ID, GOOGLE_DRIVE_CLIENT_SECRET e GOOGLE_DRIVE_REFRESH_TOKEN no .env (veja o README).",
    );
  }
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) {
    return cachedToken.accessToken;
  }
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.clientId,
      client_secret: env.clientSecret,
      refresh_token: env.refreshToken,
      grant_type: "refresh_token",
    }),
  });
  if (!res.ok) {
    cachedToken = null;
    throw new Error(
      "Não foi possível renovar o acesso ao Google Drive. Confira o refresh_token no .env (rode `bun run drive:token` de novo se precisar).",
    );
  }
  const data = (await res.json()) as {
    access_token?: unknown;
    expires_in?: unknown;
  };
  if (typeof data.access_token !== "string") {
    throw new Error("O Google não devolveu um token de acesso válido.");
  }
  const expiresIn =
    typeof data.expires_in === "number" ? data.expires_in : 3600;
  cachedToken = {
    accessToken: data.access_token,
    expiresAt: Date.now() + expiresIn * 1000,
  };
  return cachedToken.accessToken;
}

async function driveFetch(
  path: string,
  init: RequestInit = {},
): Promise<unknown> {
  const token = await getAccessToken();
  const res = await fetch(`https://www.googleapis.com${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      ...(init.headers ?? {}),
    },
  });
  if (res.status === 401) {
    cachedToken = null;
    throw new Error(
      "O acesso ao Google Drive expirou. Tente de novo; se persistir, gere um novo refresh_token com `bun run drive:token`.",
    );
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(
      `O Google Drive respondeu com erro (HTTP ${res.status}). ${text.slice(0, 200)}`,
    );
  }
  return (await res.json()) as unknown;
}

export async function driveStatus(): Promise<{ connected: boolean }> {
  if (!isDriveConfigured()) return { connected: false };
  try {
    await driveFetch("/drive/v3/about?fields=user");
    return { connected: true };
  } catch {
    return { connected: false };
  }
}

async function ensureDriveFolder(): Promise<{ id: string; name: string }> {
  const env = driveEnv();
  if (env?.folderId) {
    return { id: env.folderId, name: DRIVE_FOLDER_NAME };
  }
  const query =
    `name = '${DRIVE_FOLDER_NAME}' and ` +
    `mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const list = (await driveFetch(
    `/drive/v3/files?q=${encodeURIComponent(query)}&fields=files(id,name)&pageSize=5`,
  )) as { files?: Array<{ id?: unknown; name?: unknown }> };
  const first = list.files?.[0];
  if (first && typeof first.id === "string") {
    return {
      id: first.id,
      name: typeof first.name === "string" ? first.name : DRIVE_FOLDER_NAME,
    };
  }
  const created = (await driveFetch("/drive/v3/files", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name: DRIVE_FOLDER_NAME,
      mimeType: "application/vnd.google-apps.folder",
      parents: ["root"],
    }),
  })) as { id?: unknown };
  if (typeof created.id !== "string") {
    throw new Error("Não foi possível criar a pasta de backups no Google Drive.");
  }
  return { id: created.id, name: DRIVE_FOLDER_NAME };
}

export async function uploadBackupToDrive(args: {
  fileName: string;
  contentBase64: string;
}): Promise<{
  fileId: string;
  fileName: string;
  folderId: string;
  folderName: string;
  webViewLink: string | null;
}> {
  if (!isDriveConfigured()) {
    throw new Error(
      "O Google Drive não está conectado. Conecte a conta do Google no .env e tente de novo.",
    );
  }
  const folder = await ensureDriveFolder();
  const token = await getAccessToken();
  const boundary = `pk-garagem-${Date.now()}`;
  const metadata = JSON.stringify({
    name: args.fileName,
    mimeType: "application/json",
    parents: [folder.id],
  });
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Type: application/json\r\n\r\n`),
    Buffer.from(args.contentBase64, "base64"),
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const res = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink",
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": `multipart/related; boundary=${boundary}`,
        "content-length": String(body.length),
      },
      body,
    },
  );
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(
      `O Google Drive não confirmou o envio do backup (HTTP ${res.status}). ${text.slice(0, 200)}`,
    );
  }
  const uploaded = (await res.json()) as {
    id?: unknown;
    webViewLink?: unknown;
  };
  if (typeof uploaded.id !== "string") {
    throw new Error("O Google Drive não confirmou o envio do backup.");
  }
  return {
    fileId: uploaded.id,
    fileName: args.fileName,
    folderId: folder.id,
    folderName: folder.name,
    webViewLink:
      typeof uploaded.webViewLink === "string" ? uploaded.webViewLink : null,
  };
}
