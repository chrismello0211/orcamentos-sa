// Aba "Orçamentos": lista dos orçamentos com nome, situação e resumo; e a tela de um orçamento.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useBoard, useDerived, useWorkspace, budgetActivity } from '../ctx.js';
import { useStore } from '../data/store.js';
import { Icon, Dialog, Menu, toast, confirmAction, autoGrow, Avatar, Segmented } from '../ui/kit.jsx';
import { cents, plural, relTime, dateStr, normalize, money } from '../lib/format.js';
import { budgetSummary, siteOf, rulesOf } from '../lib/analysis.js';
import { exportExcel } from '../lib/export-lazy.js';
import { tabHref, budgetHref } from '../routes.js';
import { MaterialsView } from './materials.jsx';
import { WhereView } from './where.jsx';
import { Plus, Search, X, ArrowLeft, Ellipsis, ClipboardPaste, FileSpreadsheet, Copy, Trash2, FolderOpen, LoaderCircle, ShieldAlert, ListPlus, FileScan, Files, FileText } from 'lucide';
import { openImport, useDocDrop, DropHint } from './import-doc.jsx';

export const STATUS = {
  open: 'Em andamento',
  done: 'Concluído',
  archived: 'Arquivado',
};
const FILTERS = [
  ['open', 'Em andamento'],
  ['done', 'Concluídos'],
  ['archived', 'Arquivados'],
  ['all', 'Todos'],
];

/** De quem é o orçamento (quem compra). Orçamentos antigos: quem criou. */
export const ownerOf = (b) => (b?.owner || b?.createdBy || '').trim();

/** Regra de aprovação de cada lugar, em uma frase. */
export function siteRule(site, rules) {
  return site === 'REC'
    ? `Sem valor aprovado por material: se a compra toda passar de ${money(rules.recLimit)}, precisa de aprovação.`
    : `Cada material tem um valor aprovado e pode passar até ${String(rules.tolerance).replace('.', ',')}% sem pedir autorização.`;
}

/** Nomes conhecidos no quadro (para sugerir no campo Responsável). */
export function knownPeople(w, me) {
  const set = new Map();
  const add = (n) => {
    const v = (n || '').trim();
    if (v && !set.has(v.toLowerCase())) set.set(v.toLowerCase(), v);
  };
  add(me?.name);
  for (const b of w.budgetList) {
    add(b.owner);
    add(b.createdBy);
  }
  return [...set.values()].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

// pessoa escolhida fica lembrada neste aparelho
const personKey = (boardId) => `orc:person:${boardId}`;
function loadPerson(boardId) {
  try {
    return localStorage.getItem(personKey(boardId)) || '';
  } catch {
    return '';
  }
}
function savePerson(boardId, v) {
  try {
    if (v) localStorage.setItem(personKey(boardId), v);
    else localStorage.removeItem(personKey(boardId));
  } catch {
    /* ignore */
  }
}

export function BudgetsView() {
  const { ui, boardId, me } = useBoard();
  const w = useWorkspace();
  const [filter, setFilter] = useState('open');
  const [query, setQuery] = useState('');
  const [person, setPersonState] = useState(() => loadPerson(boardId));
  const setPerson = (v) => {
    setPersonState(v);
    savePerson(boardId, v);
  };
  const people = useMemo(() => {
    const m = new Map();
    for (const b of w.budgetList) {
      const o = ownerOf(b);
      if (!o) continue;
      const k = o.toLowerCase();
      const cur = m.get(k) || { name: o, n: 0 };
      cur.n++;
      m.set(k, cur);
    }
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [w.budgetList]);
  const personOn = person && people.some((x) => x.name.toLowerCase() === person.toLowerCase()) ? person : '';
  const mine = (b) => !personOn || ownerOf(b).toLowerCase() === personOn.toLowerCase();
  const counts = useMemo(() => {
    const c = { open: 0, done: 0, archived: 0, all: 0 };
    for (const b of w.budgetList) {
      if (!mine(b)) continue;
      c.all++;
      c[b.status || 'open'] = (c[b.status || 'open'] || 0) + 1;
    }
    return c;
  }, [w.budgetList, personOn]);
  useEffect(() => {
    if (filter === 'open' && !counts.open && counts.all) setFilter('all');
  }, [counts.open, counts.all]);
  const q = normalize(query);
  const list = w.budgetList.filter((b) => mine(b) && (filter === 'all' || (b.status || 'open') === filter) && (!q || normalize(`${b.name} ${ownerOf(b)} ${b.createdBy || ''} ${siteOf(b)}`).includes(q)));
  const newBudget = () => ui.set({ newBudget: { mode: 'new', owner: personOn || me?.name || '' } });

  if (!w.loaded.budgets) {
    return (
      <div class="center-block" role="status">
        <Icon i={LoaderCircle} size={24} class="spin" />
      </div>
    );
  }

  if (!w.budgetList.length) {
    return (
      <section class="view">
        <div class="empty">
          <div class="empty__art" aria-hidden="true">
            <span class="empty__line" />
            <span class="empty__line empty__line--short" />
            <span class="empty__line" />
            <span class="marker empty__mark">R$ 32,90</span>
          </div>
          <h2 class="empty__title">Crie o primeiro orçamento</h2>
          <p class="empty__text">
            Cada orçamento tem um nome (ex.: “Orçamento Priscila, reforma da cozinha”), a lista de materiais e as cotações. Tudo fica guardado aqui, para consultar quando precisar.
          </p>
          <div class="empty__actions">
            <button class="btn btn--primary btn--lg" onClick={newBudget}>
              <Icon i={Plus} />
              Novo orçamento
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section class="view" aria-label="Orçamentos">
      <div class="view__head">
        <div>
          <h2 class="h2">Orçamentos</h2>
          <p class="view__lede">Cada orçamento tem a própria lista de materiais, as cotações e o plano de compra.</p>
        </div>
        <button class="btn btn--primary" onClick={newBudget}>
          <Icon i={Plus} />
          Novo orçamento
        </button>
      </div>
      {people.length > 1 && (
        <div class="people" role="group" aria-label="Orçamentos de quem">
          <button class={`person ${!personOn ? 'is-on' : ''}`} aria-pressed={!personOn} onClick={() => setPerson('')}>
            Todas as pessoas
            <span class="fchip__n">{w.budgetList.length}</span>
          </button>
          {people.map((x) => {
            const on = personOn.toLowerCase() === x.name.toLowerCase();
            const isMe = me?.name && me.name.toLowerCase() === x.name.toLowerCase();
            return (
              <button key={x.name} class={`person ${on ? 'is-on' : ''}`} aria-pressed={on} onClick={() => setPerson(on ? '' : x.name)}>
                <Avatar name={x.name} size={22} />
                {x.name}
                {isMe && <span class="person__me">você</span>}
                <span class="fchip__n">{x.n}</span>
              </button>
            );
          })}
        </div>
      )}
      <div class="toolbar">
        <label class="search">
          <Icon i={Search} size={17} />
          <input type="search" placeholder="Buscar orçamento" value={query} onInput={(e) => setQuery(e.currentTarget.value)} aria-label="Buscar orçamento" />
          {query && (
            <button class="icon-btn icon-btn--sm" aria-label="Limpar busca" onClick={() => setQuery('')}>
              <Icon i={X} size={15} />
            </button>
          )}
        </label>
        <div class="filters" role="group" aria-label="Filtrar por situação">
          {FILTERS.map(([k, label]) =>
            k !== 'all' && !counts[k] ? null : (
              <button key={k} class={`fchip ${filter === k ? 'is-on' : ''}`} aria-pressed={filter === k} onClick={() => setFilter(k)}>
                {k !== 'all' && <span class={`dot bs-${k}`} />}
                {label}
                <span class="fchip__n">{counts[k]}</span>
              </button>
            ),
          )}
        </div>
      </div>
      <div class="blist">
        {list.map((b) => (
          <BudgetCard key={b.id} b={b} href={budgetHref(boardId, b.id)} board={w.board} />
        ))}
        {!list.length && (
          <p class="tbl__empty">
            {personOn && !counts.all ? `${personOn} ainda não tem orçamentos.` : 'Nenhum orçamento com esse filtro.'}
          </p>
        )}
      </div>
    </section>
  );
}

function BudgetCard({ b, href, board }) {
  const s = b.summary;
  const status = b.status || 'open';
  const progress = s?.items ? s.ready / s.items : 0;
  const rules = rulesOf(b, board);
  // REC: a compra toda (escolhidas + menor preço do resto) contra o limite; resumos antigos não têm "projected"
  const recTotal = rules.site === 'REC' && s ? s.projected || Math.max(s.plan || 0, s.best || 0) : 0;
  const recOver = rules.site === 'REC' && recTotal > rules.limitCents;
  return (
    <a class={`bcard bs-${status}`} href={href}>
      <div class="bcard__top">
        <h3 class="bcard__name">
          <span class={`site site--${rules.site.toLowerCase()}`} title={rules.site === 'REC' ? 'Orçamento do REC' : 'Orçamento do SA'}>
            {rules.site}
          </span>
          {b.name}
        </h3>
        <span class={`bstatus bstatus--${status}`}>{STATUS[status]}</span>
      </div>
      {s ? (
        s.items ? (
          <>
            <p class="bcard__line">
              {plural(s.items, 'material', 'materiais')}, {s.ready} com 2 cotações ou mais, {s.decided} com loja escolhida
              {s.bought ? `, ${s.bought} ${s.bought === 1 ? 'comprado' : 'comprados'}` : ''}
            </p>
            <div class="bcard__meter" aria-hidden="true">
              <span style={{ width: `${Math.round(progress * 100)}%` }} />
            </div>
            <div class="bcard__nums">
              {s.plan > 0 ? (
                <span>
                  Plano <strong class="num">{cents(s.plan)}</strong>
                </span>
              ) : s.best > 0 ? (
                <span>
                  Menores preços <strong class="num">{cents(s.best)}</strong>
                </span>
              ) : null}
              {s.approved > 0 && (
                <span>
                  Aprovado <strong class="num">{cents(s.approved)}</strong>
                </span>
              )}
              {s.auth > 0 && rules.site !== 'REC' && (
                <span class="bcard__auth">
                  <Icon i={ShieldAlert} size={14} />
                  {s.auth} para autorizar
                </span>
              )}
              {recOver && (
                <span class="bcard__auth">
                  <Icon i={ShieldAlert} size={14} />
                  passa de {money(rules.recLimit)}: precisa de aprovação
                </span>
              )}
            </div>
          </>
        ) : (
          <p class="bcard__line muted">Ainda sem materiais</p>
        )
      ) : (
        <p class="bcard__line muted">Abra para ver o resumo</p>
      )}
      <div class="bcard__meta">
        {ownerOf(b) && (
          <span class="bcard__owner" title="Responsável">
            <Avatar name={ownerOf(b)} size={20} />
            {ownerOf(b)}
          </span>
        )}
        <span>
          {b.createdBy && b.createdBy.toLowerCase() !== ownerOf(b).toLowerCase() ? `criado por ${b.createdBy}` : 'criado'}
          {b.createdAt ? ` em ${dateStr(b.createdAt)}` : ''}
          {budgetActivity(b) > (b.createdAt || 0) + 60000 ? `; atualizado ${relTime(budgetActivity(b))}` : ''}
        </span>
      </div>
    </a>
  );
}

/* ---------------- tela de um orçamento ---------------- */

export function BudgetScreen({ budgetId, sub }) {
  const { session, boardId } = useBoard();
  const w = useWorkspace();
  const budget = w.budgets[budgetId];
  const state = useStore(session.store, (s) => (s.budgetId === budgetId ? s.budgetState : 'loading'));
  useBudgetSummary(budgetId);
  // soltar um PDF/foto ou colar um print em qualquer lugar do orçamento abre a leitura
  const dropping = useDocDrop(!!budget && state === 'ready');

  if (!w.loaded.budgets) {
    return (
      <div class="center-block" role="status">
        <Icon i={LoaderCircle} size={24} class="spin" />
      </div>
    );
  }
  if (!budget) {
    return (
      <div class="empty">
        <div class="empty__icon">
          <Icon i={FolderOpen} size={28} />
        </div>
        <h2 class="empty__title">Este orçamento não existe mais</h2>
        <p class="empty__text">Ele pode ter sido excluído ou o link está incompleto.</p>
        <div class="empty__actions">
          <a class="btn btn--primary" href={tabHref(boardId, 'orcamentos')}>
            Ver todos os orçamentos
          </a>
        </div>
      </div>
    );
  }
  return (
    <>
      {dropping && <DropHint />}
      <BudgetHeader budget={budget} sub={sub} />
      {state !== 'ready' ? (
        <div class="center-block" role="status">
          <Icon i={LoaderCircle} size={24} class="spin" />
        </div>
      ) : sub === 'where' ? (
        <WhereView />
      ) : (
        <MaterialsView />
      )}
    </>
  );
}

function BudgetHeader({ budget, sub }) {
  const { session, ui, boardId } = useBoard();
  const d = useDerived();
  const a = session.actions;
  const status = budget.status || 'open';
  const exportNow = async () => {
    try {
      await exportExcel(d, `${d.board?.title || 'Orçamentos'} - ${budget.name}`);
    } catch (err) {
      console.error(err);
      toast('Não deu para gerar o Excel. Tente de novo.', { tone: 'bad' });
    }
  };
  // trocar o lugar muda a regra de aprovação: confirma antes
  const changeSite = async (site) => {
    if (site === d.site) return;
    const ok = await confirmAction({
      title: `Este orçamento é do ${site}?`,
      message: siteRule(site, d.rules),
      confirm: `Mudar para ${site}`,
    });
    if (ok) a.updateBudget(budget.id, { site });
  };
  const remove = async () => {
    const ok = await confirmAction({
      title: `Excluir “${budget.name}”?`,
      message: 'Os materiais, as cotações e o plano deste orçamento serão apagados. A lista geral de materiais e os fornecedores continuam.',
      confirm: 'Excluir orçamento',
      danger: true,
    });
    if (!ok) return;
    try {
      const undo = await a.deleteBudget(budget.id);
      location.hash = tabHref(boardId, 'orcamentos');
      toast(`Orçamento excluído (${budget.name})`, { action: { label: 'Desfazer', fn: undo }, duration: 9000 });
    } catch (err) {
      console.error(err);
      toast('Não deu para excluir o orçamento. Tente de novo.', { tone: 'bad' });
    }
  };
  return (
    <div class="bhead">
      <a class="bhead__back" href={tabHref(boardId, 'orcamentos')}>
        <Icon i={ArrowLeft} size={16} />
        Todos os orçamentos
      </a>
      <div class="bhead__row">
        <TitleField value={budget.name} onSave={(v) => a.updateBudget(budget.id, { name: v })} />
        <div class="bhead__tools">
          <button class="btn btn--primary bhead__read" onClick={() => openImport(ui)} title="Ler o PDF, a foto ou o print do orçamento de uma loja">
            <Icon i={FileScan} size={17} />
            <span>
              Ler orçamento<span class="bhead__read-more"> da loja</span>
            </span>
          </button>
          <label class={`site-select site--${d.site.toLowerCase()}`} title={siteRule(d.site, d.rules)}>
            <select
              class="select select--sm"
              value={d.site}
              onChange={(e) => {
                // a lista volta ao valor atual até a confirmação
                const v = e.currentTarget.value;
                e.currentTarget.value = d.site;
                changeSite(v);
              }}
              aria-label="Para onde é o orçamento"
            >
              <option value="SA">SA</option>
              <option value="REC">REC</option>
            </select>
          </label>
          <label class={`status-select bs-${status}`}>
            <span class={`dot bs-${status}`} />
            <select class="select select--sm" value={status} onChange={(e) => a.updateBudget(budget.id, { status: e.currentTarget.value })} aria-label="Situação do orçamento">
              {Object.entries(STATUS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <Menu
            label="Opções do orçamento"
            icon={Ellipsis}
            buttonClass="icon-btn icon-btn--bordered"
            items={[
              { label: 'Ler orçamento da loja (PDF ou foto)', icon: FileScan, onClick: () => openImport(ui) },
              ...(d.docList.length ? [{ label: `Documentos lidos (${d.docList.length})`, icon: Files, onClick: () => ui.set({ docs: true }) }] : []),
              { label: 'Colar lista de materiais', icon: ClipboardPaste, onClick: () => ui.set({ paste: true }) },
              { label: 'Adicionar da lista geral', icon: ListPlus, onClick: () => ui.set({ addToBudget: { mode: 'pick', budgetId: budget.id } }) },
              { label: 'Lista em PDF para as lojas', icon: FileText, onClick: () => ui.set({ rfq: true }) },
              { label: 'Exportar este orçamento (Excel)', icon: FileSpreadsheet, onClick: exportNow },
              { label: 'Duplicar (só os materiais)', icon: Copy, onClick: () => ui.set({ newBudget: { mode: 'duplicate', fromId: budget.id } }) },
              '-',
              { label: 'Excluir orçamento', icon: Trash2, danger: true, onClick: remove },
            ]}
          />
        </div>
      </div>
      <div class="bhead__meta">
        <OwnerField budget={budget} />
        <span>
          Criado por {budget.createdBy || 'alguém'}
          {budget.createdAt ? ` em ${dateStr(budget.createdAt)}` : ''}
        </span>
      </div>
      <nav class="subtabs" aria-label="Partes do orçamento">
        <a class={`subtab ${sub !== 'where' ? 'is-on' : ''}`} href={budgetHref(boardId, budget.id)} aria-current={sub !== 'where' ? 'page' : undefined}>
          Materiais e cotações
          {d.itemList.length > 0 && <span class="tab__n">{d.itemList.length}</span>}
        </a>
        <a class={`subtab ${sub === 'where' ? 'is-on' : ''}`} href={budgetHref(boardId, budget.id, 'where')} aria-current={sub === 'where' ? 'page' : undefined}>
          Onde comprar
          {d.counts.auth > 0 && <span class="tab__n tab__n--bad">{d.counts.auth}</span>}
          {d.purchase?.over && (
            <span class="tab__n tab__n--bad" title={`A compra passa de ${money(d.rules.recLimit)}: precisa de aprovação`}>
              !
            </span>
          )}
        </a>
      </nav>
    </div>
  );
}

/** Responsável pelo orçamento (quem compra): escolhe entre os nomes do quadro ou digita outro. */
function OwnerField({ budget }) {
  const { session, me } = useBoard();
  const w = useWorkspace();
  const value = ownerOf(budget);
  const [draft, setDraft] = useState(value);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setDraft(value);
  }, [value]);
  const save = () => {
    focused.current = false;
    const v = draft.trim();
    if (!v) setDraft(value);
    else if (v !== value) session.actions.updateBudget(budget.id, { owner: v });
  };
  const listId = `owners-${budget.id}`;
  return (
    <label class="owner-field" title="Responsável pelo orçamento (quem compra)">
      <span class="owner-field__label">Responsável</span>
      {value && <Avatar name={draft || value} size={20} />}
      <input
        class="owner-field__input"
        value={draft}
        list={listId}
        maxLength={60}
        placeholder="quem compra"
        aria-label="Responsável pelo orçamento"
        onFocus={() => {
          focused.current = true;
        }}
        onInput={(e) => setDraft(e.currentTarget.value)}
        onChange={(e) => {
          // escolher na lista já salva
          setDraft(e.currentTarget.value);
        }}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            e.stopPropagation();
            setDraft(value);
            focused.current = false;
            setTimeout(() => e.target.blur());
          }
        }}
        size={Math.max(8, (draft || '').length + 1)}
      />
      <datalist id={listId}>
        {knownPeople(w, me).map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
    </label>
  );
}

/** Nome do orçamento: quebra linha quando é comprido e salva ao sair (Enter confirma, Esc desfaz). */
function TitleField({ value, onSave }) {
  const [draft, setDraft] = useState(value);
  const focused = useRef(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!focused.current) setDraft(value);
  }, [value]);
  useEffect(() => {
    if (ref.current) autoGrow(ref.current);
  }, [draft]);
  useEffect(() => {
    const on = () => ref.current && autoGrow(ref.current);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return (
    <textarea
      ref={ref}
      rows={1}
      class="input input--budget"
      value={draft}
      maxLength={160}
      aria-label="Nome do orçamento"
      title="Clique para renomear"
      onFocus={() => {
        focused.current = true;
      }}
      onInput={(e) => setDraft(e.currentTarget.value.replace(/\n/g, ' '))}
      onBlur={() => {
        focused.current = false;
        const v = draft.trim();
        if (!v) setDraft(value);
        else if (v !== value) onSave(v);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
        }
        if (e.key === 'Escape') {
          e.stopPropagation();
          setDraft(value);
          focused.current = false;
          setTimeout(() => ref.current?.blur());
        }
      }}
    />
  );
}

/** Mantém o resumo do orçamento (para a lista) atualizado enquanto alguém o vê. */
function useBudgetSummary(budgetId) {
  const { session } = useBoard();
  const d = useDerived();
  const state = useStore(session.store, (s) => (s.budgetId === budgetId ? s.budgetState : 'idle'));
  const pending = useRef(null);
  const flush = () => {
    const p = pending.current;
    pending.current = null;
    if (p) session.actions.writeSummary(p.budgetId, p.summary);
  };
  useEffect(() => {
    if (state !== 'ready' || !d.budget || d.budget.id !== budgetId) return undefined;
    const summary = budgetSummary({ items: d.itemList, quotes: d.quoteList, suppliers: d.costSuppliers, tolerancePct: d.apTol, target: d.target, index: d.index });
    if (!summary.activityAt) summary.activityAt = d.budget.createdAt || 0;
    const prev = d.budget.summary || {};
    if (Object.keys(summary).every((k) => prev[k] === summary[k])) {
      pending.current = null;
      return undefined;
    }
    pending.current = { budgetId, summary };
    const t = setTimeout(flush, 1500);
    return () => clearTimeout(t);
  }, [state, d]);
  // ao sair do orçamento, grava o que ficou pendente
  useEffect(() => flush, [budgetId]);
}

/* ---------------- novo orçamento / duplicar / a partir da lista geral ---------------- */

/** Dá uma chave nova a cada pedido de abertura (o estado do formulário começa limpo, sem esperar efeito). */
export function useRequestKey(req) {
  const last = useRef(null);
  const n = useRef(0);
  if (req !== last.current) {
    last.current = req;
    n.current++;
  }
  return n.current;
}

export function NewBudgetDialog() {
  const { ui } = useBoard();
  const req = useStore(ui, (s) => s.newBudget);
  const key = useRequestKey(req);
  return req ? <NewBudgetForm key={key} req={req} /> : null;
}

function NewBudgetForm({ req }) {
  const { session, ui, boardId, me } = useBoard();
  const w = useWorkspace();
  const from = req.fromId ? w.budgets[req.fromId] : null;
  const [name, setName] = useState(() => (req.mode === 'duplicate' && from ? `Cópia de ${from.name}` : ''));
  const [owner, setOwner] = useState(() => req.owner || (req.mode === 'duplicate' && from ? ownerOf(from) : '') || me?.name || '');
  // SA ou REC: pergunta sempre (a cópia já vem com o lugar do original)
  const [site, setSite] = useState(() => (req.mode === 'duplicate' && from ? siteOf(from) : ''));
  const [thenPaste, setThenPaste] = useState(true);
  const [busy, setBusy] = useState(false);
  const [showErr, setShowErr] = useState(false);
  const rules = rulesOf({ site: site || 'SA' }, w.board);
  const close = () => ui.set({ newBudget: null });
  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    if (!site) {
      setShowErr(true);
      return;
    }
    setBusy(true);
    let id;
    try {
      if (req.mode === 'duplicate') id = await session.actions.duplicateBudget(req.fromId, name.trim(), owner.trim(), site);
      else if (req.mode === 'materials') {
        const mats = req.materialIds.map((mid) => w.materials[mid]).filter(Boolean);
        id = session.actions.createBudget({
          name: name.trim(),
          owner: owner.trim(),
          site,
          items: mats.map((m) => ({ name: m.name, unit: m.unit || 'un', category: m.category || '', qty: m.lastQty || 1 })),
        });
      } else id = session.actions.createBudget({ name: name.trim(), owner: owner.trim(), site });
    } catch (err) {
      console.error(err);
      toast('Não deu para criar o orçamento. Tente de novo.', { tone: 'bad' });
      setBusy(false);
      return;
    }
    close();
    location.hash = budgetHref(boardId, id);
    if (req.mode === 'new' && thenPaste) setTimeout(() => ui.set({ paste: true }), 250);
    toast(req.mode === 'duplicate' ? 'Orçamento duplicado' : 'Orçamento criado');
  };
  const title = req?.mode === 'duplicate' ? 'Duplicar orçamento' : req?.mode === 'materials' ? 'Novo orçamento com materiais da lista geral' : 'Novo orçamento';
  return (
    <Dialog
      open
      onClose={close}
      title={title}
      size="sm"
      actions={
        <>
          <button class="btn" onClick={close}>
            Cancelar
          </button>
          <button class="btn btn--primary" disabled={!name.trim() || busy} onClick={submit}>
            {busy ? 'Criando…' : req?.mode === 'duplicate' ? 'Duplicar' : 'Criar orçamento'}
          </button>
        </>
      }
    >
      <form onSubmit={submit}>
        {req?.mode === 'duplicate' && from && <p class="dialog__text">A cópia leva os materiais de “{from.name}”, com quantidades e valores aprovados. Cotações e escolhas de loja ficam de fora.</p>}
        {req?.mode === 'materials' && <p class="dialog__text">Vai entrar com {plural(req.materialIds.length, 'material', 'materiais')} da lista geral. Depois é só ajustar as quantidades.</p>}
        <label class="field">
          <span class="field__label">Nome do orçamento</span>
          <input class="input" data-autofocus value={name} maxLength={160} placeholder="Ex.: Orçamento Priscila, reforma da cozinha" onInput={(e) => setName(e.currentTarget.value)} />
        </label>
        <div class={`field site-field ${showErr && !site ? 'has-error' : ''}`}>
          <span class="field__label" id="nb-site">
            É para o SA ou para o REC?
          </span>
          <Segmented
            label="Para onde é o orçamento"
            value={site}
            onChange={(v) => {
              setSite(v);
              setShowErr(false);
            }}
            options={[
              { value: 'SA', label: 'SA' },
              { value: 'REC', label: 'REC' },
            ]}
          />
          <span class="field__hint" role={showErr && !site ? 'alert' : undefined}>
            {site ? siteRule(site, rules) : showErr ? 'Escolha SA ou REC: muda a regra de aprovação.' : 'SA: valor aprovado por material. REC: aprovação quando a compra toda passa do limite.'}
          </span>
        </div>
        <label class="field">
          <span class="field__label">Responsável (quem compra)</span>
          <input class="input" value={owner} list="owners-new" maxLength={60} placeholder="Ex.: Priscila" onInput={(e) => setOwner(e.currentTarget.value)} />
          <datalist id="owners-new">
            {knownPeople(w, me).map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
          <span class="field__hint">Cada compradora pode ver só os orçamentos dela, escolhendo o nome no topo da lista.</span>
        </label>
        {req?.mode === 'new' && (
          <label class="check-line">
            <input type="checkbox" checked={thenPaste} onChange={(e) => setThenPaste(e.currentTarget.checked)} />
            Colar a lista de materiais em seguida
          </label>
        )}
      </form>
    </Dialog>
  );
}
