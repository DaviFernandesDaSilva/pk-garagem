# PK Auto Center — versão standalone

Sistema web da **PK Auto Center** (oficina em Russas – CE): clientes, veículos,
ordens de serviço com PDF, relatórios e backups. Esta é a versão **standalone**,
que roda fora do Muse num PC comum, com **Bun + TypeScript + React**.

> A versão que roda dentro do Muse continua separada e intacta — esta pasta é
> uma adaptação paralela do mesmo código, sem a dependência interna do Muse.

## Como rodar no PC

Pré-requisito: [Bun](https://bun.sh) instalado. No Windows, num PowerShell:

```powershell
irm bun.sh/install.ps1 | iex
```

Depois feche e reabra o terminal e, dentro desta pasta:

```powershell
bun install
bun run dev
```

Abra **http://localhost:3000** no navegador.

- `bun run dev` — compila o front e sobe o servidor com recarregamento
  automático (ao salvar um arquivo do front, ele recompila sozinho).
- `bun run start` — sobe o servidor em modo produção (sem ficar observando
  arquivos).
- `bun run build` — gera o front em `client/dist/` e o servidor em
  `dist/server.js`.
- `bun run typecheck` — verificação de tipos do front e do servidor.

Na primeira vez que abrir, o sistema pede para **criar os usuários**
(primeiro acesso). Não existe senha padrão: crie os administradores
(Kerginaldo e Davi) com senhas fortes de pelo menos 8 caracteres. Depois é
só tocar no nome e digitar a senha para entrar.

## O que tem aqui

- **Front React** (`client/src/App.tsx`) — as mesmas telas da versão do Muse:
  Início, Clientes, Veículos, Ordens de Serviço, Relatórios, Configurações,
  Usuários e Permissões e Backups. Visual vermelho/preto, fonte Barlow
  auto-hospedada (sem depender de internet para carregar a fonte).
- **Servidor Bun** (`server/index.ts`) — serve o front e uma API HTTP JSON
  (`POST /api/<ação>`) com as mesmas operações da versão do Muse: login e
  sessão, CRUD de clientes/veículos/ordens, relatórios, export/import de
  backup e upload para o Google Drive.
- **Banco SQLite com Drizzle** (`drizzle/0001–0010.sql`) — criado
  automaticamente na primeira execução em `./data/pk-garagem.db`
  (não vai para o Git). As migrations são aplicadas sozinhas na subida.
- **PWA** — manifest e ícones próprios (`client/manifest.webmanifest`,
  `client/icon-*.png`): dá para "Adicionar à tela inicial" no celular e abrir
  como aplicativo.
- **PDF da ordem de serviço** — preto e branco, no modelo do documento em
  Writer que a oficina já usava.
- **WhatsApp** — botão "Enviar no WhatsApp" na ordem: tenta compartilhar o
  PDF + a mensagem pronta ("Segue a ordem de serviço nº X, total R$ Y") de
  uma vez; se o aparelho não suportar, baixa o PDF e abre a conversa do
  cliente com o texto pronto.

## Regras de negócio preservadas

- **Peças são repassadas sem acréscimo**: o ganho da oficina é a **mão de
  obra**. O resumo da tela inicial mostra o resultado do mês em mão de obra,
  com o total movimentado (peças + mão de obra) em linha separada.
- **Senha**: troca só por administrador e exige a senha atual; usuário comum
  não troca nem a própria senha.
- **Excluir ordem é difícil de propósito** (estilo GitHub): só na tela de
  detalhes, pedindo para digitar o número da ordem; tem desfazer por 10
  segundos (ou Ctrl+Z).
- **Permissões no servidor**: cada usuário tem 11 permissões (criar/editar/
  excluir/cancelar ordem, cliente, veículo e configurações). O servidor
  recusa a ação mesmo que alguém chame a API direto.
- **Validação**: telefone no formato (88) 99999-0000, placa ABC-1234 ou
  Mercosul ABC1D23, ano válido; ordem vazia não salva; valor "1.000" é lido
  como R$ 1.000,00 (e não R$ 1,00).

## Banco de dados: local ou Turso

Por padrão usa SQLite local (`./data/pk-garagem.db`). Para usar o **Turso**
(SQLite na nuvem — o mesmo que a migração para a Vercel vai usar), copie
`.env.example` para `.env` e preencha:

```env
TURSO_DATABASE_URL=libsql://seu-banco.turso.io
TURSO_AUTH_TOKEN=seu-token
```

O banco é criado/migrado sozinho na primeira subida, local ou no Turso.

## Backup

Na aba **Backups** (só administradores):

- **Baixar backup completo** — arquivo JSON com configurações, clientes,
  veículos, ordens (peças e mão de obra) e usuários (papel e permissões).
  **Não contém senhas nem hashes** — guarde esse arquivo num lugar seguro.
- **Restaurar backup** — reinsere só o que estiver faltando, com os mesmos
  ids e números; não apaga nem sobrescreve nada do que já existe. Usuários e
  senhas não são restaurados (o backup não guarda senhas).
- **Salvar no Drive agora** — envia o JSON para a pasta
  "PK Garagem - Backups" no Google Drive (precisa das credenciais abaixo).
- **Backup automático** — diário ou semanal (semanal só envia às
  segundas-feiras). O servidor verifica de hora em hora e só envia quando a
  configuração da aba Backups estiver ligada.

### Google Drive (opcional)

Sem credenciais, o backup em JSON continua funcionando normalmente; só o
envio para o Drive fica indisponível (a aba Backups mostra "Drive não
conectado").

Para ligar:

1. No [Google Cloud Console](https://console.cloud.google.com/), crie um
   projeto, ative a **Google Drive API** e crie um cliente OAuth do tipo
   **Aplicativo para computador**.
2. Copie `.env.example` para `.env` e preencha
   `GOOGLE_DRIVE_CLIENT_ID` e `GOOGLE_DRIVE_CLIENT_SECRET`.
3. Rode `bun run drive:token`, abra o link que ele mostrar, autorize com a
   conta do Google que vai guardar os backups e copie o
   `GOOGLE_DRIVE_REFRESH_TOKEN` que ele imprimir para o `.env`.
4. Reinicie o servidor. A aba Backups passa a mostrar "Drive conectado".

Nunca coloque o `.env` no Git — ele já está no `.gitignore`.

## Publicar na Vercel + Turso (PWA)

O projeto já está preparado para a Vercel: `vercel.json` (build do front,
rotas `/api/*` e `/blobs/*` para a função serverless, agendador diário do
backup), `api/index.ts` (handler serverless, o mesmo do servidor do PC) e
PWA completo (manifest, ícones e service worker — o celular oferece
"Instalar aplicativo").

O passo a passo completo — criar o banco no Turso, importar o repositório
na Vercel apontando a **Root Directory** para `standalone`, configurar
`TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` e `CRON_SECRET`, migrar os dados
pelo backup JSON, instalar no celular e ligar o domínio
`pkautocenter.com.br` depois — está em **[DEPLOY-VERCEL.md](DEPLOY-VERCEL.md)**.

Na Vercel o banco é obrigatoriamente o Turso: o disco da função serverless é
temporário, então arquivo SQLite local não sobrevive lá. A logo da oficina
fica guardada no próprio banco (tabela `blob_store`), pelo mesmo motivo.

## Estrutura

```text
client/                  Front React (App.tsx, api.ts, pdf.ts, tema, fontes)
  src/assets/fonts/      Barlow auto-hospedada (16 arquivos .woff2)
  icon-*.png             Ícones do PWA
  manifest.webmanifest   Nome do app (dinâmico, das Configurações), tema preto/vermelho
server/
  index.ts               Servidor Bun: estático + API /api/<ação> + agendador
  src/actions.ts         Todas as ações (login, CRUD, relatórios, backup)
  src/schema.ts          Tabelas (Drizzle)
  src/db.ts              Conexão libsql (Turso web ou SQLite local) + migrations
  src/migrations.ts      Migrations embutidas (gerado de drizzle/)
  src/http-handler.ts    Handler HTTP compartilhado (PC e Vercel)
  src/router.ts          Validação (zod) e despacho das ações
  src/ctx.ts             Contexto das ações (db, blobs, Drive)
  src/blobs.ts           Logos: guardadas no banco (blob_store)
  src/drive.ts           Google Drive via API REST (fetch, sem googleapis)
  src/privileged-contracts.ts  Contratos do Drive
sdk/                     Substituto local do @hatch/space-sdk (só para esta
                         versão standalone; o SDK original só existe no Muse)
scripts/
  build-client.ts        Build do front com bun build + Tailwind
  get-drive-refresh-token.ts  Gera o refresh_token do Google Drive
api/index.ts             Entrypoint serverless da Vercel (mesmo handler do PC)
vercel.json              Build, rotas, cron do backup e headers do PWA
DEPLOY-VERCEL.md         Passo a passo do deploy (Turso + Vercel + PWA)
drizzle/                 Migrations SQL 0001–0010
```

## O que foi adaptado em relação à versão do Muse

- O pacote `@hatch/space-sdk` (que só existe dentro do Muse) foi substituído
  por um shim local em `sdk/`: `defineAction`/`Ctx` no servidor e
  `createActionClient`/`spaceQueryClient` no cliente, com a mesma API.
- A macro `actionFields` virou um objeto estático em
  `client/src/fields.ts` (mesmos limites dos schemas do servidor).
- O build do front (`build.mjs` do SDK) virou `scripts/build-client.ts`
  (`bun build` + `bun-plugin-tailwind`).
- O upload para o Drive (que no Muse usava um comando interno) virou
  `server/src/drive.ts`, com a API REST oficial do Google e credenciais via
  `.env`.
- O banco passou a ser Drizzle + `@libsql/client`: SQLite local por padrão,
  Turso via variáveis de ambiente.

Nada da lógica de negócio mudou: as ações, os schemas, as migrations, o PDF
e as telas são os mesmos da versão do Muse.
