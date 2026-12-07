import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { BoardCtx, useBoard, useDerived, explainError } from './ctx.js';
import { createStore, useStore } from './data/store.js';
import { openBoard, createBoard, onlinePeople } from './data/session.js';
import { firestoreBackend } from './data/backend-firestore.js';
import { localBackend } from './data/backend-local.js';
import { Icon, Toasts, ConfirmHost, Dialog, Menu, Avatar, TextField, toast, colorFor, useNow } from './ui/kit.jsx';
import { plural, waLink, normalize } from './lib/format.js';
import { MaterialsView, PasteDialog } from './views/materials.jsx';
import { ItemDrawer } from './views/item-drawer.jsx';
import { SuppliersView, SupplierDrawer } from './views/suppliers.jsx';
import { WhereView } from './views/where.jsx';
import { exportExcel } from './lib/export-lazy.js';
import { Share2, Ellipsis, FileSpreadsheet, ClipboardPaste, UserPen, SquarePen, Copy, MessageCircle, CloudOff, Check, LoaderCircle, Tag, RefreshCw } from 'lucide';

const TABS = [
  ['materiais', 'Materiais'],
  ['fornecedores', 'Fornecedores'],
  ['onde-comprar', 'Onde comprar'],
];
const TAB_NAMES = Object.fromEntries(TABS);

/* ---------- rotas (#/<quadro>/<aba>) ---------- */
function parseHash() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (parts[0] === 'novo') return { boardId: null, tab: null, landing: true };
  const boardId = parts[0] && /^[A-Za-z0-9]{20,40}$/.test(parts[0]) ? parts[0] : null;
  const tab = TAB_NAMES[parts[1]] ? parts[1] : 'materiais';
  return { boardId, tab, landing: false };
}

function useRoute() {
  const [route, setRoute] = useState(parseHash);
  useEffect(() => {
    const on = () => setRoute(parseHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

export const tabHref = (boardId, tab) => `#/${boardId}${tab && tab !== 'materiais' ? `/${tab}` : ''}`;

/* ---------- quem sou eu (fica no aparelho) ---------- */
function loadMe() {
  try {
    const me = JSON.parse(localStorage.getItem('orc:me') || 'null');
    return me?.name ? { name: me.name, color: colorFor(me.name) } : null;
  } catch {
    return null;
  }
}
function saveMe(name) {
  const me = { name: name.trim().slice(0, 60), color: colorFor(name) };
  try {
    localStorage.setItem('orc:me', JSON.stringify({ name: me.name }));
  } catch {
    /* sem armazenamento: vale só nesta sessão */
  }
  return me;
}
const lastBoard = {
  get: () => {
    try {
      return localStorage.getItem('orc:lastBoard');
    } catch {
      return null;
    }
  },
  set: (id) => {
    try {
      localStorage.setItem('orc:lastBoard', id);
    } catch {
      /* ignore */
    }
  },
};

let backendSingleton = null;
function getBackend() {
  if (!backendSingleton) backendSingleton = new URLSearchParams(location.search).has('local') ? localBackend() : firestoreBackend();
  return backendSingleton;
}

export function App() {
  const route = useRoute();
  useEffect(() => {
    if (!route.boardId && !route.landing) {
      const last = lastBoard.get();
      if (last) location.replace(`#/${last}`);
    }
  }, [route.boardId, route.landing]);
  if (!route.boardId) return <Landing />;
  return <BoardScreen key={route.boardId} boardId={route.boardId} tab={route.tab} />;
}

/* ---------- tela inicial (criar quadro) ---------- */
function Landing() {
  const me = loadMe();
  const [title, setTitle] = useState('Orçamentos SA');
  const [name, setName] = useState(me?.name || '');
  const [busy, setBusy] = useState(false);
  const last = lastBoard.get();
  useEffect(() => {
    document.title = 'Orçamentos';
  }, []);
  const submit = async (e) => {
    e.preventDefault();
    if (!title.trim() || !name.trim()) return;
    setBusy(true);
    try {
      saveMe(name);
      const id = await createBoard(getBackend(), { title, by: name });
      location.hash = `#/${id}`;
    } catch (err) {
      console.error(err);
      toast(`Não deu para criar o quadro. ${explainError(err)}`, { tone: 'bad' });
      setBusy(false);
    }
  };
  return (
    <div class="landing">
      <div class="landing__card">
        <span class="brand__mark brand__mark--lg" aria-hidden="true">
          <Icon i={Tag} size={26} />
        </span>
        <h1 class="landing__title">Orçamentos</h1>
        <p class="landing__lede">Cotações de materiais num lugar só, atualizadas na hora para todo mundo. Cada uma registra os preços que encontrou e vocês decidem juntas onde comprar.</p>
        <form class="landing__form" onSubmit={submit}>
          <label class="field">
            <span class="field__label">Nome do quadro</span>
            <input class="input" value={title} maxLength={120} onInput={(e) => setTitle(e.currentTarget.value)} />
          </label>
          <label class="field">
            <span class="field__label">Seu nome</span>
            <input class="input" value={name} maxLength={60} placeholder="Como as outras vão ver você" onInput={(e) => setName(e.currentTarget.value)} />
          </label>
          <button class="btn btn--primary btn--lg" disabled={busy || !title.trim() || !name.trim()}>
            {busy ? 'Criando…' : 'Criar quadro'}
          </button>
        </form>
        {last && (
          <a class="linklike landing__back" href={`#/${last}`}>
            Voltar para o último quadro aberto
          </a>
        )}
        <p class="landing__foot">Recebeu um link? Abra o link direto: ele já leva para o quadro certo.</p>
      </div>
      <Toasts />
    </div>
  );
}

/* ---------- quadro aberto ---------- */
function BoardScreen({ boardId, tab }) {
  const [me, setMe] = useState(loadMe);
  const meRef = useRef(me);
  meRef.current = me;
  const session = useMemo(
    () =>
      openBoard({
        backend: getBackend(),
        boardId,
        getMe: () => meRef.current,
        onError: (what, err) => toast(`Não deu para ${what}. ${explainError(err)}`, { tone: 'bad', duration: 7000 }),
      }),
    [boardId],
  );
  const ui = useMemo(() => {
    let matView = 'list';
    try {
      matView = localStorage.getItem('orc:matView') || 'list';
    } catch {
      /* ignore */
    }
    const s = createStore({ itemId: null, itemFocus: null, supplierId: null, paste: false, share: false, name: false, matView });
    s.subscribe((st) => {
      try {
        localStorage.setItem('orc:matView', st.matView);
      } catch {
        /* ignore */
      }
    });
    return s;
  }, [boardId]);

  useEffect(() => {
    if (getBackend().kind === 'local') Object.assign(window, { __orcSession: session, __orcBackend: getBackend() }); // só para testes locais
    return () => session.dispose();
  }, [session]);
  useEffect(() => {
    session.actions.setTab(tab);
    ui.set({ itemId: null, supplierId: null });
    window.scrollTo(0, 0);
  }, [tab]);
  useEffect(() => {
    if (me) session.actions.heartbeat();
  }, [me]);

  const status = useStore(session.store, (s) => s.status);
  const error = useStore(session.store, (s) => s.error);
  const title = useStore(session.store, (s) => s.board?.title);
  useEffect(() => {
    if (status === 'ready') lastBoard.set(boardId);
  }, [status]);
  useEffect(() => {
    document.title = title ? `${title} | Orçamentos` : 'Orçamentos';
  }, [title]);

  const ctx = useMemo(() => ({ session, ui, me, setMe: (name) => setMe(saveMe(name)), boardId, tab }), [session, ui, me, tab]);

  if (status === 'loading') return <Loading />;
  if (status === 'notfound')
    return (
      <Problem title="Não encontramos este quadro" text="O link pode estar incompleto. Peça para quem mandou enviar de novo, copiando o link inteiro.">
        <a class="btn btn--primary" href="#/novo">
          Criar um quadro novo
        </a>
      </Problem>
    );
  if (status === 'error')
    return (
      <Problem title="Não deu para abrir o quadro" text={explainError(error)}>
        <button class="btn btn--primary" onClick={() => location.reload()}>
          <Icon i={RefreshCw} />
          Tentar de novo
        </button>
      </Problem>
    );

  return (
    <BoardCtx.Provider value={ctx}>
      <div class="app">
        <Header />
        <main class="main" id="conteudo">
          {tab === 'materiais' && <MaterialsView />}
          {tab === 'fornecedores' && <SuppliersView />}
          {tab === 'onde-comprar' && <WhereView />}
        </main>
        <ItemDrawer />
        <SupplierDrawer />
        <PasteDialog />
        <ShareDialog />
        <NameDialog open={!me} />
        <RenameDialog />
        <ConfirmHost />
        <Toasts />
      </div>
    </BoardCtx.Provider>
  );
}

function Loading() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 7000);
    return () => clearTimeout(t);
  }, []);
  return (
    <div class="center-screen" role="status">
      <Icon i={LoaderCircle} size={28} class="spin" />
      <p>Abrindo o quadro…</p>
      {slow && <p class="muted">Está demorando mais que o normal. Confira a internet.</p>}
    </div>
  );
}

function Problem({ title, text, children }) {
  return (
    <div class="center-screen">
      <h1 class="h2">{title}</h1>
      <p class="muted center-screen__text">{text}</p>
      <div class="center-screen__actions">{children}</div>
      <Toasts />
    </div>
  );
}

/* ---------- cabeçalho ---------- */
function Header() {
  const { session, ui, boardId, tab, me } = useBoard();
  const d = useDerived();
  const exportNow = async () => {
    try {
      await exportExcel(d, d.board?.title || 'Orçamentos');
    } catch (err) {
      console.error(err);
      toast('Não deu para gerar o Excel. Tente de novo.', { tone: 'bad' });
    }
  };
  const counts = { materiais: d.itemList.length, fornecedores: d.supplierList.length };
  return (
    <header class="top">
      <div class="top__bar">
        <a class="skip" href="#conteudo">
          Pular para o conteúdo
        </a>
        <div class="brand">
          <span class="brand__mark" aria-hidden="true">
            <Icon i={Tag} size={18} />
          </span>
          <TextField
            class="input--board"
            value={d.board?.title || ''}
            required
            maxLength={120}
            onSave={(v) => session.actions.updateBoard({ title: v })}
            aria-label="Nome do quadro"
            title="Clique para renomear"
          />
        </div>
        <div class="top__end">
          <Presence />
          <SyncBadge />
          <button class="btn btn--sm top__share" onClick={() => ui.set({ share: true })}>
            <Icon i={Share2} size={17} />
            <span class="hide-sm">Compartilhar</span>
          </button>
          <Menu
            label="Mais opções"
            icon={Ellipsis}
            items={[
              { label: 'Exportar Excel', icon: FileSpreadsheet, onClick: exportNow },
              { label: 'Colar lista de materiais', icon: ClipboardPaste, onClick: () => ui.set({ paste: true }) },
              '-',
              { label: me ? `Trocar meu nome (${me.name})` : 'Informar meu nome', icon: UserPen, onClick: () => ui.set({ name: true }) },
              { label: 'Criar outro quadro', icon: SquarePen, onClick: () => (location.hash = '#/novo') },
            ]}
          />
        </div>
      </div>
      <nav class="tabs" aria-label="Seções">
        {TABS.map(([key, label]) => (
          <a key={key} class={`tab ${tab === key ? 'is-on' : ''}`} href={tabHref(boardId, key)} aria-current={tab === key ? 'page' : undefined}>
            {label}
            {counts[key] > 0 && <span class="tab__n">{counts[key]}</span>}
          </a>
        ))}
      </nav>
    </header>
  );
}

function Presence() {
  const { session, me } = useBoard();
  const presence = useStore(session.store, (s) => s.presence);
  const now = useNow(15000);
  const people = onlinePeople(presence, me?.name, now);
  if (!people.length) return null;
  const label = people.length === 1 ? `${people[0].name} está com o quadro aberto agora` : `${people.map((p) => p.name).join(', ')} estão com o quadro aberto agora`;
  return (
    <div class="presence" title={label} aria-label={label}>
      {people.slice(0, 4).map((p) => (
        <Avatar key={p.name} name={p.name} size={30} ring title={`${p.name}${p.tab && TAB_NAMES[p.tab] ? `, em ${TAB_NAMES[p.tab]}` : ''}`} />
      ))}
      {people.length > 4 && <span class="presence__more">+{people.length - 4}</span>}
    </div>
  );
}

function SyncBadge() {
  const { session } = useBoard();
  const pending = useStore(session.store, (s) => s.pending);
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(navigator.onLine);
    window.addEventListener('online', on);
    window.addEventListener('offline', on);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', on);
    };
  }, []);
  if (!online)
    return (
      <span class="sync sync--off" title="Sem internet. O que você fizer fica guardado e é enviado quando a conexão voltar.">
        <Icon i={CloudOff} size={16} />
        <span class="hide-sm">Offline</span>
      </span>
    );
  if (pending)
    return (
      <span class="sync sync--busy" title="Enviando alterações">
        <Icon i={LoaderCircle} size={16} class="spin" />
        <span class="hide-sm">Salvando</span>
      </span>
    );
  return (
    <span class="sync" title="Tudo salvo e sincronizado">
      <Icon i={Check} size={16} stroke={2.4} />
      <span class="hide-sm">Salvo</span>
    </span>
  );
}

/* ---------- compartilhar ---------- */
function ShareDialog() {
  const { ui, boardId } = useBoard();
  const d = useDerived();
  const open = useStore(ui, (s) => s.share);
  const url = `${location.origin}${location.pathname}#/${boardId}`;
  const title = d.board?.title || 'Orçamentos';
  const wa = `https://wa.me/?text=${encodeURIComponent(`${title}: lista de materiais e cotações. Abra pelo link: ${url}`)}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast('Link copiado');
    } catch {
      const el = document.getElementById('share-url');
      el?.select();
      document.execCommand?.('copy');
      toast('Link copiado');
    }
  };
  return (
    <Dialog open={open} onClose={() => ui.set({ share: false })} title="Compartilhar quadro" size="md">
      <p class="dialog__text">Quem tiver este link consegue ver e editar tudo, sem precisar de login. Mande só para quem vai cotar e decidir.</p>
      <div class="share-row">
        <input id="share-url" class="input share-url" readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label="Link do quadro" />
        <button class="btn btn--primary" data-autofocus onClick={copy}>
          <Icon i={Copy} size={17} />
          Copiar link
        </button>
      </div>
      <a class="btn share-wa" href={wa} target="_blank" rel="noopener noreferrer">
        <Icon i={MessageCircle} size={17} />
        Enviar pelo WhatsApp
      </a>
      <p class="field__hint share-tip">No celular, abra o link e use “Adicionar à tela inicial” para ter um atalho como se fosse um app.</p>
    </Dialog>
  );
}

/* ---------- nome de quem está usando ---------- */
function NameForm({ initial = '', onDone, cta }) {
  const d = useDerived();
  const [name, setName] = useState(initial);
  const known = d.knownNames.filter((n) => normalize(n) !== normalize(initial)).slice(0, 6);
  const submit = (e) => {
    e.preventDefault();
    if (name.trim()) onDone(name.trim());
  };
  return (
    <form onSubmit={submit} class="name-form">
      {known.length > 0 && (
        <div class="name-chips" role="group" aria-label="Nomes que já usaram este quadro">
          {known.map((n) => (
            <button type="button" key={n} class={`name-chip ${normalize(n) === normalize(name) ? 'is-on' : ''}`} onClick={() => setName(n)}>
              <Avatar name={n} size={24} />
              {n}
            </button>
          ))}
        </div>
      )}
      <input class="input" data-autofocus value={name} maxLength={60} placeholder="Seu nome" onInput={(e) => setName(e.currentTarget.value)} aria-label="Seu nome" />
      <button class="btn btn--primary btn--lg btn--block" disabled={!name.trim()}>
        {cta}
      </button>
    </form>
  );
}

function NameDialog({ open }) {
  const { setMe } = useBoard();
  const d = useDerived();
  return (
    <Dialog open={open} onClose={() => {}} dismissable={false} title="Como você se chama?" size="sm">
      <p class="dialog__text">
        Assim as outras sabem quem cotou o quê{d.board?.title ? ` em ${d.board.title}` : ''}. O nome fica guardado neste aparelho.
      </p>
      <NameForm cta="Entrar" onDone={(n) => setMe(n)} />
    </Dialog>
  );
}

function RenameDialog() {
  const { ui, me, setMe } = useBoard();
  const open = useStore(ui, (s) => s.name);
  const close = () => ui.set({ name: false });
  return (
    <Dialog open={open} onClose={close} title="Trocar meu nome" size="sm">
      <p class="dialog__text">Vale para as próximas alterações feitas neste aparelho.</p>
      <NameForm
        initial={me?.name || ''}
        cta="Salvar"
        onDone={(n) => {
          setMe(n);
          close();
          toast(`Pronto, ${n}`);
        }}
      />
    </Dialog>
  );
}
