// Mantém abas abertas por muito tempo na versão mais nova do app.
// A cada publicação o site ganha um version.json novo. O app confere de tempos em tempos
// (e quando a aba volta a aparecer). Havendo versão nova, recarrega sozinho quando é seguro:
// nada sendo digitado, nenhuma janela aberta e tudo o que foi gravado já no servidor.

/* global __BUILD__ */
export const BUILD = typeof __BUILD__ !== 'undefined' ? __BUILD__ : 'dev';

const CHECK_EVERY = 10 * 60 * 1000; // 10 min
const IDLE_RELOAD = 3 * 60 * 1000; // aba visível, sem ninguém mexer há 3 min

// troca só o parâmetro v= do endereço, sem mexer nos outros (ex.: ?local nos testes)
function withVersion(search, v) {
  const parts = search
    .replace(/^\?/, '')
    .split('&')
    .filter((x) => x && !/^v=/.test(x));
  if (v) parts.push(`v=${encodeURIComponent(v)}`);
  return parts.length ? `?${parts.join('&')}` : '';
}

/** Abre a versão nova pedindo um index.html fresco (o ?v= fura qualquer cache no caminho). */
export function freshReload(build = Date.now().toString(36)) {
  location.replace(`${location.pathname}${withVersion(location.search, build)}${location.hash}`);
}

/** Tira o ?v= do endereço depois de carregar (para não ir junto quando alguém copia o link). */
export function cleanVersionParam() {
  try {
    if (!/(^\?|&)v=/.test(location.search)) return;
    history.replaceState(history.state, '', `${location.pathname}${withVersion(location.search, null)}${location.hash}`);
  } catch {
    /* ignore */
  }
}

/**
 * @param {object} o
 * @param {(build: string) => void} o.onAvailable  avisa a interface
 * @param {() => boolean} o.isIdle   nada aberto nem sendo digitado
 * @param {() => Promise<boolean>} o.flush  espera as gravações chegarem ao servidor (true = ok)
 */
export function watchForUpdates({ onAvailable, isIdle, flush }) {
  let latest = null;
  let lastCheck = 0;
  let lastTouch = Date.now();
  let reloading = false;
  let wantNow = false;

  const check = async (force = false) => {
    if (BUILD === 'dev' || reloading) return;
    if (!force && Date.now() - lastCheck < 60 * 1000) return;
    lastCheck = Date.now();
    try {
      const r = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!r.ok) return;
      const { build } = await r.json();
      if (build && build !== BUILD && build !== latest) {
        latest = build;
        onAvailable(build);
      }
      tryReload();
    } catch {
      /* sem internet: confere depois */
    }
  };

  const tryReload = async () => {
    if (!latest || reloading) return;
    const userAsked = wantNow;
    const quiet = document.hidden || Date.now() - lastTouch > IDLE_RELOAD;
    if (!userAsked && !quiet) return;
    if (!userAsked && !isIdle()) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return; // offline: espera a conexão voltar
    reloading = true;
    const saved = await flush();
    if (!saved) {
      reloading = false; // ainda enviando: tenta de novo daqui a pouco
      return;
    }
    freshReload(latest);
  };

  const touch = () => {
    lastTouch = Date.now();
  };
  const onVisibility = () => {
    if (document.hidden) tryReload();
    else check();
  };
  const onOnline = () => check(true);
  const onFocus = () => check();

  const timers = [setInterval(() => check(true), CHECK_EVERY), setInterval(tryReload, 30 * 1000), setTimeout(() => check(true), 20 * 1000)];
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('online', onOnline);
  window.addEventListener('focus', onFocus);
  for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchstart']) window.addEventListener(ev, touch, { passive: true, capture: true });

  return {
    check: () => check(true),
    /** Pedido explícito (botão "Atualizar"): espera só o que estiver salvando. */
    reloadNow() {
      wantNow = true;
      if (latest) tryReload();
      else freshReload();
    },
    stop() {
      timers.forEach((t) => (clearInterval(t), clearTimeout(t)));
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('focus', onFocus);
      for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchstart']) window.removeEventListener(ev, touch, { capture: true });
    },
  };
}

let flushFn = () => Promise.resolve(true);
/** O quadro aberto registra como esperar as gravações pendentes. */
export function setFlush(fn) {
  flushFn = fn || (() => Promise.resolve(true));
}
/** Recarrega na versão nova só depois de tudo salvo; devolve false se ainda está enviando. */
export async function safeReload(build) {
  const ok = await flushFn();
  if (!ok) return false;
  freshReload(build);
  return true;
}

/** Importa um pedaço do app sob demanda; se a aba é antiga e o arquivo sumiu, avisa com code 'stale'. */
export async function lazy(load) {
  try {
    return await load();
  } catch (err) {
    const msg = String(err?.message || err);
    if (/dynamically imported module|Importing a module script failed|error loading dynamically imported module|Failed to fetch/i.test(msg)) {
      const e = new Error('versao-antiga');
      e.code = 'stale';
      throw e;
    }
    throw err;
  }
}
