import { spaceQueryClient } from "@hatch/space-sdk/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { Analytics } from "@vercel/analytics/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { captureInstallPrompt } from "./installPrompt";
import "./fonts.css";
import "./theme.css";

// Segura o convite de instalação do Chrome desde o início, antes
// mesmo da primeira tela montar (o banner decide se mostra).
captureInstallPrompt();

const rootEl = document.querySelector<HTMLElement>("[data-generated-space-root]");
if (!rootEl) {
  throw new Error("missing generated space root element");
}

// O QueryClientProvider precisa envolver o app, e a div externa mantém a
// classe `hatch-space-root` (o theme.css usa ela pra altura mínima da tela).
createRoot(rootEl).render(
  <StrictMode>
    <QueryClientProvider client={spaceQueryClient}>
      <div className="hatch-space-root" data-hatch-space-root>
        <App />
      </div>
      {/* Vercel Web Analytics: só contagem de acessos (pageviews).
          Nenhum evento customizado nem dado do sistema é enviado.
          Só existe no standalone (Vercel); a versão raiz/Muse não
          injeta nada. Fica dormente até o Enable na aba Analytics
          do painel da Vercel. */}
      <Analytics />
    </QueryClientProvider>
  </StrictMode>,
);

// PWA: registra o service worker em contexto seguro (HTTPS na Vercel ou
// localhost) para o celular oferecer "Instalar aplicativo".
if ("serviceWorker" in navigator && window.isSecureContext) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {
      // Sem service worker o sistema continua funcionando no navegador.
    });
  });
}
