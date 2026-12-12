# DESIGN.md — PK Garagem

Linguagem visual permanente do sistema da PK Garagem. Quem for mexer na
interface — Davi, Muse ou qualquer outra pessoa — segue este arquivo.
Se uma tela nova não couber aqui, o certo é atualizar este arquivo junto,
não inventar um padrão paralelo.

## O que este sistema é (e o que não é)

A PK Garagem é **ferramenta de trabalho de oficina**, usada no celular,
com sol na tela e mão nem sempre limpa, por quem tem 50+ e quer resolver
rápido: abrir ordem, lançar peça e mão de obra, mandar o PDF pro cliente.

Não é vitrine, não é app de consumo, não é dashboard de startup. Beleza
aqui é: **achar em 2 segundos, tocar sem errar, ler sem apertar o olho**.
A cara de garagem entra nas bordas — cabeçalho, login, status, placa,
ícones — nunca atrapalhando o miolo.

Referências do catálogo getdesign.md que inspiraram esta linguagem
(traduzidas, não copiadas):

- **BMW (corporate)** — fundo claro como base, faixa escura só no topo,
  cantos retos, títulos em caixa alta. Aqui: miolo claro, asfalto preto
  só no cabeçalho e nas barras de seção.
- **Renault** — um único acento forte usado com parcimônia, profundidade
  por bloco de cor e borda, não por sombra fofa; alvos de toque de 48px.
  Aqui: vermelho só na ação principal, na linha de pista e no item ativo
  do menu.
- **Retool (ferramenta interna)** — estrutura desenhada por linhas,
  rótulos em caixa alta, um só controle saturado por tela. Aqui: bordas
  fortes de 2px desenhando cada cartão, um botão vermelho por tela.

## Princípios

1. **Legibilidade primeiro.** Fundo claro no miolo sempre, mesmo com o
   aparelho em modo escuro. Texto preto ou quase preto; cinza só o
   secundário escuro (`--dim`). Nada de cinza clarinho.
2. **A ação do dia primeiro.** Na tela inicial, "Nova ordem de serviço"
   é o maior elemento da tela, antes de qualquer número. Resumo é
   informação; ordem nova é trabalho.
3. **Um vermelho por tela.** Vermelho sólido = a ação principal daquela
   tela (ou o item ativo do menu). Se tudo é vermelho, nada é.
4. **Status é luz de painel.** Âmbar = carro na oficina (aberta), verde =
   pronto (concluída), vermelho = cancelada. Sempre ponto luminoso +
   ícone + texto — nunca só cor.
5. **Profundidade é borda e bloco.** Cartão branco, borda preta de 2px,
   sombra dura deslocada (`4px 4px 0 #111`), como caixa de ferramenta.
   Nada de sombra difusa, vidro fosco ou gradiente decorativo.
6. **Ícone de oficina onde cabe.** Conta-giros, chave, frente de carro,
   engrenagem, caixa de peça. Ícone genérico só quando não existe
   equivalente de oficina (clientes, relatórios).
7. **Números são odômetro.** Valores em Barlow Semi Condensed, algarismos
   tabulares, grandes. Dinheiro nunca em fonte miúda.

## Tokens

### Cores

| Token | Valor | Uso |
|---|---|---|
| `--bg` | `#ece9e2` | fundo da tela (concreto claro quente) |
| `--surface` | `#ffffff` | cartão, campo, lista |
| `--surface-2` | `#f4f1ea` | fundo secundário, linha alternada suave |
| `--panel` | `#111111` | barras de seção, chips, cabeçalho de tabela |
| asfalto | `#111113` + grão sutil | cabeçalho e barras (`.pk-asphalt`) |
| `--text` | `#111111` | texto principal |
| `--dim` | `#3f3f46` | texto secundário (o cinza mais claro permitido) |
| `--border` | `#767676` | borda de campo e divisória |
| `--border-strong` | `#111111` | borda de cartão, botão, painel |
| `--accent` | `#b91c1c` | ação principal, linha de pista, item ativo |
| `--accent-strong` | `#991b1b` | hover/pressionado do vermelho |
| `--amber` / `--amber-bg` | `#92400e` / `#fef3c7` | status aberta |
| `--green` / `--green-bg` | `#166534` / `#dcfce7` | status concluída |
| `--red` / `--red-bg` | `#b91c1c` / `#fee2e2` | status cancelada, erro, destrutivo |
| azul da placa | `#2456a6` | só na faixinha "BRASIL" da placa |

Contraste mínimo: **AA (4,5:1) pra texto, 3:1 pra borda de componente**.
Pares atuais medidos: texto/fundo 15,6:1 · texto/branco 18,9:1 ·
secundário/branco 10,4:1 · branco/vermelho 6,5:1 · âmbar 6,4:1 ·
verde 6,5:1 · vermelho de status 5,3:1 · branco/asfalto 18,9:1.

### Tipografia

- **Barlow** (auto-hospedada, funciona offline) pra tudo;
  **Barlow Semi Condensed** pra títulos de seção, valores e números.
- Base **16px** — decisão do Davi, não aumentar a base nem "dar zoom".
- Escala: 12 (rótulo de tabela/menu) · 14 (secundário, status) ·
  16 (corpo e campo) · 18 (nome em cartão, título de seção) ·
  20–24 (título de tela, total) · 36–48 (valor-herói do resumo).
- Título de seção e botão principal: caixa alta, peso 700, tracking leve.
- Campo sempre 16px (senão o iOS dá zoom sozinho ao focar).

### Espaçamento, forma, toque

- Grade de 4px; respiro entre seções 16–20px; dentro do cartão 12–16px.
- Raio único: **4px** (`--radius`). Canto quase reto é a assinatura;
  pílula só não existe neste sistema.
- Sombra única: **dura deslocada** (`--shadow-hard`), só em cartão e
  botão principal. Nada de sombra difusa.
- Alvo de toque mínimo: **48px** de altura em botão, campo e item de
  menu; linha de lista clicável com pelo menos 56px de altura útil.
- Foco visível sempre: anel vermelho de 3px. Hover nunca esconde nem
  revela ação — tudo que existe no PC existe tocável no celular.
- Transição de feedback: 150ms, com resposta visível ao tocar
  (escurece + afunda 1px). Quem prefere menos movimento não vê animação.

## Componentes

- **Cabeçalho**: faixa de asfalto preto discreto (grão quase
  imperceptível, **nenhum tom vermelho no fundo**), logo à esquerda,
  nome da oficina em caixa alta, linha vermelha fina de 3px embaixo —
  o único vermelho da faixa.
- **Barra de seção**: asfalto, ícone de oficina num quadrado vermelho,
  título em caixa alta. É o "letreiro" de cada bloco.
- **Cartão de ordem** (`.pk-card`): borda de 2px, sombra dura, **faixa
  lateral grossa na cor do status**, chip preto "OS 042", cliente em
  18px, carro embaixo, total grande à direita e status-luz-de-painel.
  A lista de ordens é uma pilha de cartões separados, não uma tabela
  pautada — cada ordem é um carro na bancada.
- **Status** (`StatusBadge`): selo com fundo tingido, borda na cor,
  ponto luminoso, ícone e texto em caixa alta.
- **Placa** (`PlateBadge` / `.pk-plate`): retângulo branco com faixinha
  azul "BRASIL" e a placa em negrito espaçado, igual à placa Mercosul.
  Onde a placa aparece como identificação, usa o selo — não texto solto.
- **Botão principal**: vermelho sólido, borda preta de 2px, sombra dura,
  caixa alta, 48px+. Um por tela. Na inicial ele é gigante (72px).
- **Botão secundário**: branco, borda preta de 2px. **Destrutivo**:
  branco com borda e texto vermelhos — nunca vermelho sólido, pra não
  competir com a ação principal nem parecer o caminho feliz.
- **Campo**: branco, borda de 2px, 48px+, rótulo em caixa alta acima,
  erro acima do campo com ícone + texto, sem sumir sozinho.
- **Menu**: celular = barra inferior de asfalto com 5 itens, ativo em
  bloco vermelho sólido; PC = mesma barra sob o cabeçalho. Ícones de
  oficina: conta-giros, pessoas, frente de carro, chave, gráfico.
- **Login / primeiro acesso**: porta de enrolar (ripas horizontais em
  CSS), logo grande como placa da oficina, formulário em cartão branco
  por cima — a leitura nunca depende do fundo.
- **Carregamento inicial**: logo no centro de tela preta, barrinha
  vermelha fina deslizando, sem porcentagem inventada.
- **Estado vazio**: cartão com ícone de oficina em quadrado preto,
  título direto e uma frase dizendo o próximo passo.
- **Aviso/desfazer**: barra preta embaixo com botão vermelho "Desfazer";
  erro é caixa branca com borda vermelha, ícone e texto — nunca toast
  que some antes de ler.
- **Convite de instalação**: banner em fluxo (nunca por cima do
  formulário nem do menu), botão sempre visível, fechar esconde por
  24h, instalou some pra sempre naquele aparelho.

## Regras de UX

- **Mobile-first de verdade**: o celular da oficina manda; o PC é a
  mesma tela com mais respiro, não outro sistema.
- Formulário de ordem no celular: lista simples, toca pra expandir e
  editar (opção C). Linha nova nasce expandida; erro de validação
  expande a linha do erro.
- **Rascunho automático** da ordem nova, por usuário, neste aparelho:
  fechar sem salvar não perde nada; voltar pergunta antes de restaurar.
- Destrutivo sempre com confirmação forte (excluir ordem pede digitar,
  como excluir repositório) ou desfazer de 10 segundos. Nunca um toque
  só apaga dado.
- Busca é o atalho principal: cliente, carro, placa, peça, telefone,
  data. Quem trabalha na oficina lembra do carro, não do número.
- PDF da ordem é **preto e branco limpo**, modelo da oficina, sem
  nenhuma cor desta linguagem. A identidade fica na tela; o papel é
  documento.
- Peça fornecida pelo cliente aparece na ordem e no PDF, fora dos
  totais. Desconto é em %, nas peças e/ou no total, e só aparece no
  PDF quando é diferente de zero.

## Nunca fazer

- ❌ Asfalto vermelho, fundo vermelho, faixa vermelha grossa. Vermelho
  é linha fina, botão principal e item ativo — só.
- ❌ Fundo escuro no miolo do sistema (isso é o MFL Radio, não a oficina).
- ❌ Texto abaixo de 12px, cinza claro sobre branco, status só por cor.
- ❌ Botão pílula, canto muito arredondado, sombra fofa, gradiente
  decorativo, vidro fosco.
- ❌ Ícone genérico onde existe ícone de oficina equivalente.
- ❌ PDF colorido ou com enfeite desta linguagem.
- ❌ Esconder ação atrás de hover, gesto ou menu de três pontinhos
  quando ela cabe na tela.
- ❌ Aumentar a fonte base ou "dar zoom" na interface inteira.

## Próximos passos registrados (não forçar sem testar no preview)

- Placa-selo também no detalhe do cliente e na tela da ordem.
- Faixa lateral de status também nos cartões de cliente/veículo.
- Conta-giros como barra de carregamento interno (hoje só no splash).
- Atalhos no ícone do PWA ("Nova ordem", "Clientes").
- Aviso de "sem conexão" claro, que some quando a internet volta.
