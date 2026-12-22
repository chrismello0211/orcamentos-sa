import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { BoardCtx, useBoard, useDerived, useWorkspace, explainError } from './ctx.js';
import { createStore, useStore } from './data/store.js';
import { openBoard, createBoard, forgetBoard, onlinePeople } from './data/session.js';
import { firestoreBackend } from './data/backend-firestore.js';
import { localBackend } from './data/backend-local.js';
import { Icon, Toasts, ConfirmHost, Dialog, Menu, Avatar, TextField, toast, colorFor, useNow, confirmAction } from './ui/kit.jsx';
import { normalize, relTime } from './lib/format.js';
import { PasteDialog } from './views/materials.jsx';
import { ItemDrawer } from './views/item-drawer.jsx';
import { SuppliersView, SupplierDrawer } from './views/suppliers.jsx';
import { BudgetsView, BudgetScreen, NewBudgetDialog } from './views/budgets.jsx';
import { GeneralView, MaterialDrawer, AddToBudgetDialog } from './views/general.jsx';
import { ImportDocHost, DocsDialog } from './views/import-doc.jsx';
import { RfqDialog } from './views/rfq.jsx';
import { exportExcel, exportGeneral } from './lib/export-lazy.js';
import { tabHref, budgetHref } from './routes.js';
import { LockScreen, PasswordDialog, PasswordInput } from './views/lock.jsx';
import { myBoards } from './lib/myboards.js';
import { InstallDialog, startInstall } from './views/install.jsx';
import { isStandalone, setBoardManifest } from './lib/pwa.js';
import { watchForUpdates, setFlush, safeReload, freshReload } from './lib/update.js';
import { Share2, FileText, Ellipsis, FileSpreadsheet, ClipboardPaste, UserPen, Copy, MessageCircle, CloudOff, Check, LoaderCircle, Tag, RefreshCw, Lock, KeyRound, Sparkles, Download, Link2, LayoutGrid, LogOut, Plus, X, ShieldCheck, ArrowLeft } from 'lucide';

const TABS = [
  ['orcamentos', 'Orçamentos'],
  ['materiais', 'Lista geral'],
  ['fornecedores', 'Fornecedores'],
];
const TAB_NAMES = Object.fromEntries(TABS);

/* ---------- rotas ----------
   #/<quadro>                         orçamentos
   #/<quadro>/materiais               lista geral
   #/<quadro>/fornecedores            catálogo
   #/<quadro>/o/<orçamento>           itens do orçamento
   #/<quadro>/o/<orçamento>/onde-comprar
*/
function parseHash() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (parts[0] === 'novo') return { boardId: null, view: null, landing: true };
  const boardId = parts[0] && /^[A-Za-z0-9]{20,40}$/.test(parts[0]) ? parts[0] : null;
  if (parts[1] === 'o' && parts[2] && /^[A-Za-z0-9]{10,40}$/.test(parts[2])) {
    return { boardId, view: 'budget', budgetId: parts[2], sub: parts[3] === 'onde-comprar' ? 'where' : 'items', landing: false };
  }
  const view = TAB_NAMES[parts[1]] ? parts[1] : 'orcamentos';
  return { boardId, view, budgetId: null, sub: null, landing: false };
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

export { tabHref, budgetHref };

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

let backendSingleton = null;
function getBackend() {
  if (!backendSingleton) backendSingleton = new URLSearchParams(location.search).has('local') ? localBackend() : firestoreBackend();
  return backendSingleton;
}

export function App() {
  const route = useRoute();
  useEffect(() => {
    // No navegador, o endereço do site nunca abre um quadro sozinho (privacidade). No app
    // instalado na tela inicial, que é pessoal, abre o último quadro usado.
    if (!route.boardId && !route.landing && isStandalone()) {
      const last = myBoards.list()[0];
      if (last) location.replace(`#/${last.id}`);
    }
  }, [route.boardId, route.landing]);
  if (!route.boardId) return route.landing ? <Landing /> : <Start />;
  return <BoardScreen key={route.boardId} route={route} />;
}

/* ---------- página inicial (endereço público do site) ----------
   Não mostra nem abre quadro de ninguém: quem chega cria o próprio quadro ou abre o link que
   recebeu. "Neste aparelho" lista só os quadros já abertos aqui (guardado só no aparelho). */
function hashFromLink(text) {
  const t = String(text || '').trim();
  const m = /#\/([A-Za-z0-9]{20,40}(?:\/[A-Za-z0-9/-]*)?)/.exec(t);
  if (m) return `#/${m[1].replace(/\/+$/, '')}`;
  if (/^[A-Za-z0-9]{20,40}$/.test(t)) return `#/${t}`;
  return null;
}

function QuoteSheet() {
  return (
    <figure class="qsheet" aria-hidden="true">
      <div class="qsheet__head">
        <span>Cimento CP-II 50 kg</span>
        <span class="num">10 sacos</span>
      </div>
      <div class="qsheet__row">
        <span>Depósito Central</span>
        <span class="num">R$ 34,90</span>
      </div>
      <div class="qsheet__row">
        <span>Casa de Materiais</span>
        <span class="num">
          <span class="marker">R$ 32,50</span>
        </span>
      </div>
      <div class="qsheet__row qsheet__row--soft">
        <span>Aprovado: R$ 350,00</span>
        <span class="qsheet__ok">dentro</span>
      </div>
      <div class="qsheet__foot">
        <span>Onde comprar</span>
        <strong>Casa de Materiais</strong>
      </div>
    </figure>
  );
}

function Start() {
  const [boards, setBoards] = useState(() => myBoards.list());
  const [link, setLink] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    document.title = 'Orçamentos';
  }, []);
  const open = (e) => {
    e?.preventDefault();
    const hash = hashFromLink(link);
    if (!hash) {
      setError('Esse não parece ser o link de um quadro. O link certo termina com #/ e um código comprido.');
      return;
    }
    location.hash = hash;
  };
  const forget = async (b) => {
    const ok = await confirmAction({
      title: `Tirar “${b.title || 'este quadro'}” deste aparelho?`,
      message: 'Ele sai da lista deste aparelho e, se tiver senha, ela volta a ser pedida aqui. O quadro continua igual para quem tem o link; nada é apagado.',
      confirm: 'Tirar deste aparelho',
    });
    if (!ok) return;
    myBoards.forget(b.id);
    setBoards(myBoards.list());
    forgetBoard(getBackend(), b.id);
  };
  return (
    <div class="start">
      <header class="start__top">
        <span class="brand__mark" aria-hidden="true">
          <Icon i={Tag} size={20} />
        </span>
        <span class="start__brand">Orçamentos</span>
      </header>
      <main class="start__main">
        {boards.length > 0 && (
          <section class="start__card" aria-labelledby="neste-aparelho">
            <h2 id="neste-aparelho" class="h3">
              Neste aparelho
            </h2>
            <ul class="myboards">
              {boards.map((b) => (
                <li key={b.id} class="myboard">
                  <a class="myboard__open" href={`#/${b.id}`}>
                    <span class="myboard__name">{b.title || 'Último quadro aberto'}</span>
                    {b.at > 0 && <span class="myboard__when">aberto {relTime(b.at)}</span>}
                  </a>
                  <button class="icon-btn icon-btn--sm" aria-label={`Tirar ${b.title || 'este quadro'} deste aparelho`} title="Tirar deste aparelho" onClick={() => forget(b)}>
                    <Icon i={X} size={15} />
                  </button>
                </li>
              ))}
            </ul>
            <p class="start__hint">Esta lista existe só neste aparelho. Tirar um quadro daqui não apaga nada dele.</p>
          </section>
        )}

        <section class="start__hero">
          <div class="start__copy">
            <h1 class="start__title">Cotação de material em equipe, sem planilha</h1>
            <p class="start__lede">
              Cada pessoa registra o preço que encontrou em cada loja. O app marca o menor preço, confere o valor aprovado e mostra onde vale a pena comprar, já com o frete. Tudo atualiza na hora, no computador e no celular.
            </p>
            <div class="start__actions">
              <a class="btn btn--primary btn--lg" href="#/novo">
                <Icon i={Plus} />
                Criar meu quadro
              </a>
            </div>
            <p class="start__note">
              <Icon i={ShieldCheck} size={17} />
              <span>Grátis e sem cadastro. Cada quadro é separado e não aparece em lugar nenhum: só entra quem tem o link dele (e a senha, se você criar uma).</span>
            </p>
          </div>
          <QuoteSheet />
        </section>

        <section class="start__card" aria-labelledby="recebi-link">
          <h2 id="recebi-link" class="h3">
            Recebeu o link de um quadro?
          </h2>
          <p class="start__hint">Toque no link na conversa. Se ele estiver copiado, cole aqui:</p>
          <form class="start__link" onSubmit={open}>
            <input
              class="input"
              value={link}
              inputMode="url"
              autoCapitalize="off"
              autoCorrect="off"
              spellcheck={false}
              placeholder="Cole o link do quadro"
              aria-label="Link do quadro"
              onInput={(e) => (setLink(e.currentTarget.value), setError(''))}
              onPaste={(e) => {
                const text = e.clipboardData?.getData('text');
                const hash = hashFromLink(text);
                if (hash) {
                  e.preventDefault();
                  setLink(text.trim());
                  location.hash = hash;
                }
              }}
            />
            <button class="btn" disabled={!link.trim()}>
              <Icon i={Link2} size={17} />
              Abrir
            </button>
          </form>
          {error && (
            <p class="lockcard__error" role="alert">
              {error}
            </p>
          )}
        </section>
      </main>
      <ConfirmHost />
      <Toasts />
    </div>
  );
}

/* ---------- criar quadro ---------- */
function Landing() {
  const me = loadMe();
  const [title, setTitle] = useState('');
  const [name, setName] = useState(me?.name || '');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    document.title = 'Criar quadro | Orçamentos';
  }, []);
  const pwShort = pw.trim().length > 0 && pw.trim().length < 4;
  const submit = async (e) => {
    e.preventDefault();
    if (!title.trim() || !name.trim() || pwShort) return;
    setBusy(true);
    try {
      saveMe(name);
      const id = await createBoard(getBackend(), { title, by: name, password: pw });
      myBoards.touch(id, title.trim());
      try {
        sessionStorage.setItem('orc:welcome', id);
      } catch {
        /* ignore */
      }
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
        <h1 class="landing__title">Criar quadro</h1>
        <p class="landing__lede">Um quadro é o espaço da sua equipe: orçamentos, lista de materiais, fornecedores e cotações. Ele é só de vocês; depois é só mandar o link para quem vai participar.</p>
        <form class="landing__form" onSubmit={submit}>
          <label class="field">
            <span class="field__label">Nome do quadro</span>
            <input class="input" value={title} maxLength={120} placeholder="Ex.: Compras da obra, Suprimentos da loja" data-autofocus onInput={(e) => setTitle(e.currentTarget.value)} />
          </label>
          <label class="field">
            <span class="field__label">Seu nome</span>
            <input class="input" value={name} maxLength={60} placeholder="Como os outros vão ver você" onInput={(e) => setName(e.currentTarget.value)} />
          </label>
          <label class="field">
            <span class="field__label">Senha do quadro (opcional)</span>
            <PasswordInput id="new-board-pw" value={pw} onInput={setPw} autoComplete="new-password" label="Senha do quadro" />
            <span class={`field__hint ${pwShort ? 'is-bad' : ''}`}>
              Com senha, o link sozinho não abre o quadro. Pelo menos 4 caracteres. Dá para criar, trocar ou tirar depois, no menu ⋯.
            </span>
          </label>
          <button class="btn btn--primary btn--lg" disabled={busy || !title.trim() || !name.trim() || pwShort}>
            {busy ? 'Criando…' : 'Criar quadro'}
          </button>
        </form>
        <a class="linklike landing__back" href="#/">
          <Icon i={ArrowLeft} size={15} />
          Voltar
        </a>
      </div>
      <Toasts />
    </div>
  );
}

/* ---------- quadro aberto ---------- */
function BoardScreen({ route }) {
  const { boardId, view, budgetId, sub } = route;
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
    const s = createStore({
      itemId: null,
      itemFocus: null,
      supplierId: null,
      materialId: null,
      paste: false,
      share: false,
      name: false,
      newBudget: null,
      addToBudget: null,
      password: false,
      install: false,
      importDoc: null, // ler orçamento da loja (PDF, foto)
      docs: false, // lista de documentos lidos
      update: null, // versão nova do app disponível
      matView,
    });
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
    setFlush(() => session.flush());
    // versão nova publicada: recarrega sozinho quando ninguém está mexendo e tudo já foi salvo
    const updates = watchForUpdates({
      onAvailable: (build) => ui.set({ update: build }),
      isIdle: () => {
        const u = ui.get();
        if (u.itemId || u.supplierId || u.materialId || u.paste || u.share || u.name || u.newBudget || u.addToBudget || u.password || u.install || u.importDoc || u.docs) return false;
        if (session.store.get().pending) return false;
        const a = document.activeElement;
        if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.isContentEditable)) return false;
        return !document.querySelector('[role="dialog"], [role="alertdialog"]');
      },
      flush: () => session.flush(),
    });
    window.__orcUpdates = updates;
    return () => {
      updates.stop();
      session.dispose();
    };
  }, [session]);

  // abre/fecha o orçamento conforme a rota
  useEffect(() => {
    session.actions.openBudget(view === 'budget' ? budgetId : null);
    session.actions.setTab(view === 'budget' ? `o:${budgetId}` : view);
    ui.set({ itemId: null, supplierId: null, materialId: null, importDoc: null, docs: false });
    window.scrollTo(0, 0);
  }, [view, budgetId]);
  useEffect(() => {
    ui.set({ itemId: null });
    window.scrollTo(0, 0);
  }, [sub]);
  useEffect(() => {
    if (me) session.actions.heartbeat();
  }, [me]);

  const status = useStore(session.store, (s) => s.status);
  const error = useStore(session.store, (s) => s.error);
  const title = useStore(session.store, (s) => s.board?.title);
  const budgetName = useStore(session.store, (s) => (s.budgetId ? s.budgets[s.budgetId]?.name : null));
  useEffect(() => {
    if (status !== 'ready') return;
    myBoards.touch(boardId, title);
    // quadro recém-criado: já mostra o link para mandar a quem vai participar
    try {
      if (sessionStorage.getItem('orc:welcome') === boardId) {
        sessionStorage.removeItem('orc:welcome');
        setTimeout(() => ui.set({ share: 'welcome' }), 400);
      }
    } catch {
      /* ignore */
    }
  }, [status, title]);
  // instalar como app a partir deste quadro: o ícone abre direto nele
  useEffect(() => {
    setBoardManifest(boardId, title);
  }, [boardId, title]);
  useEffect(() => {
    document.title = budgetName ? `${budgetName} | ${title || 'Orçamentos'}` : title ? `${title} | Orçamentos` : 'Orçamentos';
  }, [title, budgetName]);

  const ctx = useMemo(() => ({ session, ui, me, setMe: (name) => setMe(saveMe(name)), boardId, route }), [session, ui, me, route]);

  if (status === 'loading') return <Loading />;
  if (status === 'locked')
    return (
      <>
        <LockScreen session={session} />
        <Toasts />
      </>
    );
  if (status === 'outdated') return <Outdated session={session} />;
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
      <Problem title="Não deu para abrir o quadro" text={explainError(error, { opening: true })}>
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
        <UpdateBanner />
        <main class="main" id="conteudo">
          {view === 'orcamentos' && <BudgetsView />}
          {view === 'materiais' && <GeneralView />}
          {view === 'fornecedores' && <SuppliersView />}
          {view === 'budget' && <BudgetScreen budgetId={budgetId} sub={sub} />}
        </main>
        <ItemDrawer />
        <SupplierDrawer />
        <MaterialDrawer />
        <PasteDialog />
        <NewBudgetDialog />
        <AddToBudgetDialog />
        <ImportDocHost />
        <DocsDialog />
        <ShareDialog />
        <RfqDialog />
        <PasswordDialog />
        <InstallDialog />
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

/** Outra pessoa já usa uma versão mais nova (com dados num formato novo): atualiza antes de mexer. */
function Outdated({ session }) {
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    let alive = true;
    const key = 'orc:outdatedReload';
    (async () => {
      const ok = await session.flush(15000);
      if (!alive) return;
      let tried = 0;
      try {
        tried = Number(sessionStorage.getItem(key) || 0);
      } catch {
        /* ignore */
      }
      // evita ficar recarregando sem parar se o navegador insistir na versão velha
      if (!ok || Date.now() - tried < 60000) {
        setStuck(true);
        return;
      }
      try {
        sessionStorage.setItem(key, String(Date.now()));
      } catch {
        /* ignore */
      }
      freshReload();
    })();
    return () => {
      alive = false;
    };
  }, []);
  return (
    <div class="center-screen" role="status">
      {stuck ? (
        <>
          <h1 class="h2">Atualize a página</h1>
          <p class="muted center-screen__text">Saiu uma versão nova do app e esta aba ainda está na antiga. Recarregue para continuar; nada do que foi feito se perde.</p>
          <div class="center-screen__actions">
            <button class="btn btn--primary" onClick={() => freshReload()}>
              <Icon i={RefreshCw} />
              Recarregar
            </button>
          </div>
        </>
      ) : (
        <>
          <Icon i={LoaderCircle} size={28} class="spin" />
          <p>Atualizando o app…</p>
        </>
      )}
    </div>
  );
}

function UpdateBanner() {
  const { ui } = useBoard();
  const update = useStore(ui, (s) => s.update);
  const [busy, setBusy] = useState(false);
  if (!update) return null;
  const go = async () => {
    setBusy(true);
    const ok = await safeReload(update);
    if (!ok) {
      setBusy(false);
      toast('Ainda enviando alterações. Assim que terminar, tente de novo.', { tone: 'bad' });
    }
  };
  return (
    <div class="updatebar" role="status">
      <Icon i={Sparkles} size={16} />
      <span>Saiu uma versão nova do app. Ela entra sozinha quando ninguém estiver mexendo nesta aba.</span>
      <button class="btn btn--sm" onClick={go} disabled={busy}>
        {busy ? 'Atualizando…' : 'Atualizar agora'}
      </button>
    </div>
  );
}

/* ---------- cabeçalho ---------- */
function Header() {
  const { session, ui, boardId, route, me } = useBoard();
  const w = useWorkspace();
  const d = useDerived();
  const inBudget = route.view === 'budget';
  // para quem usou o quadro num aparelho de outra pessoa (ou não quer mais vê-lo aqui)
  const leave = async () => {
    const locked = (w.board?.lockV || 0) > 0;
    const ok = await confirmAction({
      title: 'Tirar este quadro deste aparelho?',
      message: `Ele sai da lista deste aparelho${locked ? ' e a senha volta a ser pedida aqui' : ''}. O quadro continua igual para todo mundo; nada é apagado. Para voltar, é só abrir o link de novo.`,
      confirm: 'Tirar deste aparelho',
    });
    if (!ok) return;
    await session.actions.forgetDevice();
    myBoards.forget(boardId);
    location.hash = '#/';
  };
  const exportNow = async () => {
    try {
      if (inBudget && d.budget) await exportExcel(d, `${w.board?.title || 'Orçamentos'} - ${d.budget.name}`);
      else await exportGeneral(w, w.board?.title || 'Orçamentos');
    } catch (err) {
      console.error(err);
      toast('Não deu para gerar o Excel. Tente de novo.', { tone: 'bad' });
    }
  };
  const counts = { orcamentos: w.openCount, materiais: w.materialList.length, fornecedores: w.supplierList.length };
  const activeTab = inBudget ? 'orcamentos' : route.view;
  return (
    <header class="top">
      <div class="top__bar">
        <a class="skip" href="#conteudo">
          Pular para o conteúdo
        </a>
        <div class="brand">
          <a class="brand__mark" href={tabHref(boardId, 'orcamentos')} aria-label="Ir para os orçamentos">
            <Icon i={Tag} size={18} />
          </a>
          <TextField
            class="input--board"
            value={w.board?.title || ''}
            required
            maxLength={120}
            onSave={(v) => session.actions.updateBoard({ title: v })}
            aria-label="Nome do quadro"
            title="Clique para renomear"
          />
          {(w.board?.lockV || 0) > 0 && (
            <button class="lockmark" onClick={() => ui.set({ password: true })} title="Quadro com senha" aria-label="Quadro com senha">
              <Icon i={Lock} size={15} />
            </button>
          )}
        </div>
        <div class="top__end">
          <Presence />
          <SyncBadge />
          <button class="btn btn--sm top__share" onClick={() => ui.set({ share: true })} aria-label="Compartilhar" title="Compartilhar">
            <Icon i={Share2} size={17} />
            <span class="hide-sm">Compartilhar</span>
          </button>
          <Menu
            label="Mais opções"
            icon={Ellipsis}
            items={[
              { label: inBudget ? 'Exportar este orçamento (Excel)' : 'Exportar lista geral e fornecedores (Excel)', icon: FileSpreadsheet, onClick: exportNow },
              inBudget && { label: 'Colar lista de materiais', icon: ClipboardPaste, onClick: () => ui.set({ paste: true }) },
              '-',
              ...(isStandalone() ? [] : [{ label: 'Instalar o app no aparelho', icon: Download, onClick: () => startInstall(ui) }]),
              { label: (w.board?.lockV || 0) > 0 ? 'Senha do quadro (trocar ou tirar)' : 'Criar senha do quadro', icon: KeyRound, onClick: () => ui.set({ password: true }) },
              { label: me ? `Trocar meu nome (${me.name})` : 'Informar meu nome', icon: UserPen, onClick: () => ui.set({ name: true }) },
              '-',
              { label: 'Meus quadros e criar outro', icon: LayoutGrid, onClick: () => (location.hash = '#/') },
              { label: 'Tirar este quadro deste aparelho', icon: LogOut, onClick: leave },
            ]}
          />
        </div>
      </div>
      <nav class="tabs" aria-label="Seções">
        {TABS.map(([key, label]) => (
          <a key={key} class={`tab ${activeTab === key ? 'is-on' : ''}`} href={tabHref(boardId, key)} aria-current={activeTab === key ? 'page' : undefined}>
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
  const budgets = useStore(session.store, (s) => s.budgets);
  const now = useNow(15000);
  const people = onlinePeople(presence, me?.name, now);
  if (!people.length) return null;
  const where = (tab) => {
    if (!tab) return '';
    if (tab.startsWith('o:')) return budgets[tab.slice(2)]?.name ? `, em ${budgets[tab.slice(2)].name}` : '';
    return TAB_NAMES[tab] ? `, em ${TAB_NAMES[tab]}` : '';
  };
  const label = people.length === 1 ? `${people[0].name} está com o quadro aberto agora` : `${people.map((p) => p.name).join(', ')} estão com o quadro aberto agora`;
  return (
    <div class="presence" title={label} aria-label={label}>
      {people.slice(0, 4).map((p) => (
        <Avatar key={p.name} name={p.name} size={30} ring title={`${p.name}${where(p.tab)}`} />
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
  const { ui, boardId, route } = useBoard();
  const w = useWorkspace();
  const open = useStore(ui, (s) => s.share);
  const inBudget = route.view === 'budget' && w.budgets[route.budgetId];
  const [what, setWhat] = useState('board');
  useEffect(() => {
    if (open) setWhat(inBudget ? 'budget' : 'board');
  }, [open]);
  const base = `${location.origin}${location.pathname}`;
  const url = what === 'budget' && inBudget ? `${base}${budgetHref(boardId, route.budgetId)}` : `${base}#/${boardId}`;
  const title = what === 'budget' && inBudget ? inBudget.name : w.board?.title || 'Orçamentos';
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
    <Dialog open={open} onClose={() => ui.set({ share: false })} title={open === 'welcome' ? 'Seu quadro está pronto' : 'Compartilhar'} size="md">
      {open === 'welcome' && (
        <p class="dialog__text">
          Este é o link do quadro. Mande só para quem vai participar: quem tiver o link entra{(w.board?.lockV || 0) > 0 ? ' com a senha' : ''}. Neste aparelho ele também fica na lista da página inicial.
        </p>
      )}
      {(w.board?.lockV || 0) > 0 ? (
        <p class="dialog__text share-lock">
          <Icon i={Lock} size={16} />
          <span>Este quadro tem senha. Mande a senha separada do link (por exemplo, numa conversa diferente). Cada aparelho digita uma vez.</span>
        </p>
      ) : (
        <p class="dialog__text">
          Quem tiver o link consegue ver e editar o quadro inteiro. Mande só para quem vai cotar e decidir. Para mais segurança, crie uma senha no menu ⋯ (Criar senha do quadro).
        </p>
      )}
      {inBudget && (
        <div class="share-what" role="radiogroup" aria-label="O que compartilhar">
          <label class={`share-opt ${what === 'budget' ? 'is-on' : ''}`}>
            <input type="radio" name="share-what" checked={what === 'budget'} onChange={() => setWhat('budget')} />
            <span>
              <strong>Este orçamento</strong>
              <span class="muted">Abre direto em “{inBudget.name}”</span>
            </span>
          </label>
          <label class={`share-opt ${what === 'board' ? 'is-on' : ''}`}>
            <input type="radio" name="share-what" checked={what === 'board'} onChange={() => setWhat('board')} />
            <span>
              <strong>Quadro inteiro</strong>
              <span class="muted">Abre na lista de orçamentos</span>
            </span>
          </label>
        </div>
      )}
      <div class="share-row">
        <input id="share-url" class="input share-url" readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label="Link" />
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
      {inBudget && (
        <div class="share-rfq">
          <div>
            <strong>Para as lojas</strong>
            <p class="muted">A lista de materiais de “{inBudget.name}” em PDF, para pedir orçamento. Sem link e sem acesso ao quadro.</p>
          </div>
          <button class="btn" onClick={() => ui.set({ share: false, rfq: true })}>
            <Icon i={FileText} size={17} />
            Lista em PDF para as lojas
          </button>
        </div>
      )}
    </Dialog>
  );
}

/* ---------- nome de quem está usando ---------- */
function NameForm({ initial = '', onDone, cta }) {
  const d = useDerived();
  const w = useWorkspace();
  const [name, setName] = useState(initial);
  const names = [...new Set([...d.knownNames, ...w.budgetList.flatMap((b) => [b.createdBy, b.updatedBy]), ...w.supplierList.map((s) => s.createdBy)].filter(Boolean))];
  const known = names.filter((n) => normalize(n) !== normalize(initial)).slice(0, 6);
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
  const w = useWorkspace();
  return (
    <Dialog open={open} onClose={() => {}} dismissable={false} title="Como você se chama?" size="sm">
      <p class="dialog__text">
        Assim as outras sabem quem cotou o quê{w.board?.title ? ` em ${w.board.title}` : ''}. O nome fica guardado neste aparelho.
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
