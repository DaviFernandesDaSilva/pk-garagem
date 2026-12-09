# PK Garagem

Sistema web para a oficina **PK Garagem**, em Russas - CE. Organiza clientes,
carros, ordens de serviço e relatórios — e gera o PDF da ordem de serviço no
modelo que a oficina já usava no papel.

## O que o sistema faz

- **Clientes:** cadastro com nome, endereço e telefone.
- **Veículos:** carros vinculados ao cliente, com modelo, placa e ano.
- **Ordens de serviço:** numeração automática, peças (descrição, quantidade e
  valor) e mão de obra (serviço e valor), com subtotais e total automáticos.
- **PDF da ordem:** preto e branco, no modelo da oficina, com opção de enviar
  no WhatsApp do cliente com mensagem pronta.
- **Relatórios:** semana e mês, com total de mão de obra (o ganho da oficina),
  quantidade de ordens e total movimentado.
- **Usuários e permissões:** só os administradores (Kerginaldo e Davi) criam
  usuários, trocam senhas e definem permissões. Excluir ordem exige digitar o
  número dela, com opção de desfazer por 10 segundos.
- **Backups:** baixar backup completo em JSON, salvar no Google Drive e backup
  automático agendado.

## Modelo de negócio

O pai do Davi não vende peças: ele compra as peças em outro lugar e repassa
o valor na nota do cliente. O ganho real da oficina é a **mão de obra**. Por
isso o sistema não aplica margem, desconto ou lucro sobre peças.

## Tecnologias

- **TypeScript** no front e no back
- **React** no front
- **Bun** como ambiente de execução
- **Drizzle + SQL** para o banco de dados (migrações em `drizzle/`)
- **jsPDF** para gerar o PDF da ordem de serviço

## Estrutura

```
client/        # Front-end React (telas, PDF, PWA)
server/src/    # Back-end: ações do servidor (login, ordens, permissões, backup)
drizzle/       # Migrações do banco de dados
```

## Como rodar

```bash
bun install
bun run dev
```

## Arquivos que não estão neste repositório

- `app.db` — o banco de dados com os clientes, ordens e senhas reais. Nunca
  vai para o GitHub. Use o backup JSON da aba **Backups** dentro do sistema.
- `client/src/assets/fonts/*.woff2` — fontes **Barlow** auto-hospedadas
  (16 arquivos). O envio para o GitHub só aceita arquivos de texto, então elas
  ficaram de fora. Para restaurar, baixe a Barlow no Google Fonts e coloque os
  `.woff2` em `client/src/assets/fonts/` (os nomes estão em
  `client/src/fonts.css`).
- `client/icon-*.png` e `icon.webp` — ícones do PWA (binários, mesmo motivo).

## Planos futuros

- Migrar a hospedagem para **Vercel + Turso** (banco SQLite na nuvem) e
  registrar o domínio `pkautocenter.com.br`.
- PWA instalável de verdade, com funcionamento offline.
