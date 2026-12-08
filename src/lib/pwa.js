// Instalar como app (PWA): service worker, manifesto com o quadro certo e o pedido de instalação.

/** Está aberto como app instalado (tela inicial / dock), e não numa aba do navegador? */
export function isStandalone() {
  try {
    return window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(display-mode: fullscreen)').matches || navigator.standalone === true;
  } catch {
    return false;
  }
}

/** Qual aparelho/navegador, para mostrar o passo a passo certo. */
export function platform() {
  const ua = navigator.userAgent || '';
  const iPadOS = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  const ios = /iPhone|iPad|iPod/.test(ua) || iPadOS;
  if (ios) return { os: 'ios', device: /iPad/.test(ua) || iPadOS ? 'ipad' : 'iphone', browser: /CriOS|FxiOS|EdgiOS/.test(ua) ? 'other' : 'safari' };
  if (/Android/.test(ua)) return { os: 'android', device: 'android', browser: /SamsungBrowser/.test(ua) ? 'samsung' : /Firefox/.test(ua) ? 'firefox' : 'chrome' };
  const browser = /Edg\//.test(ua) ? 'edge' : /Firefox\//.test(ua) ? 'firefox' : /Chrome\//.test(ua) ? 'chrome' : /Safari\//.test(ua) ? 'safari' : 'other';
  return { os: /Mac/.test(navigator.platform || ua) ? 'mac' : 'desktop', device: 'desktop', browser };
}

/* ---------- pedido de instalação (Chrome, Edge, Android) ---------- */
let deferred = null;
const listeners = new Set();
const notify = () => listeners.forEach((fn) => fn());
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    deferred = e; // o navegador ainda pode mostrar a própria sugestão; guardamos para o menu
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    notify();
  });
}
export const canPromptInstall = () => !!deferred;
export function onInstallChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
/** Abre o pedido de instalação do navegador. Devolve 'accepted', 'dismissed' ou null (sem pedido disponível). */
export async function promptInstall() {
  if (!deferred) return null;
  const e = deferred;
  deferred = null;
  notify();
  try {
    await e.prompt();
    const { outcome } = await e.userChoice;
    return outcome;
  } catch {
    return null;
  }
}

/* ---------- service worker ---------- */
export function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  const go = () =>
    navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' }).catch((err) => {
      console.warn('[orçamentos] service worker', err);
    });
  if (document.readyState === 'complete') go();
  else window.addEventListener('load', go, { once: true });
}

/* ---------- manifesto com o endereço do quadro ----------
   Ao instalar, o app guarda o endereço inicial do manifesto. O padrão é a página inicial, que
   (no iPhone/iPad, que separa os dados do app instalado) não saberia qual quadro abrir. Num
   quadro, o manifesto passa a apontar para ele: o app instalado já abre no quadro certo. */
let manifestUrl = null;
export function setBoardManifest(boardId, title) {
  try {
    const link = document.querySelector('link[rel="manifest"]');
    if (!link) return;
    const base = new URL('./', location.href);
    const abs = (p) => new URL(p, base).href;
    const manifest = {
      id: base.pathname,
      name: title ? `${title}` : 'Orçamentos',
      short_name: 'Orçamentos',
      description: 'Lista de materiais, cotações por loja e onde vale a pena comprar.',
      start_url: boardId ? `${base.href}#/${boardId}` : base.href,
      scope: base.href,
      display: 'standalone',
      orientation: 'any',
      background_color: '#eef1f6',
      theme_color: '#ffffff',
      lang: 'pt-BR',
      icons: [
        { src: abs('icon-192.png'), sizes: '192x192', type: 'image/png' },
        { src: abs('icon-512.png'), sizes: '512x512', type: 'image/png' },
        { src: abs('icon-maskable-512.png'), sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(manifest)], { type: 'application/manifest+json' }));
    link.setAttribute('href', url);
    if (manifestUrl) URL.revokeObjectURL(manifestUrl);
    manifestUrl = url;
  } catch {
    /* fica o manifesto padrão */
  }
}
