// Aba "Materiais": a lista com as cotações de cada item, em lista ou em mapa (planilha).
import { useMemo, useRef, useState, useEffect, useLayoutEffect } from 'preact/hooks';
import { useBoard, useDerived, useWorkspace, matchesSearch } from '../ctx.js';
import { useStore } from '../data/store.js';
import { Icon, toast, useMedia, Segmented, Dialog } from '../ui/kit.jsx';
import { money, cents, normalize, parseNumber, num, plural, pct, moneyInput } from '../lib/format.js';
import { qtyLabel, unitShort, cleanUnit, UNIT_SUGGESTIONS } from '../lib/units.js';
import { bestOption, qtyOf, toCents, STATUS_LABEL, overApproved, storeCost } from '../lib/analysis.js';
import { parseList, fromFree } from '../lib/paste.js';
import { Search, Plus, ClipboardPaste, List, Grid3x3, Check, PackageCheck, StickyNote, X, Store, ArrowUpDown, FileUp, ListPlus, Lightbulb, FileScan } from 'lucide';
import { openImport } from './import-doc.jsx';
import { nameWithCity, cityTag } from '../lib/places.js';
import { SupName } from '../ui/supname.jsx';
import { fileToText } from '../lib/import.js';
import { LumpStrip } from './lumps.jsx';

const FILTERS = [
  ['all', 'Todos'],
  ['none', 'Sem cotação'],
  ['one', 'Só 1 cotação'],
  ['ok', 'Cotados'],
  ['decided', 'Loja escolhida'],
  ['bought', 'Comprados'],
  ['auth', 'Precisa autorizar'],
];

const STATUS_ORDER = { none: 0, one: 1, ok: 2, decided: 3, bought: 4 };

export function MaterialsView() {
  const { session, ui } = useBoard();
  const d = useDerived();
  const flash = useStore(session.store, (s) => s.flash);
  const view = useStore(ui, (s) => s.matView);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [category, setCategory] = useState('');
  const [sort, setSort] = useState('order');
  const q = normalize(query);

  const rows = useMemo(() => {
    let list = d.itemList.filter(
      (it) =>
        (filter === 'all' || (filter === 'auth' ? d.authItems.has(it.id) : d.status.get(it.id) === filter)) &&
        (!category || it.category === category) &&
        matchesSearch(it, q, d.suppliers, d.index),
    );
    if (sort === 'name') list = [...list].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    else if (sort === 'status') list = [...list].sort((a, b) => STATUS_ORDER[d.status.get(a.id)] - STATUS_ORDER[d.status.get(b.id)]);
    else if (sort === 'category') list = [...list].sort((a, b) => (a.category || '~').localeCompare(b.category || '~', 'pt-BR'));
    return list;
  }, [d, filter, category, q, sort]);

  const openItem = (id, focus = null) => ui.set({ itemId: id, itemFocus: focus });

  // Loja em foco: clicar numa cotação soma o orçamento inteiro só naquela loja.
  const [focusId, setFocusId] = useState(null);
  const focusSup = focusId ? d.suppliers[focusId] : null;
  const toggleFocus = (id) => setFocusId((cur) => (cur === id ? null : id));
  useEffect(() => {
    if (focusId && !focusSup) setFocusId(null);
  }, [focusId, focusSup]);
  useEffect(() => {
    // sempre escutando (sem esperar o foco mudar), para o Esc logo depois do clique valer
    const onKey = (e) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('[aria-modal="true"]')) setFocusId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const storeSum = useMemo(() => {
    if (!focusSup) return null;
    let sub = 0;
    let covered = 0;
    for (const it of d.itemList) {
      const o = (d.index.get(it.id) || []).find((x) => x.supplierId === focusSup.id);
      if (!o || !o.valid) continue;
      sub += Math.round(qtyOf(it) * toCents(o.price));
      covered++;
    }
    return { s: focusSup, sub, covered, all: d.counts.all, cost: storeCost(sub, focusSup) };
  }, [d, focusSup]);
  const summaryRef = useRef(null);
  const [summaryOut, setSummaryOut] = useState(false);
  useEffect(() => {
    const el = summaryRef.current;
    if (!el || !focusId || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setSummaryOut(!e.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, [focusId, d.itemList.length]);

  if (!d.itemList.length) return <EmptyMaterials />;

  const progress = d.counts.all ? d.readyCount / d.counts.all : 0;

  return (
    <section class="view" aria-label="Materiais">
      <HowItWorks />
      <div class="summary" ref={summaryRef}>
        <div class="summary__progress">
          <div class="meter" role="img" aria-label={`${d.readyCount} de ${d.counts.all} materiais com ${d.target} cotações ou mais`}>
            <span class="meter__fill" style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
          <p>
            <strong>{d.readyCount}</strong> de {plural(d.counts.all, 'material', 'materiais')} {d.readyCount === 1 ? 'já tem' : 'já têm'} {d.target} cotações ou mais
          </p>
        </div>
        {storeSum ? (
          <StoreSum sum={storeSum} bestSum={d.bestSum} close={() => setFocusId(null)} />
        ) : (
        <div class="summary__total">
          <span class="summary__label">Somando o menor preço de cada um</span>
          <strong class="num">{cents(d.bestSum)}</strong>
          {d.approvedCount > 0 && (
            <span class="summary__appr">
              Aprovado: <span class="num">{cents(d.approvedSum)}</span>
              {d.approvedCount < d.counts.all ? ` (${d.approvedCount} de ${d.counts.all} itens)` : ''}
            </span>
          )}
          {d.purchase && (
            <span class={`summary__appr ${d.purchase.over ? 'is-over' : ''}`}>
              {d.purchase.over ? `REC: a compra passa de ${money(d.rules.recLimit)} e precisa de aprovação` : `REC: aprovação só se a compra passar de ${money(d.rules.recLimit)}`}
            </span>
          )}
          {d.withQuote < d.counts.all && <span class="summary__note">{plural(d.counts.all - d.withQuote, 'material', 'materiais')} ainda sem preço</span>}
        </div>
        )}
      </div>
      <LumpStrip d={d} />

      <div class="toolbar">
        <label class="search">
          <Icon i={Search} size={17} />
          <input type="search" placeholder="Buscar material ou loja" value={query} onInput={(e) => setQuery(e.currentTarget.value)} aria-label="Buscar" />
          {query && (
            <button class="icon-btn icon-btn--sm" aria-label="Limpar busca" onClick={() => setQuery('')}>
              <Icon i={X} size={15} />
            </button>
          )}
        </label>
        <div class="filters" role="group" aria-label="Filtrar por situação">
          {FILTERS.map(([k, label]) =>
            k !== 'all' && !d.counts[k] ? null : (
              <button key={k} class={`fchip ${filter === k ? 'is-on' : ''}`} aria-pressed={filter === k} onClick={() => setFilter(filter === k && k !== 'all' ? 'all' : k)}>
                {k !== 'all' && <span class={`dot st-${k}`} />}
                {label}
                <span class="fchip__n">{d.counts[k]}</span>
              </button>
            ),
          )}
        </div>
        <div class="toolbar__end">
          {d.categories.length > 0 && (
            <select class="select" value={category} onChange={(e) => setCategory(e.currentTarget.value)} aria-label="Categoria">
              <option value="">Todas as categorias</option>
              {d.categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          )}
          <label class="sort" title="Ordenar">
            <Icon i={ArrowUpDown} size={16} />
            <select class="select select--bare" value={sort} onChange={(e) => setSort(e.currentTarget.value)} aria-label="Ordenar">
              <option value="order">Ordem da lista</option>
              <option value="name">Nome</option>
              <option value="status">Situação</option>
              <option value="category">Categoria</option>
            </select>
          </label>
          <Segmented
            size="sm"
            label="Modo de exibição"
            value={view}
            onChange={(v) => ui.set({ matView: v })}
            options={[
              { value: 'list', label: 'Lista', icon: List },
              { value: 'map', label: 'Mapa', icon: Grid3x3 },
            ]}
          />
        </div>
      </div>

      {view === 'map' ? (
        <MapView rows={rows} d={d} flash={flash} openItem={openItem} />
      ) : (
        <div class="sheet">
          <div class={`tbl ${d.approvedCount ? 'tbl--appr' : ''} ${focusId ? 'has-focus' : ''}`} role="table" aria-label="Materiais e cotações">
            <div class="tbl__head" role="row">
              <span role="columnheader">Material</span>
              <span role="columnheader" class="r">Qtd</span>
              {d.approvedCount > 0 && (
                <span role="columnheader" class="r">
                  Aprovado
                </span>
              )}
              <span role="columnheader">Cotações</span>
              <span role="columnheader" class="r">Menor preço</span>
              <span role="columnheader" title="Loja onde o material vai ser comprado. Quem decide a compra escolhe no material ou na aba Onde comprar.">
                Loja escolhida
              </span>
            </div>
            {rows.map((it) => (
              <ItemRow key={it.id} it={it} d={d} flash={!!flash[it.id]} openItem={openItem} focusId={focusId} onFocusStore={toggleFocus} />
            ))}
            {!rows.length && <p class="tbl__empty">Nenhum material com esse filtro.</p>}
          </div>
          <QuickAdd />
        </div>
      )}
      {storeSum && summaryOut && view !== 'map' && <StoreSum sum={storeSum} bestSum={d.bestSum} close={() => setFocusId(null)} floating />}
    </section>
  );
}

/** Total do orçamento comprando tudo numa loja só (a que foi clicada). */
function StoreSum({ sum, bestSum, close, floating = false }) {
  const { s, sub, covered, all, cost } = sum;
  const missing = all - covered;
  const freight = cost.freeShipping
    ? 'frete grátis'
    : cost.freightTBD
      ? 'frete a negociar'
      : !cost.freightKnown
        ? 'frete não informado'
        : cost.freight
          ? `+ frete ${cents(cost.freight)}`
          : 'frete grátis';
  const withExtras = cost.discount || cost.freight ? cost.total : null;
  const diff = !missing && bestSum ? sub - bestSum : null;
  return (
    <div class={`storesum ${floating ? 'storesum--float' : 'summary__total'}`} role="status" aria-live="polite">
      <span class="summary__label storesum__label">
        Somando só {s.name}
        {cityTag(s) && <span class="storesum__city"> ({cityTag(s)})</span>}
        <button class="icon-btn icon-btn--sm storesum__close" onClick={close} aria-label="Voltar para o menor preço de cada um" title="Voltar para o menor preço de cada um">
          <Icon i={X} size={15} />
        </button>
      </span>
      <strong class="num">{cents(sub)}</strong>
      <span class="storesum__meta">
        {covered} de {plural(all, 'material', 'materiais')}
        {missing > 0 && <span class="storesum__miss"> | {missing === 1 ? 'falta 1' : `faltam ${missing}`} nesta loja</span>}
        {covered > 0 && <> | {freight}</>}
        {cost.discount > 0 && <> | desconto de {cost.discountPct}%</>}
      </span>
      {covered > 0 && withExtras != null && <span class="storesum__meta">{cost.discount && cost.freight ? 'Com frete e desconto' : cost.freight ? 'Com frete' : 'Com desconto'}: <span class="num">{cents(withExtras)}</span></span>}
      {diff != null && diff > 0 && <span class="storesum__meta">{cents(diff)} a mais que o menor preço de cada um</span>}
    </div>
  );
}

function HowItWorks() {
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem('orc:howto') === '1';
    } catch {
      return false;
    }
  });
  if (hidden) return null;
  const hide = () => {
    setHidden(true);
    try {
      localStorage.setItem('orc:howto', '1');
    } catch {
      /* ignore */
    }
  };
  return (
    <aside class="howto" aria-label="Como funciona">
      <Icon i={Lightbulb} size={18} />
      <ol class="howto__steps">
        <li>
          <strong>Lista:</strong> quem pede cola os materiais com quantidade e valor aprovado.
        </li>
        <li>
          <strong>Cotações:</strong> quem cota registra o preço de cada loja (2 por material).
        </li>
        <li>
          <strong>Loja escolhida:</strong> quem decide marca onde comprar cada material, ou usa a sugestão da aba Onde comprar.
        </li>
      </ol>
      <button class="icon-btn icon-btn--sm" aria-label="Esconder dica" title="Esconder" onClick={hide}>
        <Icon i={X} size={15} />
      </button>
    </aside>
  );
}

function ItemRow({ it, d, flash, openItem, focusId = null, onFocusStore }) {
  const opts = d.index.get(it.id) || [];
  const status = d.status.get(it.id);
  const best = bestOption(opts);
  const validCount = opts.filter((o) => o.valid).length;
  const chosen = it.decision ? opts.find((o) => o.supplierId === it.decision) : null;
  const qty = qtyOf(it);
  const ap = d.approvals.get(it.id);
  return (
    <div
      class={`row st-${status} ${flash ? 'is-flash' : ''} ${ap ? '' : 'no-appr'}`}
      role="row"
      onClick={(e) => {
        if (!e.target.closest('button, a, input')) openItem(it.id);
      }}
    >
      <div class="cell cell--name" role="cell">
        <button class="row__title" onClick={() => openItem(it.id)}>
          {it.name}
        </button>
        {(it.spec || it.category || it.notes) && (
          <div class="row__sub">
            {it.category && <span class="tag">{it.category}</span>}
            {it.spec && <span class="row__spec">{it.spec}</span>}
            {it.notes && (
              <span class="row__note" title={it.notes}>
                <Icon i={StickyNote} size={14} title="Tem observação" />
              </span>
            )}
          </div>
        )}
        <span class="sr-only">{STATUS_LABEL[status]}</span>
      </div>
      <div class="cell cell--qty num" role="cell">
        {qtyLabel(qty, it.unit)}
      </div>
      {d.approvedCount > 0 && (
        <div class="cell cell--appr num" role="cell">
          {ap ? (
            <>
              <span class="appr__total" title={`Limite com ${d.tolerance}%: ${cents(ap.limit)}`}>
                {cents(ap.total)}
              </span>
              <span class="appr__unit">
                {money(ap.unit)}/{unitShort(it.unit)}
              </span>
            </>
          ) : (
            <span class="muted">—</span>
          )}
        </div>
      )}
      <div class="cell cell--quotes" role="cell">
        {opts.map((o) => {
          const s = d.suppliers[o.supplierId];
          const isBest = o.valid && validCount > 1 && best && o.price === best.price;
          const isChosen = o.supplierId === it.decision;
          const comp = o.compliance;
          return (
            <button
              key={o.supplierId}
              class={`qchip ${isBest ? 'is-best' : ''} ${isChosen ? 'is-chosen' : ''} ${o.valid ? '' : 'is-off'} ${comp === 'auth' ? 'is-auth' : comp === 'tol' ? 'is-tol' : ''} ${focusId === o.supplierId ? 'is-focus' : ''}`}
              aria-pressed={focusId === o.supplierId}
              onClick={() => onFocusStore?.(o.supplierId)}
              title={`${nameWithCity(s)}: ${money(o.price)} por ${unitShort(it.unit)}${o.quote.availability === 'out' ? ' (em falta)' : o.quote.availability === 'order' ? ' (sob encomenda)' : ''}${
                comp === 'auth' ? `. Passa do aprovado + ${d.tolerance}%: precisa de autorização` : comp === 'tol' ? `. Acima do aprovado, dentro dos ${d.tolerance}%` : ''
              }. ${focusId === o.supplierId ? 'Clique de novo para voltar ao menor preço de cada um' : 'Clique para somar o orçamento todo nesta loja'}`}
            >
              {isChosen && <Icon i={Check} size={14} stroke={2.4} />}
              <span class="qchip__name">{s?.name}</span>
              {cityTag(s) && <span class="qchip__city">{cityTag(s)}</span>}
              <span class="qchip__price num">
                <span class={isBest ? 'marker' : ''}>{Number.isFinite(o.price) ? money(o.price) : 'sem preço'}</span>
              </span>
            </button>
          );
        })}
        <button class={`qchip qchip--add ${opts.length ? '' : 'is-wide'}`} onClick={() => openItem(it.id, 'quote')} aria-label={`Adicionar cotação para ${it.name}`}>
          <Icon i={Plus} size={15} />
          {!opts.length && <span>Adicionar cotação</span>}
        </button>
      </div>
      <div class="cell cell--best num" role="cell">
        {best ? (
          <>
            <span class="best__total">{cents(Math.round(qty * toCents(best.price)))}</span>
            <span class="best__unit">
              {money(best.price)}/{unitShort(it.unit)}
            </span>
            {ap && <ApprovalNote ap={ap} item={it} price={best.price} compliance={best.compliance} />}
          </>
        ) : (
          <span class="muted">—</span>
        )}
      </div>
      <div class="cell cell--decision" role="cell">
        {it.bought ? (
          <span class="decision decision--bought">
            <Icon i={PackageCheck} size={16} />
            <span>
              Comprado
              {chosen && <span class="decision__price">{nameWithCity(d.suppliers[chosen.supplierId])}</span>}
            </span>
          </span>
        ) : chosen ? (
          <span class="decision">
            <Icon i={Check} size={16} stroke={2.4} />
            <span>
              <SupName s={d.suppliers[chosen.supplierId]} sa={d.site === 'SA'} />
              <span class="decision__price num">{cents(Math.round(qty * toCents(chosen.price || 0)))}</span>
              {chosen.compliance === 'auth' && <span class="tag tag--bad decision__auth">Pedir autorização</span>}
            </span>
          </span>
        ) : (
          status === 'none' ? (
            <span class="muted">—</span>
          ) : (
            <span class="decision--none">
              <span class="sm-only">Loja </span>a definir
            </span>
          )
        )}
      </div>
    </div>
  );
}

/** "+6% do aprovado" / "dentro do aprovado" / "+18%: autorizar", com a cor da situação. */
export function ApprovalNote({ ap, item, price, compliance, long = false }) {
  if (!ap || !Number.isFinite(price)) return null;
  const over = overApproved(ap, item, price);
  if (compliance === 'ok') return <span class="appr-note appr-note--ok">{long ? 'Dentro do valor aprovado' : 'dentro do aprovado'}</span>;
  if (compliance === 'tol')
    return (
      <span class="appr-note appr-note--tol">
        {pct(over)} acima{long ? `, dentro da tolerância de ${ap.tol}%` : ' do aprovado'}
      </span>
    );
  return (
    <span class="appr-note appr-note--auth">
      {pct(over)} acima{long ? `: passa do limite de ${ap.tol}% e precisa de autorização` : ': autorizar'}
    </span>
  );
}

/** Linha para adicionar material rapidamente ao fim da lista. */
export function QuickAdd({ autoFocus = false }) {
  const { session } = useBoard();
  const [name, setName] = useState('');
  const [qty, setQty] = useState('');
  const [unit, setUnit] = useState('');
  const nameRef = useRef(null);
  const submit = (e) => {
    e.preventDefault();
    const raw = name.trim();
    if (!raw) return;
    let data = { name: raw, qty: parseNumber(qty) ?? 1, unit: cleanUnit(unit || 'un') };
    if (!qty.trim() && !unit.trim()) {
      const parsed = fromFree(raw);
      if (parsed.qty != null && parsed.name) data = { name: parsed.name, qty: parsed.qty, unit: parsed.unit };
    }
    session.actions.addItem(data);
    setName('');
    setQty('');
    setUnit('');
    nameRef.current?.focus();
  };
  return (
    <form class="quickadd" onSubmit={submit}>
      <Icon i={Plus} size={18} class="quickadd__icon" />
      <input
        ref={nameRef}
        class="input quickadd__name"
        placeholder="Novo material (ex.: 10 sacos de cimento)"
        value={name}
        autoFocus={autoFocus}
        maxLength={300}
        onInput={(e) => setName(e.currentTarget.value)}
        aria-label="Nome do material"
      />
      <input class="input quickadd__qty" inputMode="decimal" placeholder="Qtd" value={qty} onInput={(e) => setQty(e.currentTarget.value)} aria-label="Quantidade" />
      <input class="input quickadd__unit" list="unit-list" placeholder="un" value={unit} onInput={(e) => setUnit(e.currentTarget.value)} aria-label="Unidade" />
      <button class="btn btn--primary" disabled={!name.trim()}>
        Adicionar
      </button>
      <datalist id="unit-list">
        {UNIT_SUGGESTIONS.map((u) => (
          <option key={u} value={u} />
        ))}
      </datalist>
    </form>
  );
}

function EmptyMaterials() {
  const { ui } = useBoard();
  const d = useDerived();
  const w = useWorkspace();
  return (
    <section class="view">
      <div class="empty">
        <div class="empty__art" aria-hidden="true">
          <span class="empty__line" />
          <span class="empty__line empty__line--short" />
          <span class="empty__line" />
          <span class="marker empty__mark">R$ 32,90</span>
        </div>
        <h2 class="empty__title">Comece pela lista de materiais</h2>
        <p class="empty__text">Cole a lista inteira de uma vez, direto do Excel, do Word ou do WhatsApp, ou importe o arquivo da planilha. O app separa quantidade, unidade e valor aprovado.</p>
        <div class="empty__actions">
          <button class="btn btn--primary btn--lg" onClick={() => ui.set({ paste: true })}>
            <Icon i={ClipboardPaste} />
            Colar ou importar lista
          </button>
          <button class="btn btn--lg" onClick={() => openImport(ui)}>
            <Icon i={FileScan} />
            Ler orçamento de uma loja
          </button>
          {w.materialList.length > 0 && d.budget && (
            <button class="btn btn--lg" onClick={() => ui.set({ addToBudget: { mode: 'pick', budgetId: d.budget.id } })}>
              <Icon i={ListPlus} />
              Da lista geral
            </button>
          )}
        </div>
        <div class="empty__or">ou adicione um por um</div>
        <div class="sheet empty__quick">
          <QuickAdd />
        </div>
      </div>
    </section>
  );
}

/* ---------------- Mapa de cotação (planilha) ---------------- */

function MapView({ rows, d, flash, openItem }) {
  const { session, ui } = useBoard();
  const isPhone = useMedia('(max-width: 640px)');
  const sups = useMemo(() => {
    const count = new Map();
    for (const q of d.quoteList) if (d.items[q.itemId]) count.set(q.supplierId, (count.get(q.supplierId) || 0) + 1);
    return [...d.supplierList].sort((a, b) => (count.get(b.id) || 0) - (count.get(a.id) || 0) || a.name.localeCompare(b.name, 'pt-BR')).map((s) => ({ ...s, n: count.get(s.id) || 0 }));
  }, [d]);

  const totals = useMemo(() => {
    const t = new Map(sups.map((s) => [s.id, { sub: 0, covered: 0 }]));
    for (const it of d.itemList) {
      for (const o of d.index.get(it.id) || []) {
        if (!o.valid) continue;
        const x = t.get(o.supplierId);
        if (!x) continue;
        x.sub += Math.round(qtyOf(it) * toCents(o.price));
        x.covered++;
      }
    }
    return t;
  }, [d, sups]);

  const focusCell = (r, c) => document.querySelector(`[data-cell="${r}:${c}"]`)?.focus();

  return (
    <div class="sheet">
      <div class="map-scroll">
        <table class="map">
          <thead>
            <tr>
              <th class="map__corner" scope="col">
                Material
              </th>
              {sups.map((s) => (
                <th key={s.id} scope="col" class="map__sup">
                  <button class="map__supbtn" onClick={() => ui.set({ supplierId: s.id })} title="Ver condições da loja">
                    <span class="map__supname">{s.name}</span>
                    {cityTag(s) && <span class="map__supcity">{cityTag(s)}</span>}
                    <span class="map__supn">{plural(s.n, 'cotação', 'cotações')}</span>
                  </button>
                </th>
              ))}
              <th class="map__addcol" scope="col">
                <button class="btn btn--ghost btn--sm" onClick={() => ui.set({ supplierId: 'new' })}>
                  <Icon i={Plus} size={16} />
                  Loja
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((it, r) => {
              const opts = d.index.get(it.id) || [];
              const best = bestOption(opts);
              const validCount = opts.filter((o) => o.valid).length;
              return (
                <tr key={it.id} class={`st-${d.status.get(it.id)} ${flash[it.id] ? 'is-flash' : ''}`}>
                  <th scope="row" class="map__item">
                    <button class="map__itembtn" onClick={() => openItem(it.id)}>
                      <span class="map__itemname">{it.name}</span>
                      <span class="map__itemqty">
                        {qtyLabel(qtyOf(it), it.unit)}
                        {d.approvals.get(it.id) && <> | aprovado {money(d.approvals.get(it.id).unit)}/{unitShort(it.unit)}</>}
                      </span>
                    </button>
                  </th>
                  {sups.map((s, c) => {
                    const o = opts.find((x) => x.supplierId === s.id);
                    return (
                      <MapCell
                        key={s.id}
                        r={r}
                        c={c}
                        option={o}
                        isBest={!!(o && o.valid && validCount > 1 && best && o.price === best.price)}
                        isChosen={it.decision === s.id}
                        compliance={o?.compliance}
                        onSave={(price) => {
                          if (price == null) {
                            if (o) {
                              const undo = session.actions.deleteQuote(o.quote.id);
                              toast(`Cotação apagada (${s.name})`, { action: { label: 'Desfazer', fn: undo } });
                            }
                          } else session.actions.saveQuote(it.id, s.id, { price });
                        }}
                        onMove={(dr, dc) => {
                          const nr = r + dr;
                          const nc = c + dc;
                          if (nr >= 0 && nr < rows.length && nc >= 0 && nc < sups.length) focusCell(nr, nc);
                        }}
                      />
                    );
                  })}
                  <td class="map__addcol" />
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" class="map__item map__foot">
                {isPhone ? 'Tudo nesta loja' : 'Se comprar tudo nesta loja'}
              </th>
              {sups.map((s) => {
                const t = totals.get(s.id);
                return (
                  <td key={s.id} class="map__foot num">
                    <strong>{t.covered ? cents(t.sub) : '—'}</strong>
                    <span>
                      {t.covered} de {d.itemList.length} itens
                    </span>
                  </td>
                );
              })}
              <td class="map__addcol" />
            </tr>
          </tfoot>
        </table>
      </div>
      {!sups.length && (
        <p class="map__hint">
          <Icon i={Store} size={18} />
          Cadastre as lojas para preencher os preços como numa planilha.
        </p>
      )}
      {sups.length > 0 && <p class="map__tip">Funciona como planilha: clique numa célula e digite o preço por unidade. Enter desce, Tab vai para a próxima loja, e apagar o valor remove a cotação.</p>}
    </div>
  );
}

function MapCell({ r, c, option, isBest, isChosen, compliance, onSave, onMove }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const editingRef = useRef(false);
  const draftRef = useRef('');
  const selectAll = useRef(true);
  const done = useRef(false);
  const inputRef = useRef(null);
  const price = option?.price;

  const begin = (initial, select) => {
    done.current = false;
    editingRef.current = true;
    draftRef.current = initial;
    selectAll.current = select;
    setDraft(initial);
    setEditing(true);
  };
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!editing || !el) return;
    el.focus();
    if (selectAll.current) el.select();
    else el.setSelectionRange(el.value.length, el.value.length);
  }, [editing]);

  const commit = (move) => {
    if (done.current) return;
    done.current = true;
    editingRef.current = false;
    const v = parseNumber(draftRef.current);
    const next = v == null || v <= 0 ? null : v;
    if (next !== (Number.isFinite(price) ? price : null)) onSave(next);
    setEditing(false);
    if (move) onMove(...move);
  };
  const cancel = () => {
    done.current = true;
    editingRef.current = false;
    setEditing(false);
    requestAnimationFrame(() => document.querySelector(`[data-cell="${r}:${c}"]`)?.focus());
  };

  if (editing) {
    return (
      <td class="map__cell is-editing">
        <input
          ref={inputRef}
          class="map__input num"
          inputMode="decimal"
          value={draft}
          onInput={(e) => {
            draftRef.current = e.currentTarget.value;
            setDraft(e.currentTarget.value);
          }}
          onBlur={() => commit()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === 'ArrowDown') {
              e.preventDefault();
              commit([e.shiftKey ? -1 : 1, 0]);
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              commit([-1, 0]);
            } else if (e.key === 'Tab') {
              e.preventDefault();
              commit([0, e.shiftKey ? -1 : 1]);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              cancel();
            }
          }}
          aria-label="Preço unitário"
        />
      </td>
    );
  }
  const off = option && !option.valid;
  return (
    <td class={`map__cell ${isChosen ? 'is-chosen' : ''} ${off ? 'is-off' : ''} ${compliance === 'auth' ? 'is-auth' : compliance === 'tol' ? 'is-tol' : ''}`}>
      <button
        class="map__btn num"
        data-cell={`${r}:${c}`}
        onClick={() => begin(Number.isFinite(price) ? num(price) : '', true)}
        onKeyDown={(e) => {
          if (e.ctrlKey || e.metaKey || e.altKey) return;
          if (/^[0-9.,]$/.test(e.key)) {
            // começa a digitar direto na célula, como numa planilha
            e.preventDefault();
            if (!editingRef.current) begin(e.key, false);
            else {
              draftRef.current += e.key;
              setDraft(draftRef.current);
            }
          } else if ((e.key === 'Backspace' || e.key === 'Delete') && !editingRef.current) {
            e.preventDefault();
            begin('', false);
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
            onMove(e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0, e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0);
          }
        }}
        aria-label={option ? `Preço ${money(price)}, editar` : 'Adicionar preço'}
        title={compliance === 'auth' ? 'Passa do aprovado + tolerância: precisa de autorização' : compliance === 'tol' ? 'Acima do aprovado, dentro da tolerância' : undefined}
      >
        {option && Number.isFinite(price) ? <span class={isBest ? 'marker' : ''}>{money(price)}</span> : <span class="map__empty">+</span>}
        {isChosen && <Icon i={Check} size={13} stroke={2.6} class="map__check" />}
      </button>
    </td>
  );
}

/* ---------------- Colar lista ---------------- */

export function PasteDialog() {
  const { session, ui } = useBoard();
  const open = useStore(ui, (s) => s.paste);
  const d = useDerived();
  const [text, setText] = useState('');
  const [rows, setRows] = useState([]);
  const [per, setPer] = useState('total');
  const [busy, setBusy] = useState(false);
  const [fileName, setFileName] = useState('');
  const fileRef = useRef(null);
  const importFile = async (file) => {
    if (!file) return;
    try {
      const text = await fileToText(file);
      setFileName(file.name);
      onText(text);
      if (!text.trim()) toast('A planilha parece vazia.', { tone: 'bad' });
    } catch (err) {
      if (err?.code === 'stale') {
        toast('O app foi atualizado enquanto esta aba estava aberta. Recarregue a página para importar (nada se perde).', { tone: 'bad', duration: 10000 });
        return;
      }
      toast(
        err?.code === 'xls'
          ? 'Esse arquivo é do Excel antigo (.xls). Abra no Excel e salve como .xlsx, ou copie e cole as linhas aqui.'
          : 'Não deu para ler esse arquivo. Use .xlsx ou .csv, ou copie e cole as linhas aqui.',
        { tone: 'bad', duration: 8000 },
      );
    }
  };
  const existing = useMemo(() => new Set(d.itemList.map((i) => normalize(i.name))), [d.itemList]);

  useEffect(() => {
    if (!open) {
      setText('');
      setRows([]);
      setBusy(false);
      setFileName('');
    }
  }, [open]);

  const onText = (value) => {
    setText(value);
    setRows(parseList(value).map((r) => ({ ...r, on: !existing.has(normalize(r.name)), dup: existing.has(normalize(r.name)) })));
  };
  const chosen = rows.filter((r) => r.on && r.name.trim());
  const hasValues = rows.some((r) => r.approved);
  const ambiguous = rows.some((r) => r.approved && !r.approvedPer);
  const perOf = (r) => r.approvedPer || per;
  const close = () => ui.set({ paste: false });
  const submit = async () => {
    if (!chosen.length) return;
    setBusy(true);
    await session.actions.addItems(
      chosen.map((r) => ({ name: r.name, qty: r.qty ?? 1, unit: r.unit, spec: r.spec, category: r.category || '', approved: r.approved ?? null, approvedPer: perOf(r) })),
    );
    toast(`${plural(chosen.length, 'material adicionado', 'materiais adicionados')}`);
    close();
  };
  const edit = (i, patch) => setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...patch } : r)));

  return (
    <Dialog
      open={open}
      onClose={close}
      title={d.budget ? `Colar lista em ${d.budget.name}` : 'Colar lista de materiais'}
      size="lg"
      actions={
        <>
          <button class="btn" onClick={close}>
            Cancelar
          </button>
          <button class="btn btn--primary" disabled={!chosen.length || busy} onClick={submit}>
            {chosen.length ? `Adicionar ${plural(chosen.length, 'material', 'materiais')}` : 'Adicionar'}
          </button>
        </>
      }
    >
      <p class="dialog__text">
        Copie as linhas da planilha (com o cabeçalho, se tiver) e cole aqui, ou importe o arquivo. Também vale lista do WhatsApp, um material por linha: “10 sacos de cimento - R$ 350,00”.
      </p>
      <div class="paste__file">
        <button type="button" class="btn btn--sm" onClick={() => fileRef.current?.click()}>
          <Icon i={FileUp} size={16} />
          Importar arquivo (.xlsx ou .csv)
        </button>
        {fileName && <span class="muted">{fileName}</span>}
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx,.csv,.txt,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
          hidden
          onChange={(e) => {
            importFile(e.currentTarget.files?.[0]);
            e.currentTarget.value = '';
          }}
        />
      </div>
      <textarea
        class="input paste__area"
        data-autofocus
        rows={6}
        placeholder={'10 sacos de cimento CP-II - R$ 350,00\nFita isolante 19 mm - 5 un - R$ 40,00\nTinta acrílica branca 18 L (3 latas)'}
        value={text}
        onInput={(e) => onText(e.currentTarget.value)}
      />
      {rows.length > 0 && (
        <div class="paste__preview">
          <div class="paste__head">
            <span>Confira antes de adicionar</span>
            <span class="muted">{plural(chosen.length, 'selecionado', 'selecionados')}</span>
          </div>
          {hasValues && ambiguous && (
            <div class="paste__per">
              <span>Os valores aprovados colados são</span>
              <Segmented
                size="sm"
                label="Os valores aprovados são"
                value={per}
                onChange={setPer}
                options={[
                  { value: 'total', label: 'Total do item' },
                  { value: 'unit', label: 'Por unidade' },
                ]}
              />
            </div>
          )}
          <div class={`paste__rows ${hasValues ? 'has-values' : ''}`}>
            {rows.map((r, i) => (
              <div key={i} class={`paste__row ${r.on ? '' : 'is-off'}`}>
                <input type="checkbox" checked={r.on} onChange={(e) => edit(i, { on: e.currentTarget.checked })} aria-label={`Incluir ${r.name}`} />
                <input class="input input--sm paste__name" value={r.name} onInput={(e) => edit(i, { name: e.currentTarget.value })} aria-label="Material" />
                <input
                  class="input input--sm paste__qty num"
                  inputMode="decimal"
                  value={r.qty == null ? '' : num(r.qty)}
                  placeholder="1"
                  onChange={(e) => edit(i, { qty: parseNumber(e.currentTarget.value) })}
                  aria-label="Quantidade"
                />
                <input class="input input--sm paste__unit" list="unit-list-paste" value={r.unit} onInput={(e) => edit(i, { unit: e.currentTarget.value })} aria-label="Unidade" />
                {hasValues && (
                  <div class="affix affix--sm paste__val">
                    <span class="affix__pre">R$</span>
                    <input
                      class="input input--sm affix__input num"
                      inputMode="decimal"
                      value={r.approved == null ? '' : moneyInput(r.approved)}
                      placeholder="aprovado"
                      onChange={(e) => edit(i, { approved: parseNumber(e.currentTarget.value) })}
                      aria-label="Valor aprovado"
                    />
                  </div>
                )}
                {(r.dup || (r.approved && r.qty > 1)) && (
                  <span class="paste__info">
                    {r.dup && <span class="paste__dup">já está na lista</span>}
                    {r.approved && r.qty > 1 && (
                      <span class="muted">
                        {perOf(r) === 'unit'
                          ? `aprovado ${money(r.approved)} por ${unitShort(cleanUnit(r.unit))}, total ${money(r.approved * r.qty)}`
                          : `aprovado ${money(r.approved)} no total, ${money(r.approved / r.qty)} por ${unitShort(cleanUnit(r.unit))}`}
                      </span>
                    )}
                  </span>
                )}
              </div>
            ))}
          </div>
          <datalist id="unit-list-paste">
            {UNIT_SUGGESTIONS.map((u) => (
              <option key={u} value={u} />
            ))}
          </datalist>
        </div>
      )}
    </Dialog>
  );
}
