# PK Auto Center

Oi, eu sou o **Davi Fernandes** e construí esta plataforma para a **PK
Auto Center**, a oficina do meu pai, o Kerginaldo, aqui em Russas - CE.

Antes, cada ordem de serviço era feita num documento do Writer: escrever
cliente, carro, peças e valores na mão, somar tudo e gerar o PDF para mandar
para o cliente. Funcionava, mas era fácil errar uma conta ou perder tempo
procurando uma ordem antiga. A ideia aqui foi transformar esse processo num
sistema simples, que meu pai, meu irmão e o associado dele conseguem usar no
celular sem precisar de treinamento.

Por isso eu pensei a interface **primeiro para o celular** e para quem tem
50+: botões grandes, pouca informação por tela, texto legível e o caminho
mais curto possível entre abrir o sistema e terminar uma ordem. No computador
ele também funciona, só aproveita melhor a tela maior. O visual é vermelho e
preto, que são as cores da oficina.

## O que dá para fazer

- **Clientes** — cadastro com nome, endereço e telefone, com busca também
  pelo telefone.
- **Veículos** — carros ligados ao cliente, com modelo, placa e ano.
- **Ordens de serviço** — numeração automática e sequencial. Em cada ordem
  entram as **peças** (descrição, quantidade e valor) e a **mão de obra por
  serviço** (nome e valor de cada serviço, não um valor único jogado no
  final). Subtotais e total são calculados sozinhos.
- **Peça fornecida pelo cliente** — quando o cliente traz a própria peça, é
  só marcar a caixinha: a peça continua aparecendo na ordem e no PDF como
  “(fornecido pelo cliente)”, mas o valor dela **não entra no total**.
- **Descontos em porcentagem** — dá para aplicar desconto só nas peças,
  só no total da ordem, ou nos dois ao mesmo tempo. Se o desconto for zero,
  ele nem aparece no PDF.
- **PDF da ordem** — preto e branco, no mesmo modelo que a oficina já usava,
  com a logo no topo e os dados do cabeçalho editáveis nas configurações.
  O arquivo sai com nome fácil de reconhecer, tipo
  `Ordem-001-Nome-Carro.pdf`.
- **Enviar no WhatsApp** — um botão manda o PDF junto com uma mensagem
  pronta para o cliente. Também tem o botão de compartilhar do próprio
  aparelho e o de só baixar o PDF.
- **Relatórios** — por semana, mês ou período personalizado, com quantidade
  de ordens, total movimentado e, o mais importante para a gente, o total
  de **mão de obra**.
- **Usuários e permissões** — cada pessoa entra com o próprio usuário e
  senha. Só os administradores (eu e meu pai) criam usuários, trocam senhas
  e decidem o que cada um pode fazer: criar ordem, excluir cliente, mexer
  nas configurações e por aí vai.
- **Backups** — baixar um backup completo em JSON, salvar no Google Drive e
  deixar o backup automático ligado. A restauração traz os dados de volta
  mantendo os números das ordens.

Um detalhe do negócio que o sistema respeita: meu pai **não vende peças**.
Ele compra a peça em outro lugar e repassa o valor na nota do cliente. O
ganho de verdade da oficina é a mão de obra. Então o sistema não inventa
margem nem lucro em cima de peça, e nos relatórios e na tela inicial a mão
de obra aparece como o ganho da oficina, separada do total movimentado
(peças + mão de obra).

Excluir uma ordem também é difícil de propósito: tem confirmação pedindo
para digitar o número dela, igual a excluir um repositório no GitHub, e
ainda dá para desfazer logo depois se foi engano.

## Como funciona no dia a dia

1. Cadastra o cliente (se ainda não tiver) e o carro dele.
2. Cria uma ordem nova e vai adicionando as peças conforme a nota da loja.
3. Adiciona os serviços de mão de obra com os valores.
4. Se tiver desconto, coloca a porcentagem e confere o total.
5. Salva, gera o PDF e manda no WhatsApp do cliente.

No celular, cada peça e cada serviço aparecem como uma linha simples com a
descrição e o valor; tocando na linha, ela abre para editar. Assim a tela
não vira aquela bagunça de campos empilhados.

## Como rodar no seu computador

A versão que roda fora do Muse é a pasta [`standalone/`](standalone/). Você
só precisa do [Bun](https://bun.sh) instalado. No Windows, pelo PowerShell:

```powershell
irm bun.sh/install.ps1 | iex
```

Depois feche e reabra o terminal, entre na pasta `standalone` e rode:

```bash
bun install
bun run dev
```

Abra **http://localhost:3000** no navegador. Na primeira vez, o sistema pede
para criar os usuários administradores — não existe senha padrão, então
crie com uma senha forte e **não compartilhe o endereço antes disso** se ele
estiver acessível para outras pessoas.

Outros comandos úteis, sempre dentro de `standalone/`:

| Comando | O que faz |
| --- | --- |
| `bun run dev` | Compila o front e sobe o servidor com recarregamento automático |
| `bun run start` | Sobe o servidor em modo produção |
| `bun run build` | Gera o front em `client/dist/` e o servidor em `dist/server.js` |
| `bun run typecheck` | Confere os tipos do front e do servidor |

### Banco de dados e variáveis de ambiente

Rodando no PC, você não precisa configurar nada: o banco é um SQLite local
criado sozinho na primeira execução, em `standalone/data/pk-garagem.db`, já
com todas as migrações aplicadas.

Se quiser usar o **Turso** (SQLite na nuvem) ou ligar o backup no Google
Drive, copie `standalone/.env.example` para `standalone/.env` e preencha só
o que for usar. As principais variáveis são:

- `PORT` — porta do servidor local (padrão: `3000`)
- `TURSO_DATABASE_URL` e `TURSO_AUTH_TOKEN` — endereço e token do banco no
  Turso (obrigatórios no deploy da Vercel)
- `CRON_SECRET` — senha longa inventada por você para proteger o backup
  automático na Vercel
- `GOOGLE_DRIVE_*` — credenciais opcionais do backup no Google Drive

Token e senha nunca vão para o código nem para o GitHub. O arquivo `.env`
fica só na sua máquina (ou nas variáveis de ambiente da Vercel).

## Colocar no ar: Vercel + Turso

Para a oficina usar de verdade, a ideia é hospedar o sistema num endereço
próprio: o site na **Vercel** e o banco no **Turso**. Resumindo:

1. Crie uma conta no [Turso](https://turso.tech), crie um banco (região de
   São Paulo, se tiver) e guarde a **URL** e o **token** dele.
2. Crie uma conta na [Vercel](https://vercel.com) com o GitHub e importe
   este repositório.
3. Na configuração do projeto, coloque **Root Directory = `standalone`**.
   Esse é o passo que todo mundo erra: sem ele, a Vercel tenta publicar a
   raiz do repositório, que é a versão do Muse, e o build quebra.
4. Em **Environment Variables**, adicione `TURSO_DATABASE_URL`,
   `TURSO_AUTH_TOKEN` e `CRON_SECRET`.
5. Clique em **Deploy**, abra o endereço gerado e cadastre os usuários na
   hora, antes de passar o link para alguém.

O passo a passo completo, incluindo como trazer os dados atuais pelo backup
JSON, ligar o backup automático e, um dia, apontar um domínio próprio, está
em [`standalone/DEPLOY-VERCEL.md`](standalone/DEPLOY-VERCEL.md).

## Instalar como aplicativo no celular (PWA)

Com o sistema publicado num endereço HTTPS, ele vira um **PWA**: instala na
tela inicial como um aplicativo, com ícone próprio e tela cheia, sem passar
pela loja de aplicativos.

- **Android (Chrome):** abra o endereço → menu **⋮** → **Instalar
  aplicativo** (ou “Adicionar à tela inicial”) → confirme.
- **iPhone (Safari):** abra o endereço → botão **Compartilhar** →
  **Adicionar à Tela de Início** → **Adicionar**.

Só não confunda: PWA não significa funcionar sem internet. Os dados ficam
no banco na nuvem, então para carregar e salvar ordens o celular precisa de
conexão. Sem internet o aplicativo abre, mas não busca as informações.

## Estrutura do repositório

Este repositório tem duas versões do mesmo sistema, e vale entender a
diferença antes de tentar rodar qualquer coisa:

```
.
├── client/       # Front-end React da versão do Muse
├── server/       # Back-end da versão do Muse
├── drizzle/      # Migrações do banco da versão do Muse
└── standalone/   # Versão independente: roda no PC e na Vercel
    ├── client/   # Front-end React (mesmas telas)
    ├── server/   # Servidor Bun + API JSON
    ├── api/      # Entrada serverless para a Vercel
    └── drizzle/  # Migrações do banco
```

- A **raiz** é a versão que roda dentro do **Muse**, onde o sistema nasceu.
  Ela depende do pacote `@hatch/space-sdk`, que só existe lá dentro. Sendo
  bem direto: **rodar `bun install` na raiz, fora do Muse, vai dar erro**
  (`ENOENT` procurando o `@hatch/space-sdk`). Não é bug do seu computador,
  é que essa versão não foi feita para rodar sozinha.
- A pasta **`standalone/`** é a versão independente, sem essa dependência:
  servidor Bun próprio, API JSON, Drizzle com SQLite local ou Turso, PWA e
  configuração pronta para a Vercel. É ela que você roda no PC e publica.

Toda atualização do sistema é feita nas duas versões, para nenhuma ficar
para trás.

## Tecnologias

- **TypeScript** no front e no back
- **React** nas telas
- **Bun** como ambiente de execução e build
- **Drizzle + SQLite/libsql** no banco (local ou Turso)
- **jsPDF** para gerar o PDF da ordem
- **Tailwind CSS** e fonte **Barlow** auto-hospedada no visual

## O que nunca vai para o GitHub

- `app.db` e `standalone/data/` — o banco com clientes, ordens e senhas
  reais da oficina.
- `.env` e qualquer token ou credencial (Turso, Google Drive, Vercel).

Para levar os dados de um lugar para outro, use o backup JSON da aba
**Backups** dentro do sistema. Ele não carrega senhas, então cada usuário
continua com a senha cadastrada no destino.

---

É isso. Não é um sistema genérico de oficina para vender para qualquer um:
é a ferramenta que eu fiz para o meu pai trabalhar sem depender de documento
solto e conta feita na mão. Se um dia a PK Auto Center crescer e precisar de
mais, a gente evolui daqui.

— Davi Fernandes
