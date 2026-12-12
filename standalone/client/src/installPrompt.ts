// Convite de instalação do PWA no celular.
//
// O pai do Davi usa o sistema no celular; a ideia é ele não precisar
// caçar "Instalar aplicativo" no menu do Chrome. Este módulo concentra a
// detecção (celular/tablet, já instalado ou não, iPhone ou Android), a
// dispensa do convite e a captura do evento beforeinstallprompt — que só
// o Chrome/Android dispara. No iPhone não existe prompt programático: o
// convite mostra a instrução manual (Compartilhar → Adicionar à Tela de
// Início). No PC o convite nunca aparece, e já instalado também não.

export const INSTALL_INVITE_KEY = "pk-garagem:convite-instalar:v1";
export const INSTALL_DISMISS_MS = 24 * 60 * 60 * 1000; // 24 horas

export interface InstallInviteState {
  /** Não mostrar de novo antes deste instante (ms). */
  dismissedUntil?: number;
  /** Já instalou neste aparelho: nunca mais mostrar. */
  installed?: boolean;
}

export interface InstallDetection {
  userAgent: string;
  platform: string;
  maxTouchPoints: number;
  /** Ponteiro "grosso" (dedo), típico de celular/tablet. */
  coarsePointer: boolean;
  viewportWidth: number;
  /** Rodando como app instalado (display-mode standalone etc.). */
  standalone: boolean;
}

/** iPhone/iPad/iPod — incluindo iPad recente, que se anuncia como Mac. */
export function isIosDevice(
  userAgent: string,
  platform: string,
  maxTouchPoints: number,
): boolean {
  if (/iPhone|iPad|iPod/i.test(userAgent)) return true;
  // iPadOS 13+ manda user agent de Mac; o toque denuncia que é tablet.
  return platform === "MacIntel" && maxTouchPoints > 1;
}

/** Celular ou tablet. PC com tela sensível ao toque não conta: o user
 *  agent manda, e o caminho reserva exige toque + tela pequena. */
export function isMobileDevice(d: InstallDetection): boolean {
  if (/Android|iPhone|iPad|iPod|Mobile|Tablet/i.test(d.userAgent)) return true;
  if (isIosDevice(d.userAgent, d.platform, d.maxTouchPoints)) return true;
  return d.coarsePointer && d.maxTouchPoints > 0 && d.viewportWidth <= 1024;
}

/** Mostra o convite? Só no celular, fora do app instalado, sem dispensa
 *  recente e sem já ter instalado neste aparelho. */
export function shouldShowInstallInvite(
  d: InstallDetection,
  state: InstallInviteState,
  now: number,
): boolean {
  if (state.installed) return false;
  if (d.standalone) return false;
  if (!isMobileDevice(d)) return false;
  if (state.dismissedUntil && state.dismissedUntil > now) return false;
  return true;
}

export function readInstallInviteState(
  storage: Pick<Storage, "getItem"> | null,
): InstallInviteState {
  try {
    const raw = storage?.getItem(INSTALL_INVITE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as InstallInviteState;
    return {
      dismissedUntil:
        typeof parsed.dismissedUntil === "number"
          ? parsed.dismissedUntil
          : undefined,
      installed: parsed.installed === true,
    };
  } catch {
    // Estado corrompido não pode quebrar a tela: trata como vazio.
    return {};
  }
}

export function writeInstallInviteState(
  storage: Pick<Storage, "setItem"> | null,
  state: InstallInviteState,
): void {
  try {
    storage?.setItem(INSTALL_INVITE_KEY, JSON.stringify(state));
  } catch {
    // Sem localStorage (modo privado etc.) o convite só não lembra a
    // dispensa; o sistema continua funcionando.
  }
}

// ---------- captura do beforeinstallprompt (Chrome/Android) ----------

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

// O evento pode disparar antes da tela de login montar (ou entre uma tela
// e outra); guardar no módulo faz ele sobreviver às remontagens do banner.
let deferredPrompt: BeforeInstallPromptEvent | null = null;
let captureStarted = false;
const listeners = new Set<() => void>();

function notifyInstallListeners(): void {
  for (const fn of listeners) fn();
}

/** Começa a ouvir o navegador. Idempotente e seguro fora do Chrome:
 *  onde o evento não existe (iPhone, versão Muse), nada acontece. */
export function captureInstallPrompt(): void {
  if (captureStarted || typeof window === "undefined") return;
  captureStarted = true;
  window.addEventListener("beforeinstallprompt", (event) => {
    // Segura o mini-infobar do Chrome: quem convida é o nosso banner.
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    notifyInstallListeners();
  });
  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    writeInstallInviteState(window.localStorage, { installed: true });
    notifyInstallListeners();
  });
}

export function hasDeferredInstallPrompt(): boolean {
  return deferredPrompt !== null;
}

export function onInstallPromptChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Dispara o prompt nativo de instalação. Devolve o desfecho, ou
 *  "unavailable" se o navegador não ofereceu prompt. */
export async function promptInstall(): Promise<
  "accepted" | "dismissed" | "unavailable"
> {
  const event = deferredPrompt;
  if (!event) return "unavailable";
  deferredPrompt = null;
  try {
    await event.prompt();
    const choice = await event.userChoice;
    return choice.outcome;
  } catch {
    return "unavailable";
  }
}

/** Detecção a partir do navegador atual. */
export function currentInstallDetection(): InstallDetection {
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: minimal-ui)").matches ||
    (navigator as { standalone?: boolean }).standalone === true;
  return {
    userAgent: navigator.userAgent,
    platform: navigator.platform ?? "",
    maxTouchPoints: navigator.maxTouchPoints ?? 0,
    coarsePointer: window.matchMedia("(pointer: coarse)").matches,
    viewportWidth: window.innerWidth,
    standalone,
  };
}

// ---------- já instalado neste aparelho? ----------

export interface RelatedApplicationInfo {
  platform?: string;
  id?: string;
  url?: string;
}

/** Algum dos apps relacionados é este PWA (platform "webapp")? */
export function hasInstalledWebApp(
  apps: readonly RelatedApplicationInfo[] | null | undefined,
): boolean {
  return !!apps?.some((app) => app.platform === "webapp");
}

interface NavigatorWithRelatedApps {
  getInstalledRelatedApps?: () => Promise<RelatedApplicationInfo[]>;
}

/**
 * O PWA já está instalado neste aparelho, mesmo abrindo pelo navegador?
 * Usa navigator.getInstalledRelatedApps() (Chrome/Android), que lê o
 * related_applications do manifest — a entrada platform "webapp"
 * apontando pro próprio manifest. Sem a API (iPhone, Firefox, iframe da
 * versão Muse) ou em qualquer erro, devolve false: o convite segue o
 * fluxo normal em vez de sumir sem certeza.
 */
export async function checkInstalledRelatedApp(
  nav: NavigatorWithRelatedApps | undefined =
    typeof navigator === "undefined"
      ? undefined
      : (navigator as NavigatorWithRelatedApps),
): Promise<boolean> {
  try {
    if (!nav?.getInstalledRelatedApps) return false;
    const apps = await nav.getInstalledRelatedApps();
    return hasInstalledWebApp(apps);
  } catch {
    return false;
  }
}
