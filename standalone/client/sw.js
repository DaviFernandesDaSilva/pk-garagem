// Service worker do PWA da PK Auto Center.
//
// Objetivo: permitir instalar o sistema como aplicativo no celular e abrir
// a tela inicial mesmo com internet instável. Os DADOS nunca ficam em cache
// aqui — /api/ e /blobs/ vão sempre pra rede, porque ordem de serviço
// desatualizada é pior que tela de erro.
//
// Estratégia:
// - Navegação (abrir o app): rede primeiro; sem rede, mostra o index.html
//   guardado (a tela de login aparece e avisa que está sem conexão).
// - Arquivos estáticos do próprio site (JS/CSS com hash, fontes, ícones,
//   manifest): cache primeiro, porque o nome com hash muda a cada versão.
// - Qualquer outra coisa (API, blobs, outros domínios): só rede.

const CACHE = "pk-garagem-v5";
const APP_SHELL = [
  "./",
  "./index.html",
  "./icon-192.png?v=2",
  "./icon-512.png?v=2",
  "./icon-maskable-512.png?v=2",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  // Só GET do próprio site entra na estratégia de cache.
  if (event.request.method !== "GET" || url.origin !== self.location.origin) {
    return;
  }

  // Dados do sistema e script do Vercel Analytics: sempre rede,
  // nunca cache (analytics cacheado quebraria a contagem/offline).
  if (
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/blobs/") ||
    url.pathname.startsWith("/_vercel/") ||
    url.pathname === "/manifest.webmanifest"
  ) {
    return;
  }

  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put("./index.html", copy));
          return response;
        })
        .catch(() =>
          caches.match("./index.html").then(
            (cached) =>
              cached ??
              new Response("Sem conexão com a internet.", {
                status: 503,
                headers: { "content-type": "text/plain; charset=utf-8" },
              }),
          ),
        ),
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then(
      (cached) =>
        cached ??
        fetch(event.request).then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(event.request, copy));
          }
          return response;
        }),
    ),
  );
});
