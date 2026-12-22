// Service worker do app (gerado no build: 202612221546-j540a).
// - Páginas: sempre tenta a rede primeiro (versão nova chega na hora); sem internet, abre a
//   última página guardada. Nunca "prende" o app numa versão velha.
// - Arquivos com hash no nome (assets/): guardados de vez; mudam de nome a cada versão.
// - version.json, sw.js e tudo de outros sites (Firebase, Google): não passa por aqui.
const BUILD = '202612221546-j540a';
const CACHE = `orc-${BUILD}`;
const PRECACHE = ["./","manifest.webmanifest","favicon.svg","icon-180.png","icon-192.png","icon-512.png","icon-maskable-512.png","assets/app-SM4CZAEW.js","assets/chunk-IUW3REDE.js","assets/chunk-34XYYXBN.js","assets/chunk-U3HFHJ7O.js","assets/chunk-ESSEKPSZ.js","assets/chunk-KGR6PNXQ.js","assets/chunk-BSDSOCRA.js","assets/chunk-32OVERKS.js","assets/chunk-KO3KCSUM.js","assets/chunk-SB5OA6KW.js","assets/chunk-BWCHCVET.js","assets/chunk-HXSRWQP5.js","assets/chunk-RNOQDNUV.js","assets/chunk-3RNHDNP5.js","assets/onest-latin-wght-normal-RHB5LEHK.woff2","assets/onest-latin-ext-wght-normal-PHCTS6AB.woff2","assets/app-EWCC2QAE.css"];
const scope = new URL(self.registration.scope);
const PAGE = new URL('./', scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      // um arquivo que falhe não impede a instalação; ele entra no cache quando for usado
      await Promise.all(PRECACHE.map((u) => cache.add(new Request(new URL(u, scope).href, { cache: 'reload' })).catch(() => {})));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith('orc-') && k !== CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

const withTimeout = (promise, ms) => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error('timeout')), ms);
  promise.then((v) => (clearTimeout(t), resolve(v)), (e) => (clearTimeout(t), reject(e)));
});

async function page(request) {
  const cache = await caches.open(CACHE);
  try {
    // só o endereço da página vai para o servidor (o que vem depois do # nunca sai do aparelho)
    const res = await withTimeout(fetch(PAGE, { cache: 'no-cache', credentials: 'same-origin' }), 7000);
    if (res.ok && !res.redirected) {
      cache.put(PAGE, res.clone());
      return res;
    }
    if (res.redirected) return Response.redirect(res.url, 302);
    return res;
  } catch {
    const hit = (await cache.match(PAGE)) || (await caches.match(PAGE));
    if (hit) return hit;
    return fetch(request);
  }
}

async function asset(request) {
  const hit = await caches.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) (await caches.open(CACHE)).put(request, res.clone());
  return res;
}

async function other(request) {
  try {
    const res = await fetch(request);
    if (res.ok) (await caches.open(CACHE)).put(request, res.clone());
    return res;
  } catch (err) {
    const hit = await caches.match(request, { ignoreSearch: true });
    if (hit) return hit;
    throw err;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== scope.origin || !url.href.startsWith(scope.href)) return;
  const name = url.pathname.slice(scope.pathname.length);
  if (name === 'version.json' || name === 'sw.js' || name === 'deploys.json') return;
  if (request.mode === 'navigate') {
    // a página do app é uma só (o quadro vem depois do #)
    event.respondWith(page(request));
    return;
  }
  if (name.startsWith('assets/')) {
    event.respondWith(asset(request));
    return;
  }
  event.respondWith(other(request));
});
