import {
createContext,
useContext,
useEffect,
useRef,
useState,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
SafeAreaTopScrim,
fileToBase64,
setFailureNoticeText,
} from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import {
ArrowLeft,
BarChart3,
CalendarClock,
Car,
CarFront,
Check,
ChevronDown,
ChevronRight,
CircleAlert,
Clock,
ClipboardList,
CloudUpload,
Cog,
Download,
Gauge,
HardDrive,
ImagePlus,
KeyRound,
Lock,
LogOut,
MessageCircle,
Package,
Pencil,
Plus,
Search,
Share2,
ShieldCheck,
Trash2,
TrendingDown,
TrendingUp,
Undo2,
Upload,
UserPlus,
Users,
Wrench,
X,
} from "lucide-react";
import {
Bar,
BarChart,
ResponsiveContainer,
Tooltip,
XAxis,
YAxis,
} from "recharts";
import type { Actions } from "../../server/src/actions";
import {
api,
getSessionToken,
setSessionToken,
type ApiResponse,
} from "./api";
import {
downloadOrderPdf,
downloadReportPdf,
shareOrderPdf,
shareOrderPdfFile,
} from "./pdf";
import logoPk from "./assets/logo.png";
import {
captureInstallPrompt,
checkInstalledRelatedApp,
currentInstallDetection,
hasDeferredInstallPrompt,
INSTALL_DISMISS_MS,
isIosDevice,
onInstallPromptChange,
promptInstall,
readInstallInviteState,
shouldShowInstallInvite,
writeInstallInviteState,
} from "./installPrompt";

setFailureNoticeText((_error, message) => {
  if (/failed to fetch|network|load failed/i.test(message)) {
    return "Sem conexão com o servidor. Verifique a internet e tente de novo.";
  }
  return message;
});

const FIELDS = actionFields<typeof Actions>();

const DEFAULT_APP_NAME = "PK Auto Center";

type Client = ApiResponse<typeof api, "listClients">["clients"][number];
type Vehicle = ApiResponse<typeof api, "listVehicles">["vehicles"][number];
type Order = ApiResponse<typeof api, "listOrders">["orders"][number];
type Settings = ApiResponse<typeof api, "getSettings">["settings"];
type CurrentUser = ApiResponse<typeof api, "me">["user"];
type Status = Order["status"];
type Tab = "inicio" | "clientes" | "veiculos" | "ordens" | "relatorios";

type Screen =
  | { kind: "orderForm"; orderId?: number; presetClientId?: number; presetVehicleId?: number }
  | { kind: "orderView"; orderId: number }
  | { kind: "clientForm"; clientId?: number }
  | { kind: "clientDetail"; clientId: number }
  | { kind: "vehicleForm"; clientId: number; vehicleId?: number }
  | { kind: "users" }
  | { kind: "backups" }
  | { kind: "settings" };

// ---------- helpers ----------

function brl(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function todayStr(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

/** Valor com atraso curto: a busca espera a pessoa parar de digitar
 *  (~350ms) antes de ir ao servidor, pra não disparar a cada tecla. */
function useDebouncedValue<T>(value: T, delay = 350): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

function padNum(n: number): string {
  return String(n).padStart(3, "0");
}

function fmtDate(s: string): string {
  const [y = "", m = "", d = ""] = s.split("-");
  return `${d}/${m}/${y}`;
}

function fmtDateShort(s: string): string {
  const [, m = "", d = ""] = s.split("-");
  return `${d}/${m}`;
}

const WEEKDAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const MONTHS = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];

function weekdayShort(s: string): string {
  const [y = 1970, m = 1, d = 1] = s.split("-").map(Number);
  return WEEKDAYS[new Date(y, m - 1, d).getDay()] ?? "";
}

/**
 * Texto digitado -> centavos. Formatos aceitos (padrão brasileiro):
 * "275,56", "1.262,04", "1.000" (= mil reais: ponto de milhar sem
 * centavos), "1000", "275.56" (ponto decimal com 1–2 casas).
 * null se inválido.
 */
function parseMoney(text: string): number | null {
  const t = text.replace(/[^\d.,]/g, "").trim();
  if (!t) return null;
  let norm: string;
  if (t.includes(",")) {
    // Com vírgula, os pontos são separadores de milhar: "1.262,04".
    norm = t.replace(/\./g, "").replace(",", ".");
  } else if (/^\d{1,3}(\.\d{3})+$/.test(t)) {
    // Só pontos em grupos de 3: é milhar sem centavos — "1.000" = R$ 1.000,00.
    norm = t.replace(/\./g, "");
  } else {
    // Um ponto só com 1–2 casas: decimal ("275.56"); sem ponto: inteiro.
    norm = t;
  }
  const v = Number(norm);
  if (!Number.isFinite(v) || v < 0) return null;
  return Math.round(v * 100);
}

/**
 * Texto digitado -> desconto em pontos-base (10% = 1000, 7,5% = 750).
 * Aceita "10", "10%", "7,5" e "7.5"; vazio é 0 (sem desconto).
 * null se inválido ou maior que 100%.
 */
function parsePercentBp(text: string): number | null {
  const t = text.trim().replace(/\s+/g, "").replace(/%$/, "");
  if (!t) return 0;
  if (!/^\d{1,3}([.,]\d{1,2})?$/.test(t)) return null;
  const v = Number(t.replace(",", "."));
  if (!Number.isFinite(v) || v < 0 || v > 100) return null;
  return Math.round(v * 100);
}

/** Pontos-base -> texto do campo: 1000 -> "10", 750 -> "7,5", 0 -> "". */
function percentText(bp: number): string {
  if (bp === 0) return "";
  return (bp / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
}

/** Pontos-base -> rótulo: 1000 -> "10%", 750 -> "7,5%". */
function fmtPercent(bp: number): string {
  return `${(bp / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
}

/** Valor em R$ (centavos) de um desconto em pontos-base sobre uma base. */
function discountCents(baseCents: number, bp: number): number {
  return Math.round((baseCents * bp) / 10_000);
}

/** Máscara de telefone enquanto digita: (88) 99999-0000 / (88) 3456-7890. */
function maskPhone(value: string): string {
  const d = value.replace(/\D/g, "").slice(0, 11);
  if (d.length === 0) return "";
  if (d.length <= 2) return `(${d}`;
  const local = d.slice(2);
  const splitAt = d.length === 11 ? 5 : 4;
  const head = local.slice(0, splitAt);
  const tail = local.slice(splitAt);
  return `(${d.slice(0, 2)}) ${head}${tail ? `-${tail}` : ""}`;
}

/** Telefone preenchido precisa ter DDD + número (10 ou 11 dígitos). */
function phoneFormatError(value: string): string | null {
  const digits = value.replace(/\D/g, "");
  if (!digits) return null;
  if (digits.length !== 10 && digits.length !== 11) {
    return "Telefone incompleto: digite DDD + número (ex.: 88 99999-0000).";
  }
  return null;
}

/** Placa antiga (ABC-1234/ABC1234) ou Mercosul (ABC1D23); vazio é aceito. */
function plateFormatError(value: string): string | null {
  const p = value.trim().toUpperCase();
  if (!p) return null;
  if (/^[A-Z]{3}-?\d{4}$/.test(p) || /^[A-Z]{3}\d[A-Z]\d{2}$/.test(p)) {
    return null;
  }
  return "Placa fora do formato: use ABC-1234 (antiga) ou ABC1D23 (Mercosul).";
}

/** Ano: 4 dígitos entre 1950 e o ano que vem; vazio é aceito. */
function yearFormatError(value: string): string | null {
  const y = value.trim();
  if (!y) return null;
  const max = new Date().getFullYear() + 1;
  if (!/^\d{4}$/.test(y) || Number(y) < 1950 || Number(y) > max) {
    return `Ano fora do formato: digite 4 dígitos (1950 a ${max}).`;
  }
  return null;
}

function moneyText(cents: number): string {
  if (cents === 0) return "";
  return (cents / 100).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/* Status nunca é só cor: sempre ícone + texto + cor. */
const STATUS_META: Record<
  Status,
  { label: string; color: string; Icon: typeof Clock }
> = {
  aberta: { label: "Aberta", color: "var(--accent-strong)", Icon: Clock },
  concluida: { label: "Concluída", color: "var(--green)", Icon: Check },
  cancelada: { label: "Cancelada", color: "var(--red)", Icon: X },
};

// ---------- shared UI ----------
/*
  Sistema de gestão: cantos retos, bordas fortes, uma ação principal (vermelho
  sólido) por tela; secundárias em branco com borda preta; texto sempre
  #111/#3f3f46 sobre branco (nunca cinza claro).
*/

const inputCls =
  "w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base text-[var(--text)] outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]";

const primaryBtn =
  "inline-flex min-h-[2.5rem] items-center justify-center gap-2 rounded-[var(--radius)] border border-[var(--accent-strong)] bg-[var(--accent)] px-4 py-2 text-sm font-bold tracking-wide text-[var(--on-accent)] uppercase hover:bg-[var(--accent-strong)] active:bg-[var(--accent-strong)] disabled:opacity-50";

const ghostBtn =
  "inline-flex min-h-[2.5rem] items-center justify-center gap-2 rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--surface)] px-4 py-2 text-sm font-semibold text-[var(--text)] hover:bg-[var(--surface-2)] active:bg-[var(--surface-2)] disabled:opacity-50";

const dangerBtn =
  "inline-flex min-h-[2.5rem] items-center justify-center gap-2 rounded-[var(--radius)] border border-[var(--red)] bg-[var(--surface)] px-4 py-2 text-sm font-semibold text-[var(--red)] hover:bg-[var(--surface-2)] hover:underline hover:underline-offset-4 active:bg-[var(--surface-2)] disabled:opacity-50";

function Field({
  label,
  children,
  error,
}: {
  label: string;
  children: React.ReactNode;
  error?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-bold tracking-wide text-[var(--text)] uppercase">
        {label}
      </span>
      {/* Erro fica acima do campo, em texto + ícone, e não some sozinho. */}
      {error ? (
        <span className="mb-1 flex items-center gap-1.5 text-sm font-bold text-[var(--red)]">
          <CircleAlert size={16} className="shrink-0" />
          {error}
        </span>
      ) : null}
      {children}
    </label>
  );
}

function ErrorNote({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-2 border border-[var(--red)] bg-[var(--surface)] px-3 py-2 text-sm font-semibold text-[var(--text)]">
      <CircleAlert size={18} className="mt-0.5 shrink-0 text-[var(--red)]" />
      <span>{children}</span>
    </p>
  );
}

function StatusBadge({ status }: { status: Status }) {
  const meta = STATUS_META[status];
  const Icon = meta.Icon;
  return (
    <span
      className="inline-flex items-center gap-1 text-sm font-bold whitespace-nowrap uppercase"
      style={{ color: meta.color }}
    >
      <Icon size={15} strokeWidth={2.5} />
      {meta.label}
    </span>
  );
}


// ---------- animações (camada visual; nenhum comportamento muda) ----------
// Tudo rápido (150-300ms, só a porta do login vai a ~600ms), nunca
// bloqueando o uso, e desligado pra quem prefere menos movimento.

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/** Vibraçãozinha curta ao salvar (Android; iOS simplesmente ignora). */
function vibrateSuccess() {
  try {
    navigator.vibrate?.(40);
  } catch {
    // aparelho sem vibração: segue o jogo
  }
}

/** Atraso da entrada em cascata das listas, com teto pra lista longa
 *  não demorar: a 11ª linha em diante entra junto. */
function cascadeDelay(index: number): React.CSSProperties {
  return { animationDelay: `${Math.min(index, 10) * 45}ms` };
}

/** Check que se desenha, pro aviso de "salvou". */
function AnimatedCheck({ size = 22 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <circle
        cx="12"
        cy="12"
        r="9"
        stroke="currentColor"
        strokeWidth="2"
        className="pk-check-circle"
      />
      <path
        d="M8 12.5l2.5 2.5L16 9"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="pk-check-path"
      />
    </svg>
  );
}

/** Valor em R$ contando até o total, tipo odômetro, ao abrir a tela.
 *  Termina exatamente no valor real; com menos movimento, já nasce nele. */
function CountUpBrl({ cents }: { cents: number }) {
  const [shown, setShown] = useState(() =>
    prefersReducedMotion() || cents <= 0 ? cents : 0,
  );
  useEffect(() => {
    if (prefersReducedMotion() || cents <= 0) {
      setShown(cents);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const duration = 850;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setShown(Math.round(cents * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [cents]);
  return (
    <span aria-label={brl(cents)}>
      <span aria-hidden="true">{brl(shown)}</span>
    </span>
  );
}

/** Barra de seção preta, como nos sistemas de gestão: título à esquerda. */
function SectionBar({
  title,
  right,
  icon,
}: {
  title: string;
  right?: React.ReactNode;
  icon?: React.ReactNode;
}) {
  return (
    <div className="pk-asphalt flex min-h-[2.25rem] items-center justify-between gap-3 px-3 py-1.5">
      <h2 className="font-condensed flex items-center gap-2 text-base font-bold tracking-wider text-white uppercase">
        {icon ? (
          <span className="text-[var(--accent)]" aria-hidden="true">
            {icon}
          </span>
        ) : null}
        {title}
      </h2>
      {right}
    </div>
  );
}

/** Painel com borda forte e cantos retos. */
const panelCls = "border border-[var(--border-strong)] bg-[var(--surface)]";

const thCls =
  "border-b border-[var(--border-strong)] bg-[var(--surface-2)] px-3 py-2 text-left text-xs font-bold tracking-wider text-[var(--text)] uppercase";
const tdCls = "px-3 py-2 align-top";

function ScreenHeader({
  title,
  onBack,
}: {
  title: string;
  onBack: () => void;
}) {
  return (
    <header className="pk-asphalt sticky top-0 z-20 pt-safe">
      <div className="mx-auto flex w-full max-w-6xl items-center gap-1 px-3 py-2">
        <button
          type="button"
          onClick={onBack}
          aria-label="Voltar"
          className="flex h-10 w-10 shrink-0 items-center justify-center text-white hover:bg-white/15 active:bg-white/25"
        >
          <ArrowLeft size={22} />
        </button>
        <h1 className="font-condensed truncate text-xl font-bold tracking-wider text-white uppercase">
          {title}
        </h1>
      </div>
      <div className="pk-road-line" aria-hidden="true" />
    </header>
  );
}

/** Linha de ordem em tabela: nº/data, cliente/carro, status, total. */
function OrderRow({
  order,
  onOpen,
  alt,
  index = 0,
}: {
  order: Order;
  onOpen: (id: number) => void;
  alt?: boolean;
  index?: number;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen(order.id)}
      aria-label={`Abrir ordem ${padNum(order.number)} de ${order.clientName}, ${STATUS_META[order.status].label}, total ${brl(order.totalCents)}`}
      style={cascadeDelay(index)}
      className={
        "pk-row-in block w-full px-3 py-2 text-left hover:bg-[var(--row-hover)] active:bg-[var(--surface-2)] " +
        (alt ? "bg-[var(--row-alt)]" : "bg-[var(--surface)]")
      }
    >
      <span className="flex items-start justify-between gap-3">
        <span className="min-w-0">
          <span className="num block text-sm font-bold text-[var(--text)]">
            OS {padNum(order.number)}
            <span className="font-semibold text-[var(--dim)]">
              {"  ·  "}
              {fmtDate(order.serviceDate)}
            </span>
          </span>
          <span className="block truncate text-base leading-snug font-bold text-[var(--text)]">
            {order.clientName}
          </span>
          {order.vehicleLabel ? (
            <span className="block truncate text-sm text-[var(--dim)]">
              {order.vehicleLabel}
            </span>
          ) : null}
        </span>
        <span className="shrink-0 text-right">
          <span className="num font-condensed block text-xl leading-tight font-bold text-[var(--text)]">
            {brl(order.totalCents)}
          </span>
          <StatusBadge status={order.status} />
        </span>
      </span>
    </button>
  );
}

/** Lista de ordens em formato de tabela com linhas. */
function OrderTable({
  orders,
  onOpen,
}: {
  orders: Order[];
  onOpen: (id: number) => void;
}) {
  return (
    <div className={panelCls}>
      <div className="flex items-center justify-between gap-3 border-b border-[var(--border-strong)] bg-[var(--surface-2)] px-3 py-2">
        <span className="text-xs font-bold tracking-wider text-[var(--text)] uppercase">
          Ordem · cliente
        </span>
        <span className="text-xs font-bold tracking-wider text-[var(--text)] uppercase">
          Total · situação
        </span>
      </div>
      <div className="divide-y divide-[var(--border)]">
        {orders.map((o, i) => (
          <OrderRow
            key={o.id}
            order={o}
            onOpen={onOpen}
            alt={i % 2 === 1}
            index={i}
          />
        ))}
      </div>
    </div>
  );
}

function EmptyState({
  icon,
  title,
  hint,
}: {
  icon: React.ReactNode;
  title: string;
  hint: string;
}) {
  return (
    <div className="border border-[var(--border)] bg-[var(--surface)] px-4 py-6 text-center">
      <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center border border-[var(--border-strong)] bg-[var(--surface-2)] text-[var(--text)]">
        {icon}
      </div>
      <p className="text-base font-bold text-[var(--text)]">{title}</p>
      <p className="mt-1 text-sm text-[var(--dim)]">{hint}</p>
    </div>
  );
}

function Loading() {
  return (
    <p className="py-8 text-center text-base font-semibold text-[var(--dim)]">
      Carregando…
    </p>
  );
}

// Tela de carregamento inicial: logo no meio da tela com barrinha de
// progresso embaixo (indeterminada, sem porcentagem inventada). Só no
// portão de acesso; os loadings internos continuam discretos (Loading).
function SplashLoading({ appName = DEFAULT_APP_NAME }: { appName?: string }) {
  return (
    <div
      className="flex min-h-[100dvh] flex-col items-center justify-center bg-black px-6"
      role="status"
      aria-label="Carregando"
    >
      <img
        src={logoPk}
        alt={`Logo ${appName}`}
        className="w-44 max-w-[60vw] sm:w-52"
      />
      {/* Conta-giros: segmentos acendendo em sequência até o vermelho. */}
      <div
        className="mt-6 flex w-44 max-w-[60vw] gap-1 sm:w-52"
        aria-hidden="true"
      >
        {Array.from({ length: 10 }, (_, i) => (
          <span
            key={i}
            className={
              "pk-rpm-seg h-2.5 flex-1 " +
              (i >= 8
                ? "bg-[var(--accent)]"
                : i >= 6
                  ? "bg-amber-500"
                  : "bg-white")
            }
            style={{ animationDelay: `${i * 90}ms` }}
          />
        ))}
      </div>
      <p className="mt-4 text-sm font-semibold tracking-wide text-white/70">
        Carregando…
      </p>
    </div>
  );
}

// Convite de instalação do aplicativo, só no celular e só fora do app
// instalado (detecção e dispensa em ./installPrompt). Fica em fluxo na
// tela — login, primeiro acesso e topo das abas — nunca por cima do
// formulário de ordem nem do menu inferior. O botão de instalar aparece
// SEMPRE: com o prompt nativo do Chrome ele dispara a instalação; sem o
// prompt (Chrome ainda não ofereceu, ou iPhone) ele abre a instrução
// manual no próprio banner. Se o PWA já estiver instalado neste
// aparelho — mesmo abrindo pelo navegador — o convite nem aparece.
// Fechar no X esconde por 24 horas; instalar esconde pra sempre neste
// aparelho.
function InstallAppBanner({
  className = "",
  appName = DEFAULT_APP_NAME,
}: {
  className?: string;
  appName?: string;
}) {
  const [visible, setVisible] = useState(false);
  const [canPrompt, setCanPrompt] = useState(false);
  const [ios, setIos] = useState(false);
  const [showInstructions, setShowInstructions] = useState(false);

  useEffect(() => {
    captureInstallPrompt();
    let cancelled = false;
    let sequence = 0;
    const refresh = () => {
      const mine = ++sequence;
      const detection = currentInstallDetection();
      const state = readInstallInviteState(window.localStorage);
      setIos(
        isIosDevice(
          detection.userAgent,
          detection.platform,
          detection.maxTouchPoints,
        ),
      );
      const promptReady = hasDeferredInstallPrompt();
      setCanPrompt(promptReady);
      if (promptReady) setShowInstructions(false);
      if (!shouldShowInstallInvite(detection, state, Date.now())) {
        setVisible(false);
        return;
      }
      // Já instalado neste aparelho? Confere antes de mostrar pra não
      // convidar à toa quem abre pelo navegador tendo o app instalado.
      // Sem a API (iPhone etc.) a checagem devolve false e o convite
      // aparece normal.
      void checkInstalledRelatedApp().then((installed) => {
        if (cancelled || mine !== sequence) return;
        if (installed) {
          writeInstallInviteState(window.localStorage, { installed: true });
          setVisible(false);
        } else {
          setVisible(true);
        }
      });
    };
    refresh();
    const off = onInstallPromptChange(refresh);
    return () => {
      cancelled = true;
      off();
    };
  }, []);

  if (!visible) return null;

  const dismiss = () => {
    writeInstallInviteState(window.localStorage, {
      dismissedUntil: Date.now() + INSTALL_DISMISS_MS,
    });
    setVisible(false);
  };

  const install = async () => {
    if (!canPrompt) {
      // Sem prompt nativo (Chrome ainda não ofereceu, ou iPhone): o
      // botão abre o caminho manual no próprio banner.
      setShowInstructions(true);
      return;
    }
    const outcome = await promptInstall();
    if (outcome === "accepted") {
      writeInstallInviteState(window.localStorage, { installed: true });
      setVisible(false);
    } else if (outcome === "dismissed") {
      dismiss();
    } else {
      // O prompt sumiu entre o toque e a chamada: abre a instrução.
      setCanPrompt(false);
      setShowInstructions(true);
    }
  };

  return (
    <div
      className={
        "relative flex items-center gap-3 border-2 border-[var(--panel)] bg-[var(--panel)] px-3 py-3 text-white " +
        className
      }
      role="region"
      aria-label={`Instalar o aplicativo da ${appName}`}
    >
      <img
        src={logoPk}
        alt=""
        aria-hidden="true"
        className="h-12 w-12 shrink-0 object-contain"
      />
      <div className="min-w-0 flex-1 pr-6">
        <p className="text-base leading-snug font-bold">
          Instale o aplicativo da {appName}
        </p>
        <p className="mt-0.5 text-sm leading-snug text-[var(--on-panel-dim)]">
          Fica na tela inicial do celular, igual a um aplicativo.
        </p>
        <button
          type="button"
          onClick={() => void install()}
          aria-expanded={!canPrompt ? showInstructions : undefined}
          className="mt-2 inline-flex min-h-[2.75rem] items-center gap-2 bg-[var(--accent)] px-4 py-2 text-base font-bold text-white uppercase active:brightness-125"
        >
          <Download size={20} strokeWidth={2.5} />
          Instalar aplicativo
        </button>
        {showInstructions && !canPrompt ? (
          ios ? (
            <p className="mt-2 text-sm leading-snug text-[var(--on-panel-dim)]">
              Toque em <strong className="text-white">Compartilhar</strong>{" "}
              (o quadrado com a seta pra cima) e depois em{" "}
              <strong className="text-white">
                Adicionar à Tela de Início
              </strong>
              .
            </p>
          ) : (
            <p className="mt-2 text-sm leading-snug text-[var(--on-panel-dim)]">
              Toque no menu <strong className="text-white">⋮</strong> do
              Chrome, no canto da tela, e escolha{" "}
              <strong className="text-white">Instalar aplicativo</strong> (ou{" "}
              <strong className="text-white">
                Adicionar à tela inicial
              </strong>
              ).
            </p>
          )
        ) : null}
      </div>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Fechar convite de instalação"
        className="absolute top-1 right-1 flex h-10 w-10 items-center justify-center text-white/80 hover:bg-white/15 active:bg-white/25"
      >
        <X size={20} />
      </button>
    </div>
  );
}

function LoadError({ message }: { message: string }) {
  return (
    <div className="py-6">
      <ErrorNote>Não foi possível carregar. {message}</ErrorNote>
    </div>
  );
}

// ---------- confirmações e desfazer ----------

/*
  Toda ação destrutiva ou importante passa por um pop-up de confirmação.
  Exclusões de ordem, cliente e carro ainda oferecem "Desfazer" (botão ou
  Ctrl+Z) por alguns segundos depois de feitas, via contexto abaixo.
*/

type UndoEntry = { label: string; restore: () => Promise<void> };

const UndoContext = createContext<{ showUndo: (entry: UndoEntry) => void }>({
  showUndo: () => undefined,
});

function useUndo() {
  return useContext(UndoContext);
}

// ---------- acesso e permissões ----------

/*
  Papel e permissões do usuário logado (vindos do servidor, na ação `me`).
  Quem não tem a permissão de uma ação não vê o botão dela — e o servidor
  também recusa a ação, então não adianta tentar por outro caminho.
  Administradores (Kerginaldo e Davi) têm todas as permissões.
*/

type Permissions = CurrentUser["permissions"];
type PermissionKey = keyof Permissions;

const PERMISSION_DEFS: { key: PermissionKey; label: string }[] = [
  { key: "createOrder", label: "Criar ordem de serviço" },
  { key: "editOrder", label: "Editar ordem de serviço" },
  { key: "deleteOrder", label: "Excluir ordem de serviço" },
  { key: "cancelOrder", label: "Cancelar ordem de serviço" },
  { key: "createClient", label: "Cadastrar cliente" },
  { key: "editClient", label: "Editar cliente" },
  { key: "deleteClient", label: "Excluir cliente" },
  { key: "createVehicle", label: "Cadastrar veículo" },
  { key: "editVehicle", label: "Editar veículo" },
  { key: "deleteVehicle", label: "Excluir veículo" },
  { key: "editSettings", label: "Alterar as configurações da oficina" },
];

const NO_PERMISSIONS: Permissions = {
  createOrder: false,
  editOrder: false,
  deleteOrder: false,
  cancelOrder: false,
  createClient: false,
  editClient: false,
  deleteClient: false,
  createVehicle: false,
  editVehicle: false,
  deleteVehicle: false,
  editSettings: false,
};

const AccessContext = createContext<CurrentUser>({
  id: 0,
  name: "",
  role: "user",
  permissions: NO_PERMISSIONS,
});

function useAccess() {
  const user = useContext(AccessContext);
  return {
    user,
    isAdmin: user.role === "admin",
    can: (key: PermissionKey) =>
      user.role === "admin" || user.permissions[key] === true,
  };
}

function ConfirmDialog({
  title,
  confirmLabel,
  pending,
  onConfirm,
  onCancel,
  children,
}: {
  title: string;
  confirmLabel: string;
  pending?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center sm:p-4"
      onClick={onCancel}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-w-md border-2 border-[var(--border-strong)] bg-[var(--surface)] p-4 pb-safe sm:p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="font-condensed text-xl font-bold tracking-wide text-[var(--text)] uppercase">
          {title}
        </h2>
        <div className="mt-2 space-y-2 text-base text-[var(--text)]">
          {children}
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={pending}
            onClick={onConfirm}
            className="inline-flex min-h-[2.75rem] flex-1 items-center justify-center border-2 border-[var(--red)] bg-[var(--red)] px-4 py-2 text-sm font-bold text-white uppercase disabled:opacity-50"
          >
            {pending ? "Aguarde…" : confirmLabel}
          </button>
          <button
            type="button"
            onClick={onCancel}
            className={ghostBtn + " flex-1"}
          >
            Voltar
          </button>
        </div>
      </div>
    </div>
  );
}

/*
  Confirmação forte da ordem, no estilo "excluir repositório": explica que é
  permanente, mostra número, cliente e valor, e só libera o botão quando a
  pessoa digita o número da ordem.
*/
function DeleteOrderDialog({
  order,
  pending,
  onConfirm,
  onCancel,
}: {
  order: Order;
  pending?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const [typed, setTyped] = useState("");
  const digits = typed.replace(/\D/g, "");
  const matches = digits !== "" && Number(digits) === order.number;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center sm:p-4"
      onClick={onCancel}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-label={`Excluir a ordem número ${order.number}`}
        className="w-full max-w-md border-2 border-[var(--border-strong)] bg-[var(--surface)] p-4 pb-safe sm:p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="font-condensed text-xl font-bold tracking-wide text-[var(--text)] uppercase">
          Excluir a ordem nº {padNum(order.number)}?
        </h2>
        <p className="mt-2 text-base text-[var(--text)]">
          <strong>Esta ação é permanente.</strong> A ordem some das listas,
          dos relatórios e do histórico do cliente. Confira os dados antes de
          confirmar:
        </p>
        <dl className="mt-3 space-y-1 border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-base">
          <div className="flex justify-between gap-3">
            <dt className="font-bold text-[var(--dim)]">Ordem</dt>
            <dd className="num font-bold">nº {padNum(order.number)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="font-bold text-[var(--dim)]">Cliente</dt>
            <dd className="text-right font-bold">{order.clientName}</dd>
          </div>
          {order.vehicleLabel ? (
            <div className="flex justify-between gap-3">
              <dt className="font-bold text-[var(--dim)]">Carro</dt>
              <dd className="text-right font-bold">{order.vehicleLabel}</dd>
            </div>
          ) : null}
          <div className="flex justify-between gap-3">
            <dt className="font-bold text-[var(--dim)]">Data</dt>
            <dd className="num font-bold">{fmtDate(order.serviceDate)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="font-bold text-[var(--dim)]">Valor total</dt>
            <dd className="num font-bold">{brl(order.totalCents)}</dd>
          </div>
        </dl>
        <p className="mt-3 text-sm text-[var(--dim)]">
          Logo depois de excluir, você tem alguns segundos pra tocar em
          “Desfazer” e trazer a ordem de volta.
        </p>
        <div className="mt-3">
          <Field
            label={`Digite o número da ordem (${order.number}) para liberar a exclusão`}
          >
            <input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              aria-label="Digite o número da ordem para confirmar a exclusão"
              className={inputCls + " num"}
              placeholder={`Ex.: ${order.number}`}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
            />
          </Field>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!matches || pending}
            onClick={onConfirm}
            className="inline-flex min-h-[2.75rem] flex-1 items-center justify-center gap-2 border-2 border-[var(--red)] bg-[var(--red)] px-4 py-2 text-sm font-bold text-white uppercase disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Trash2 size={18} />
            {pending ? "Excluindo…" : "Excluir a ordem"}
          </button>
          <button
            type="button"
            onClick={onCancel}
            className={ghostBtn + " flex-1"}
          >
            Voltar
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------- Início ----------

function HomeScreen({
  onNewOrder,
  onOpenOrder,
  onGoOrders,
}: {
  onNewOrder: () => void;
  onOpenOrder: (id: number) => void;
  onGoOrders: () => void;
}) {
  const { can } = useAccess();
  const today = todayStr();
  const summary = useQuery({
    queryKey: ["summary", today],
    queryFn: () => api.getSummary({ today }),
  });
  const monthName = MONTHS[Number(today.split("-")[1]) - 1] ?? "";
  const d = summary.data;

  return (
    <div className="space-y-4">
      <section aria-label="Resumo do mês">
        <SectionBar title={`Resumo · ${monthName}`} icon={<Gauge size={18} />} />
        <div className={panelCls + " border-t-0"}>
          {summary.isPending ? (
            <p className="px-3 py-4 text-base font-semibold text-[var(--dim)]">
              Carregando…
            </p>
          ) : d ? (
            <div>
              <div className="px-3 py-3">
                <p className="text-sm font-bold tracking-wider text-[var(--dim)] uppercase">
                  Resultado do mês até agora
                </p>
                <p className="num font-condensed text-4xl leading-tight font-bold text-[var(--text)]">
                  <CountUpBrl cents={d.monthLaborCents} />
                </p>
                <p className="text-sm text-[var(--dim)]">
                  mão de obra do mês
                </p>
              </div>
              <p className="num border-t border-[var(--border)] px-3 py-2 text-base text-[var(--text)]">
                <span className="font-bold">
                  {d.monthCount}{" "}
                  {d.monthCount === 1 ? "ordem" : "ordens"}
                </span>{" "}
                no mês
                <span className="text-[var(--dim)]">{"  ·  "}</span>
                Total movimentado{" "}
                <span className="font-bold">
                  <CountUpBrl cents={d.monthTotalCents} />
                </span>
              </p>
            </div>
          ) : (
            <p className="px-3 py-4 text-base font-semibold text-[var(--dim)]">
              Não foi possível carregar o resumo agora.
            </p>
          )}
        </div>
      </section>

      {can("createOrder") ? (
        <button
          type="button"
          onClick={onNewOrder}
          className="flex min-h-[3rem] w-full items-center justify-center gap-2 border border-[var(--accent-strong)] bg-[var(--accent)] px-4 py-2.5 text-base font-bold tracking-wide text-[var(--on-accent)] uppercase hover:bg-[var(--accent-strong)] active:bg-[var(--accent-strong)]"
        >
          <Plus size={22} strokeWidth={2.5} />
          Nova ordem de serviço
        </button>
      ) : null}

      <section aria-label="Ordens em aberto">
        <SectionBar
          title="Ordens em aberto"
          right={
            <button
              type="button"
              onClick={onGoOrders}
              className="flex min-h-[2.25rem] items-center gap-1 px-2 text-sm font-bold text-white uppercase hover:bg-white/10 hover:underline hover:underline-offset-4 active:bg-white/20"
            >
              Ver todas
              <ChevronRight size={16} />
            </button>
          }
        />
        <div className="mt-3">
          {summary.isPending ? (
            <Loading />
          ) : summary.error ? (
            <LoadError message={String(summary.error)} />
          ) : d && d.openOrders.length > 0 ? (
            <OrderTable orders={d.openOrders} onOpen={onOpenOrder} />
          ) : (
            <EmptyState
              icon={<Wrench size={20} />}
              title="Nenhuma ordem em aberto"
              hint="Quando um carro entrar na oficina, toque em “Nova ordem de serviço”."
            />
          )}
        </div>
      </section>
    </div>
  );
}

// ---------- Ordens ----------

function OrdersScreen({
  onNewOrder,
  onOpenOrder,
}: {
  onNewOrder: () => void;
  onOpenOrder: (id: number) => void;
}) {
  const { can } = useAccess();
  const [search, setSearch] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [phoneFilter, setPhoneFilter] = useState("");
  const [filter, setFilter] = useState<"todas" | Status>("todas");
  // Texto e telefone vão ao servidor (é lá que estão as peças da ordem e o
  // telefone do cliente); a busca espera a pessoa parar de digitar.
  const debouncedSearch = useDebouncedValue(search.trim());
  const debouncedPhone = useDebouncedValue(phoneFilter.trim());
  const orders = useQuery({
    queryKey: ["orders", debouncedSearch, dateFilter, debouncedPhone],
    queryFn: () =>
      api.listOrders({
        limit: 200,
        ...(debouncedSearch ? { text: debouncedSearch } : {}),
        ...(dateFilter ? { date: dateFilter } : {}),
        ...(debouncedPhone ? { phone: debouncedPhone } : {}),
      }),
  });

  const filtered = (orders.data?.orders ?? []).filter(
    (o) => filter === "todas" || o.status === filter,
  );
  const hasSearchFilters = Boolean(search || dateFilter || phoneFilter);
  const clearSearchFilters = () => {
    setSearch("");
    setDateFilter("");
    setPhoneFilter("");
  };

  const chips: { key: "todas" | Status; label: string }[] = [
    { key: "todas", label: "Todas" },
    { key: "aberta", label: "Abertas" },
    { key: "concluida", label: "Concluídas" },
    { key: "cancelada", label: "Canceladas" },
  ];

  return (
    <div className="space-y-4">
      <SectionBar title="Ordens de serviço" />
      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search
            size={18}
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--dim)]"
          />
          <input
            {...FIELDS.listOrders.text}
            aria-label="Buscar ordem por cliente, carro, peça, serviço ou número"
            className={inputCls + " pl-10"}
            placeholder="Buscar cliente, carro, peça ou nº…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        {can("createOrder") ? (
          <button type="button" onClick={onNewOrder} className={primaryBtn}>
            <Plus size={20} strokeWidth={2.5} />
            Nova ordem
          </button>
        ) : null}
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-40 flex-1 sm:max-w-52">
          <Field label="Data da ordem">
            <input
              {...FIELDS.listOrders.date}
              type="date"
              aria-label="Buscar ordem pela data"
              className={inputCls + " num"}
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
            />
          </Field>
        </div>
        <div className="min-w-44 flex-1 sm:max-w-60">
          <Field label="Telefone do cliente">
            <input
              {...FIELDS.listOrders.phone}
              type="tel"
              inputMode="tel"
              autoComplete="off"
              aria-label="Buscar ordem pelo telefone do cliente"
              className={inputCls + " num"}
              placeholder="Ex.: 88 99245-5910"
              value={phoneFilter}
              onChange={(e) => setPhoneFilter(maskPhone(e.target.value))}
            />
          </Field>
        </div>
        {hasSearchFilters ? (
          <button
            type="button"
            onClick={clearSearchFilters}
            className={ghostBtn}
          >
            <X size={18} />
            Limpar busca
          </button>
        ) : null}
      </div>

      <div
        className="grid grid-cols-2 border-2 border-[var(--border-strong)] min-[560px]:grid-cols-4"
        role="group"
        aria-label="Filtrar por situação"
      >
        {chips.map((c, i) => (
          <button
            key={c.key}
            type="button"
            onClick={() => setFilter(c.key)}
            aria-pressed={filter === c.key}
            className={
              "min-h-[2.5rem] px-3 py-2 text-sm font-bold uppercase " +
              (i > 0 ? "border-l-2 border-[var(--border-strong)] " : "") +
              (i >= 2 ? "max-[559px]:border-t-2 max-[559px]:border-[var(--border-strong)] " : "") +
              (i === 2 ? "max-[559px]:border-l-0 " : "") +
              (filter === c.key
                ? "bg-[var(--panel)] text-white hover:bg-[var(--panel-2)]"
                : "bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-2)]")
            }
          >
            {c.label}
          </button>
        ))}
      </div>

      {orders.isPending ? (
        <Loading />
      ) : orders.error ? (
        <LoadError message={String(orders.error)} />
      ) : filtered.length > 0 ? (
        <>
          <p className="text-base font-semibold text-[var(--dim)]" role="status">
            {filtered.length}{" "}
            {filtered.length === 1 ? "ordem encontrada" : "ordens encontradas"}
          </p>
          <OrderTable orders={filtered} onOpen={onOpenOrder} />
        </>
      ) : (
        <EmptyState
          icon={<ClipboardList size={22} />}
          title={
            !hasSearchFilters &&
            filter === "todas" &&
            orders.data &&
            orders.data.orders.length === 0
              ? "Nenhuma ordem ainda"
              : "Nada encontrado"
          }
          hint={
            !hasSearchFilters &&
            filter === "todas" &&
            orders.data &&
            orders.data.orders.length === 0
              ? can("createOrder")
                ? "Toque em “Nova ordem” para criar a primeira ordem de serviço."
                : "As ordens criadas na oficina vão aparecer aqui."
              : "Tente outra busca, outra data ou outro telefone."
          }
        />
      )}
    </div>
  );
}

// ---------- Nova / editar ordem ----------

type DraftItem = {
  key: number;
  description: string;
  qty: string;
  priceText: string;
  // Marcada quando foi o cliente quem forneceu a peça: ela continua
  // listada na ordem e no PDF, mas o valor fica fora de todos os totais.
  providedByClient: boolean;
};

type DraftLabor = {
  key: number;
  description: string;
  priceText: string;
};

let draftKey = 0;
function emptyItem(): DraftItem {
  draftKey += 1;
  return {
    key: draftKey,
    description: "",
    qty: "1",
    priceText: "",
    providedByClient: false,
  };
}

function emptyLabor(): DraftLabor {
  draftKey += 1;
  return { key: draftKey, description: "", priceText: "" };
}

// ---------- Rascunho automático da nova ordem ----------
// Enquanto a pessoa preenche uma ordem nova, o formulário é salvo no
// aparelho (localStorage), por usuário logado. Se fechar o app no meio
// do lançamento, ao abrir "Nova ordem" de novo aparece o aviso pra
// continuar ou descartar. Salvar a ordem (ou descartar) apaga o
// rascunho. Edição de ordem existente fica de fora de propósito: lá o
// dado já está no servidor e um rascunho velho poderia sobrescrever
// alteração mais nova de outro aparelho.

type OrderDraft = {
  v: 1;
  savedAt: number;
  clientId: number | "";
  vehicleId: number | null;
  date: string;
  status: Status;
  items: Omit<DraftItem, "key">[];
  laborItems: Omit<DraftLabor, "key">[];
  partsDiscountText: string;
  totalDiscountText: string;
  notes: string;
};

const ORDER_DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function orderDraftKey(userId: number): string {
  return `pk-garagem:rascunho-nova-ordem:v1:${userId}`;
}

/** Só conta como rascunho se tiver conteúdo de verdade — formulário
 *  vazio/padrão (só a data de hoje, situação aberta, linhas em branco)
 *  não gera aviso nem fica salvo. */
function orderDraftHasContent(
  d: Omit<OrderDraft, "v" | "savedAt">,
): boolean {
  if (d.clientId !== "" || d.vehicleId != null) return true;
  if (d.status !== "aberta") return true;
  if (d.partsDiscountText.trim() || d.totalDiscountText.trim()) return true;
  if (d.notes.trim()) return true;
  if (
    d.items.some(
      (it) =>
        it.description.trim() ||
        it.priceText.trim() ||
        (it.qty.trim() !== "" && it.qty.trim() !== "1") ||
        it.providedByClient,
    )
  )
    return true;
  return d.laborItems.some(
    (it) => it.description.trim() || it.priceText.trim(),
  );
}

function loadOrderDraft(userId: number): OrderDraft | null {
  try {
    const raw = window.localStorage.getItem(orderDraftKey(userId));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    const d = parsed as Partial<OrderDraft> | null;
    const valid =
      d != null &&
      typeof d === "object" &&
      d.v === 1 &&
      typeof d.savedAt === "number" &&
      Number.isFinite(d.savedAt) &&
      (typeof d.clientId === "number" || d.clientId === "") &&
      (typeof d.vehicleId === "number" || d.vehicleId === null) &&
      typeof d.date === "string" &&
      (d.status === "aberta" ||
        d.status === "concluida" ||
        d.status === "cancelada") &&
      Array.isArray(d.items) &&
      d.items.length <= 200 &&
      d.items.every(
        (it) =>
          it != null &&
          typeof it.description === "string" &&
          typeof it.qty === "string" &&
          typeof it.priceText === "string" &&
          typeof it.providedByClient === "boolean",
      ) &&
      Array.isArray(d.laborItems) &&
      d.laborItems.length <= 200 &&
      d.laborItems.every(
        (it) =>
          it != null &&
          typeof it.description === "string" &&
          typeof it.priceText === "string",
      ) &&
      typeof d.partsDiscountText === "string" &&
      typeof d.totalDiscountText === "string" &&
      typeof d.notes === "string";
    if (
      !valid ||
      Date.now() - (d as OrderDraft).savedAt > ORDER_DRAFT_MAX_AGE_MS ||
      !orderDraftHasContent(d as OrderDraft)
    ) {
      // Corrompido, de formato antigo, vencido ou vazio: descarta em
      // silêncio, sem quebrar a tela.
      clearOrderDraft(userId);
      return null;
    }
    return d as OrderDraft;
  } catch {
    return null;
  }
}

function storeOrderDraft(userId: number, draft: OrderDraft): void {
  try {
    window.localStorage.setItem(orderDraftKey(userId), JSON.stringify(draft));
  } catch {
    // Sem espaço/permissão no aparelho: o formulário segue normal, só
    // não tem rascunho.
  }
}

function clearOrderDraft(userId: number): void {
  try {
    window.localStorage.removeItem(orderDraftKey(userId));
  } catch {
    // idem
  }
}

function fmtDraftWhen(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${fmtDate(todayStrOf(d))} às ${hh}:${mm}`;
}

function todayStrOf(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

const cellInputCls =
  "w-full min-h-[2.5rem] rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-base text-[var(--text)] outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]";

function OrderFormScreen({
  orderId,
  presetClientId,
  presetVehicleId,
  onBack,
  onSaved,
  onNewClient,
  onNewVehicle,
}: {
  orderId?: number;
  presetClientId?: number;
  presetVehicleId?: number;
  onBack: () => void;
  onSaved: (id: number) => void;
  onNewClient: () => void;
  onNewVehicle: (clientId: number) => void;
}) {
  const queryClient = useQueryClient();
  const { can, user } = useAccess();
  const clients = useQuery({
    queryKey: ["clients"],
    queryFn: () => api.listClients({}),
  });

  const [clientId, setClientId] = useState<number | "">(presetClientId ?? "");
  const [vehicleId, setVehicleId] = useState<number | null>(
    presetVehicleId ?? null,
  );
  const [date, setDate] = useState(todayStr());
  const [status, setStatus] = useState<Status>("aberta");
  const [items, setItems] = useState<DraftItem[]>([emptyItem()]);
  const [laborItems, setLaborItems] = useState<DraftLabor[]>([emptyLabor()]);
  // Descontos em % como texto digitado ("10", "7,5"); vazio = sem desconto.
  const [partsDiscountText, setPartsDiscountText] = useState("");
  const [totalDiscountText, setTotalDiscountText] = useState("");
  const [notes, setNotes] = useState("");
  // Opção C (celular): peça/serviço aparece como linha simples e expande
  // ao tocar. Guarda as chaves das linhas expandidas à mão; linha ainda
  // sem descrição (nova) nasce expandida — ver isOpen em cada lista.
  const [openItems, setOpenItems] = useState<Set<number>>(new Set());
  const [openLabor, setOpenLabor] = useState<Set<number>>(new Set());
  const [error, setError] = useState("");
  const [pendingRemove, setPendingRemove] = useState<
    | { kind: "item"; row: DraftItem }
    | { kind: "labor"; row: DraftLabor }
    | null
  >(null);
  const [lastRemoved, setLastRemoved] = useState<
    | { kind: "item"; index: number; row: DraftItem }
    | { kind: "labor"; index: number; row: DraftLabor }
    | null
  >(null);
  const seeded = useRef(false);
  // Rascunho automático (só nova ordem): se já existe um salvo neste
  // aparelho pra este usuário, ele fica esperando a escolha da pessoa
  // (continuar/descartar) e o salvamento automático NÃO roda por cima
  // dele enquanto isso.
  const [foundDraft, setFoundDraft] = useState<OrderDraft | null>(() =>
    orderId == null ? loadOrderDraft(user.id) : null,
  );
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(null);
  // Depois de salvar a ordem ou descartar, nenhum salvamento tardio
  // (debounce/pagehide) pode ressuscitar o rascunho.
  const draftDoneRef = useRef(false);

  // Abre sempre do topo: sem isso a tela pode montar já rolada (posição
  // herdada da tela anterior) e o campo de data fica cortado atrás do
  // cabeçalho fixo.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  const existing = useQuery({
    queryKey: ["order", orderId],
    queryFn: () => api.getOrder({ id: orderId ?? 0 }),
    enabled: orderId != null,
  });

  useEffect(() => {
    if (orderId == null) {
      seeded.current = true;
      return;
    }
    if (existing.data && !seeded.current) {
      seeded.current = true;
      const o = existing.data.order;
      // Cliente/carro recém-cadastrados a partir desta tela voltam já
      // selecionados (preset), sem sobrescrever com os dados salvos da ordem.
      setClientId(presetClientId ?? o.clientId);
      setVehicleId(
        presetVehicleId ??
          (presetClientId != null ? null : o.vehicleId),
      );
      setDate(o.serviceDate);
      setStatus(o.status);
      setPartsDiscountText(percentText(o.partsDiscountBp));
      setTotalDiscountText(percentText(o.totalDiscountBp));
      setNotes(o.notes);
      setItems(
        existing.data.items.length > 0
          ? existing.data.items.map((it) => ({
              key: (draftKey += 1),
              description: it.description,
              qty: String(it.qty),
              priceText: moneyText(it.unitPriceCents),
              providedByClient: it.providedByClient,
            }))
          : [emptyItem()],
      );
      setLaborItems(
        existing.data.laborItems.length > 0
          ? existing.data.laborItems.map((it) => ({
              key: (draftKey += 1),
              description: it.description,
              priceText: moneyText(it.unitPriceCents),
            }))
          : [emptyLabor()],
      );
    }
  }, [existing.data, orderId]);

  // ----- Rascunho automático: salva enquanto preenche (nova ordem) -----
  const draftSnapshot: Omit<OrderDraft, "v" | "savedAt"> = {
    clientId,
    vehicleId,
    date,
    status,
    items: items.map(({ key: _key, ...rest }) => rest),
    laborItems: laborItems.map(({ key: _key, ...rest }) => rest),
    partsDiscountText,
    totalDiscountText,
    notes,
  };
  const draftSnapshotRef = useRef(draftSnapshot);
  draftSnapshotRef.current = draftSnapshot;
  const foundDraftRef = useRef(foundDraft);
  foundDraftRef.current = foundDraft;
  // Último conteúdo já gravado: sem isso, o setDraftSavedAt dispararia
  // o efeito de novo e ele salvaria em loop a cada 600ms.
  const lastDraftJsonRef = useRef("");

  useEffect(() => {
    if (orderId != null || foundDraft != null || draftDoneRef.current) return;
    const t = window.setTimeout(() => {
      if (draftDoneRef.current || foundDraftRef.current != null) return;
      const snap = draftSnapshotRef.current;
      if (!orderDraftHasContent(snap)) {
        lastDraftJsonRef.current = "";
        clearOrderDraft(user.id);
        setDraftSavedAt(null);
        return;
      }
      const json = JSON.stringify(snap);
      if (json === lastDraftJsonRef.current) return;
      lastDraftJsonRef.current = json;
      const savedAt = Date.now();
      storeOrderDraft(user.id, { v: 1, savedAt, ...snap });
      setDraftSavedAt(savedAt);
    }, 600);
    return () => window.clearTimeout(t);
  }, [orderId, foundDraft, user.id, draftSnapshot]);

  // Fechar o app/aba logo depois de digitar não pode perder o último
  // pedaço que ainda estava no debounce: salva na hora ao esconder.
  useEffect(() => {
    if (orderId != null) return;
    function flushDraft() {
      if (draftDoneRef.current || foundDraftRef.current != null) return;
      const snap = draftSnapshotRef.current;
      if (!orderDraftHasContent(snap)) return;
      lastDraftJsonRef.current = JSON.stringify(snap);
      storeOrderDraft(user.id, { v: 1, savedAt: Date.now(), ...snap });
    }
    function onVisibility() {
      if (document.visibilityState === "hidden") flushDraft();
    }
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flushDraft);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flushDraft);
    };
  }, [orderId, user.id]);

  function continueDraft() {
    const d = foundDraft;
    if (!d) return;
    setFoundDraft(null);
    setClientId(d.clientId);
    setVehicleId(d.vehicleId);
    setDate(d.date);
    setStatus(d.status);
    setPartsDiscountText(d.partsDiscountText);
    setTotalDiscountText(d.totalDiscountText);
    setNotes(d.notes);
    const restoredItems =
      d.items.length > 0
        ? d.items.map((it) => ({ ...it, key: (draftKey += 1) }))
        : [emptyItem()];
    const restoredLabor =
      d.laborItems.length > 0
        ? d.laborItems.map((it) => ({ ...it, key: (draftKey += 1) }))
        : [emptyLabor()];
    setItems(restoredItems);
    setLaborItems(restoredLabor);
    // Linhas restauradas abertas no celular, pra pessoa ver onde parou.
    setOpenItems(new Set(restoredItems.map((i) => i.key)));
    setOpenLabor(new Set(restoredLabor.map((i) => i.key)));
    setDraftSavedAt(d.savedAt);
  }

  function discardDraft() {
    clearOrderDraft(user.id);
    setFoundDraft(null);
    setDraftSavedAt(null);
  }

  const vehicles = useQuery({
    queryKey: ["vehicles", clientId],
    queryFn: () =>
      api.listVehicles({ clientId: typeof clientId === "number" ? clientId : 0 }),
    enabled: typeof clientId === "number",
  });

  const save = useMutation({
    mutationFn: async (payload: Parameters<typeof api.saveOrder>[0]) =>
      api.saveOrder(payload),
    onSuccess: (res) => {
      if (orderId == null) {
        draftDoneRef.current = true;
        clearOrderDraft(user.id);
      }
      void queryClient.invalidateQueries();
      onSaved(res.id);
    },
    onError: (e) =>
      setError(e instanceof Error ? e.message : "Não foi possível salvar."),
  });

  // Peças cobradas (fornecidas pelo cliente fora) antes do desconto.
  const itemsGrossCents = items.reduce((sum, it) => {
    if (it.providedByClient) return sum;
    const price = parseMoney(it.priceText) ?? 0;
    const qty = Math.max(1, parseInt(it.qty, 10) || 1);
    return sum + (it.description.trim() ? price * qty : 0);
  }, 0);
  const laborCents = laborItems.reduce((sum, it) => {
    const price = parseMoney(it.priceText) ?? 0;
    return sum + (it.description.trim() ? price : 0);
  }, 0);
  // Descontos ao vivo: % nas peças sobre as peças cobradas; depois o
  // % no total sobre (peças com desconto + mão de obra). Texto inválido
  // conta como 0 na prévia e vira erro visível ao salvar.
  const partsDiscountBp = parsePercentBp(partsDiscountText) ?? 0;
  const partsDiscountCents = discountCents(itemsGrossCents, partsDiscountBp);
  const itemsCents = itemsGrossCents - partsDiscountCents;
  const subtotalCents = itemsCents + laborCents;
  const totalDiscountBp = parsePercentBp(totalDiscountText) ?? 0;
  const totalDiscountCents = discountCents(subtotalCents, totalDiscountBp);
  const totalCents = subtotalCents - totalDiscountCents;
  const partsDiscountInvalid =
    partsDiscountText.trim() !== "" &&
    parsePercentBp(partsDiscountText) == null;
  const totalDiscountInvalid =
    totalDiscountText.trim() !== "" &&
    parsePercentBp(totalDiscountText) == null;

  function toggleItemOpen(key: number) {
    setOpenItems((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleLaborOpen(key: number) {
    setOpenLabor((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function updateItem(key: number, patch: Partial<DraftItem>) {
    // Ao começar a escrever a descrição, a linha fica expandida: sem
    // isso ela se recolheria sozinha assim que ganhasse texto.
    if (patch.description?.trim()) {
      setOpenItems((prev) =>
        prev.has(key) ? prev : new Set(prev).add(key),
      );
    }
    setItems((prev) =>
      prev.map((it) => (it.key === key ? { ...it, ...patch } : it)),
    );
  }

  function updateLabor(key: number, patch: Partial<DraftLabor>) {
    if (patch.description?.trim()) {
      setOpenLabor((prev) =>
        prev.has(key) ? prev : new Set(prev).add(key),
      );
    }
    setLaborItems((prev) =>
      prev.map((it) => (it.key === key ? { ...it, ...patch } : it)),
    );
  }

  // Remover linha preenchida pede confirmação; depois dá pra desfazer.
  useEffect(() => {
    if (!lastRemoved) return;
    const t = window.setTimeout(() => setLastRemoved(null), 8000);
    return () => window.clearTimeout(t);
  }, [lastRemoved]);

  function doRemoveItem(key: number) {
    const idx = items.findIndex((x) => x.key === key);
    const row = items[idx];
    if (!row) return;
    setItems((prev) => {
      const next = prev.filter((x) => x.key !== key);
      return next.length > 0 ? next : [emptyItem()];
    });
    if (row.description.trim() || row.priceText.trim()) {
      setLastRemoved({ kind: "item", index: idx, row });
    }
  }

  function doRemoveLabor(key: number) {
    const idx = laborItems.findIndex((x) => x.key === key);
    const row = laborItems[idx];
    if (!row) return;
    setLaborItems((prev) => {
      const next = prev.filter((x) => x.key !== key);
      return next.length > 0 ? next : [emptyLabor()];
    });
    if (row.description.trim() || row.priceText.trim()) {
      setLastRemoved({ kind: "labor", index: idx, row });
    }
  }

  function requestRemoveItem(row: DraftItem) {
    if (row.description.trim() || row.priceText.trim()) {
      setPendingRemove({ kind: "item", row });
    } else {
      doRemoveItem(row.key);
    }
  }

  function requestRemoveLabor(row: DraftLabor) {
    if (row.description.trim() || row.priceText.trim()) {
      setPendingRemove({ kind: "labor", row });
    } else {
      doRemoveLabor(row.key);
    }
  }

  function undoRemove() {
    const lr = lastRemoved;
    if (!lr) return;
    setLastRemoved(null);
    // A linha restaurada volta expandida no celular, pra pessoa ver o
    // que voltou.
    if (lr.kind === "item") {
      setOpenItems((prev) => new Set(prev).add(lr.row.key));
    } else {
      setOpenLabor((prev) => new Set(prev).add(lr.row.key));
    }
    if (lr.kind === "item") {
      setItems((prev) => {
        const first = prev[0];
        const base =
          prev.length === 1 &&
          first &&
          !first.description.trim() &&
          !first.priceText.trim()
            ? []
            : prev;
        const next = [...base];
        next.splice(Math.min(lr.index, next.length), 0, lr.row);
        return next;
      });
    } else {
      setLaborItems((prev) => {
        const first = prev[0];
        const base =
          prev.length === 1 &&
          first &&
          !first.description.trim() &&
          !first.priceText.trim()
            ? []
            : prev;
        const next = [...base];
        next.splice(Math.min(lr.index, next.length), 0, lr.row);
        return next;
      });
    }
  }

  function handleSave() {
    setError("");
    // Se der erro de validação numa linha, ela precisa estar visível:
    // expande tudo no celular (no PC as linhas já ficam sempre abertas).
    setOpenItems(new Set(items.map((i) => i.key)));
    setOpenLabor(new Set(laborItems.map((i) => i.key)));
    if (typeof clientId !== "number") {
      setError("Escolha o cliente. Se for novo, cadastre em “+ Novo cliente”.");
      return;
    }
    const cleanItems: {
      description: string;
      qty: number;
      unitPriceCents: number;
      providedByClient: boolean;
    }[] = [];
    for (const it of items) {
      const desc = it.description.trim();
      if (!desc) {
        // Linha com valor (ou quantidade mexida) mas sem descrição: ERRO
        // visível — nunca descartar em silêncio, senão o valor some.
        if (it.priceText.trim() || (it.qty.trim() !== "" && it.qty.trim() !== "1")) {
          setError(
            "Tem uma peça/produto com valor mas sem descrição. Escreva o que é a peça ou apague o valor da linha.",
          );
          return;
        }
        continue;
      }
      const price = parseMoney(it.priceText);
      if (price == null) {
        setError(`Confira o valor de “${desc}”.`);
        return;
      }
      cleanItems.push({
        description: desc,
        qty: Math.min(999, Math.max(1, parseInt(it.qty, 10) || 1)),
        unitPriceCents: price,
        providedByClient: it.providedByClient,
      });
    }
    const cleanLabor: { description: string; unitPriceCents: number }[] = [];
    for (const it of laborItems) {
      const desc = it.description.trim();
      if (!desc) {
        if (it.priceText.trim()) {
          setError(
            "Tem um serviço de mão de obra com valor mas sem descrição. Escreva o nome do serviço ou apague o valor da linha.",
          );
          return;
        }
        continue;
      }
      const price = parseMoney(it.priceText);
      if (price == null) {
        setError(`Confira o valor do serviço “${desc}”.`);
        return;
      }
      cleanLabor.push({ description: desc, unitPriceCents: price });
    }
    if (cleanItems.length === 0 && cleanLabor.length === 0) {
      setError(
        "A ordem está vazia: adicione pelo menos uma peça/produto ou um serviço de mão de obra antes de salvar.",
      );
      return;
    }
    const partsBp = parsePercentBp(partsDiscountText);
    if (partsBp == null) {
      setError(
        "Confira o desconto nas peças: digite uma porcentagem de 0 a 100 (ex.: 10 ou 7,5).",
      );
      return;
    }
    const totalBp = parsePercentBp(totalDiscountText);
    if (totalBp == null) {
      setError(
        "Confira o desconto no total: digite uma porcentagem de 0 a 100 (ex.: 10 ou 7,5).",
      );
      return;
    }
    save.mutate({
      ...(orderId ? { id: orderId } : {}),
      clientId,
      vehicleId,
      serviceDate: date,
      status,
      partsDiscountBp: partsBp,
      totalDiscountBp: totalBp,
      notes: notes.trim(),
      items: cleanItems,
      laborItems: cleanLabor,
    });
  }

  if (orderId != null && existing.isPending) {
    return (
      <div>
        <ScreenHeader title="Editar ordem" onBack={onBack} />
        <Loading />
      </div>
    );
  }

  return (
    <div>
      <ScreenHeader
        title={
          orderId
            ? `Editar OS nº ${existing.data ? padNum(existing.data.order.number) : orderId}`
            : "Nova ordem de serviço"
        }
        onBack={onBack}
      />
      {/* pb bem maior no celular: a barra fixa do total (com a área
          segura do aparelho) não pode cobrir o último campo — era o
          valor da mão de obra ficando escondido atrás dela. */}
      <div className="mx-auto max-w-6xl space-y-4 px-4 pt-4 pb-52 sm:pb-32">
        {foundDraft ? (
          <div
            role="status"
            className="border-2 border-[var(--accent-strong)] bg-[var(--surface)] p-3"
          >
            <p className="text-base font-bold text-[var(--text)]">
              Rascunho encontrado de {fmtDraftWhen(foundDraft.savedAt)}
            </p>
            <p className="mt-0.5 text-sm font-semibold text-[var(--dim)]">
              Você começou uma ordem neste aparelho e não salvou. Quer
              continuar de onde parou?
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={continueDraft} className={primaryBtn}>
                Continuar rascunho
              </button>
              <button type="button" onClick={discardDraft} className={ghostBtn}>
                Descartar
              </button>
            </div>
          </div>
        ) : orderId == null && draftSavedAt != null ? (
          <p className="text-sm font-semibold text-[var(--dim)]" role="status">
            Rascunho salvo neste aparelho às{" "}
            {fmtDraftWhen(draftSavedAt).split(" às ")[1]} — pode fechar e
            continuar depois.
          </p>
        ) : null}
        <section aria-label="Dados da ordem">
          <SectionBar title="Dados da ordem" />
          <div className={panelCls + " border-t-0 p-3"}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Cliente">
                <div className="flex gap-2">
                  <select
                    aria-label="Cliente da ordem"
                    className={inputCls + " min-w-0 flex-1"}
                    value={clientId === "" ? "" : String(clientId)}
                    onChange={(e) => {
                      const v = e.target.value;
                      setClientId(v === "" ? "" : Number(v));
                      setVehicleId(null);
                    }}
                  >
                    <option value="">Selecione o cliente…</option>
                    {(clients.data?.clients ?? []).map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  {can("createClient") ? (
                    <button
                      type="button"
                      onClick={onNewClient}
                      aria-label="Cadastrar novo cliente"
                      className="flex shrink-0 items-center gap-1 border-2 border-[var(--border-strong)] bg-[var(--surface)] px-3 font-bold text-[var(--text)]"
                    >
                      <UserPlus size={20} />
                      Novo
                    </button>
                  ) : null}
                </div>
              </Field>

              <Field label="Carro do cliente">
                <div className="flex gap-2">
                  <select
                    aria-label="Carro da ordem"
                    className={inputCls + " min-w-0 flex-1"}
                    disabled={typeof clientId !== "number"}
                    value={vehicleId == null ? "" : String(vehicleId)}
                    onChange={(e) => {
                      const v = e.target.value;
                      setVehicleId(v === "" ? null : Number(v));
                    }}
                  >
                    <option value="">Sem carro específico</option>
                    {(vehicles.data?.vehicles ?? []).map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.description}
                        {v.plate ? ` · ${v.plate}` : ""}
                      </option>
                    ))}
                  </select>
                  {can("createVehicle") ? (
                    <button
                      type="button"
                      disabled={typeof clientId !== "number"}
                      onClick={() =>
                        typeof clientId === "number" && onNewVehicle(clientId)
                      }
                      aria-label="Cadastrar novo carro para o cliente"
                      className="flex shrink-0 items-center gap-1 border-2 border-[var(--border-strong)] bg-[var(--surface)] px-3 font-bold text-[var(--text)] disabled:opacity-40"
                    >
                      <Plus size={20} />
                      Carro
                    </button>
                  ) : null}
                </div>
              </Field>

              <Field label="Data">
                <input
                  {...FIELDS.saveOrder.serviceDate}
                  type="date"
                  aria-label="Data da ordem"
                  className={inputCls}
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </Field>

              <Field label="Situação">
                <div className="grid grid-cols-3 border-2 border-[var(--border-strong)]">
                  {(Object.keys(STATUS_META) as Status[]).map((s, i) => {
                    const M = STATUS_META[s];
                    const MIcon = M.Icon;
                    return (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setStatus(s)}
                        aria-pressed={status === s}
                        className={
                          "flex min-h-[2.5rem] items-center justify-center gap-1.5 px-2 py-2 text-sm font-bold uppercase " +
                          (i > 0 ? "border-l-2 border-[var(--border-strong)] " : "") +
                          (status === s
                            ? "bg-[var(--panel)] text-white hover:bg-[var(--panel-2)]"
                            : "bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-2)]")
                        }
                      >
                        <MIcon size={15} strokeWidth={2.5} />
                        {M.label}
                      </button>
                    );
                  })}
                </div>
              </Field>
            </div>
          </div>
        </section>

        <section aria-label="Peças e produtos">
          <SectionBar title="Peças e produtos" icon={<Package size={18} />} />
          <div className={panelCls + " border-t-0"}>
            {/* No celular (opção C) cada peça é uma linha simples —
                descrição + subtotal — que expande ao tocar; a linha de
                títulos e a tabela completa só aparecem a partir do sm. */}
            <div className="hidden items-center gap-1 border-b border-[var(--border-strong)] bg-[var(--surface-2)] px-3 py-1.5 text-xs font-bold tracking-wider uppercase sm:grid sm:grid-cols-[1fr_5.5rem_9rem_7rem_2.75rem]">
              <span>Descrição</span>
              <span className="text-center">Qtd.</span>
              <span className="text-right">Valor unit.</span>
              <span className="text-right">Subtotal</span>
              <span aria-hidden="true" />
            </div>
            <div className="divide-y divide-[var(--border)]">
              {items.map((it, idx) => {
                const price = parseMoney(it.priceText) ?? 0;
                const qty = Math.max(1, parseInt(it.qty, 10) || 1);
                const line = it.description.trim() ? price * qty : 0;
                const isOpen =
                  openItems.has(it.key) || !it.description.trim();
                return (
                  <div key={it.key} className="px-3 pt-2 sm:pt-1.5">
                    {/* Linha simples da peça (só celular): descrição,
                        subtotal e o selo de fornecido pelo cliente.
                        Tocar expande/recolhe os campos de edição. */}
                    <button
                      type="button"
                      onClick={() => toggleItemOpen(it.key)}
                      aria-expanded={isOpen}
                      aria-controls={`peca-campos-${it.key}`}
                      aria-label={`Editar peça ${idx + 1}: ${it.description}`}
                      className="flex w-full items-center gap-2 py-1 text-left sm:hidden"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-base font-semibold text-[var(--text)]">
                          {it.description}
                        </span>
                        {it.providedByClient ? (
                          <span className="block text-xs font-bold tracking-wider text-[var(--accent)] uppercase">
                            Fornecido pelo cliente
                          </span>
                        ) : null}
                      </span>
                      <span className="num shrink-0 text-base font-bold text-[var(--text)]">
                        {line > 0 ? brl(line) : "—"}
                      </span>
                      <ChevronDown
                        size={20}
                        aria-hidden="true"
                        className={
                          "shrink-0 text-[var(--dim)] " +
                          (isOpen ? "rotate-180" : "")
                        }
                      />
                    </button>
                    <div
                      id={`peca-campos-${it.key}`}
                      className={(isOpen ? "" : "hidden ") + "sm:block"}
                    >
                    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)_2.75rem] items-end gap-x-1.5 gap-y-1 sm:grid-cols-[minmax(0,1fr)_5.5rem_9rem_7rem_2.75rem] sm:items-center sm:gap-x-1">
                      <div className="col-span-3 sm:col-span-1">
                        <span className="mb-0.5 block text-xs font-bold tracking-wider text-[var(--dim)] uppercase sm:hidden">
                          Descrição
                        </span>
                        <input
                          {...FIELDS.saveOrder.items.description}
                          aria-label={`Descrição da peça ${idx + 1}`}
                          className={cellInputCls}
                          placeholder="Ex.: Impulsor MP Hilux 2.7"
                          value={it.description}
                          onChange={(e) =>
                            updateItem(it.key, { description: e.target.value })
                          }
                        />
                      </div>
                      <div>
                        <span className="mb-0.5 block text-center text-xs font-bold tracking-wider text-[var(--dim)] uppercase sm:hidden">
                          Qtd.
                        </span>
                        <input
                          {...FIELDS.saveOrder.items.qty}
                          type="number"
                          inputMode="numeric"
                          aria-label={`Quantidade da peça ${idx + 1}`}
                          className={cellInputCls + " num text-center"}
                          value={it.qty}
                          onChange={(e) =>
                            updateItem(it.key, { qty: e.target.value })
                          }
                        />
                      </div>
                      <div>
                        <span className="mb-0.5 block text-right text-xs font-bold tracking-wider text-[var(--dim)] uppercase sm:hidden">
                          Valor unit.
                        </span>
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label={`Valor unitário da peça ${idx + 1}`}
                          className={cellInputCls + " num text-right"}
                          placeholder="0,00"
                          value={it.priceText}
                          onChange={(e) =>
                            updateItem(it.key, { priceText: e.target.value })
                          }
                        />
                      </div>
                      <p className="num hidden pr-1 text-right text-base font-bold text-[var(--text)] sm:block">
                        {line > 0 && !it.providedByClient ? brl(line) : "—"}
                      </p>
                      <button
                        type="button"
                        aria-label={`Remover peça ${idx + 1}`}
                        onClick={() => requestRemoveItem(it)}
                        className="flex h-10 w-10 items-center justify-center justify-self-center text-[var(--red)] active:bg-[var(--surface-2)]"
                      >
                        <Trash2 size={20} />
                      </button>
                    </div>
                    {line > 0 && !it.providedByClient ? (
                      <p className="num pt-1 pr-12 text-right text-base font-bold text-[var(--dim)] sm:hidden">
                        Subtotal: {brl(line)}
                      </p>
                    ) : null}
                    <label className="flex cursor-pointer items-center gap-2 pt-1 pb-2 text-sm font-semibold text-[var(--dim)]">
                      <input
                        type="checkbox"
                        checked={it.providedByClient}
                        onChange={(e) =>
                          updateItem(it.key, {
                            providedByClient: e.target.checked,
                          })
                        }
                        aria-label={`Marcar peça ${idx + 1} como fornecida pelo cliente`}
                        className="h-5 w-5 shrink-0 accent-[var(--accent)]"
                      />
                      Fornecido pelo cliente
                    </label>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-[var(--border-strong)] bg-[var(--surface-2)] px-3 py-2">
              <span className="text-sm font-bold tracking-wider uppercase">
                Total produtos
              </span>
              <span className="num font-condensed text-xl font-bold">
                {brl(itemsGrossCents)}
              </span>
            </div>
            {/* Desconto em % sobre as peças cobradas (as fornecidas pelo
                cliente já estão fora do Total produtos). */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[var(--border)] px-3 py-2">
              <label
                htmlFor="desconto-pecas"
                className="text-sm font-bold tracking-wider uppercase"
              >
                Desconto nas peças
              </label>
              <span className="flex items-center gap-1">
                <input
                  id="desconto-pecas"
                  type="text"
                  inputMode="decimal"
                  aria-label="Desconto nas peças em porcentagem"
                  aria-invalid={partsDiscountInvalid}
                  className={cellInputCls + " num w-20 text-right"}
                  placeholder="0"
                  value={partsDiscountText}
                  onChange={(e) => setPartsDiscountText(e.target.value)}
                />
                <span aria-hidden="true" className="font-bold">
                  %
                </span>
              </span>
              <span
                className={
                  "num ml-auto font-condensed text-xl font-bold " +
                  (partsDiscountCents > 0
                    ? "text-[var(--red)]"
                    : "text-[var(--dim)]")
                }
              >
                −{brl(partsDiscountCents)}
              </span>
            </div>
            {partsDiscountInvalid ? (
              <p className="px-3 pb-2 text-sm font-semibold text-[var(--red)]">
                Digite uma porcentagem de 0 a 100 (ex.: 10 ou 7,5).
              </p>
            ) : null}
            {partsDiscountBp > 0 ? (
              <div className="flex items-center justify-between gap-3 border-t border-[var(--border)] bg-[var(--surface-2)] px-3 py-2">
                <span className="text-sm font-bold tracking-wider uppercase">
                  Produtos com desconto
                </span>
                <span className="num font-condensed text-xl font-bold">
                  {brl(itemsCents)}
                </span>
              </div>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => setItems((prev) => [...prev, emptyItem()])}
            className="mt-2 flex min-h-[2.5rem] w-full items-center justify-center gap-2 border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm font-bold text-[var(--text)] uppercase active:bg-[var(--surface-2)]"
          >
            <Plus size={20} strokeWidth={2.5} />
            Adicionar peça ou produto
          </button>
        </section>

        <section aria-label="Mão de obra">
          <SectionBar title="Mão de obra" icon={<Wrench size={18} />} />
          <div className={panelCls + " border-t-0"}>
            {/* Mesmo esquema das peças (opção C): no celular o serviço é
                uma linha simples que expande ao tocar. */}
            <div className="hidden items-center gap-1 border-b border-[var(--border-strong)] bg-[var(--surface-2)] px-3 py-1.5 text-xs font-bold tracking-wider uppercase sm:grid sm:grid-cols-[1fr_9rem_2.75rem]">
              <span>Serviço</span>
              <span className="text-right">Valor</span>
              <span aria-hidden="true" />
            </div>
            <div className="divide-y divide-[var(--border)]">
              {laborItems.map((it, idx) => {
                const price = parseMoney(it.priceText) ?? 0;
                const isOpen =
                  openLabor.has(it.key) || !it.description.trim();
                return (
                <div key={it.key} className="px-3 py-2 sm:py-1.5">
                  {/* Linha simples do serviço (só celular): nome + valor;
                      tocar expande/recolhe os campos de edição. */}
                  <button
                    type="button"
                    onClick={() => toggleLaborOpen(it.key)}
                    aria-expanded={isOpen}
                    aria-controls={`servico-campos-${it.key}`}
                    aria-label={`Editar serviço de mão de obra ${idx + 1}: ${it.description}`}
                    className="flex w-full items-center gap-2 py-1 text-left sm:hidden"
                  >
                    <span className="block min-w-0 flex-1 truncate text-base font-semibold text-[var(--text)]">
                      {it.description}
                    </span>
                    <span className="num shrink-0 text-base font-bold text-[var(--text)]">
                      {price > 0 ? brl(price) : "—"}
                    </span>
                    <ChevronDown
                      size={20}
                      aria-hidden="true"
                      className={
                        "shrink-0 text-[var(--dim)] " +
                        (isOpen ? "rotate-180" : "")
                      }
                    />
                  </button>
                  <div
                    id={`servico-campos-${it.key}`}
                    className={(isOpen ? "" : "hidden ") + "sm:block"}
                  >
                  <div className="grid grid-cols-[minmax(0,1fr)_2.75rem] items-end gap-x-1.5 gap-y-1 sm:grid-cols-[minmax(0,1fr)_9rem_2.75rem] sm:items-center sm:gap-x-1">
                    <div className="col-span-2 sm:col-span-1">
                      <span className="mb-0.5 block text-xs font-bold tracking-wider text-[var(--dim)] uppercase sm:hidden">
                        Serviço
                      </span>
                      <input
                        {...FIELDS.saveOrder.laborItems.description}
                        aria-label={`Nome do serviço de mão de obra ${idx + 1}`}
                        className={cellInputCls}
                        placeholder="Ex.: Troca de embreagem"
                        value={it.description}
                        onChange={(e) =>
                          updateLabor(it.key, { description: e.target.value })
                        }
                      />
                    </div>
                    <div>
                      <span className="mb-0.5 block text-right text-xs font-bold tracking-wider text-[var(--dim)] uppercase sm:hidden">
                        Valor
                      </span>
                      <input
                        type="text"
                        inputMode="decimal"
                        aria-label={`Valor do serviço de mão de obra ${idx + 1}`}
                        className={cellInputCls + " num text-right"}
                        placeholder="0,00"
                        value={it.priceText}
                        onChange={(e) =>
                          updateLabor(it.key, { priceText: e.target.value })
                        }
                      />
                    </div>
                    <button
                      type="button"
                      aria-label={`Remover serviço de mão de obra ${idx + 1}`}
                      onClick={() => requestRemoveLabor(it)}
                      className="flex h-10 w-10 items-center justify-center justify-self-center text-[var(--red)] active:bg-[var(--surface-2)]"
                    >
                      <Trash2 size={20} />
                    </button>
                  </div>
                  </div>
                </div>
                );
              })}
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-[var(--border-strong)] bg-[var(--surface-2)] px-3 py-2">
              <span className="text-sm font-bold tracking-wider uppercase">
                Total mão de obra
              </span>
              <span className="num font-condensed text-xl font-bold">
                {brl(laborCents)}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setLaborItems((prev) => [...prev, emptyLabor()])}
            className="mt-2 flex min-h-[2.5rem] w-full items-center justify-center gap-2 border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm font-bold text-[var(--text)] uppercase active:bg-[var(--surface-2)]"
          >
            <Plus size={20} strokeWidth={2.5} />
            Adicionar serviço de mão de obra
          </button>
        </section>

        {/* Fim da ordem: subtotal (peças com desconto + mão de obra),
            desconto em % sobre esse total e o total final. */}
        <section aria-label="Total da ordem">
          <SectionBar title="Total da ordem" />
          <div className={panelCls + " border-t-0"}>
            {partsDiscountBp > 0 || totalDiscountBp > 0 ? (
              <div className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="text-sm font-bold tracking-wider uppercase">
                  Subtotal
                </span>
                <span className="num font-condensed text-xl font-bold">
                  {brl(subtotalCents)}
                </span>
              </div>
            ) : null}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[var(--border)] px-3 py-2">
              <label
                htmlFor="desconto-total"
                className="text-sm font-bold tracking-wider uppercase"
              >
                Desconto no total
              </label>
              <span className="flex items-center gap-1">
                <input
                  id="desconto-total"
                  type="text"
                  inputMode="decimal"
                  aria-label="Desconto no total em porcentagem"
                  aria-invalid={totalDiscountInvalid}
                  className={cellInputCls + " num w-20 text-right"}
                  placeholder="0"
                  value={totalDiscountText}
                  onChange={(e) => setTotalDiscountText(e.target.value)}
                />
                <span aria-hidden="true" className="font-bold">
                  %
                </span>
              </span>
              <span
                className={
                  "num ml-auto font-condensed text-xl font-bold " +
                  (totalDiscountCents > 0
                    ? "text-[var(--red)]"
                    : "text-[var(--dim)]")
                }
              >
                −{brl(totalDiscountCents)}
              </span>
            </div>
            {totalDiscountInvalid ? (
              <p className="px-3 pb-2 text-sm font-semibold text-[var(--red)]">
                Digite uma porcentagem de 0 a 100 (ex.: 10 ou 7,5).
              </p>
            ) : null}
            <div className="flex items-center justify-between gap-3 border-t border-[var(--border-strong)] bg-[var(--surface-2)] px-3 py-2">
              <span className="text-sm font-bold tracking-wider uppercase">
                Total
              </span>
              <span className="num font-condensed text-2xl font-bold">
                {brl(totalCents)}
              </span>
            </div>
          </div>
        </section>

        <Field label="Observações">
          <input
            {...FIELDS.saveOrder.notes}
            aria-label="Observações da ordem"
            className={inputCls}
            placeholder="Ex.: cliente pediu urgência"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </Field>

        {error ? <ErrorNote>{error}</ErrorNote> : null}
      </div>

      {pendingRemove ? (
        <ConfirmDialog
          title={
            pendingRemove.kind === "item"
              ? "Remover esta peça?"
              : "Remover este serviço?"
          }
          confirmLabel="Sim, remover"
          onCancel={() => setPendingRemove(null)}
          onConfirm={() => {
            if (pendingRemove.kind === "item") {
              doRemoveItem(pendingRemove.row.key);
            } else {
              doRemoveLabor(pendingRemove.row.key);
            }
            setPendingRemove(null);
          }}
        >
          <p>
            {pendingRemove.kind === "item" ? "A peça " : "O serviço "}
            <strong>{pendingRemove.row.description}</strong>
            {pendingRemove.row.priceText.trim()
              ? ` (${pendingRemove.row.priceText})`
              : ""}{" "}
            sai desta ordem. Dá pra desfazer logo depois, se foi sem querer.
          </p>
        </ConfirmDialog>
      ) : null}

      {lastRemoved ? (
        <div
          className="fixed inset-x-0 bottom-[5.5rem] z-30 px-4"
          role="status"
        >
          <div className="mx-auto flex max-w-6xl items-center gap-3 border-2 border-[var(--border-strong)] bg-[var(--panel)] px-3 py-2 text-white">
            <span className="min-w-0 flex-1 text-sm font-semibold">
              {lastRemoved.kind === "item"
                ? "Peça removida da ordem."
                : "Serviço removido da ordem."}
            </span>
            <button
              type="button"
              onClick={undoRemove}
              className="inline-flex min-h-[2.5rem] shrink-0 items-center gap-1.5 bg-[var(--accent)] px-3 py-2 text-sm font-bold text-white uppercase"
            >
              <Undo2 size={18} />
              Desfazer
            </button>
            <button
              type="button"
              aria-label="Fechar aviso de desfazer"
              onClick={() => setLastRemoved(null)}
              className="flex h-10 w-10 shrink-0 items-center justify-center text-white"
            >
              <X size={20} />
            </button>
          </div>
        </div>
      ) : null}

      <div className="fixed right-0 bottom-0 left-0 z-20 border-t-[3px] border-[var(--accent)] bg-[var(--panel)] pb-safe">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2">
          <div className="min-w-0 flex-1 text-white">
            <p className="num truncate text-sm font-semibold text-[var(--on-panel-dim)]">
              Peças {brl(itemsCents)} + mão de obra {brl(laborCents)}
              {totalDiscountCents > 0
                ? ` − desconto ${brl(totalDiscountCents)}`
                : ""}
            </p>
            <p className="num font-condensed truncate text-2xl leading-none font-bold">
              Total {brl(totalCents)}
            </p>
          </div>
          <button
            type="button"
            onClick={handleSave}
            disabled={save.isPending}
            className={primaryBtn + " px-5"}
          >
            <Check size={18} strokeWidth={2.5} />
            {save.isPending ? "Salvando…" : "Salvar"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------- Ver ordem (documento) ----------

function OrderViewScreen({
  orderId,
  onBack,
  onEdit,
}: {
  orderId: number;
  onBack: () => void;
  onEdit: (id: number) => void;
}) {
  const queryClient = useQueryClient();
  const { showUndo } = useUndo();
  const { can } = useAccess();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pdfBusy, setPdfBusy] = useState(false);

  const detail = useQuery({
    queryKey: ["order", orderId],
    queryFn: () => api.getOrder({ id: orderId }),
  });
  const clients = useQuery({
    queryKey: ["clients"],
    queryFn: () => api.listClients({}),
  });
  const vehicles = useQuery({
    queryKey: ["vehicles-all"],
    queryFn: () => api.listVehicles({}),
  });
  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: () => api.getSettings({}),
  });

  const setStatus = useMutation({
    mutationFn: async (status: Status) =>
      api.setOrderStatus({ id: orderId, status }),
    onSuccess: () => void queryClient.invalidateQueries(),
    onError: (e) =>
      setError(e instanceof Error ? e.message : "Não foi possível atualizar."),
  });
  type OrderSnapshot = {
    order: {
      id: number;
      number: number;
      clientId: number;
      vehicleId: number | null;
      serviceDate: string;
      status: Status;
      partsDiscountBp: number;
      totalDiscountBp: number;
      notes: string;
    };
    items: {
      description: string;
      qty: number;
      unitPriceCents: number;
      providedByClient: boolean;
    }[];
    laborItems: { description: string; unitPriceCents: number }[];
  };
  const remove = useMutation({
    mutationFn: async (snap: OrderSnapshot) => {
      await api.deleteOrder({ id: orderId });
      return snap;
    },
    onSuccess: (snap) => {
      void queryClient.invalidateQueries();
      setDeleteOpen(false);
      showUndo({
        label: `Ordem nº ${padNum(snap.order.number)} excluída.`,
        restore: async () => {
          await api.restoreOrder({
            order: snap.order,
            items: snap.items,
            laborItems: snap.laborItems,
          });
        },
      });
      onBack();
    },
    onError: (e) =>
      setError(e instanceof Error ? e.message : "Não foi possível excluir."),
  });

  const order = detail.data?.order;
  const client = clients.data?.clients.find((c) => order && c.id === order.clientId);
  const vehicle = vehicles.data?.vehicles.find(
    (v) => order && v.id === order.vehicleId,
  );
  const settings = settingsQuery.data?.settings;

  function pdfArgs() {
    if (!order || !detail.data || !settings) return null;
    return {
      order,
      items: detail.data.items,
      laborItems: detail.data.laborItems,
      client,
      vehicle,
      settings,
    };
  }

  async function handleDownloadPdf() {
    const args = pdfArgs();
    if (!args) return;
    setError("");
    setNotice("");
    setPdfBusy(true);
    try {
      await downloadOrderPdf(args);
    } catch {
      setError("Não foi possível gerar o PDF agora. Tente de novo.");
    } finally {
      setPdfBusy(false);
    }
  }

  // Envio pro WhatsApp num fluxo só (botão único "Enviar no WhatsApp"):
  // 1) tenta o compartilhamento do aparelho com o PDF anexado E a mensagem
  //    pronta juntos — a pessoa só escolhe o WhatsApp e o contato.
  // 2) se o aparelho não suportar compartilhar arquivo + texto, plano B:
  //    baixa o PDF e abre a conversa do cliente no WhatsApp com a mesma
  //    mensagem pronta, avisando que é só anexar o PDF baixado na conversa.
  async function handleWhatsApp() {
    const args = pdfArgs();
    if (!args || !order) return;
    setError("");
    setNotice("");
    setPdfBusy(true);
    const waText = `Segue a ordem de serviço nº ${padNum(order.number)}, total ${brl(order.totalCents)}`;
    try {
      const result = await shareOrderPdf(args, waText);
      if (result === "unsupported") {
        const digits = (client?.phone ?? "").replace(/\D/g, "");
        const waNumber =
          digits.length === 10 || digits.length === 11
            ? `55${digits}`
            : digits.length >= 12
              ? digits
              : "";
        await downloadOrderPdf(args);
        const opened = window.open(
          `https://wa.me/${waNumber}?text=${encodeURIComponent(waText)}`,
          "_blank",
          "noopener,noreferrer",
        );
        setNotice(
          opened
            ? "O PDF foi baixado e a conversa do WhatsApp abriu com a mensagem pronta. É só anexar o PDF baixado na conversa e enviar."
            : "O PDF foi baixado. Abra o WhatsApp e anexe o PDF na conversa do cliente — a mensagem pronta é: “" +
                waText +
                "”.",
        );
      }
    } catch {
      setError("Não foi possível gerar o PDF agora. Tente de novo.");
    } finally {
      setPdfBusy(false);
    }
  }

  // Compartilhamento padrão do aparelho (botão "Compartilhar"): abre a
  // folha de compartilhamento só com o arquivo PDF anexado, pra pessoa
  // escolher qualquer aplicativo (WhatsApp, e-mail, Drive...). Se o
  // aparelho não suportar, baixa o PDF e avisa que é só anexar ele.
  async function handleShare() {
    const args = pdfArgs();
    if (!args) return;
    setError("");
    setNotice("");
    setPdfBusy(true);
    try {
      const result = await shareOrderPdfFile(args);
      if (result === "unsupported") {
        await downloadOrderPdf(args);
        setNotice(
          "Este aparelho não abre a tela de compartilhar. O PDF foi baixado — é só anexar ele no aplicativo que você quiser.",
        );
      }
    } catch {
      setError("Não foi possível gerar o PDF agora. Tente de novo.");
    } finally {
      setPdfBusy(false);
    }
  }

  return (
    <div>
      <ScreenHeader
        title={order ? `OS nº ${padNum(order.number)}` : "Ordem de serviço"}
        onBack={onBack}
      />
      <div className="mx-auto max-w-6xl px-4 pt-4 pb-8">
        {detail.isPending ? (
          <Loading />
        ) : detail.error || !order ? (
          <LoadError message="Ordem não encontrada." />
        ) : (
          <>
            <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1">
              <StatusBadge status={order.status} />
              <span className="num text-base font-semibold text-[var(--dim)]">
                {fmtDate(order.serviceDate)} · Total{" "}
                <strong className="text-[var(--text)]">
                  <CountUpBrl cents={order.totalCents} />
                </strong>
              </span>
            </div>

            {/* Barra de ações: o envio pro WhatsApp é um botão só — ele
                tenta mandar o PDF e a mensagem juntos e, se o aparelho não
                deixar, baixa o PDF e abre a conversa com a mensagem pronta.
                Ao lado, "Compartilhar" abre a folha padrão do aparelho só
                com o PDF anexado, pra escolher qualquer aplicativo.
                "Baixar PDF" fica como ação separada, só de baixar. */}
            <div className="mb-4 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={pdfBusy || !settings}
                onClick={() => void handleWhatsApp()}
                className={primaryBtn + " max-sm:w-full"}
              >
                <MessageCircle size={20} />
                {pdfBusy ? "Gerando…" : "Enviar no WhatsApp"}
              </button>
              <button
                type="button"
                disabled={pdfBusy || !settings}
                onClick={() => void handleShare()}
                className={ghostBtn + " max-sm:flex-1"}
              >
                <Share2 size={20} /> Compartilhar
              </button>
              <button
                type="button"
                disabled={pdfBusy || !settings}
                onClick={() => void handleDownloadPdf()}
                className={ghostBtn + " max-sm:flex-1"}
              >
                <Download size={20} /> Baixar PDF
              </button>
              {can("editOrder") ? (
                <button
                  type="button"
                  onClick={() => onEdit(order.id)}
                  className={ghostBtn + " max-sm:flex-1"}
                >
                  <Pencil size={20} /> Editar
                </button>
              ) : null}
              {can("editOrder") && order.status === "aberta" ? (
                <button
                  type="button"
                  disabled={setStatus.isPending}
                  onClick={() => setStatus.mutate("concluida")}
                  className={ghostBtn + " max-sm:flex-1"}
                >
                  <Check size={20} /> Marcar concluída
                </button>
              ) : can("editOrder") && order.status === "concluida" ? (
                <button
                  type="button"
                  disabled={setStatus.isPending}
                  onClick={() => setStatus.mutate("aberta")}
                  className={ghostBtn + " max-sm:flex-1"}
                >
                  Reabrir ordem
                </button>
              ) : null}
              {order.status !== "cancelada" ? (
                can("cancelOrder") ? (
                  <button
                    type="button"
                    disabled={setStatus.isPending}
                    onClick={() => setCancelOpen(true)}
                    className={dangerBtn + " max-sm:flex-1"}
                  >
                    <X size={20} /> Cancelar ordem
                  </button>
                ) : null
              ) : can("editOrder") ? (
                <button
                  type="button"
                  disabled={setStatus.isPending}
                  onClick={() => setStatus.mutate("aberta")}
                  className={ghostBtn + " max-sm:flex-1"}
                >
                  Reativar ordem
                </button>
              ) : null}
            </div>

            {error ? (
              <div className="mb-4">
                <ErrorNote>{error}</ErrorNote>
              </div>
            ) : null}
            {notice ? (
              <p className="pk-toast-in mb-4 flex items-center gap-2 border border-[var(--green)] bg-[var(--surface)] px-3 py-2 text-sm font-semibold text-[var(--text)]">
                <span className="text-[var(--green)]">
                  <AnimatedCheck size={20} />
                </span>
                <span>{notice}</span>
              </p>
            ) : null}

            <div className="border-2 border-[var(--border-strong)] bg-white p-4 text-neutral-900 sm:p-7">
              <div className="text-center">
                {settings?.logoUrl ? (
                  <img
                    src={settings.logoUrl}
                    alt={`Logo da ${settings.shopName}`}
                    className="mx-auto mb-2 max-h-16 w-auto object-contain"
                  />
                ) : null}
                <p className="text-3xl font-bold italic sm:text-4xl">
                  {(settings?.shopName?.trim() || DEFAULT_APP_NAME).toUpperCase()}
                </p>
                <p className="mt-1 text-sm font-bold italic">
                  {[settings?.ownerName, settings?.phone]
                    .filter(Boolean)
                    .join(" – ")}
                </p>
                <p className="text-sm italic">
                  {[
                    [settings?.city, settings?.address]
                      .filter(Boolean)
                      .join(", "),
                    settings?.cep ? `CEP ${settings.cep}` : "",
                  ]
                    .filter(Boolean)
                    .join(" - ")}
                </p>
              </div>

              <p className="mt-5 text-center text-2xl font-bold uppercase">
                Ordem de serviço nº {padNum(order.number)}
              </p>
              <p className="mt-1 text-right text-sm">
                Data: {fmtDate(order.serviceDate)}
              </p>

              <table className="mt-2 w-full border-collapse text-sm">
                <tbody>
                  <tr>
                    <td className="w-24 border border-neutral-500 px-3 py-2 text-center sm:w-36">
                      Cliente
                    </td>
                    <td className="border border-neutral-500 px-3 py-2">
                      {client?.name ?? order.clientName}
                    </td>
                  </tr>
                  <tr>
                    <td className="border border-neutral-500 px-3 py-2 text-center">
                      Endereço
                    </td>
                    <td className="border border-neutral-500 px-3 py-2">
                      {client?.address ?? ""}
                    </td>
                  </tr>
                  <tr>
                    <td className="border border-neutral-500 px-3 py-2 text-center">
                      Telefone
                    </td>
                    <td className="border border-neutral-500 px-3 py-2">
                      {client?.phone ?? ""}
                    </td>
                  </tr>
                  <tr>
                    <td className="border border-neutral-500 px-3 py-2 text-center">
                      Veiculo/Equipamento
                    </td>
                    <td className="border border-neutral-500 px-3 py-2">
                      {vehicle
                        ? `${vehicle.description}${vehicle.year ? ` · Ano ${vehicle.year}` : ""}${vehicle.plate ? ` · Placa ${vehicle.plate}` : ""}`
                        : order.vehicleLabel}
                    </td>
                  </tr>
                </tbody>
              </table>

              <hr className="mt-5 border-t-2 border-neutral-800" />

              <p className="mt-5 text-base font-bold">Produtos:</p>
              <table className="mt-1 w-full border-collapse text-sm">
                <tbody>
                  {detail.data.items.length > 0 ? (
                    detail.data.items.map((it) => (
                      <tr key={it.id}>
                        <td className="border border-neutral-500 px-3 py-2">
                          {it.description}
                          {it.qty > 1 ? ` (${it.qty}x)` : ""}
                          {it.providedByClient ? (
                            <span className="font-semibold">
                              {" "}
                              (fornecido pelo cliente)
                            </span>
                          ) : null}
                        </td>
                        <td className="w-24 border border-neutral-500 sm:w-32 px-3 py-2 text-right whitespace-nowrap">
                          {it.providedByClient
                            ? "—"
                            : brl(it.qty * it.unitPriceCents)}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td className="border border-neutral-500 px-3 py-2 text-neutral-500">
                        Nenhum produto lançado
                      </td>
                      <td className="w-24 border border-neutral-500 sm:w-32 px-3 py-2 text-right">
                        —
                      </td>
                    </tr>
                  )}
                  <tr>
                    <td className="border border-neutral-500 px-3 py-2 text-center font-bold">
                      Total Produtos
                    </td>
                    <td className="w-24 border border-neutral-500 sm:w-32 px-3 py-2 text-right font-bold whitespace-nowrap">
                      {brl(order.itemsGrossCents)}
                    </td>
                  </tr>
                  {order.partsDiscountBp > 0 ? (
                    <>
                      <tr>
                        <td className="border border-neutral-500 px-3 py-2">
                          Desconto nas peças ({fmtPercent(order.partsDiscountBp)})
                        </td>
                        <td className="w-24 border border-neutral-500 sm:w-32 px-3 py-2 text-right whitespace-nowrap">
                          −{brl(order.partsDiscountCents)}
                        </td>
                      </tr>
                      <tr>
                        <td className="border border-neutral-500 px-3 py-2 text-center font-bold">
                          Produtos com desconto
                        </td>
                        <td className="w-24 border border-neutral-500 sm:w-32 px-3 py-2 text-right font-bold whitespace-nowrap">
                          {brl(order.itemsCents)}
                        </td>
                      </tr>
                    </>
                  ) : null}
                </tbody>
              </table>

              <p className="mt-5 text-base font-bold">Mão de Obra:</p>
              {detail.data.laborItems.length > 0 ? (
                <table className="mt-1 w-full border-collapse text-sm">
                  <tbody>
                    {detail.data.laborItems.map((it) => (
                      <tr key={it.id}>
                        <td className="border border-neutral-500 px-3 py-2">
                          {it.description}
                        </td>
                        <td className="w-24 border border-neutral-500 sm:w-32 px-3 py-2 text-right whitespace-nowrap">
                          {brl(it.unitPriceCents)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}

              <table className="mt-5 w-full border-collapse text-sm">
                <tbody>
                  {order.totalDiscountBp > 0 ? (
                    <>
                      <tr>
                        <td className="border border-neutral-500 px-3 py-2 text-center font-bold">
                          Subtotal
                        </td>
                        <td className="w-24 border border-neutral-500 sm:w-32 px-3 py-2 text-right font-bold whitespace-nowrap">
                          {brl(order.subtotalCents)}
                        </td>
                      </tr>
                      <tr>
                        <td className="border border-neutral-500 px-3 py-2">
                          Desconto ({fmtPercent(order.totalDiscountBp)})
                        </td>
                        <td className="w-24 border border-neutral-500 sm:w-32 px-3 py-2 text-right whitespace-nowrap">
                          −{brl(order.totalDiscountCents)}
                        </td>
                      </tr>
                    </>
                  ) : null}
                  <tr>
                    <td className="border border-neutral-500 px-3 py-2 text-center text-base font-bold">
                      Total
                    </td>
                    <td className="w-24 border border-neutral-500 sm:w-32 px-3 py-2 text-right text-base font-bold whitespace-nowrap">
                      {brl(order.totalCents)}
                    </td>
                  </tr>
                </tbody>
              </table>

              {order.notes ? (
                <p className="mt-4 text-sm">
                  <strong>Observações:</strong> {order.notes}
                </p>
              ) : null}

              <div className="mt-10 grid grid-cols-2 gap-4 text-center text-sm sm:gap-8">
                <div>
                  <div className="border-t border-neutral-500 pt-1.5">
                    {client?.name ?? "Cliente"}
                  </div>
                </div>
                <div>
                  <div className="border-t border-neutral-500 pt-1.5">
                    {(settings?.shopName?.trim() || DEFAULT_APP_NAME).toUpperCase()}
                  </div>
                </div>
              </div>
            </div>

            {can("deleteOrder") ? (
              <div className="mt-6 border-t-2 border-[var(--border)] pt-4">
                <button
                  type="button"
                  onClick={() => setDeleteOpen(true)}
                  className="inline-flex min-h-[2.5rem] items-center gap-2 px-2 py-2 text-sm font-bold text-[var(--red)]"
                >
                  <Trash2 size={20} /> Excluir esta ordem
                </button>
              </div>
            ) : null}

            {deleteOpen ? (
              <DeleteOrderDialog
                order={order}
                pending={remove.isPending}
                onCancel={() => setDeleteOpen(false)}
                onConfirm={() => {
                  if (!detail.data) return;
                  remove.mutate({
                    order: {
                      id: order.id,
                      number: order.number,
                      clientId: order.clientId,
                      vehicleId: order.vehicleId,
                      serviceDate: order.serviceDate,
                      status: order.status,
                      partsDiscountBp: order.partsDiscountBp,
                      totalDiscountBp: order.totalDiscountBp,
                      notes: order.notes,
                    },
                    items: detail.data.items.map((it) => ({
                      description: it.description,
                      qty: it.qty,
                      unitPriceCents: it.unitPriceCents,
                      providedByClient: it.providedByClient,
                    })),
                    laborItems: detail.data.laborItems.map((it) => ({
                      description: it.description,
                      unitPriceCents: it.unitPriceCents,
                    })),
                  });
                }}
              />
            ) : null}
            {cancelOpen ? (
              <ConfirmDialog
                title={`Cancelar a ordem nº ${padNum(order.number)}?`}
                confirmLabel="Sim, cancelar a ordem"
                pending={setStatus.isPending}
                onCancel={() => setCancelOpen(false)}
                onConfirm={() => {
                  setStatus.mutate("cancelada");
                  setCancelOpen(false);
                }}
              >
                <p>
                  A ordem de <strong>{order.clientName}</strong>, no valor de{" "}
                  <strong>{brl(order.totalCents)}</strong>, sai dos totais e
                  dos relatórios. Ela não é apagada: dá pra reativar depois
                  nesta mesma tela.
                </p>
              </ConfirmDialog>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

// ---------- Clientes ----------

function ClientsScreen({
  onNewClient,
  onOpenClient,
}: {
  onNewClient: () => void;
  onOpenClient: (id: number) => void;
}) {
  const { can } = useAccess();
  const [search, setSearch] = useState("");
  const clients = useQuery({
    queryKey: ["clients"],
    queryFn: () => api.listClients({}),
  });
  const q = search.trim().toLowerCase();
  const qDigits = q.replace(/\D/g, "");
  const filtered = (clients.data?.clients ?? []).filter((c) => {
    if (!q) return true;
    if (c.name.toLowerCase().includes(q)) return true;
    if (c.address.toLowerCase().includes(q)) return true;
    // Telefone: compara só os dígitos (a máscara não atrapalha) e só
    // quando a busca tem dígitos — sem isso, um texto sem número casava
    // com o telefone de todo mundo.
    if (
      qDigits.length >= 2 &&
      c.phone.replace(/\D/g, "").includes(qDigits)
    )
      return true;
    return false;
  });

  return (
    <div className="space-y-4">
      <SectionBar title="Clientes" />
      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search
            size={18}
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--dim)]"
          />
          <input
            aria-label="Buscar cliente por nome, telefone ou endereço"
            className={inputCls + " pl-10"}
            placeholder="Buscar nome ou telefone…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        {can("createClient") ? (
          <button type="button" onClick={onNewClient} className={primaryBtn}>
            <UserPlus size={24} />
            Novo cliente
          </button>
        ) : null}
      </div>

      {clients.isPending ? (
        <Loading />
      ) : clients.error ? (
        <LoadError message={String(clients.error)} />
      ) : filtered.length > 0 ? (
        <>
          <p className="text-base font-semibold text-[var(--dim)]" role="status">
            {filtered.length}{" "}
            {filtered.length === 1 ? "cliente" : "clientes"}
          </p>
          <div className={panelCls + " overflow-x-auto"}>
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th scope="col" className={thCls}>Nome</th>
                  <th scope="col" className={thCls + " hidden md:table-cell"}>
                    Telefone
                  </th>
                  <th scope="col" className={thCls + " hidden lg:table-cell"}>
                    Endereço
                  </th>
                  <th scope="col" className={thCls + " text-right"}>
                    Carros
                  </th>
                  <th scope="col" className={thCls + " text-right"}>
                    Ordens
                  </th>
                  <th scope="col" className={thCls}>
                    <span className="sr-only">Abrir</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {filtered.map((c, i) => (
                  <tr
                    key={c.id}
                    onClick={() => onOpenClient(c.id)}
                    style={cascadeDelay(i)}
                    className={
                      "pk-row-in cursor-pointer " +
                      (i % 2 === 1 ? "bg-[var(--row-alt)]" : "bg-[var(--surface)]")
                    }
                  >
                    <td className={tdCls}>
                      <span className="text-base leading-snug font-bold text-[var(--text)]">
                        {c.name}
                      </span>
                      {c.phone ? (
                        <span className="num block text-base text-[var(--dim)] md:hidden">
                          {c.phone}
                        </span>
                      ) : null}
                    </td>
                    <td className={tdCls + " num hidden text-base text-[var(--text)] md:table-cell"}>
                      {c.phone || "—"}
                    </td>
                    <td className={tdCls + " hidden max-w-56 truncate text-base text-[var(--text)] lg:table-cell"}>
                      {c.address || "—"}
                    </td>
                    <td className={tdCls + " num text-right text-base font-bold"}>
                      {c.vehicleCount}
                    </td>
                    <td className={tdCls + " num text-right text-base font-bold"}>
                      {c.orderCount}
                    </td>
                    <td className={tdCls + " w-10 text-[var(--dim)]"}>
                      <ChevronRight size={22} aria-hidden="true" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <EmptyState
          icon={<Users size={28} />}
          title={
            clients.data && clients.data.clients.length === 0
              ? "Nenhum cliente cadastrado"
              : "Nenhum cliente encontrado"
          }
          hint={
            clients.data && clients.data.clients.length === 0
              ? can("createClient")
                ? "Toque em “Novo cliente” para cadastrar o primeiro cliente da oficina."
                : "Os clientes cadastrados na oficina vão aparecer aqui."
              : "Tente buscar por outro nome ou telefone."
          }
        />
      )}
    </div>
  );
}

function VehiclesScreen({
  onOpenClient,
}: {
  onOpenClient: (id: number) => void;
}) {
  const [search, setSearch] = useState("");
  const vehicles = useQuery({
    queryKey: ["vehicles-all"],
    queryFn: () => api.listVehicles({}),
  });
  const clients = useQuery({
    queryKey: ["clients"],
    queryFn: () => api.listClients({}),
  });
  const clientName = new Map(
    (clients.data?.clients ?? []).map((c) => [c.id, c.name]),
  );
  const q = search.trim().toLowerCase();
  const filtered = (vehicles.data?.vehicles ?? []).filter((v) => {
    if (!q) return true;
    const owner = (clientName.get(v.clientId) ?? "").toLowerCase();
    return (
      v.description.toLowerCase().includes(q) ||
      v.plate.toLowerCase().includes(q) ||
      owner.includes(q)
    );
  });

  return (
    <div className="space-y-4">
      <SectionBar title="Veículos" />
      <div className="relative">
        <Search
          size={22}
          className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--dim)]"
        />
        <input
          aria-label="Buscar veículo por modelo, placa ou cliente"
          className={inputCls + " pl-10"}
          placeholder="Buscar carro, placa ou cliente…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      <p className="text-base text-[var(--dim)]">
        Toque num veículo pra abrir o cliente dele. Pra cadastrar um carro novo,
        abra o cliente e toque em “Adicionar carro”.
      </p>

      {vehicles.isPending || clients.isPending ? (
        <Loading />
      ) : vehicles.error ? (
        <LoadError message={String(vehicles.error)} />
      ) : filtered.length > 0 ? (
        <div className={panelCls + " overflow-x-auto"}>
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th scope="col" className={thCls}>Veículo</th>
                <th scope="col" className={thCls + " hidden sm:table-cell"}>
                  Placa
                </th>
                <th scope="col" className={thCls + " hidden sm:table-cell"}>
                  Ano
                </th>
                <th scope="col" className={thCls}>Cliente</th>
                <th scope="col" className={thCls}>
                  <span className="sr-only">Abrir</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {filtered.map((v, i) => (
                <tr
                  key={v.id}
                  onClick={() => onOpenClient(v.clientId)}
                  style={cascadeDelay(i)}
                  className={
                    "pk-row-in cursor-pointer " +
                    (i % 2 === 1 ? "bg-[var(--row-alt)]" : "bg-[var(--surface)]")
                  }
                >
                  <td className={tdCls}>
                    <span className="text-base leading-snug font-bold text-[var(--text)]">
                      {v.description}
                    </span>
                    <span className="num block text-base text-[var(--dim)] sm:hidden">
                      {[v.plate, v.year].filter(Boolean).join(" · ") ||
                        "Sem placa/ano"}
                    </span>
                    {v.notes ? (
                      <span className="block text-base text-[var(--dim)]">
                        {v.notes}
                      </span>
                    ) : null}
                  </td>
                  <td className={tdCls + " num hidden text-base font-semibold sm:table-cell"}>
                    {v.plate || "—"}
                  </td>
                  <td className={tdCls + " num hidden text-base sm:table-cell"}>
                    {v.year || "—"}
                  </td>
                  <td className={tdCls + " text-base font-semibold text-[var(--text)]"}>
                    {clientName.get(v.clientId) ?? "—"}
                  </td>
                  <td className={tdCls + " w-10 text-[var(--dim)]"}>
                    <ChevronRight size={22} aria-hidden="true" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState
          icon={<Car size={28} />}
          title={
            vehicles.data && vehicles.data.vehicles.length === 0
              ? "Nenhum veículo cadastrado"
              : "Nenhum veículo encontrado"
          }
          hint={
            vehicles.data && vehicles.data.vehicles.length === 0
              ? "Os carros aparecem aqui quando você cadastra dentro de um cliente."
              : "Tente buscar por outro modelo, placa ou nome."
          }
        />
      )}
    </div>
  );
}

function ClientDetailScreen({
  clientId,
  onBack,
  onEditClient,
  onNewVehicle,
  onEditVehicle,
  onNewOrder,
  onOpenOrder,
}: {
  clientId: number;
  onBack: () => void;
  onEditClient: (id: number) => void;
  onNewVehicle: (clientId: number) => void;
  onEditVehicle: (clientId: number, vehicleId: number) => void;
  onNewOrder: (clientId: number) => void;
  onOpenOrder: (id: number) => void;
}) {
  const queryClient = useQueryClient();
  const { showUndo } = useUndo();
  const { can } = useAccess();
  const [confirmDeleteClient, setConfirmDeleteClient] = useState(false);
  const [confirmDeleteVehicle, setConfirmDeleteVehicle] = useState<number | null>(null);
  const [error, setError] = useState("");

  const clients = useQuery({
    queryKey: ["clients"],
    queryFn: () => api.listClients({}),
  });
  const vehicles = useQuery({
    queryKey: ["vehicles", clientId],
    queryFn: () => api.listVehicles({ clientId }),
  });
  const orders = useQuery({
    queryKey: ["orders-client", clientId],
    queryFn: () => api.listOrders({ clientId, limit: 100 }),
  });

  const client: Client | undefined = clients.data?.clients.find(
    (c) => c.id === clientId,
  );

  type ClientSnapshot = {
    client: {
      id: number;
      name: string;
      phone: string;
      address: string;
      notes: string;
    };
    vehicles: {
      id: number;
      description: string;
      plate: string;
      year: string;
      notes: string;
    }[];
  };
  const delClient = useMutation({
    mutationFn: async (snap: ClientSnapshot) => {
      await api.deleteClient({ id: clientId });
      return snap;
    },
    onSuccess: (snap) => {
      void queryClient.invalidateQueries();
      setConfirmDeleteClient(false);
      showUndo({
        label: `Cliente ${snap.client.name} excluído.`,
        restore: async () => {
          await api.restoreClient({
            client: snap.client,
            vehicles: snap.vehicles,
          });
        },
      });
      onBack();
    },
    onError: (e) =>
      setError(e instanceof Error ? e.message : "Não foi possível excluir."),
  });
  const delVehicle = useMutation({
    mutationFn: async (v: Vehicle) => {
      await api.deleteVehicle({ id: v.id });
      return v;
    },
    onSuccess: (v) => {
      void queryClient.invalidateQueries();
      setConfirmDeleteVehicle(null);
      showUndo({
        label: `Carro ${v.description} excluído.`,
        restore: async () => {
          await api.restoreVehicle({
            vehicle: {
              id: v.id,
              clientId: v.clientId,
              description: v.description,
              plate: v.plate,
              year: v.year,
              notes: v.notes,
            },
          });
        },
      });
    },
    onError: (e) =>
      setError(e instanceof Error ? e.message : "Não foi possível excluir."),
  });

  const infoRows: { label: string; value: string }[] = client
    ? [
        { label: "Telefone", value: client.phone || "—" },
        { label: "Endereço", value: client.address || "—" },
        ...(client.notes
          ? [{ label: "Observações", value: client.notes }]
          : []),
      ]
    : [];

  return (
    <div>
      <ScreenHeader title="Cliente" onBack={onBack} />
      <div className="mx-auto max-w-6xl space-y-4 px-4 pt-4 pb-8">
        {clients.isPending ? (
          <Loading />
        ) : !client ? (
          <LoadError message="Cliente não encontrado." />
        ) : (
          <>
            <section aria-label="Dados do cliente">
              <SectionBar
                title={client.name}
                right={
                  can("editClient") ? (
                    <button
                      type="button"
                      onClick={() => onEditClient(client.id)}
                      className="flex min-h-[2.25rem] items-center gap-1.5 px-2 text-sm font-bold text-white uppercase"
                    >
                      <Pencil size={18} /> Editar
                    </button>
                  ) : undefined
                }
              />
              <div className={panelCls + " border-t-0"}>
                <dl className="divide-y divide-[var(--border)]">
                  {infoRows.map((r) => (
                    <div
                      key={r.label}
                      className="grid grid-cols-[7.5rem_1fr] gap-2 px-4 py-3 sm:grid-cols-[10rem_1fr]"
                    >
                      <dt className="text-sm font-bold tracking-wide text-[var(--dim)] uppercase">
                        {r.label}
                      </dt>
                      <dd className="text-base font-semibold text-[var(--text)]">
                        {r.value}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
              {can("createOrder") ? (
                <button
                  type="button"
                  onClick={() => onNewOrder(client.id)}
                  className={primaryBtn + " mt-4 w-full"}
                >
                  <Plus size={22} strokeWidth={2.75} />
                  Nova ordem para este cliente
                </button>
              ) : null}
            </section>

            {error ? <ErrorNote>{error}</ErrorNote> : null}

            <section aria-label="Carros do cliente">
              <SectionBar
                title="Carros"
                right={
                  can("createVehicle") ? (
                    <button
                      type="button"
                      onClick={() => onNewVehicle(client.id)}
                      className="flex min-h-[2.25rem] items-center gap-1.5 px-2 text-sm font-bold text-white uppercase"
                    >
                      <Plus size={18} strokeWidth={2.5} /> Adicionar
                    </button>
                  ) : undefined
                }
              />
              <div className="mt-3">
                {vehicles.isPending ? (
                  <Loading />
                ) : (vehicles.data?.vehicles.length ?? 0) > 0 ? (
                  <div className={panelCls}>
                    <div className="divide-y divide-[var(--border)]">
                      {vehicles.data?.vehicles.map((v: Vehicle, i: number) => (
                        <div
                          key={v.id}
                          className={
                            "px-4 py-3 " +
                            (i % 2 === 1 ? "bg-[var(--row-alt)]" : "")
                          }
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <p className="flex items-center gap-2 text-base font-bold text-[var(--text)]">
                                <Car size={20} className="shrink-0" />
                                {v.description}
                              </p>
                              <p className="num mt-0.5 text-base text-[var(--dim)]">
                                {[v.plate, v.year].filter(Boolean).join(" · ") ||
                                  "Sem placa/ano"}
                              </p>
                              {v.notes ? (
                                <p className="text-base text-[var(--dim)]">
                                  {v.notes}
                                </p>
                              ) : null}
                            </div>
                            <div className="flex shrink-0 gap-1">
                              {can("editVehicle") ? (
                                <button
                                  type="button"
                                  aria-label={`Editar carro ${v.description}`}
                                  onClick={() => onEditVehicle(client.id, v.id)}
                                  className="flex h-9 w-9 items-center justify-center border-2 border-[var(--border-strong)] text-[var(--text)] active:bg-[var(--surface-2)]"
                                >
                                  <Pencil size={19} />
                                </button>
                              ) : null}
                              {can("deleteVehicle") ? (
                                <button
                                  type="button"
                                  aria-label={`Excluir carro ${v.description}`}
                                  onClick={() => setConfirmDeleteVehicle(v.id)}
                                  className="flex h-9 w-9 items-center justify-center border-2 border-[var(--red)] text-[var(--red)] active:bg-[var(--surface-2)]"
                                >
                                  <Trash2 size={19} />
                                </button>
                              ) : null}
                            </div>
                          </div>
{/* A confirmação de excluir o carro abre em pop-up (abaixo). */}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <EmptyState
                    icon={<Car size={26} />}
                    title="Nenhum carro cadastrado"
                    hint="Adicione o carro do cliente para agilizar as próximas ordens."
                  />
                )}
              </div>
            </section>

            <section aria-label="Histórico de ordens">
              <SectionBar title="Histórico de ordens" />
              <div className="mt-3">
                {orders.isPending ? (
                  <Loading />
                ) : (orders.data?.orders.length ?? 0) > 0 ? (
                  <OrderTable
                    orders={orders.data?.orders ?? []}
                    onOpen={onOpenOrder}
                  />
                ) : (
                  <EmptyState
                    icon={<ClipboardList size={26} />}
                    title="Nenhuma ordem ainda"
                    hint="As ordens de serviço deste cliente vão aparecer aqui."
                  />
                )}
              </div>
            </section>

            {can("deleteClient") ? (
              <section className="border-t-2 border-[var(--border)] pt-4">
                <button
                  type="button"
                  onClick={() => setConfirmDeleteClient(true)}
                  className="inline-flex min-h-[2.5rem] items-center gap-2 px-2 py-2 text-sm font-bold text-[var(--red)]"
                >
                  <Trash2 size={20} /> Excluir cliente
                </button>
              </section>
            ) : null}

            {confirmDeleteClient ? (
              <ConfirmDialog
                title={`Excluir o cliente ${client.name}?`}
                confirmLabel="Sim, excluir o cliente"
                pending={delClient.isPending}
                onCancel={() => setConfirmDeleteClient(false)}
                onConfirm={() =>
                  delClient.mutate({
                    client: {
                      id: client.id,
                      name: client.name,
                      phone: client.phone,
                      address: client.address,
                      notes: client.notes,
                    },
                    vehicles: (vehicles.data?.vehicles ?? []).map((v) => ({
                      id: v.id,
                      description: v.description,
                      plate: v.plate,
                      year: v.year,
                      notes: v.notes,
                    })),
                  })
                }
              >
                <p>
                  O cliente <strong>{client.name}</strong> e os carros dele
                  somem do sistema. Logo depois de excluir, você tem alguns
                  segundos pra tocar em “Desfazer” e trazer tudo de volta.
                </p>
                <p>
                  Se o cliente já tiver ordens de serviço, a exclusão é
                  bloqueada pra não apagar o histórico.
                </p>
              </ConfirmDialog>
            ) : null}
            {confirmDeleteVehicle != null
              ? (() => {
                  const v = (vehicles.data?.vehicles ?? []).find(
                    (x) => x.id === confirmDeleteVehicle,
                  );
                  if (!v) return null;
                  return (
                    <ConfirmDialog
                      title="Excluir este carro?"
                      confirmLabel="Sim, excluir o carro"
                      pending={delVehicle.isPending}
                      onCancel={() => setConfirmDeleteVehicle(null)}
                      onConfirm={() => delVehicle.mutate(v)}
                    >
                      <p>
                        O carro <strong>{v.description}</strong>
                        {v.plate ? ` (${v.plate})` : ""} sai do cadastro de{" "}
                        <strong>{client.name}</strong>. As ordens antigas dele
                        continuam no histórico, sem o carro. Logo depois de
                        excluir, você tem alguns segundos pra tocar em
                        “Desfazer”.
                      </p>
                    </ConfirmDialog>
                  );
                })()
              : null}
          </>
        )}
      </div>
    </div>
  );
}

function ClientFormScreen({
  clientId,
  onBack,
  onSaved,
}: {
  clientId?: number;
  onBack: () => void;
  onSaved: (id: number) => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [notes, setNotes] = useState("");
  const [nameError, setNameError] = useState("");
  const [phoneError, setPhoneError] = useState("");
  const [error, setError] = useState("");
  const seeded = useRef(false);

  const clients = useQuery({
    queryKey: ["clients"],
    queryFn: () => api.listClients({}),
    enabled: clientId != null,
  });

  useEffect(() => {
    if (clientId == null) {
      seeded.current = true;
      return;
    }
    const c = clients.data?.clients.find((x) => x.id === clientId);
    if (c && !seeded.current) {
      seeded.current = true;
      setName(c.name);
      setPhone(c.phone);
      setAddress(c.address);
      setNotes(c.notes);
    }
  }, [clients.data, clientId]);

  const save = useMutation({
    mutationFn: async () =>
      api.saveClient({
        ...(clientId ? { id: clientId } : {}),
        name: name.trim(),
        phone: phone.trim(),
        address: address.trim(),
        notes: notes.trim(),
      }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries();
      onSaved(res.id);
    },
    onError: (e) =>
      setError(e instanceof Error ? e.message : "Não foi possível salvar."),
  });

  return (
    <div>
      <ScreenHeader
        title={clientId ? "Editar cliente" : "Novo cliente"}
        onBack={onBack}
      />
      <form
        className="mx-auto max-w-6xl space-y-4 px-4 pt-4 pb-8"
        onSubmit={(e) => {
          e.preventDefault();
          setNameError("");
          setPhoneError("");
          setError("");
          if (!name.trim()) {
            setNameError("Informe o nome do cliente.");
            return;
          }
          const pErr = phoneFormatError(phone);
          if (pErr) {
            setPhoneError(pErr);
            return;
          }
          save.mutate();
        }}
      >
        <Field label="Nome" error={nameError}>
          <input
            {...FIELDS.saveClient.name}
            aria-label="Nome do cliente"
            className={inputCls}
            placeholder="Ex.: José da Silva"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field label="Telefone / WhatsApp" error={phoneError || undefined}>
          <input
            {...FIELDS.saveClient.phone}
            type="tel"
            inputMode="tel"
            aria-label="Telefone do cliente"
            className={inputCls}
            placeholder="Ex.: (88) 99999-0000"
            value={phone}
            onChange={(e) => setPhone(maskPhone(e.target.value))}
          />
        </Field>
        <Field label="Endereço">
          <input
            {...FIELDS.saveClient.address}
            aria-label="Endereço do cliente"
            className={inputCls}
            placeholder="Rua, número, bairro"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />
        </Field>
        <Field label="Observações">
          <input
            {...FIELDS.saveClient.notes}
            aria-label="Observações sobre o cliente"
            className={inputCls}
            placeholder="Opcional"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </Field>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <button
          type="submit"
          disabled={save.isPending}
          className={primaryBtn + " w-full"}
        >
          <Check size={18} strokeWidth={2.5} />
          {save.isPending ? "Salvando…" : "Salvar cliente"}
        </button>
      </form>
    </div>
  );
}

function VehicleFormScreen({
  clientId,
  vehicleId,
  onBack,
  onSaved,
}: {
  clientId: number;
  vehicleId?: number;
  onBack: () => void;
  onSaved: (id: number) => void;
}) {
  const queryClient = useQueryClient();
  const [description, setDescription] = useState("");
  const [plate, setPlate] = useState("");
  const [year, setYear] = useState("");
  const [notes, setNotes] = useState("");
  const [descError, setDescError] = useState("");
  const [plateError, setPlateError] = useState("");
  const [yearError, setYearError] = useState("");
  const [error, setError] = useState("");
  const seeded = useRef(false);

  const vehicles = useQuery({
    queryKey: ["vehicles", clientId],
    queryFn: () => api.listVehicles({ clientId }),
    enabled: vehicleId != null,
  });

  useEffect(() => {
    if (vehicleId == null) {
      seeded.current = true;
      return;
    }
    const v = vehicles.data?.vehicles.find((x) => x.id === vehicleId);
    if (v && !seeded.current) {
      seeded.current = true;
      setDescription(v.description);
      setPlate(v.plate);
      setYear(v.year);
      setNotes(v.notes);
    }
  }, [vehicles.data, vehicleId]);

  const save = useMutation({
    mutationFn: async () =>
      api.saveVehicle({
        ...(vehicleId ? { id: vehicleId } : {}),
        clientId,
        description: description.trim(),
        plate: plate.trim(),
        year: year.trim(),
        notes: notes.trim(),
      }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries();
      onSaved(res.id);
    },
    onError: (e) =>
      setError(e instanceof Error ? e.message : "Não foi possível salvar."),
  });

  return (
    <div>
      <ScreenHeader
        title={vehicleId ? "Editar carro" : "Novo carro"}
        onBack={onBack}
      />
      <form
        className="mx-auto max-w-6xl space-y-4 px-4 pt-4 pb-8"
        onSubmit={(e) => {
          e.preventDefault();
          setDescError("");
          setPlateError("");
          setYearError("");
          setError("");
          if (!description.trim()) {
            setDescError("Descreva o carro (ex.: Corolla 2000).");
            return;
          }
          const plErr = plateFormatError(plate);
          if (plErr) {
            setPlateError(plErr);
            return;
          }
          const yErr = yearFormatError(year);
          if (yErr) {
            setYearError(yErr);
            return;
          }
          save.mutate();
        }}
      >
        <Field label="Carro (modelo e ano)" error={descError}>
          <input
            {...FIELDS.saveVehicle.description}
            aria-label="Descrição do carro"
            className={inputCls}
            placeholder="Ex.: Corolla 2000"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Placa" error={plateError || undefined}>
            <input
              {...FIELDS.saveVehicle.plate}
              aria-label="Placa do carro"
              className={inputCls + " uppercase"}
              placeholder="ABC-1234 ou ABC1D23"
              value={plate}
              onChange={(e) => setPlate(e.target.value.toUpperCase())}
            />
          </Field>
          <Field label="Ano" error={yearError || undefined}>
            <input
              {...FIELDS.saveVehicle.year}
              inputMode="numeric"
              aria-label="Ano do carro"
              className={inputCls}
              placeholder="2000"
              value={year}
              onChange={(e) =>
                setYear(e.target.value.replace(/\D/g, "").slice(0, 4))
              }
            />
          </Field>
        </div>
        <Field label="Observações">
          <input
            {...FIELDS.saveVehicle.notes}
            aria-label="Observações sobre o carro"
            className={inputCls}
            placeholder="Opcional"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </Field>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <button
          type="submit"
          disabled={save.isPending}
          className={primaryBtn + " w-full"}
        >
          <Check size={18} strokeWidth={2.5} />
          {save.isPending ? "Salvando…" : "Salvar carro"}
        </button>
      </form>
    </div>
  );
}

// ---------- Relatórios ----------

function ChartTip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: { value?: number | string }[];
  label?: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const v = Number(payload[0]?.value ?? 0);
  return (
    <div className="border-2 border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2">
      <p className="text-sm font-bold text-[var(--dim)]">{label}</p>
      <p className="num font-condensed text-lg font-bold text-[var(--text)]">
        {brl(Math.round(v * 100))}
      </p>
    </div>
  );
}

type ReportPeriod = "semana" | "mes" | "personalizado";

function ReportsScreen({
  onOpenOrder,
  onOpenClient,
}: {
  onOpenOrder: (id: number) => void;
  onOpenClient: (id: number) => void;
}) {
  const [period, setPeriod] = useState<ReportPeriod>("semana");
  const today = todayStr();
  // Período personalizado: começa no mês atual (dia 1 até hoje) e a pessoa
  // ajusta as duas datas; o relatório inteiro passa a valer pra esse
  // intervalo.
  const [customStart, setCustomStart] = useState(() => `${today.slice(0, 8)}01`);
  const [customEnd, setCustomEnd] = useState(today);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState("");
  const customInvalid =
    period === "personalizado" &&
    (!customStart || !customEnd || customStart > customEnd);
  const report = useQuery({
    queryKey: [
      "report",
      period,
      today,
      period === "personalizado" ? customStart : "",
      period === "personalizado" ? customEnd : "",
    ],
    queryFn: () =>
      period === "personalizado"
        ? api.getReport({
            period,
            today,
            start: customStart,
            end: customEnd,
          })
        : api.getReport({ period, today }),
    enabled: !customInvalid,
  });
  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: () => api.getSettings({}),
  });
  const data = report.data;

  const chartData = (data?.daily ?? []).map((d) => ({
    label:
      period === "semana" || (data?.daily.length ?? 0) <= 14
        ? `${weekdayShort(d.date)} ${fmtDateShort(d.date)}`
        : fmtDateShort(d.date),
    total: d.totalCents / 100,
  }));
  const daysWithValue = (data?.daily ?? []).filter((d) => d.totalCents > 0);

  const laborDiff = data ? data.laborCents - data.prevLaborCents : 0;
  const laborPct =
    data && data.totalCents > 0
      ? Math.round((data.laborCents / data.totalCents) * 100)
      : 0;

  const prevLabel =
    period === "semana"
      ? "semana passada"
      : period === "mes"
        ? "mês passado"
        : "período anterior";

  const totals: { label: string; value: string; sub?: string }[] = data
    ? [
        {
          label:
            period === "semana"
              ? "Mão de obra da semana"
              : period === "mes"
                ? "Mão de obra do mês"
                : "Mão de obra no período",
          value: brl(data.laborCents),
          sub:
            data.prevLaborCents > 0 || laborDiff !== 0
              ? `${laborDiff >= 0 ? "+" : "−"}${brl(Math.abs(laborDiff))} vs. ${prevLabel}`
              : undefined,
        },
        { label: "Peças no período", value: brl(data.itemsCents) },
        { label: "Total movimentado", value: brl(data.totalCents) },
        {
          label: "Ordens no período",
          value: String(data.orderCount),
          sub: `${data.doneCount} concluídas · ${data.openCount} abertas`,
        },
      ]
    : [];

  async function handleExportPdf() {
    const settings = settingsQuery.data?.settings;
    if (!data || !settings || pdfBusy) return;
    setPdfError("");
    setPdfBusy(true);
    try {
      await downloadReportPdf({ report: data, settings });
    } catch {
      setPdfError("Não foi possível gerar o PDF agora. Tente de novo.");
    } finally {
      setPdfBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <SectionBar title="Relatórios" />
      <div
        className="grid grid-cols-3 border-2 border-[var(--border-strong)]"
        role="group"
        aria-label="Período do relatório"
      >
        {(
          [
            { key: "semana", label: "Esta semana" },
            { key: "mes", label: "Este mês" },
            { key: "personalizado", label: "Personalizado" },
          ] as const
        ).map((p, i) => (
          <button
            key={p.key}
            type="button"
            onClick={() => setPeriod(p.key)}
            aria-pressed={period === p.key}
            className={
              "min-h-[2.5rem] px-2 py-2 text-sm font-bold uppercase " +
              (i > 0 ? "border-l-2 border-[var(--border-strong)] " : "") +
              (period === p.key
                ? "bg-[var(--panel)] text-white hover:bg-[var(--panel-2)]"
                : "bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-2)]")
            }
          >
            {p.label}
          </button>
        ))}
      </div>

      {period === "personalizado" ? (
        <div>
          <div className="flex flex-wrap gap-3">
            <div className="min-w-40 flex-1 sm:max-w-56">
              <Field label="Data inicial">
                <input
                  {...FIELDS.getReport.start}
                  type="date"
                  aria-label="Data inicial do período"
                  className={inputCls + " num"}
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                />
              </Field>
            </div>
            <div className="min-w-40 flex-1 sm:max-w-56">
              <Field label="Data final">
                <input
                  {...FIELDS.getReport.end}
                  type="date"
                  aria-label="Data final do período"
                  className={inputCls + " num"}
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                />
              </Field>
            </div>
          </div>
          {customStart && customEnd && customStart > customEnd ? (
            <div className="mt-3">
              <ErrorNote>
                A data inicial precisa ser antes (ou igual) da data final.
              </ErrorNote>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void handleExportPdf()}
          disabled={!data || customInvalid || pdfBusy}
          className={ghostBtn}
        >
          <Download size={18} />
          {pdfBusy ? "Gerando PDF…" : "Exportar relatório em PDF"}
        </button>
        <p className="text-sm text-[var(--dim)]">
          PDF preto e branco do período escolhido, pronto pra salvar ou
          imprimir.
        </p>
      </div>
      {pdfError ? <ErrorNote>{pdfError}</ErrorNote> : null}

      {customInvalid ? null : report.isPending ? (
        <Loading />
      ) : report.error || !data ? (
        <LoadError message={String(report.error ?? "")} />
      ) : (
        <>
          <section aria-label="Totais do período">
            <div className={panelCls}>
              <div className="border-b-2 border-[var(--border-strong)] bg-[var(--surface-2)] px-4 py-2.5">
                <p className="num text-base font-bold tracking-wider uppercase">
                  {fmtDate(data.start)} a {fmtDate(data.end)}
                </p>
              </div>
              <dl className="grid grid-cols-1 min-[480px]:grid-cols-2">
                {totals.map((t, i) => (
                  <div
                    key={t.label}
                    className={
                      "px-3 py-2.5 " +
                      (i % 2 === 1 ? "min-[480px]:border-l " : "") +
                      (i >= 2 ? "border-t " : "") +
                      "border-[var(--border)]"
                    }
                  >
                    <dt className="flex items-center gap-1.5 text-sm font-bold tracking-wider text-[var(--dim)] uppercase">
                      {t.label}
                      {t.sub && t.label.includes("Mão de obra")
                        ? laborDiff >= 0
                          ? <TrendingUp size={18} className="text-[var(--green)]" />
                          : <TrendingDown size={18} className="text-[var(--red)]" />
                        : null}
                    </dt>
                    <dd className="num font-condensed text-3xl leading-tight font-bold text-[var(--text)]">
                      {t.value}
                    </dd>
                    {t.sub ? (
                      <dd className="text-base font-semibold text-[var(--dim)]">
                        {t.sub}
                      </dd>
                    ) : null}
                  </div>
                ))}
              </dl>
            </div>
          </section>

          <section aria-label="Mão de obra versus peças">
            <SectionBar title="Mão de obra × peças" icon={<Cog size={18} />} />
            <div className={panelCls + " border-t-0 p-3"}>
              <div
                className="flex h-5 w-full border-2 border-[var(--border-strong)]"
                role="img"
                aria-label={`Mão de obra ${laborPct}% e peças ${100 - laborPct}% do total movimentado`}
              >
                <div
                  className="h-full bg-[var(--accent)]"
                  style={{ width: `${laborPct}%` }}
                />
                <div
                  className="h-full bg-[var(--surface)]"
                  style={{ width: `${100 - laborPct}%` }}
                />
              </div>
              <div className="mt-3 grid grid-cols-2 gap-3">
                <div>
                  <p className="flex items-center gap-1.5 text-base font-bold text-[var(--text)]">
                    <span className="h-3.5 w-3.5 border border-[var(--border-strong)] bg-[var(--accent)]" />
                    Mão de obra (ganho)
                  </p>
                  <p className="num font-condensed text-2xl font-bold text-[var(--text)]">
                    {brl(data.laborCents)}
                  </p>
                </div>
                <div>
                  <p className="flex items-center gap-1.5 text-base font-bold text-[var(--text)]">
                    <span className="h-3.5 w-3.5 border-2 border-[var(--border-strong)] bg-[var(--surface)]" />
                    Peças (repassadas)
                  </p>
                  <p className="num font-condensed text-2xl font-bold text-[var(--text)]">
                    {brl(data.itemsCents)}
                  </p>
                </div>
              </div>
              <p className="mt-3 border-t border-[var(--border)] pt-3 text-base text-[var(--dim)]">
                As peças são compradas e repassadas ao cliente pelo valor da
                nota, sem acréscimo. O ganho da oficina é a mão de obra.
              </p>
            </div>
          </section>

          <section aria-label="Movimento por dia">
            <SectionBar title="Por dia" />
            <div className={panelCls + " border-t-0 p-3"}>
              {data.totalCents > 0 ? (
                <>
                  <div className="h-44 w-full" aria-hidden="true">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={chartData}
                        margin={{ top: 6, right: 4, bottom: 0, left: 4 }}
                      >
                        <XAxis
                          dataKey="label"
                          tick={{ fontSize: 12, fill: "#3f3f46" }}
                          tickLine={false}
                          axisLine={false}
                          interval={chartData.length > 14 ? 2 : 0}
                        />
                        <YAxis hide domain={[0, "dataMax"]} />
                        <Tooltip
                          content={<ChartTip />}
                          cursor={{ fill: "var(--surface-2)" }}
                        />
                        <Bar dataKey="total" fill="#b91c1c" radius={[0, 0, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  {/* Os mesmos valores do gráfico, escritos: dá pra ler sem
                      passar o mouse e sem depender do tooltip. */}
                  <ul className="mt-3 grid grid-cols-1 gap-x-6 border-t border-[var(--border)] pt-2 min-[560px]:grid-cols-2">
                    {daysWithValue.map((d) => (
                      <li
                        key={d.date}
                        className="num flex items-baseline justify-between gap-3 py-1 text-base"
                      >
                        <span className="font-semibold text-[var(--dim)]">
                          {weekdayShort(d.date)} · {fmtDate(d.date)}
                        </span>
                        <span className="font-condensed text-lg font-bold text-[var(--text)]">
                          {brl(d.totalCents)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="py-4 text-center text-base font-semibold text-[var(--dim)]">
                  Sem valores neste período ainda.
                </p>
              )}
            </div>
          </section>

          {data.byClient.length > 0 ? (
            <section aria-label="Totais por cliente">
              <SectionBar title="Por cliente" />
              <div className={panelCls + " mt-3 overflow-x-auto"}>
                <table className="w-full border-collapse">
                  <thead>
                    <tr>
                      <th scope="col" className={thCls}>Cliente</th>
                      <th scope="col" className={thCls + " text-right"}>
                        Serviços
                      </th>
                      <th scope="col" className={thCls + " text-right"}>
                        Total
                      </th>
                      <th scope="col" className={thCls}>
                        <span className="sr-only">Abrir</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {data.byClient.map((c, i) => (
                      <tr
                        key={c.clientId}
                        onClick={() => onOpenClient(c.clientId)}
                        className={
                          "cursor-pointer " +
                          (i % 2 === 1
                            ? "bg-[var(--row-alt)]"
                            : "bg-[var(--surface)]")
                        }
                      >
                        <td className={tdCls + " text-base font-bold"}>
                          {c.clientName}
                        </td>
                        <td className={tdCls + " num text-right text-base font-bold"}>
                          {c.orderCount}
                        </td>
                        <td className={tdCls + " num text-right"}>
                          <span className="font-condensed text-xl font-bold">
                            {brl(c.totalCents)}
                          </span>
                        </td>
                        <td className={tdCls + " w-10 text-[var(--dim)]"}>
                          <ChevronRight size={22} aria-hidden="true" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}

          <section aria-label="Ordens do período">
            <SectionBar title="Ordens do período" />
            <div className="mt-3">
              {data.orders.length > 0 ? (
                <OrderTable orders={data.orders} onOpen={onOpenOrder} />
              ) : (
                <EmptyState
                  icon={<BarChart3 size={26} />}
                  title="Nenhuma ordem no período"
                  hint={
                    period === "semana"
                      ? "As ordens desta semana vão aparecer aqui com os totais."
                      : period === "mes"
                        ? "As ordens deste mês vão aparecer aqui com os totais."
                        : "As ordens do período escolhido vão aparecer aqui com os totais."
                  }
                />
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}

// ---------- Acesso ----------

/**
 * Placa da oficina nas telas de acesso: logo grande como letreiro sobre a
 * porta de enrolar (fundo da tela), faixa vermelha embaixo.
 */
function BrandBand({
  subtitle,
  appName = DEFAULT_APP_NAME,
}: {
  subtitle: string;
  appName?: string;
}) {
  return (
    <div className="pt-safe">
      <div className="mx-auto flex w-full max-w-lg flex-col items-center px-4 pt-8 pb-5 text-center">
        <img
          src={logoPk}
          alt={`Logo ${appName}`}
          className="h-28 w-28 object-contain drop-shadow-[0_6px_16px_rgb(0_0_0/0.65)] sm:h-32 sm:w-32"
        />
        <p className="font-condensed mt-3 text-4xl leading-none font-bold tracking-wider text-white uppercase [text-shadow:0_2px_8px_rgb(0_0_0/0.8)]">
          {appName}
        </p>
        <p className="mt-1.5 text-sm font-semibold tracking-wide text-white/85 uppercase [text-shadow:0_1px_6px_rgb(0_0_0/0.9)]">
          {subtitle}
        </p>
      </div>
      <div className="pk-road-line" aria-hidden="true" />
    </div>
  );
}

function SetupScreen({
  onDone,
  appName = DEFAULT_APP_NAME,
}: {
  onDone: (token: string) => void;
  appName?: string;
}) {
  const [rows, setRows] = useState<
    { name: string; password: string; admin: boolean }[]
  >([
    { name: "Kerginaldo", password: "", admin: true },
    { name: "Davi", password: "", admin: true },
    { name: "", password: "", admin: false },
    { name: "", password: "", admin: false },
  ]);
  const [error, setError] = useState("");

  const setup = useMutation({
    mutationFn: async (
      users: { name: string; password: string; admin: boolean }[],
    ) => api.setupUsers({ users }),
    onSuccess: (res) => onDone(res.token),
    onError: (e) =>
      setError(e instanceof Error ? e.message : "Não foi possível concluir."),
  });

  function handleSubmit() {
    setError("");
    const users = rows
      .map((r) => ({ name: r.name.trim(), password: r.password, admin: r.admin }))
      .filter((r) => r.name || r.password);
    if (users.length === 0) {
      setError("Cadastre pelo menos uma pessoa com nome e senha.");
      return;
    }
    for (const u of users) {
      if (!u.name) {
        setError("Tem uma senha sem nome. Preencha o nome da pessoa.");
        return;
      }
      if (u.password.length < 8) {
        setError(`A senha de ${u.name} precisa de pelo menos 8 caracteres.`);
        return;
      }
    }
    if (!users.some((u) => u.admin)) {
      setError(
        "Marque pelo menos uma pessoa como administrador — sem administrador ninguém consegue trocar senhas nem gerenciar usuários.",
      );
      return;
    }
    setup.mutate(users);
  }

  const placeholders = [
    "Nome do pai (responsável)",
    "Seu nome",
    "Nome do irmão",
    "Nome do associado",
  ];

  return (
    <div className="pk-garage-door min-h-screen">
      <BrandBand subtitle="Sistema de ordens de serviço" appName={appName} />
      <div className="mx-auto w-full max-w-lg px-4 pt-5 pb-10">
        <div className="border-2 border-[var(--border-strong)] bg-white p-4 shadow-[0_18px_40px_rgb(0_0_0/0.55)] sm:p-5">
        <InstallAppBanner className="mb-5" appName={appName} />
        <h1 className="font-condensed text-2xl font-bold tracking-wider uppercase">
          Primeiro acesso
        </h1>
        <p className="mt-1.5 text-base text-[var(--dim)]">
          Cadastre quem vai usar o sistema — o pai, você, seu irmão e o
          associado. Cada um entra com a própria senha (mínimo 8 caracteres).
          Marque como <strong>administrador</strong> só quem pode gerenciar
          usuários e senhas: o papel é essa marcação, não o nome da pessoa.
        </p>

        <div className="mt-5 space-y-3">
          {rows.map((r, i) => (
            <fieldset
              key={i}
              className="border-2 border-[var(--border-strong)] p-4"
            >
              <legend className="px-1 text-sm font-bold tracking-wide uppercase">
                Pessoa {i + 1}
              </legend>
              <label className="block">
                <span className="mb-1 block text-sm font-bold tracking-wide uppercase">
                  Nome
                </span>
                <input
                  aria-label={`Nome da pessoa ${i + 1}`}
                  className={inputCls}
                  placeholder={placeholders[i] ?? "Nome da pessoa"}
                  value={r.name}
                  onChange={(e) =>
                    setRows((prev) =>
                      prev.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)),
                    )
                  }
                />
              </label>
              <label className="mt-3 block">
                <span className="mb-1 block text-sm font-bold tracking-wide uppercase">
                  Senha
                </span>
                <input
                  type="password"
                  aria-label={`Senha da pessoa ${i + 1}`}
                  className={inputCls}
                  placeholder="Mínimo 8 caracteres"
                  value={r.password}
                  onChange={(e) =>
                    setRows((prev) =>
                      prev.map((x, j) =>
                        j === i ? { ...x, password: e.target.value } : x,
                      ),
                    )
                  }
                />
              </label>
              <label className="mt-3 flex min-h-[2.5rem] cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={r.admin}
                  onChange={(e) =>
                    setRows((prev) =>
                      prev.map((x, j) =>
                        j === i ? { ...x, admin: e.target.checked } : x,
                      ),
                    )
                  }
                  aria-label={`Pessoa ${i + 1} é administrador`}
                  className="h-6 w-6 shrink-0 accent-[var(--accent)]"
                />
                <span className="text-base font-semibold text-[var(--text)]">
                  Administrador (gerencia usuários, senhas e permissões)
                </span>
              </label>
            </fieldset>
          ))}
        </div>
        {rows.length < 8 ? (
          <button
            type="button"
            onClick={() =>
              setRows((prev) => [...prev, { name: "", password: "", admin: false }])
            }
            className="mt-3 flex min-h-[2.5rem] items-center gap-1.5 px-1 py-2 text-sm font-bold text-[var(--accent-strong)]"
          >
            <Plus size={20} strokeWidth={2.5} /> Adicionar outra pessoa
          </button>
        ) : null}

        {error ? (
          <div className="mt-4">
            <ErrorNote>{error}</ErrorNote>
          </div>
        ) : null}

        <button
          type="button"
          disabled={setup.isPending}
          onClick={handleSubmit}
          className={primaryBtn + " mt-6 w-full"}
        >
          {setup.isPending ? "Salvando…" : "Pronto, começar a usar"}
        </button>
        </div>
      </div>
    </div>
  );
}

function LoginScreen({
  onDone,
  appName = DEFAULT_APP_NAME,
}: {
  onDone: (token: string) => void;
  appName?: string;
}) {
  const [userId, setUserId] = useState<number | null>(null);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  const users = useQuery({
    queryKey: ["login-users"],
    queryFn: () => api.listLoginUsers({}),
  });

  const login = useMutation({
    mutationFn: async () => api.login({ userId: userId ?? 0, password }),
    onSuccess: (res) => onDone(res.token),
    onError: (e) =>
      setError(e instanceof Error ? e.message : "Não foi possível entrar."),
  });

  return (
    <div className="pk-garage-door min-h-screen">
      <BrandBand subtitle="Sistema de ordens de serviço" appName={appName} />
      <div className="mx-auto w-full max-w-lg px-4 pt-5 pb-10">
        <div className="border-2 border-[var(--border-strong)] bg-white p-4 shadow-[0_18px_40px_rgb(0_0_0/0.55)] sm:p-5">
        <InstallAppBanner className="mb-5" appName={appName} />
        <h1 className="font-condensed text-2xl font-bold tracking-wider uppercase">
          Entrar no sistema
        </h1>
        <p className="mt-1.5 text-base text-[var(--dim)]">
          Quem é você? Toque no seu nome e digite sua senha.
        </p>

        <div
          className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2"
          role="group"
          aria-label="Escolha o seu usuário"
        >
          {(users.data?.users ?? []).map((u) => (
            <button
              key={u.id}
              type="button"
              onClick={() => {
                setUserId(u.id);
                setError("");
              }}
              aria-pressed={userId === u.id}
              className={
                userId === u.id
                  ? "min-h-[3rem] border-2 border-[var(--accent)] bg-[var(--panel)] px-3 py-3 text-base font-bold text-white"
                  : "min-h-[3rem] border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-3 text-base font-bold text-[var(--text)]"
              }
            >
              {u.name}
            </button>
          ))}
        </div>
        {users.isPending ? <Loading /> : null}

        {userId != null ? (
          <form
            className="mt-6 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setError("");
              if (!password) {
                setError("Digite sua senha.");
                return;
              }
              login.mutate();
            }}
          >
            <Field label="Sua senha" error={error || undefined}>
              <input
                {...FIELDS.login.password}
                type="password"
                aria-label="Sua senha"
                className={inputCls}
                placeholder="Digite a senha"
                autoFocus
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
            <button
              type="submit"
              disabled={login.isPending}
              className={primaryBtn + " w-full"}
            >
              <Lock size={20} />
              {login.isPending ? "Entrando…" : "Entrar"}
            </button>
          </form>
        ) : null}

        <p className="mt-8 border-t-2 border-[var(--border)] pt-4 text-center text-base text-[var(--dim)]">
          Só os administradores (Kerginaldo e Davi) trocam senhas. Se você
          esqueceu a sua senha, fale com um deles.
        </p>
        </div>
      </div>
    </div>
  );
}

// ---------- Usuários e senhas ----------

// ---------- usuários, senhas e permissões ----------

type ListedUser = ApiResponse<typeof api, "listUsers">["users"][number];

/** Formulário de troca de senha: sempre exige a senha atual da pessoa. */
function ChangePasswordForm({
  target,
  onNotice,
  onError,
}: {
  target: { id: number; name: string };
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");

  const changePw = useMutation({
    mutationFn: async () =>
      api.changePassword({
        userId: target.id,
        currentPassword,
        newPassword: newPw,
        confirmPassword: confirmPw,
      }),
    onSuccess: () => {
      setCurrentPassword("");
      setNewPw("");
      setConfirmPw("");
      onNotice(`Senha de ${target.name} trocada.`);
    },
    onError: (e) =>
      onError(e instanceof Error ? e.message : "Não foi possível trocar a senha."),
  });

  return (
    <form
      className="mt-3 space-y-3 border-t-2 border-[var(--border)] pt-3"
      onSubmit={(e) => {
        e.preventDefault();
        onError("");
        onNotice("");
        if (!currentPassword) {
          onError(`Digite a senha atual de ${target.name} para trocar a senha.`);
          return;
        }
        if (newPw.length < 8) {
          onError("A senha nova precisa de pelo menos 8 caracteres.");
          return;
        }
        if (confirmPw !== newPw) {
          onError("A confirmação não bate com a senha nova.");
          return;
        }
        changePw.mutate();
      }}
    >
      <p className="text-sm text-[var(--dim)]">
        A troca só acontece com a senha atual de {target.name}. Se a pessoa
        esqueceu a senha atual, ela precisa estar presente pra digitar — não
        dá pra trocar por ela.
      </p>
      <Field label={`Senha atual de ${target.name}`}>
        <input
          {...FIELDS.changePassword.currentPassword}
          type="password"
          autoComplete="current-password"
          aria-label={`Senha atual de ${target.name}`}
          className={inputCls}
          placeholder="Senha que a pessoa usa hoje"
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
        />
      </Field>
      <Field label="Senha nova">
        <input
          {...FIELDS.changePassword.newPassword}
          type="password"
          autoComplete="new-password"
          aria-label={`Senha nova de ${target.name}`}
          className={inputCls}
          placeholder="Pelo menos 8 caracteres"
          value={newPw}
          onChange={(e) => setNewPw(e.target.value)}
        />
      </Field>
      <Field label="Confirme a senha nova">
        <input
          {...FIELDS.changePassword.confirmPassword}
          type="password"
          autoComplete="new-password"
          aria-label={`Confirmação da senha nova de ${target.name}`}
          className={inputCls}
          placeholder="Digite a senha nova de novo"
          value={confirmPw}
          onChange={(e) => setConfirmPw(e.target.value)}
        />
      </Field>
      <button
        type="submit"
        disabled={changePw.isPending}
        className={primaryBtn + " w-full"}
      >
        <KeyRound size={18} />
        {changePw.isPending ? "Trocando…" : "Trocar a senha"}
      </button>
    </form>
  );
}

/** Liga/desliga as permissões de um usuário comum, uma a uma. */
function PermissionToggles({
  target,
  onError,
  onNotice,
}: {
  target: ListedUser;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
}) {
  const [perms, setPerms] = useState<Permissions>(target.permissions);
  useEffect(() => {
    setPerms(target.permissions);
  }, [target.permissions]);

  const save = useMutation({
    mutationFn: async (next: Permissions) =>
      api.setUserPermissions({ userId: target.id, permissions: next }),
    onSuccess: () => onNotice(`Permissões de ${target.name} atualizadas.`),
    onError: (e) => {
      setPerms(target.permissions);
      onError(
        e instanceof Error ? e.message : "Não foi possível salvar as permissões.",
      );
    },
  });

  const toggle = (key: PermissionKey) => {
    const next = { ...perms, [key]: !perms[key] };
    setPerms(next);
    onError("");
    onNotice("");
    save.mutate(next);
  };

  return (
    <fieldset className="mt-3 border-t-2 border-[var(--border)] pt-3">
      <legend className="px-1 text-sm font-bold tracking-wide text-[var(--dim)] uppercase">
        O que {target.name} pode fazer
      </legend>
      <div className="divide-y divide-[var(--border)]">
        {PERMISSION_DEFS.map((def) => (
          <label
            key={def.key}
            className="flex min-h-[2.75rem] cursor-pointer items-center justify-between gap-3 py-1.5"
          >
            <span className="text-base font-semibold text-[var(--text)]">
              {def.label}
            </span>
            <input
              type="checkbox"
              checked={perms[def.key]}
              disabled={save.isPending}
              onChange={() => toggle(def.key)}
              aria-label={`${def.label} — ${target.name}`}
              className="h-6 w-6 shrink-0 accent-[var(--accent)]"
            />
          </label>
        ))}
      </div>
      <p className="pt-1 text-sm text-[var(--dim)]">
        Permissão desligada: a pessoa não vê o botão da ação e o sistema
        recusa se ela tentar por outro caminho.
      </p>
    </fieldset>
  );
}

function UsersScreen({
  currentUser,
  onBack,
  onOpenBackups,
}: {
  currentUser: CurrentUser;
  onBack: () => void;
  onOpenBackups: () => void;
}) {
  const queryClient = useQueryClient();
  const isAdmin = currentUser.role === "admin";
  const [newName, setNewName] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newIsAdmin, setNewIsAdmin] = useState(false);
  const [changeFor, setChangeFor] = useState<number | null>(null);
  // Usuários começam todos recolhidos: a lista mostra só a linha compacta
  // (nome, selo e botões) e as permissões só aparecem ao expandir.
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<number>>(
    new Set(),
  );
  const toggleExpanded = (id: number) =>
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // A lista completa de usuários é só dos administradores (o servidor
  // recusa pra qualquer outro usuário).
  const users = useQuery({
    queryKey: ["users"],
    queryFn: () => api.listUsers({}),
    enabled: isAdmin,
  });

  const onErr = (e: unknown) =>
    setError(e instanceof Error ? e.message : "Algo deu errado. Tente de novo.");
  const refresh = () => void queryClient.invalidateQueries();

  const addUser = useMutation({
    mutationFn: async () =>
      api.addUser({
        name: newName.trim(),
        password: newPassword,
        makeAdmin: newIsAdmin,
      }),
    onSuccess: () => {
      refresh();
      setNewName("");
      setNewPassword("");
      setNewIsAdmin(false);
      setNotice("Usuário adicionado.");
    },
    onError: onErr,
  });
  const del = useMutation({
    mutationFn: async (userId: number) => api.deleteUser({ userId }),
    onSuccess: () => {
      refresh();
      setConfirmDelete(null);
      setNotice("Usuário removido.");
    },
    onError: onErr,
  });
  const setRole = useMutation({
    mutationFn: async (a: { userId: number; role: "admin" | "user" }) =>
      api.setUserRole(a),
    onSuccess: () => {
      refresh();
      setNotice("Papel atualizado.");
    },
    onError: onErr,
  });
  const feedback = (
    <>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {notice ? (
        <p className="pk-toast-in flex items-center gap-2 border border-[var(--green)] bg-[var(--surface)] px-3 py-2 text-sm font-semibold text-[var(--text)]">
          <span className="text-[var(--green)]">
            <AnimatedCheck size={20} />
          </span>
          <span>{notice}</span>
        </p>
      ) : null}
    </>
  );

  if (!isAdmin) {
    // Usuário comum não troca nenhuma senha, nem a própria: a tela de
    // usuários nem aparece pra ele no menu. Se chegar aqui por outro
    // caminho, só vê o aviso — nenhum formulário de senha é renderizado.
    return (
      <div>
        <ScreenHeader title="Usuários e senhas" onBack={onBack} />
        <div className="mx-auto max-w-6xl space-y-4 px-4 pt-4 pb-8">
          <p className="text-base text-[var(--dim)]">
            Você entrou como{" "}
            <strong className="text-[var(--text)]">{currentUser.name}</strong>.
            Trocar senhas é só com os administradores:{" "}
            <strong className="text-[var(--text)]">Kerginaldo</strong> e{" "}
            <strong className="text-[var(--text)]">Davi</strong>. Se você
            esqueceu a sua senha ou quer trocar, fale com um deles.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div>
      <ScreenHeader title="Usuários e permissões" onBack={onBack} />
      <div className="mx-auto max-w-6xl space-y-4 px-4 pt-4 pb-8">
        <p className="text-base text-[var(--dim)]">
          Você entrou como{" "}
          <strong className="text-[var(--text)]">{currentUser.name}</strong>,{" "}
          <strong className="text-[var(--text)]">administrador</strong>. Só
          administradores criam usuários, trocam senhas e definem permissões.
          Administrador é um <strong className="text-[var(--text)]">papel</strong>{" "}
          marcado na pessoa (selo ao lado do nome) — nunca o nome: cadastrar
          alguém chamado Davi ou Kerginaldo não vira administrador sozinho.
          Toda senha, na criação e na troca, precisa de pelo menos{" "}
          <strong className="text-[var(--text)]">8 caracteres</strong>. Toque
          no nome de uma pessoa pra expandir e ver as permissões dela; toque
          de novo pra recolher.
        </p>

        <section aria-label="Recuperação de senha de administrador">
          <SectionBar title="Se um administrador esquecer a senha" />
          <div className={panelCls + " border-t-0 p-3"}>
            <p className="text-base text-[var(--text)]">
              A recuperação é feita pelo <strong>outro administrador</strong>:
              ele toca em <strong>Trocar senha</strong> na pessoa que esqueceu
              e, como comprovação, digita a{" "}
              <strong>senha atual dela</strong> — por isso quem esqueceu
              precisa estar presente e saber a senha atual. Sem essa
              comprovação não existe troca: o sistema não tem redefinição de
              senha sem prova, pra ninguém conseguir tomar a conta de outra
              pessoa.
            </p>
          </div>
        </section>

        {feedback}

        {users.isPending ? (
          <Loading />
        ) : users.error ? (
          <LoadError message={String(users.error)} />
        ) : (
          <div className={panelCls}>
            <div className="divide-y divide-[var(--border)]">
              {(users.data?.users ?? []).map((u, i) => {
                const expanded = expandedIds.has(u.id);
                return (
                <div
                  key={u.id}
                  className={"px-3 py-2.5 " + (i % 2 === 1 ? "bg-[var(--row-alt)]" : "")}
                >
                  <div className="flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => toggleExpanded(u.id)}
                      aria-expanded={expanded}
                      aria-label={
                        expanded
                          ? `Recolher permissões de ${u.name}`
                          : `Expandir permissões de ${u.name}`
                      }
                      className="flex min-w-0 flex-1 items-center gap-1.5 text-left hover:underline hover:underline-offset-4"
                    >
                      <ChevronDown
                        size={20}
                        aria-hidden="true"
                        className={
                          "shrink-0 text-[var(--dim)] transition-transform " +
                          (expanded ? "" : "-rotate-90")
                        }
                      />
                      <span className="text-base font-bold text-[var(--text)]">
                        {u.name}
                        {u.role === "admin" ? (
                          <span className="ml-2 border border-[var(--accent-strong)] bg-[var(--accent)] px-1.5 py-0.5 align-middle text-xs font-bold tracking-wider text-white uppercase">
                            Administrador
                          </span>
                        ) : null}
                        {u.id === currentUser.id ? (
                          <span className="ml-2 text-sm font-bold tracking-wider text-[var(--dim)] uppercase">
                            (você)
                          </span>
                        ) : null}
                      </span>
                    </button>
                    <div className="flex shrink-0 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setChangeFor(changeFor === u.id ? null : u.id);
                          setError("");
                          setNotice("");
                        }}
                        className="flex min-h-[2.5rem] items-center gap-1.5 border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm font-bold text-[var(--text)]"
                      >
                        <KeyRound size={18} /> Trocar senha
                      </button>
                      {u.id !== currentUser.id ? (
                        <button
                          type="button"
                          aria-label={`Remover usuário ${u.name}`}
                          onClick={() => setConfirmDelete(u.id)}
                          className="flex h-10 w-10 items-center justify-center border-2 border-[var(--red)] text-[var(--red)]"
                        >
                          <Trash2 size={20} />
                        </button>
                      ) : null}
                    </div>
                  </div>
                  {expanded ? (
                    <div>
                      <div className="mt-3 flex min-h-[2.75rem] items-center justify-between gap-3 border-t-2 border-[var(--border)] pt-3">
                        <span className="text-base font-semibold text-[var(--text)]">
                          Papel: administrador
                        </span>
                        <input
                          type="checkbox"
                          checked={u.role === "admin"}
                          disabled={
                            setRole.isPending || u.id === currentUser.id
                          }
                          onChange={() => {
                            setError("");
                            setNotice("");
                            setRole.mutate({
                              userId: u.id,
                              role: u.role === "admin" ? "user" : "admin",
                            });
                          }}
                          aria-label={`Papel de administrador de ${u.name}`}
                          className="h-6 w-6 shrink-0 accent-[var(--accent)]"
                        />
                      </div>
                      {u.id === currentUser.id ? (
                        <p className="text-sm text-[var(--dim)]">
                          Você não pode tirar o seu próprio papel — peça pro
                          outro administrador.
                        </p>
                      ) : null}
                      {u.role === "admin" ? (
                        <p className="mt-1.5 flex items-center gap-1.5 text-sm font-semibold text-[var(--dim)]">
                          <ShieldCheck size={17} className="shrink-0" />
                          Administrador tem todas as permissões — não dá pra
                          desligar nenhuma.
                        </p>
                      ) : (
                        <PermissionToggles
                          target={u}
                          onError={setError}
                          onNotice={setNotice}
                        />
                      )}
                    </div>
                  ) : null}
                  {changeFor === u.id ? (
                    <ChangePasswordForm
                      target={u}
                      onNotice={(msg) => {
                        setChangeFor(null);
                        setNotice(
                          u.id === currentUser.id
                            ? "Sua senha foi trocada."
                            : `${msg} ${u.name} precisa entrar de novo com a senha nova.`,
                        );
                      }}
                      onError={setError}
                    />
                  ) : null}
                </div>
                );
              })}
            </div>
          </div>
        )}

        {confirmDelete != null
          ? (() => {
              const target = (users.data?.users ?? []).find(
                (x) => x.id === confirmDelete,
              );
              if (!target) return null;
              return (
                <ConfirmDialog
                  title={`Remover ${target.name} do sistema?`}
                  confirmLabel="Sim, remover o usuário"
                  pending={del.isPending}
                  onCancel={() => setConfirmDelete(null)}
                  onConfirm={() => del.mutate(target.id)}
                >
                  <p>
                    <strong>{target.name}</strong> não consegue mais entrar no
                    sistema. As ordens e os clientes cadastrados não são
                    apagados. Essa remoção não tem desfazer.
                  </p>
                </ConfirmDialog>
              );
            })()
          : null}

        <section aria-label="Adicionar usuário">
          <SectionBar title="Adicionar usuário" />
          <div className={panelCls + " border-t-0 p-3"}>
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                setError("");
                setNotice("");
                if (!newName.trim()) {
                  setError("Informe o nome do novo usuário.");
                  return;
                }
                if (newPassword.length < 8) {
                  setError("A senha precisa de pelo menos 8 caracteres.");
                  return;
                }
                addUser.mutate();
              }}
            >
              <Field label="Nome">
                <input
                  {...FIELDS.addUser.name}
                  aria-label="Nome do novo usuário"
                  className={inputCls}
                  placeholder="Nome"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                />
              </Field>
              <Field label="Senha">
                <input
                  {...FIELDS.addUser.password}
                  type="password"
                  aria-label="Senha do novo usuário"
                  className={inputCls}
                  placeholder="Mínimo 8 caracteres"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </Field>
              <label className="flex min-h-[2.5rem] cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={newIsAdmin}
                  onChange={(e) => setNewIsAdmin(e.target.checked)}
                  aria-label="Novo usuário é administrador"
                  className="h-6 w-6 shrink-0 accent-[var(--accent)]"
                />
                <span className="text-base font-semibold text-[var(--text)]">
                  É administrador (gerencia usuários, senhas e permissões)
                </span>
              </label>
              <button
                type="submit"
                disabled={addUser.isPending}
                className={primaryBtn + " w-full"}
              >
                <UserPlus size={20} />
                {addUser.isPending ? "Adicionando…" : "Adicionar usuário"}
              </button>
            </form>
          </div>
        </section>

        <section aria-label="Backup dos dados">
          <SectionBar title="Backup dos dados" />
          <div className={panelCls + " border-t-0 space-y-3 p-3"}>
            <p className="text-base text-[var(--text)]">
              O backup ganhou uma <strong>aba própria</strong>: baixar o
              arquivo, salvar no Google Drive, ligar o backup automático e
              ver a lista dos backups já feitos.
            </p>
            <button
              type="button"
              onClick={onOpenBackups}
              className={primaryBtn + " w-full"}
            >
              <HardDrive size={20} />
              Abrir a aba de Backups
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
// ---------- Backups ----------

/*
  Aba exclusiva de backups, só pros administradores: um botão "Fazer
  backup" abre o pop-up com as três opções — baixar o JSON completo,
  salvar agora no Google Drive (pasta "PK Garagem - Backups") e o backup
  automático por agendamento (todo dia ou toda semana). Abaixo, a lista
  dos backups já feitos (data e hora, manual ou automático, sucesso ou
  erro) e a restauração de um arquivo de backup.
*/

type BackupEvent = ApiResponse<typeof api, "getBackupState">["events"][number];
type BackupFrequency = "daily" | "weekly";

function fmtDateTime(iso: string): string {
  const d = new Date(iso);
  const date = d.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  const time = d.toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${date} às ${time}`;
}

function BackupsScreen({
  currentUser,
  onBack,
}: {
  currentUser: CurrentUser;
  onBack: () => void;
}) {
  const queryClient = useQueryClient();
  const isAdmin = currentUser.role === "admin";
  const [showOptions, setShowOptions] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pendingImport, setPendingImport] = useState<string | null>(null);
  const backupFileRef = useRef<HTMLInputElement>(null);
  // Configuração do automático: começa com o que o servidor tem salvo.
  const [autoOn, setAutoOn] = useState(false);
  const [freq, setFreq] = useState<BackupFrequency>("weekly");
  const seeded = useRef(false);

  const state = useQuery({
    queryKey: ["backupState"],
    queryFn: () => api.getBackupState({}),
    enabled: isAdmin,
  });

  useEffect(() => {
    if (state.data && !seeded.current) {
      seeded.current = true;
      setAutoOn(state.data.autoEnabled);
      setFreq(state.data.frequency);
    }
  }, [state.data]);

  const refresh = () =>
    void queryClient.invalidateQueries({ queryKey: ["backupState"] });
  const onErr = (e: unknown) =>
    setError(e instanceof Error ? e.message : "Algo deu errado. Tente de novo.");

  const downloadMut = useMutation({
    mutationFn: async () => api.exportBackup({}),
    onSuccess: (res) => {
      const blob = new Blob([res.backupJson], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `pk-garagem-backup-${res.exportedAt.slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
      setShowOptions(false);
      setNotice("Backup baixado. Guarde o arquivo num lugar seguro.");
      refresh();
    },
    onError: onErr,
  });

  const driveMut = useMutation({
    mutationFn: async () => api.backupToDriveNow({}),
    onSuccess: (res) => {
      setShowOptions(false);
      setNotice(
        `Backup salvo no Google Drive, na pasta "PK Garagem - Backups" (${res.fileName}).`,
      );
      refresh();
    },
    onError: onErr,
  });

  const autoMut = useMutation({
    mutationFn: async (a: { enabled: boolean; frequency: BackupFrequency }) =>
      api.setAutoBackup(a),
    onSuccess: (_res, vars) => {
      setNotice(
        vars.enabled
          ? `Backup automático ligado: o sistema envia sozinho pro Google Drive ${
              vars.frequency === "daily"
                ? "todo dia"
                : "toda semana (segunda-feira)"
            }.`
          : "Backup automático desligado.",
      );
      refresh();
    },
    onError: onErr,
  });

  const importMut = useMutation({
    mutationFn: async (json: string) => api.importBackup({ backupJson: json }),
    onSuccess: (res) => {
      setPendingImport(null);
      setNotice(
        `Backup restaurado: ${res.clientsRestored} cliente(s), ${res.vehiclesRestored} veículo(s) e ${res.ordersRestored} ordem(ns) recuperados. ${res.skippedExisting} registro(s) já existiam e foram mantidos como estão.`,
      );
      void queryClient.invalidateQueries();
    },
    onError: onErr,
  });

  const saveAuto = (enabled: boolean, frequency: BackupFrequency) => {
    setError("");
    setNotice("");
    setAutoOn(enabled);
    setFreq(frequency);
    autoMut.mutate({ enabled, frequency });
  };

  if (!isAdmin) {
    // A aba de backups é só dos administradores — o servidor também
    // recusa todas as ações de backup pra qualquer outro usuário.
    return (
      <div>
        <ScreenHeader title="Backups" onBack={onBack} />
        <div className="mx-auto max-w-6xl space-y-4 px-4 pt-4 pb-8">
          <p className="text-base text-[var(--dim)]">
            Você entrou como{" "}
            <strong className="text-[var(--text)]">{currentUser.name}</strong>.
            Backups são só com os administradores:{" "}
            <strong className="text-[var(--text)]">Kerginaldo</strong> e{" "}
            <strong className="text-[var(--text)]">Davi</strong>.
          </p>
        </div>
      </div>
    );
  }

  const driveConnected = state.data?.driveConnected ?? false;
  const events = state.data?.events ?? [];

  return (
    <div>
      <ScreenHeader title="Backups" onBack={onBack} />
      <div className="mx-auto max-w-6xl space-y-4 px-4 pt-4 pb-8">
        <p className="text-base text-[var(--dim)]">
          O backup guarda <strong className="text-[var(--text)]">todos os
          dados da oficina</strong>: clientes, veículos, ordens com peças e
          mão de obra, as configurações e a lista de usuários com papéis e
          permissões. <strong className="text-[var(--text)]">Senhas nunca
          entram no backup</strong> — nem o código delas.
        </p>

        {error ? <ErrorNote>{error}</ErrorNote> : null}
        {notice ? (
          <p className="pk-toast-in flex items-center gap-2 border border-[var(--green)] bg-[var(--surface)] px-3 py-2 text-sm font-semibold text-[var(--text)]">
            <span className="text-[var(--green)]">
              <AnimatedCheck size={20} />
            </span>
            <span>{notice}</span>
          </p>
        ) : null}

        {state.isPending ? (
          <Loading />
        ) : state.error ? (
          <LoadError message={String(state.error)} />
        ) : (
          <>
            <p className="flex items-center gap-2 text-base font-semibold text-[var(--text)]">
              {driveConnected ? (
                <>
                  <Check size={20} className="shrink-0 text-[var(--green)]" />
                  Google Drive conectado — os backups vão pra pasta
                  &ldquo;PK Garagem - Backups&rdquo;.
                </>
              ) : (
                <>
                  <CircleAlert size={20} className="shrink-0 text-[var(--red)]" />
                  Google Drive não conectado — salvar no Drive e o backup
                  automático não funcionam até conectar. Baixar o arquivo
                  continua funcionando.
                </>
              )}
            </p>

            <button
              type="button"
              onClick={() => {
                setError("");
                setNotice("");
                setShowOptions(true);
              }}
              className={primaryBtn + " w-full"}
            >
              <HardDrive size={20} />
              Fazer backup
            </button>

            <section aria-label="Backup automático">
              <SectionBar title="Backup automático" />
              <div className={panelCls + " border-t-0 space-y-2 p-3"}>
                <p className="flex items-start gap-2 text-base text-[var(--text)]">
                  <CalendarClock size={20} className="mt-0.5 shrink-0" />
                  <span>
                    {state.data?.autoEnabled ? (
                      <>
                        <strong>Ligado</strong> — o sistema envia o backup
                        sozinho pro Google Drive{" "}
                        <strong>
                          {state.data.frequency === "daily"
                            ? "todo dia"
                            : "toda semana (segunda-feira)"}
                        </strong>
                        , sem ninguém precisar lembrar.
                      </>
                    ) : (
                      <>
                        <strong>Desligado</strong> — nenhum backup é enviado
                        sozinho. Toque em <strong>Fazer backup</strong> e
                        ative o automático nas opções.
                      </>
                    )}
                  </span>
                </p>
              </div>
            </section>

            <section aria-label="Backups já feitos">
              <SectionBar title="Backups já feitos" />
              <div className={panelCls + " border-t-0"}>
                {events.length === 0 ? (
                  <p className="px-3 py-4 text-base text-[var(--dim)]">
                    Nenhum backup feito ainda. Toque em{" "}
                    <strong className="text-[var(--text)]">Fazer backup</strong>{" "}
                    pra criar o primeiro.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--border)]">
                    {events.map((ev, i) => (
                      <div
                        key={ev.id}
                        className={
                          "px-3 py-2.5 " + (i % 2 === 1 ? "bg-[var(--row-alt)]" : "")
                        }
                      >
                        <div className="flex items-start justify-between gap-3">
                          <span className="flex min-w-0 items-start gap-2">
                            {ev.kind === "drive" ? (
                              <CloudUpload
                                size={20}
                                className="mt-0.5 shrink-0 text-[var(--text)]"
                              />
                            ) : (
                              <Download
                                size={20}
                                className="mt-0.5 shrink-0 text-[var(--text)]"
                              />
                            )}
                            <span className="min-w-0">
                              <span className="block text-base font-bold text-[var(--text)]">
                                {ev.kind === "drive"
                                  ? "Salvo no Google Drive"
                                  : "Baixado no aparelho"}
                                <span className="ml-2 text-sm font-bold tracking-wider text-[var(--dim)] uppercase">
                                  {ev.origin === "manual"
                                    ? "Manual"
                                    : "Automático"}
                                </span>
                              </span>
                              <span className="num block text-sm text-[var(--dim)]">
                                {fmtDateTime(ev.createdAt)}
                                {ev.fileName ? ` · ${ev.fileName}` : ""}
                              </span>
                            </span>
                          </span>
                          {ev.status === "ok" ? (
                            <span className="flex shrink-0 items-center gap-1 text-sm font-bold text-[var(--green)] uppercase">
                              <Check size={16} strokeWidth={2.5} /> Feito
                            </span>
                          ) : (
                            <span className="flex shrink-0 items-center gap-1 text-sm font-bold text-[var(--red)] uppercase">
                              <CircleAlert size={16} strokeWidth={2.5} /> Erro
                            </span>
                          )}
                        </div>
                        {ev.status === "erro" && ev.detail ? (
                          <p className="mt-1 text-sm text-[var(--red)]">
                            {ev.detail}
                          </p>
                        ) : null}
                        {ev.driveLink ? (
                          <a
                            href={ev.driveLink}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-1 inline-block text-sm font-bold text-[var(--accent)] underline"
                          >
                            Abrir no Google Drive
                          </a>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>

            <section aria-label="Restaurar backup">
              <SectionBar title="Restaurar backup" />
              <div className={panelCls + " border-t-0 space-y-3 p-3"}>
                <p className="text-base text-[var(--text)]">
                  Escolha um arquivo de backup exportado antes. O que
                  estiver faltando volta com os mesmos dados e números de
                  ordem; o que já existe{" "}
                  <strong>não é apagado nem sobrescrito</strong>. Usuários e
                  senhas não voltam pelo backup — se precisar de um usuário
                  de volta, cadastre a pessoa de novo na tela de usuários.
                </p>
                <input
                  ref={backupFileRef}
                  type="file"
                  accept="application/json,.json"
                  aria-label="Escolher arquivo de backup"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (!f) return;
                    setError("");
                    setNotice("");
                    void f
                      .text()
                      .then((text) => setPendingImport(text))
                      .catch(() =>
                        setError("Não foi possível ler o arquivo escolhido."),
                      );
                  }}
                />
                <button
                  type="button"
                  disabled={importMut.isPending}
                  onClick={() => backupFileRef.current?.click()}
                  className={ghostBtn + " w-full"}
                >
                  <Upload size={20} /> Escolher arquivo de backup…
                </button>
              </div>
            </section>
          </>
        )}

        {showOptions ? (
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center sm:p-4"
            onClick={() => setShowOptions(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Opções de backup"
              className="max-h-[90vh] w-full max-w-md overflow-y-auto border-2 border-[var(--border-strong)] bg-[var(--surface)] p-4 pb-safe sm:p-5"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <h2 className="font-condensed text-xl font-bold tracking-wide text-[var(--text)] uppercase">
                  Fazer backup
                </h2>
                <button
                  type="button"
                  aria-label="Fechar opções de backup"
                  onClick={() => setShowOptions(false)}
                  className="flex h-10 w-10 shrink-0 items-center justify-center border border-[var(--border-strong)] text-[var(--text)]"
                >
                  <X size={20} />
                </button>
              </div>

              {error ? (
                <div className="mt-3">
                  <ErrorNote>{error}</ErrorNote>
                </div>
              ) : null}

              <div className="mt-3 space-y-4">
                <div>
                  <button
                    type="button"
                    disabled={downloadMut.isPending}
                    onClick={() => {
                      setError("");
                      setNotice("");
                      downloadMut.mutate();
                    }}
                    className={primaryBtn + " w-full"}
                  >
                    <Download size={20} />
                    {downloadMut.isPending
                      ? "Gerando…"
                      : "Baixar backup completo (JSON)"}
                  </button>
                  <p className="mt-1 text-sm text-[var(--dim)]">
                    Baixa o arquivo no aparelho, pra guardar onde quiser
                    (e-mail, pendrive, nuvem).
                  </p>
                </div>

                <div>
                  <button
                    type="button"
                    disabled={driveMut.isPending || !driveConnected}
                    onClick={() => {
                      setError("");
                      setNotice("");
                      driveMut.mutate();
                    }}
                    className={ghostBtn + " w-full"}
                  >
                    <CloudUpload size={20} />
                    {driveMut.isPending
                      ? "Enviando pro Drive…"
                      : "Salvar backup no Google Drive agora"}
                  </button>
                  <p className="mt-1 text-sm text-[var(--dim)]">
                    {driveConnected
                      ? "Envia o mesmo arquivo direto pra pasta “PK Garagem - Backups” da conta do Google conectada."
                      : "O Google Drive não está conectado — conecte a conta do Google pra usar esta opção."}
                  </p>
                </div>

                <div className="border-t-2 border-[var(--border)] pt-3">
                  <label className="flex min-h-[2.5rem] cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={autoOn}
                      disabled={autoMut.isPending || !driveConnected}
                      onChange={(e) => saveAuto(e.target.checked, freq)}
                      aria-label="Ativar backup automático pro Google Drive"
                      className="h-6 w-6 shrink-0 accent-[var(--accent)]"
                    />
                    <span className="text-base font-bold text-[var(--text)]">
                      Backup automático pro Google Drive
                    </span>
                  </label>
                  <div
                    className="mt-2 space-y-2"
                    role="radiogroup"
                    aria-label="Frequência do backup automático"
                  >
                    {(
                      [
                        { value: "daily", label: "Todo dia" },
                        { value: "weekly", label: "Toda semana (segunda-feira)" },
                      ] as { value: BackupFrequency; label: string }[]
                    ).map((opt) => (
                      <label
                        key={opt.value}
                        className="flex min-h-[2.5rem] cursor-pointer items-center gap-2"
                      >
                        <input
                          type="radio"
                          name="backup-frequency"
                          checked={freq === opt.value}
                          disabled={
                            autoMut.isPending || !driveConnected || !autoOn
                          }
                          onChange={() => saveAuto(autoOn, opt.value)}
                          aria-label={`Frequência do backup automático: ${opt.label}`}
                          className="h-6 w-6 shrink-0 accent-[var(--accent)]"
                        />
                        <span className="text-base font-semibold text-[var(--text)]">
                          {opt.label}
                        </span>
                      </label>
                    ))}
                  </div>
                  <p className="mt-1 text-sm text-[var(--dim)]">
                    {driveConnected
                      ? "Com o automático ligado, o sistema envia o backup sozinho pra mesma pasta no Drive, na frequência escolhida. Cada envio aparece na lista de backups já feitos."
                      : "O Google Drive não está conectado — conecte a conta do Google pra ativar o automático."}
                  </p>
                </div>
              </div>
            </div>
          </div>
        ) : null}

        {pendingImport != null ? (
          <ConfirmDialog
            title="Restaurar este backup?"
            confirmLabel="Sim, restaurar o backup"
            pending={importMut.isPending}
            onCancel={() => setPendingImport(null)}
            onConfirm={() => importMut.mutate(pendingImport)}
          >
            <p>
              Os clientes, veículos e ordens que estiverem faltando voltam
              com os mesmos dados e números. Nada do que já existe é apagado
              ou sobrescrito. Usuários e senhas não são restaurados.
            </p>
          </ConfirmDialog>
        ) : null}
      </div>
    </div>
  );
}

// ---------- Configurações ----------

function SettingsScreen({ onBack }: { onBack: () => void }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<Settings | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirmRemoveLogo, setConfirmRemoveLogo] = useState(false);
  const seeded = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: () => api.getSettings({}),
  });

  useEffect(() => {
    if (settingsQuery.data && !seeded.current) {
      seeded.current = true;
      setForm(settingsQuery.data.settings);
    }
  }, [settingsQuery.data]);

  const save = useMutation({
    mutationFn: async (s: Settings) =>
      api.saveSettings({
        shopName: s.shopName.trim(),
        ownerName: s.ownerName.trim(),
        phone: s.phone.trim(),
        address: s.address.trim(),
        city: s.city.trim(),
        cep: s.cep.trim(),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries();
      setNotice("Configurações salvas.");
    },
    onError: (e) =>
      setError(e instanceof Error ? e.message : "Não foi possível salvar."),
  });

  const upload = useMutation({
    mutationFn: async (file: File) => {
      const { dataBase64, mimeType } = await fileToBase64(file);
      if (!["image/png", "image/jpeg", "image/webp"].includes(mimeType)) {
        throw new Error("Use uma imagem PNG, JPG ou WebP.");
      }
      return api.uploadLogo({
        dataBase64,
        mimeType: mimeType as "image/png" | "image/jpeg" | "image/webp",
      });
    },
    onSuccess: () => {
      seeded.current = false;
      void queryClient.invalidateQueries();
      setNotice("Logo atualizada.");
    },
    onError: (e) =>
      setError(e instanceof Error ? e.message : "Não foi possível enviar a logo."),
  });

  const removeLogoMut = useMutation({
    mutationFn: async () => api.removeLogo({}),
    onSuccess: () => {
      seeded.current = false;
      void queryClient.invalidateQueries();
      setNotice("Logo removida. As ordens voltam a usar só o nome.");
    },
    onError: (e) =>
      setError(e instanceof Error ? e.message : "Não foi possível remover."),
  });

  const set = (patch: Partial<Settings>) =>
    setForm((f) => (f ? { ...f, ...patch } : f));

  const { can } = useAccess();
  if (!can("editSettings")) {
    return (
      <div>
        <ScreenHeader title="Configurações" onBack={onBack} />
        <div className="mx-auto max-w-6xl px-4 pt-4 pb-8">
          <p className="flex items-start gap-2 border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-3 text-base font-semibold text-[var(--text)]">
            <Lock size={20} className="mt-0.5 shrink-0" />
            <span>
              Você não tem permissão para mudar as configurações da oficina.
              Quem define isso é o Kerginaldo ou o Davi.
            </span>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div>
      <ScreenHeader title="Configurações" onBack={onBack} />
      <div className="mx-auto max-w-6xl space-y-4 px-4 pt-4 pb-8">
        <p className="text-base text-[var(--dim)]">
          Estas informações aparecem no cabeçalho das ordens de serviço e dos
          PDFs. Dá pra mudar quando quiser.
        </p>

        {error ? <ErrorNote>{error}</ErrorNote> : null}
        {notice ? (
          <p className="pk-toast-in flex items-center gap-2 border border-[var(--green)] bg-[var(--surface)] px-3 py-2 text-sm font-semibold text-[var(--text)]">
            <span className="text-[var(--green)]">
              <AnimatedCheck size={20} />
            </span>
            <span>{notice}</span>
          </p>
        ) : null}

        <section aria-label="Logo da oficina">
          <SectionBar title="Logo da oficina" />
          <div className={panelCls + " border-t-0 p-3"}>
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex h-24 w-32 shrink-0 items-center justify-center overflow-hidden border-2 border-[var(--border)] bg-white">
                {form?.logoUrl ? (
                  <img
                    src={form.logoUrl}
                    alt="Logo atual da oficina"
                    className="max-h-full w-auto object-contain"
                  />
                ) : (
                  <span className="flex flex-col items-center gap-1 px-2 text-center text-sm font-bold text-[var(--dim)]">
                    <ImagePlus size={22} />
                    Sem logo
                  </span>
                )}
              </div>
              <div className="space-y-2">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  aria-label="Escolher imagem da logo"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      setError("");
                      setNotice("");
                      upload.mutate(f);
                    }
                    e.target.value = "";
                  }}
                />
                <button
                  type="button"
                  disabled={upload.isPending}
                  onClick={() => fileRef.current?.click()}
                  className={primaryBtn}
                >
                  <ImagePlus size={20} />
                  {upload.isPending
                    ? "Enviando…"
                    : form?.logoUrl
                      ? "Trocar logo"
                      : "Enviar logo"}
                </button>
                {form?.logoUrl ? (
                  <button
                    type="button"
                    disabled={removeLogoMut.isPending}
                    onClick={() => setConfirmRemoveLogo(true)}
                    className="block min-h-[2.25rem] px-2 py-2 text-base font-bold text-[var(--red)]"
                  >
                    Remover logo
                  </button>
                ) : (
                  <p className="text-base text-[var(--dim)]">
                    Sem logo, as ordens mostram só o nome da oficina em texto.
                  </p>
                )}
              </div>
            </div>
          </div>
        </section>

        {confirmRemoveLogo ? (
          <ConfirmDialog
            title="Remover a logo da oficina?"
            confirmLabel="Sim, remover a logo"
            pending={removeLogoMut.isPending}
            onCancel={() => setConfirmRemoveLogo(false)}
            onConfirm={() => {
              removeLogoMut.mutate();
              setConfirmRemoveLogo(false);
            }}
          >
            <p>
              As ordens e os PDFs voltam a mostrar só o nome da oficina em
              texto. Dá pra enviar a logo de novo quando quiser.
            </p>
          </ConfirmDialog>
        ) : null}

        <section aria-label="Dados da oficina">
          <SectionBar title="Dados da oficina" />
          <div className={panelCls + " border-t-0 p-3"}>
            {settingsQuery.isPending || !form ? (
              <Loading />
            ) : (
              <form
                className="space-y-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  setError("");
                  setNotice("");
                  if (!form.shopName.trim()) {
                    setError("Informe o nome da oficina.");
                    return;
                  }
                  const pErr = phoneFormatError(form.phone);
                  if (pErr) {
                    setError(pErr);
                    return;
                  }
                  save.mutate(form);
                }}
              >
                <Field label="Nome da oficina">
                  <input
                    {...FIELDS.saveSettings.shopName}
                    aria-label="Nome da oficina"
                    className={inputCls}
                    value={form.shopName}
                    onChange={(e) => set({ shopName: e.target.value })}
                  />
                </Field>
                <p className="-mt-2 text-sm text-[var(--dim)]">
                    Este nome também é o nome do aplicativo: aparece no
                    cabeçalho, no login, no título da aba e no ícone instalado.
                  </p>
                <Field label="Responsável">
                  <input
                    {...FIELDS.saveSettings.ownerName}
                    aria-label="Nome do responsável"
                    className={inputCls}
                    value={form.ownerName}
                    onChange={(e) => set({ ownerName: e.target.value })}
                  />
                </Field>
                <Field label="Telefone">
                  <input
                    {...FIELDS.saveSettings.phone}
                    type="tel"
                    inputMode="tel"
                    aria-label="Telefone da oficina"
                    className={inputCls}
                    placeholder="(88) 99999-0000"
                    value={form.phone}
                    onChange={(e) => set({ phone: maskPhone(e.target.value) })}
                  />
                </Field>
                <Field label="Endereço">
                  <input
                    {...FIELDS.saveSettings.address}
                    aria-label="Endereço da oficina"
                    className={inputCls}
                    value={form.address}
                    onChange={(e) => set({ address: e.target.value })}
                  />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Cidade – UF">
                    <input
                      {...FIELDS.saveSettings.city}
                      aria-label="Cidade e estado da oficina"
                      className={inputCls}
                      value={form.city}
                      onChange={(e) => set({ city: e.target.value })}
                    />
                  </Field>
                  <Field label="CEP">
                    <input
                      {...FIELDS.saveSettings.cep}
                      aria-label="CEP da oficina"
                      className={inputCls}
                      value={form.cep}
                      onChange={(e) => set({ cep: e.target.value })}
                    />
                  </Field>
                </div>
                <button
                  type="submit"
                  disabled={save.isPending}
                  className={primaryBtn + " w-full"}
                >
                  <Check size={18} strokeWidth={2.5} />
                  {save.isPending ? "Salvando…" : "Salvar configurações"}
                </button>
              </form>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

// ---------- App ----------

function GarageApp({
  user,
  onLogout,
}: {
  user: CurrentUser;
  onLogout: () => void;
}) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>("inicio");
  const [screen, setScreen] = useState<Screen | null>(null);
  const [backStack, setBackStack] = useState<Screen[]>([]);

  // Desfazer de exclusões: aviso com botão e Ctrl+Z por 10 segundos.
  const [undoEntry, setUndoEntry] = useState<UndoEntry | null>(null);
  const undoTimer = useRef<number | null>(null);
  const showUndo = (entry: UndoEntry) => {
    setUndoEntry(entry);
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
    undoTimer.current = window.setTimeout(() => setUndoEntry(null), 10000);
  };
  // Aviso de "salvou": check desenhando + vibração curta, some sozinho.
  const [savedToast, setSavedToast] = useState<{
    label: string;
    key: number;
  } | null>(null);
  const savedTimer = useRef<number | null>(null);
  const showSaved = (label: string) => {
    vibrateSuccess();
    setSavedToast({ label, key: Date.now() });
    if (savedTimer.current) window.clearTimeout(savedTimer.current);
    savedTimer.current = window.setTimeout(() => setSavedToast(null), 2600);
  };

  const runUndo = () => {
    const entry = undoEntry;
    if (!entry) return;
    setUndoEntry(null);
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
    void entry
      .restore()
      .then(() => void queryClient.invalidateQueries())
      .catch(() => undefined);
  };

  useEffect(() => {
    if (!undoEntry) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (t.tagName === "INPUT" ||
          t.tagName === "TEXTAREA" ||
          t.tagName === "SELECT")
      ) {
        return; // dentro de um campo, Ctrl+Z continua desfazendo o texto
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        e.key.toLowerCase() === "z"
      ) {
        e.preventDefault();
        runUndo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [undoEntry]);

  const push = (s: Screen) => {
    if (screen) setBackStack((b) => [...b, screen]);
    setScreen(s);
  };
  const replace = (s: Screen) => setScreen(s);
  const back = () => {
    const prev = backStack[backStack.length - 1];
    setBackStack((b) => b.slice(0, -1));
    setScreen(prev ?? null);
  };
  const goTab = (t: Tab) => {
    setTab(t);
    setScreen(null);
    setBackStack([]);
  };
  const openOrder = (id: number) =>
    push({ kind: "orderView", orderId: id });
  const newOrder = (presetClientId?: number) =>
    push({ kind: "orderForm", presetClientId });

  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: () => api.getSettings({}),
  });
  const shopName =
    settingsQuery.data?.settings.shopName?.trim() || DEFAULT_APP_NAME;

  useEffect(() => {
    document.title = shopName;
  }, [shopName]);
  const headerLogo = settingsQuery.data?.settings.logoUrl || logoPk;

  const tabs: { key: Tab; label: string; shortLabel: string; icon: React.ReactNode }[] = [
    { key: "inicio", label: "Início", shortLabel: "Início", icon: <Gauge size={20} /> },
    { key: "clientes", label: "Clientes", shortLabel: "Clientes", icon: <Users size={20} /> },
    { key: "veiculos", label: "Veículos", shortLabel: "Veículos", icon: <CarFront size={20} /> },
    { key: "ordens", label: "Ordens de Serviço", shortLabel: "Ordens", icon: <Wrench size={20} /> },
    { key: "relatorios", label: "Relatórios", shortLabel: "Relatórios", icon: <BarChart3 size={20} /> },
  ];

  return (
    <AccessContext.Provider value={user}>
    <UndoContext.Provider value={{ showUndo }}>
    <div className="min-h-screen bg-[var(--bg)] font-sans">
      {screen ? (
        <div key={JSON.stringify(screen)} className="pk-screen-in">
        {screen.kind === "orderForm" ? (
          <OrderFormScreen
            key={`order-form-${screen.orderId ?? "new"}-${screen.presetClientId ?? ""}-${screen.presetVehicleId ?? ""}`}
            orderId={screen.orderId}
            presetClientId={screen.presetClientId}
            presetVehicleId={screen.presetVehicleId}
            onBack={back}
            onSaved={(id) => {
              showSaved("Ordem salva.");
              setBackStack([]);
              setScreen({ kind: "orderView", orderId: id });
            }}
            onNewClient={() => push({ kind: "clientForm" })}
            onNewVehicle={(clientId) => push({ kind: "vehicleForm", clientId })}
          />
        ) : screen.kind === "orderView" ? (
          <OrderViewScreen
            key={`order-view-${screen.orderId}`}
            orderId={screen.orderId}
            onBack={back}
            onEdit={(id) => push({ kind: "orderForm", orderId: id })}
          />
        ) : screen.kind === "clientForm" ? (
          <ClientFormScreen
            key={`client-form-${screen.clientId ?? "new"}`}
            clientId={screen.clientId}
            onBack={back}
            onSaved={(id) => {
              showSaved("Cliente salvo.");
              if (screen.clientId) {
                replace({ kind: "clientDetail", clientId: id });
                return;
              }
              // Cliente criado a partir do formulário de ordem: volta pra
              // ordem com o cliente novo já selecionado.
              const prev = backStack[backStack.length - 1];
              if (prev?.kind === "orderForm") {
                setBackStack((b) => b.slice(0, -1));
                setScreen({ ...prev, presetClientId: id });
              } else {
                back();
              }
            }}
          />
        ) : screen.kind === "clientDetail" ? (
          <ClientDetailScreen
            key={`client-detail-${screen.clientId}`}
            clientId={screen.clientId}
            onBack={back}
            onEditClient={(id) => push({ kind: "clientForm", clientId: id })}
            onNewVehicle={(clientId) => push({ kind: "vehicleForm", clientId })}
            onEditVehicle={(clientId, vehicleId) =>
              push({ kind: "vehicleForm", clientId, vehicleId })
            }
            onNewOrder={(clientId) => newOrder(clientId)}
            onOpenOrder={openOrder}
          />
        ) : screen.kind === "vehicleForm" ? (
          <VehicleFormScreen
            key={`vehicle-form-${screen.clientId}-${screen.vehicleId ?? "new"}`}
            clientId={screen.clientId}
            vehicleId={screen.vehicleId}
            onBack={back}
            onSaved={(id) => {
              showSaved("Carro salvo.");
              // Carro criado a partir do formulário de ordem: volta pra
              // ordem com o cliente e o carro novo já selecionados.
              const prev = backStack[backStack.length - 1];
              if (prev?.kind === "orderForm") {
                setBackStack((b) => b.slice(0, -1));
                setScreen({
                  ...prev,
                  presetClientId: screen.clientId,
                  presetVehicleId: id,
                });
              } else {
                back();
              }
            }}
          />
        ) : screen.kind === "users" ? (
          <UsersScreen
            key="users"
            currentUser={user}
            onBack={back}
            onOpenBackups={() => push({ kind: "backups" })}
          />
        ) : screen.kind === "backups" ? (
          <BackupsScreen
            key="backups"
            currentUser={user}
            onBack={back}
          />
        ) : (
          <SettingsScreen key="settings" onBack={back} />
        )}
        </div>
      ) : (
        <>
          <SafeAreaTopScrim backgroundColor="#111111" />
          {/* Cabeçalho do sistema: faixa de asfalto, nome da oficina e
              linha vermelha de pista embaixo. */}
          <header className="pk-asphalt text-white">
            <div className="mx-auto flex w-full max-w-6xl items-center gap-1 px-3 py-2 sm:px-4">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                {/* Logo da oficina: a das Configurações se houver, senão a
                    padrão PK Auto Center. */}
                <img
                  src={headerLogo}
                  alt={`Logo da ${shopName}`}
                  className="h-11 w-11 shrink-0 object-contain"
                  onError={(e) => {
                    if (e.currentTarget.src !== logoPk)
                      e.currentTarget.src = logoPk;
                  }}
                />
                <div className="min-w-0">
                  <p className="font-condensed truncate text-2xl leading-none font-bold tracking-wider uppercase">
                    {shopName}
                  </p>
                  <p className="mt-0.5 truncate text-sm text-[var(--on-panel-dim)]">
                    Usuário: <strong className="text-white">{user.name}</strong>
                  </p>
                </div>
              </div>
              {user.role === "admin" ? (
                <button
                  type="button"
                  onClick={() => push({ kind: "users" })}
                  aria-label="Gerenciar usuários e permissões"
                  className="flex h-10 w-10 shrink-0 items-center justify-center text-white hover:bg-white/15 active:bg-white/25"
                >
                  <KeyRound size={24} />
                </button>
              ) : null}
              {user.role === "admin" ? (
                <button
                  type="button"
                  onClick={() => push({ kind: "backups" })}
                  aria-label="Backups"
                  className="flex h-10 w-10 shrink-0 items-center justify-center text-white hover:bg-white/15 active:bg-white/25"
                >
                  <HardDrive size={24} />
                </button>
              ) : null}
              {user.role === "admin" || user.permissions.editSettings ? (
                <button
                  type="button"
                  onClick={() => push({ kind: "settings" })}
                  aria-label="Configurações da oficina"
                  className="flex h-10 w-10 shrink-0 items-center justify-center text-white hover:bg-white/15 active:bg-white/25"
                >
                  <Cog size={24} />
                </button>
              ) : null}
              <button
                type="button"
                onClick={onLogout}
                aria-label="Sair do sistema"
                className="flex h-10 w-10 shrink-0 items-center justify-center text-white hover:bg-white/15 active:bg-white/25"
              >
                <LogOut size={24} />
              </button>
            </div>
            <div className="pk-road-line" aria-hidden="true" />
            {/* Menu no PC: barra fixa sob o cabeçalho, item ativo sublinhado. */}
            <nav
              aria-label="Menu principal"
              className="mx-auto hidden w-full max-w-6xl px-5 md:block"
            >
              <div className="relative flex">
                {/* Destaque da aba ativa deslizando até ela. */}
                <span
                  aria-hidden="true"
                  className="absolute inset-y-0 left-0 w-1/5 border-b-[3px] border-[var(--accent)] bg-white/10 transition-transform duration-350 ease-out"
                  style={{
                    transform: `translateX(${tabs.findIndex((t) => t.key === tab) * 100}%)`,
                  }}
                />
                {tabs.map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => goTab(t.key)}
                    aria-current={tab === t.key ? "page" : undefined}
                    className={
                      "relative flex min-h-[2.75rem] flex-1 items-center justify-center gap-2 px-3 text-base " +
                      (tab === t.key
                        ? "font-bold text-white"
                        : "font-semibold text-[var(--on-panel-dim)] hover:bg-white/10 hover:text-white hover:underline hover:underline-offset-8")
                    }
                  >
                    {t.icon}
                    <span>{t.label}</span>
                  </button>
                ))}
              </div>
            </nav>
          </header>

          <main className="mx-auto w-full max-w-6xl px-4 pt-4 pb-28 sm:px-5 md:pb-12">
            <InstallAppBanner className="mb-4" appName={shopName} />
            <div key={tab} className="pk-screen-in">
            {tab === "inicio" ? (
              <HomeScreen
                onNewOrder={() => newOrder()}
                onOpenOrder={openOrder}
                onGoOrders={() => goTab("ordens")}
              />
            ) : tab === "clientes" ? (
              <ClientsScreen
                onNewClient={() => push({ kind: "clientForm" })}
                onOpenClient={(id) =>
                  push({ kind: "clientDetail", clientId: id })
                }
              />
            ) : tab === "veiculos" ? (
              <VehiclesScreen
                onOpenClient={(id) =>
                  push({ kind: "clientDetail", clientId: id })
                }
              />
            ) : tab === "ordens" ? (
              <OrdersScreen
                onNewOrder={() => newOrder()}
                onOpenOrder={openOrder}
              />
            ) : (
              <ReportsScreen
                onOpenOrder={openOrder}
                onOpenClient={(id) =>
                  push({ kind: "clientDetail", clientId: id })
                }
              />
            )}
            </div>
          </main>

          {/* Menu no celular: barra inferior preta, sempre no mesmo lugar. */}
          <nav
            aria-label="Navegação principal"
            className="pk-asphalt fixed right-0 bottom-0 left-0 z-20 pb-safe print:hidden md:hidden"
          >
            <div className="relative mx-auto grid w-full max-w-6xl grid-cols-5">
              {/* Destaque da aba ativa deslizando até ela. */}
              <span
                aria-hidden="true"
                className="absolute inset-y-0 left-0 w-1/5 border-t-[3px] border-[var(--accent)] bg-white/10 transition-transform duration-350 ease-out"
                style={{
                  transform: `translateX(${tabs.findIndex((t) => t.key === tab) * 100}%)`,
                }}
              />
              {tabs.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => goTab(t.key)}
                  aria-current={tab === t.key ? "page" : undefined}
                  aria-label={t.label}
                  className={
                    "relative flex min-h-[3.5rem] flex-col items-center justify-center gap-0.5 py-1.5 " +
                    (tab === t.key
                      ? "font-bold text-white active:bg-white/20"
                      : "font-semibold text-[var(--on-panel-dim)] hover:bg-white/10 hover:text-white active:bg-white/20")
                  }
                >
                  {t.icon}
                  <span className="text-xs leading-none">{t.shortLabel}</span>
                </button>
              ))}
            </div>
          </nav>
        </>
      )}
      {undoEntry ? (
        <div
          className="fixed inset-x-0 bottom-0 z-40 px-3 pb-safe"
          role="status"
        >
          <div className="pk-toast-in mx-auto mb-16 flex max-w-xl items-center gap-3 border-2 border-[var(--border-strong)] bg-[var(--panel)] px-3 py-2 text-white md:mb-3">
            <span className="min-w-0 flex-1 text-sm font-semibold">
              {undoEntry.label}
            </span>
            <button
              type="button"
              onClick={runUndo}
              className="inline-flex min-h-[2.5rem] shrink-0 items-center gap-1.5 bg-[var(--accent)] px-3 py-2 text-sm font-bold text-white uppercase"
            >
              <Undo2 size={18} />
              Desfazer
            </button>
            <button
              type="button"
              aria-label="Fechar aviso de desfazer"
              onClick={() => setUndoEntry(null)}
              className="flex h-10 w-10 shrink-0 items-center justify-center text-white"
            >
              <X size={20} />
            </button>
          </div>
        </div>
      ) : null}
      {savedToast ? (
        <div
          key={savedToast.key}
          className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 pb-safe"
          role="status"
        >
          <div
            className={
              "pk-toast-in mx-auto flex max-w-xl items-center gap-2.5 border-2 border-[var(--border-strong)] bg-[var(--panel)] px-3 py-2.5 text-white " +
              (undoEntry ? "mb-32 md:mb-20" : "mb-16 md:mb-3")
            }
          >
            <span className="text-green-400">
              <AnimatedCheck size={24} />
            </span>
            <span className="text-base font-bold">{savedToast.label}</span>
          </div>
        </div>
      ) : null}
    </div>
    </UndoContext.Provider>
    </AccessContext.Provider>
  );
}

// ---------- Portão de acesso ----------

export function App() {
  const queryClient = useQueryClient();
  const [token, setToken] = useState<string | null>(() => getSessionToken());
  // Porta de enrolar abrindo: só quando a pessoa acabou de entrar pelo
  // login/primeiro acesso. Sessão já ativa na abertura não repete.
  const [door, setDoor] = useState<"closed" | "opening" | null>(null);

  const access = useQuery({
    queryKey: ["access"],
    queryFn: () => api.getAccessState({}),
  });
  const hasUsers = access.data?.hasUsers ?? false;
  const appName = access.data?.appName?.trim() || DEFAULT_APP_NAME;

  useEffect(() => {
    document.title = appName;
  }, [appName]);

  const me = useQuery({
    queryKey: ["me", token],
    queryFn: () => api.me({}),
    enabled: !!token && hasUsers,
    retry: false,
  });

  useEffect(() => {
    if (token && me.error) {
      setSessionToken(null);
      setToken(null);
    }
  }, [token, me.error]);

  const handleDone = (t: string) => {
    setSessionToken(t);
    setToken(t);
    if (!prefersReducedMotion()) setDoor("closed");
    void queryClient.invalidateQueries();
  };

  // A porta só sobe quando o sistema já carregou atrás dela; se a
  // sessão falhar, a porta some e volta pra tela de login.
  useEffect(() => {
    if (door === "closed" && me.data) {
      setDoor("opening");
      const timer = window.setTimeout(() => setDoor(null), 800);
      return () => window.clearTimeout(timer);
    }
    if (door && me.error) setDoor(null);
  }, [door, me.data, me.error]);

  const handleLogout = () => {
    void api.logout({}).catch(() => undefined);
    setDoor(null);
    setSessionToken(null);
    setToken(null);
    queryClient.clear();
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] font-sans">
      {access.isPending ? (
        <SplashLoading appName={appName} />
      ) : !hasUsers ? (
        <SetupScreen onDone={handleDone} appName={appName} />
      ) : !token ? (
        <LoginScreen onDone={handleDone} appName={appName} />
      ) : me.isPending || me.error || !me.data ? (
        <SplashLoading appName={appName} />
      ) : (
        <GarageApp user={me.data.user} onLogout={handleLogout} />
      )}
      {door ? (
        <div
          aria-hidden="true"
          className={
            "pk-garage-door pointer-events-none fixed inset-0 z-50 flex flex-col items-center justify-center " +
            (door === "opening" ? "pk-door-open" : "")
          }
        >
          <img
            src={logoPk}
            alt=""
            className="h-28 w-28 object-contain drop-shadow-[0_6px_16px_rgb(0_0_0/0.65)] sm:h-32 sm:w-32"
          />
          <p className="font-condensed mt-3 text-4xl leading-none font-bold tracking-wider text-white uppercase [text-shadow:0_2px_8px_rgb(0_0_0/0.8)]">
            {appName}
          </p>
          <div className="pk-road-line absolute right-0 bottom-0 left-0" />
        </div>
      ) : null}
    </div>
  );
}
