# PK Auto Center na Vercel + Turso (PWA)

Este guia coloca o sistema no ar num endereço próprio, com o banco de dados
no **Turso** (SQLite na nuvem) e o site na **Vercel**. Depois do deploy, o
celular oferece **"Instalar aplicativo"** e o sistema vira um ícone na tela
inicial (PWA), sem depender do Muse.

O projeto já está preparado: `vercel.json` (build, rotas e agendador),
`api/index.ts` (função serverless, que importa o bundle `api/_handler.js`
gerado automaticamente no build por `bun run build:api` — não precisa
commitar esse arquivo), manifest/ícones/service worker do PWA e
leitura das variáveis do Turso. Você só precisa criar as contas e colar as
chaves — **nunca coloque token ou senha no código nem no GitHub**.

> ⚠️ **Primeiro acesso:** assim que o deploy terminar, abra o endereço e
> cadastre os usuários **na hora**, antes de passar o link pra qualquer
> pessoa. Com o banco vazio, quem abrir primeiro consegue criar os usuários.

---

## 1. Criar o banco no Turso

1. Entre em [turso.tech](https://turso.tech) e crie a conta (dá pra entrar
   com a conta do GitHub).
2. Clique em **Create Database** (criar banco).
   - Nome: `pk-garagem`
   - Região: a mais perto de Russas que estiver disponível (São Paulo, se
     aparecer).
3. Abra o banco criado e copie a **URL** dele — é algo como
   `libsql://pk-garagem-...turso.io`.
4. Crie um **token** de acesso do banco (na tela do banco, procure por
   **Tokens** / **Create Token**) e copie o token gerado. Ele só aparece uma
   vez — guarde num lugar seguro até colar na Vercel.

Guarde os dois valores:

| Valor | Vai virar a variável |
|---|---|
| URL do banco (`libsql://...`) | `TURSO_DATABASE_URL` |
| Token do banco | `TURSO_AUTH_TOKEN` |

Não precisa criar tabela nenhuma na mão: na primeira requisição o sistema
aplica todas as migrations sozinho.

## 2. Criar o projeto na Vercel

1. Entre em [vercel.com](https://vercel.com) e crie a conta com o **GitHub**
   (a mesma conta do repositório `pk-garagem`).
2. Clique em **Add New → Project** e importe o repositório
   **`DaviFernandesDaSilva/pk-garagem`**.
3. Na tela de configuração do projeto, ajuste:
   - **Root Directory**: clique em **Edit** e escolha a pasta
     **`standalone`** ← este é o passo mais importante; sem ele a Vercel
     tenta publicar a raiz do repositório, que é a versão do Muse.
   - **Framework Preset**: `Other` (o `vercel.json` da pasta já define
     build, pasta de saída e rotas — não precisa mexer nos comandos).
4. Antes de clicar em Deploy, abra **Environment Variables** e adicione:

   | Nome | Valor |
   |---|---|
   | `TURSO_DATABASE_URL` | a URL copiada do Turso (passo 1) |
   | `TURSO_AUTH_TOKEN` | o token copiado do Turso (passo 1) |
   | `CRON_SECRET` | uma senha longa inventada por você (ex.: 30+ caracteres misturados) — protege o backup automático |

   Marque os ambientes **Production**, **Preview** e **Development** (ou
   pelo menos Production).
5. Clique em **Deploy** e espere o build terminar (alguns minutos).
6. Abra o endereço que a Vercel mostrar (algo como
   `pk-garagem.vercel.app`) e cadastre os usuários no primeiro acesso.

Conferência rápida: abrir `https://SEU-ENDERECO.vercel.app/api/health` no
navegador deve mostrar `{"ok":true,...}`.

## 3. Trazer os dados da versão atual (opcional)

O banco do Turso começa vazio. Para levar clientes, carros e ordens da
versão que roda hoje:

1. Na versão atual, entre como administrador → aba **Backups** →
   **Baixar backup completo** (arquivo JSON).
2. No site novo, cadastre os usuários (primeiro acesso) e entre como
   administrador → **Backups** → **Restaurar backup** → escolha o arquivo.
   Os dados entram com os mesmos números de ordem; nada é apagado.
3. Confira em **Configurações** o cabeçalho da oficina e **envie a logo de
   novo** — o backup não carrega o arquivo da logo.

Senhas não vão no backup: cada pessoa usa a senha cadastrada no passo 2.6.

## 4. Instalar como aplicativo no celular (PWA)

Com o site no ar (HTTPS), no celular de cada um:

- **Android (Chrome):** abra o endereço → menu **⋮** → **Instalar
  aplicativo** (ou "Adicionar à tela inicial"). Confirme — o ícone
  **PK Auto Center** (ou o nome salvo nas Configurações) aparece na tela inicial e abre em tela cheia, como app.
- **iPhone (Safari):** abra o endereço → botão **Compartilhar** →
  **Adicionar à Tela de Início** → **Adicionar**.

O sistema precisa de internet para ler e salvar os dados (eles ficam no
Turso). Sem internet, o aplicativo abre, mas não carrega as ordens.

## 5. Backup automático pro Google Drive (opcional)

O `vercel.json` já agenda uma chamada diária (12:00 UTC = 09:00 em Russas)
para `/api/cron/backup`, protegida pelo `CRON_SECRET`. Para o envio ao Drive
funcionar, adicione também nas variáveis da Vercel (geradas do mesmo jeito
que no PC, ver o README):

- `GOOGLE_DRIVE_CLIENT_ID`
- `GOOGLE_DRIVE_CLIENT_SECRET`
- `GOOGLE_DRIVE_REFRESH_TOKEN`
- `GOOGLE_DRIVE_FOLDER_ID` (opcional)

Depois ligue o backup automático na aba **Backups** do sistema. Sem essas
variáveis, o backup em JSON continua funcionando normalmente.

## 6. Domínio próprio `pkautocenter.com.br` (opcional, depois)

Nada aqui registra domínio automaticamente — é uma compra sua, quando
quiser (custa por volta de R$ 40/ano e pede CPF ou CNPJ do titular):

1. Registre `pkautocenter.com.br` no [Registro.br](https://registro.br).
2. Na Vercel, abra o projeto → **Settings → Domains** → adicione
   `pkautocenter.com.br` (e `www.pkautocenter.com.br`, se quiser).
3. A Vercel mostra os registros DNS para criar (geralmente um `A` e/ou um
   `CNAME`). Crie exatamente esses registros no painel do Registro.br.
4. Espere a Vercel confirmar (pode levar de minutos a algumas horas). O
   HTTPS é emitido sozinho. Depois disso, instale o PWA a partir do domínio
   novo nos celulares.

## Como atualizar depois

Todo push na branch `main` do GitHub gera um deploy novo automático na
Vercel. Se entrar uma migration nova em `drizzle/`, rode antes
`bun run generate:migrations` dentro de `standalone/` e commite o
`server/src/migrations.ts` gerado junto — é ele que a função serverless usa.

## Se algo der errado

| Sintoma | Causa provável |
|---|---|
| Build falha procurando arquivos da raiz | **Root Directory** não está como `standalone` (passo 2.3) |
| Site abre, mas login/cadastro dá erro de banco | `TURSO_DATABASE_URL`/`TURSO_AUTH_TOKEN` errados ou não aplicados em Production — confira em Settings → Environment Variables e faça **Redeploy** |
| `/api/health` não responde `ok` | Deploy incompleto ou função com erro — veja **Logs** do projeto na Vercel |
| Celular não oferece "Instalar aplicativo" | Abra pelo Chrome (Android) no endereço HTTPS final, não por link de preview; no iPhone use o Safari e "Adicionar à Tela de Início" |
| Backup automático não envia | `CRON_SECRET` ausente na Vercel, backup desligado na aba Backups, ou variáveis do Google Drive faltando |
| Logo sumiu depois da migração | Normal: envie a logo de novo em Configurações (ela fica guardada no banco) |

## Custos

Nos planos gratuitos atuais da Vercel (Hobby) e do Turso, uma oficina desse
tamanho cabe sem pagar — o uso é pequeno (texto e poucos acessos por dia).
Confira os limites vigentes nas páginas de preços antes de decidir, porque
planos mudam; o único custo certo é o domínio `.com.br`, se você registrar.
