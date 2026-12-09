// Aba "Lista geral": todos os materiais que já entraram em algum orçamento, com o último
// preço de cada loja. Daqui dá para montar um orçamento novo ou incluir itens num existente.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { useBoard, useWorkspace } from '../ctx.js';
import { useStore } from '../data/store.js';
import { Drawer, Dialog, Icon, TextField, Field, toast, confirmAction } from '../ui/kit.jsx';
import { nameWithCity } from '../lib/places.js';
import { SupName } from '../ui/supname.jsx';
import { money, plural, relTime, dateStr, normalize } from '../lib/format.js';
import { unitShort, UNIT_SUGGESTIONS } from '../lib/units.js';
import { budgetHref } from '../routes.js';
import { STATUS, useRequestKey, ownerOf } from './budgets.jsx';
import { Search, X, Plus, ListPlus, FolderPlus, Trash2, Package, ArrowUpDown } from 'lucide';

/** Preços conhecidos de um material (só de lojas que ainda existem), do menor para o maior. */
export function materialPrices(m, suppliers) {
  return Object.entries(m?.prices || {})
    .filter(([sid, p]) => suppliers[sid] && Number.isFinite(p?.price) && p.price > 0)
    .map(([sid, p]) => ({ supplierId: sid, ...p }))
    .sort((a, b) => a.price - b.price);
}

/** Valor aprovado da última vez, por unidade. */
function lastApprovedUnit(m) {
  if (!Number.isFinite(m?.lastApproved) || m.lastApproved <= 0) return null;
  return m.lastApprovedPer === 'unit' ? m.lastApproved : m.lastApproved / (m.lastQty || 1);
}

export function GeneralView() {
  const { ui, boardId } = useBoard();
  const w = useWorkspace();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [sort, setSort] = useState('name');
  const [sel, setSel] = useState(() => new Set());
  const categories = useMemo(() => [...new Set(w.materialList.map((m) => m.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR')), [w.materialList]);
  const q = normalize(query);
  const rows = useMemo(() => {
    let list = w.materialList.filter((m) => (!category || m.category === category) && (!q || normalize(`${m.name} ${m.category || ''} ${m.notes || ''}`).includes(q)));
    const uses = (m) => Object.keys(m.budgets || {}).filter((b) => w.budgets[b]).length;
    if (sort === 'recent') list = [...list].sort((a, b) => (b.lastUsedAt || 0) - (a.lastUsedAt || 0));
    if (sort === 'used') list = [...list].sort((a, b) => uses(b) - uses(a) || a.name.localeCompare(b.name, 'pt-BR'));
    return list;
  }, [w, q, category, sort]);
  useEffect(() => {
    // tira da seleção o que sumiu
    setSel((s) => new Set([...s].filter((id) => w.materials[id])));
  }, [w.materials]);

  const toggle = (id) =>
    setSel((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const allOn = rows.length > 0 && rows.every((m) => sel.has(m.id));

  if (!w.materialList.length) {
    return (
      <section class="view">
        <div class="empty">
          <div class="empty__icon">
            <Icon i={Package} size={28} />
          </div>
          <h2 class="empty__title">A lista geral se forma sozinha</h2>
          <p class="empty__text">Todo material que entra em um orçamento aparece aqui, com o último preço de cada loja. Com o tempo, vira o histórico de preços de vocês.</p>
          <div class="empty__actions">
            <button class="btn btn--primary" onClick={() => ui.set({ materialId: 'new' })}>
              <Icon i={Plus} />
              Adicionar material
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section class="view" aria-label="Lista geral de materiais">
      <div class="view__head">
        <div>
          <h2 class="h2">Lista geral de materiais</h2>
          <p class="view__lede">Tudo o que já entrou em algum orçamento, com o último preço de cada loja. Marque os itens para montar um orçamento novo.</p>
        </div>
        <button class="btn btn--primary" onClick={() => ui.set({ materialId: 'new' })}>
          <Icon i={Plus} />
          Adicionar material
        </button>
      </div>

      <div class="toolbar">
        <label class="search">
          <Icon i={Search} size={17} />
          <input type="search" placeholder="Buscar material" value={query} onInput={(e) => setQuery(e.currentTarget.value)} aria-label="Buscar material" />
          {query && (
            <button class="icon-btn icon-btn--sm" aria-label="Limpar busca" onClick={() => setQuery('')}>
              <Icon i={X} size={15} />
            </button>
          )}
        </label>
        <div class="toolbar__end">
          {categories.length > 0 && (
            <select class="select" value={category} onChange={(e) => setCategory(e.currentTarget.value)} aria-label="Categoria">
              <option value="">Todas as categorias</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          )}
          <label class="sort" title="Ordenar">
            <Icon i={ArrowUpDown} size={16} />
            <select class="select select--bare" value={sort} onChange={(e) => setSort(e.currentTarget.value)} aria-label="Ordenar">
              <option value="name">Nome</option>
              <option value="recent">Usados por último</option>
              <option value="used">Mais usados</option>
            </select>
          </label>
        </div>
      </div>

      <div class="sheet">
        <div class="gtbl" role="table" aria-label="Lista geral de materiais">
          <div class="gtbl__head" role="row">
            <span role="columnheader">
              <input
                type="checkbox"
                checked={allOn}
                onChange={() => setSel((s) => (allOn ? new Set([...s].filter((id) => !rows.some((m) => m.id === id))) : new Set([...s, ...rows.map((m) => m.id)])))}
                aria-label="Selecionar todos"
              />
            </span>
            <span role="columnheader">Material</span>
            <span role="columnheader">Orçamentos</span>
            <span role="columnheader" class="r">
              Último aprovado
            </span>
            <span role="columnheader" class="r">
              Menor preço recente
            </span>
          </div>
          {rows.map((m) => {
            const prices = materialPrices(m, w.suppliers);
            const best = prices[0];
            const used = Object.keys(m.budgets || {}).filter((b) => w.budgets[b]);
            const last = w.budgets[m.lastBudgetId] && used.includes(m.lastBudgetId) ? w.budgets[m.lastBudgetId] : w.budgets[used[used.length - 1]];
            const apr = lastApprovedUnit(m);
            return (
              <div
                key={m.id}
                class={`grow ${sel.has(m.id) ? 'is-sel' : ''}`}
                role="row"
                onClick={(e) => {
                  if (!e.target.closest('a, button, input, label')) ui.set({ materialId: m.id });
                }}
              >
                <label class="grow__check" role="cell">
                  <input type="checkbox" checked={sel.has(m.id)} onChange={() => toggle(m.id)} aria-label={`Selecionar ${m.name}`} />
                </label>
                <div class="cell" role="cell">
                  <button class="row__title" onClick={() => ui.set({ materialId: m.id })}>
                    {m.name}
                  </button>
                  <div class="row__sub">
                    <span>{unitShort(m.unit || 'un')}</span>
                    {m.category && <span class="tag">{m.category}</span>}
                  </div>
                </div>
                <div class="cell" role="cell" data-label="Orçamentos">
                  {used.length ? (
                    <>
                      <span>{plural(used.length, 'orçamento', 'orçamentos')}</span>
                      {last && (
                        <a class="grow__budget" href={budgetHref(boardId, last.id)}>
                          {last.name}
                        </a>
                      )}
                    </>
                  ) : (
                    <span class="muted">Nenhum ainda</span>
                  )}
                </div>
                <div class="cell r num" role="cell" data-label="Último aprovado">
                  {apr ? (
                    <span>
                      {money(apr)}/{unitShort(m.unit || 'un')}
                    </span>
                  ) : (
                    <span class="muted">—</span>
                  )}
                </div>
                <div class="cell r num" role="cell" data-label="Menor preço recente">
                  {best ? (
                    <>
                      <strong>
                        {money(best.price)}/{unitShort(m.unit || 'un')}
                      </strong>
                      <span class="grow__store">
                        {nameWithCity(w.suppliers[best.supplierId])}
                        {best.at ? `, ${relTime(best.at)}` : ''}
                      </span>
                      {prices.length > 1 && <span class="grow__more">{plural(prices.length, 'loja', 'lojas')} com preço</span>}
                    </>
                  ) : (
                    <span class="muted">sem preço</span>
                  )}
                </div>
              </div>
            );
          })}
          {!rows.length && <p class="tbl__empty">Nenhum material com essa busca.</p>}
        </div>
      </div>

      {sel.size > 0 && (
        <div class="selbar" role="region" aria-label="Materiais selecionados">
          <span class="selbar__n">{plural(sel.size, 'material selecionado', 'materiais selecionados')}</span>
          <button class="btn btn--primary btn--sm" onClick={() => ui.set({ newBudget: { mode: 'materials', materialIds: [...sel] } })}>
            <Icon i={FolderPlus} size={16} />
            Criar orçamento
          </button>
          <button class="btn btn--sm" onClick={() => ui.set({ addToBudget: { mode: 'toBudget', materialIds: [...sel] } })}>
            <Icon i={ListPlus} size={16} />
            Adicionar a um orçamento
          </button>
          <button class="btn btn--ghost btn--sm" onClick={() => setSel(new Set())}>
            Limpar
          </button>
        </div>
      )}
    </section>
  );
}

/* ---------------- painel de um material ---------------- */

export function MaterialDrawer() {
  const { ui } = useBoard();
  const w = useWorkspace();
  const id = useStore(ui, (s) => s.materialId);
  const m = id && id !== 'new' ? w.materials[id] : null;
  const close = () => ui.set({ materialId: null });
  useEffect(() => {
    if (id && id !== 'new' && !m && w.loaded.materials) close();
  }, [id, m]);
  return (
    <Drawer open={id === 'new' || !!m} onClose={close} labelledBy="mat-title" class="drawer--material">
      {id === 'new' ? <NewMaterial close={close} /> : m && <MaterialPanel key={m.id} m={m} w={w} close={close} />}
    </Drawer>
  );
}

function NewMaterial({ close }) {
  const { session, ui } = useBoard();
  const w = useWorkspace();
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('un');
  const [category, setCategory] = useState('');
  const submit = (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    const id = session.actions.addMaterial({ name, unit, category });
    toast('Material adicionado à lista geral');
    ui.set({ materialId: id });
  };
  const cats = [...new Set(w.materialList.map((m) => m.category).filter(Boolean))];
  return (
    <>
      <header class="drawer__head">
        <h2 id="mat-title" class="h2">
          Novo material
        </h2>
        <button class="icon-btn" aria-label="Fechar" onClick={close}>
          <Icon i={X} />
        </button>
      </header>
      <form class="drawer__body" onSubmit={submit}>
        <Field label="Nome do material" htmlFor="nm-name">
          <input id="nm-name" class="input" data-autofocus value={name} maxLength={300} onInput={(e) => setName(e.currentTarget.value)} placeholder="Ex.: Cimento CP-II 50 kg" />
        </Field>
        <div class="grid2">
          <Field label="Unidade" htmlFor="nm-unit">
            <input id="nm-unit" class="input" list="unit-list-nm" value={unit} maxLength={40} onInput={(e) => setUnit(e.currentTarget.value)} />
            <datalist id="unit-list-nm">
              {UNIT_SUGGESTIONS.map((u) => (
                <option key={u} value={u} />
              ))}
            </datalist>
          </Field>
          <Field label="Categoria" htmlFor="nm-cat">
            <input id="nm-cat" class="input" list="cat-list-nm" value={category} maxLength={80} placeholder="Opcional" onInput={(e) => setCategory(e.currentTarget.value)} />
            <datalist id="cat-list-nm">
              {cats.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
        </div>
        <div class="form-actions">
          <button type="button" class="btn btn--ghost" onClick={close}>
            Cancelar
          </button>
          <button class="btn btn--primary" disabled={!name.trim()}>
            Adicionar
          </button>
        </div>
      </form>
    </>
  );
}

function MaterialPanel({ m, w, close }) {
  const { session, ui, boardId } = useBoard();
  const a = session.actions;
  const prices = materialPrices(m, w.suppliers);
  const used = Object.entries(m.budgets || {})
    .filter(([b]) => w.budgets[b])
    .sort((x, y) => (y[1] || 0) - (x[1] || 0));
  const unit = unitShort(m.unit || 'un');
  const apr = lastApprovedUnit(m);
  const cats = [...new Set(w.materialList.map((x) => x.category).filter(Boolean))];

  const remove = async () => {
    if (used.length) {
      const ok = await confirmAction({
        title: `Tirar “${m.name}” da lista geral?`,
        message: `Ele continua nos ${plural(used.length, 'orçamento', 'orçamentos')} onde já está; só sai da lista geral e do histórico de preços.`,
        confirm: 'Tirar da lista',
        danger: true,
      });
      if (!ok) return;
    }
    const undo = a.deleteMaterial(m.id);
    close();
    toast(`“${m.name}” saiu da lista geral`, { action: { label: 'Desfazer', fn: undo } });
  };

  return (
    <>
      <header class="drawer__head">
        <span class="drawer__kicker">
          <Icon i={Package} size={16} />
          Lista geral
        </span>
        <button class="icon-btn" aria-label="Fechar" onClick={close}>
          <Icon i={X} />
        </button>
      </header>
      <div class="drawer__body">
        <TextField id="mat-title" class="input--title" value={m.name} required maxLength={300} onSave={(v) => a.updateMaterial(m.id, { name: v })} aria-label="Nome do material" />
        <div class="grid2">
          <Field label="Unidade" htmlFor="mt-unit">
            <TextField id="mt-unit" value={m.unit || 'un'} list="unit-list-mt" maxLength={40} onSave={(v) => a.updateMaterial(m.id, { unit: v || 'un' })} />
            <datalist id="unit-list-mt">
              {UNIT_SUGGESTIONS.map((u) => (
                <option key={u} value={u} />
              ))}
            </datalist>
          </Field>
          <Field label="Categoria" htmlFor="mt-cat">
            <TextField id="mt-cat" value={m.category || ''} list="cat-list-mt" placeholder="Opcional" maxLength={80} onSave={(v) => a.updateMaterial(m.id, { category: v })} />
            <datalist id="cat-list-mt">
              {cats.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
        </div>
        <Field label="Observações" htmlFor="mt-notes">
          <TextField id="mt-notes" multiline value={m.notes || ''} placeholder="Marca preferida, medidas, onde costuma ter…" maxLength={2000} onSave={(v) => a.updateMaterial(m.id, { notes: v })} />
        </Field>

        <section class="quotes">
          <div class="quotes__head">
            <h3 class="h3">
              Últimos preços por loja <span class="muted">{prices.length || ''}</span>
            </h3>
            {apr && (
              <span class="quotes__hint">
                Último aprovado: {money(apr)}/{unit}
              </span>
            )}
          </div>
          {prices.length ? (
            <ul class="mini-list">
              {prices.map((p, i) => (
                <li key={p.supplierId}>
                  <button class="mini-row" onClick={() => ui.set({ materialId: null, supplierId: p.supplierId })}>
                    <span class="mini-row__name">
                      <SupName s={w.suppliers[p.supplierId]} />
                      <span class="muted">
                        {' '}
                        {p.at ? relTime(p.at) : ''}
                        {w.budgets[p.budgetId] ? `, em ${w.budgets[p.budgetId].name}` : ''}
                      </span>
                    </span>
                    <span class="mini-row__price num">
                      <span class={i === 0 && prices.length > 1 ? 'marker' : ''}>{money(p.price)}</span>
                      <span class="muted">/{unit}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p class="muted">Nenhum preço registrado ainda. Os preços entram aqui quando alguém cota este material em um orçamento.</p>
          )}
        </section>

        <section class="quotes">
          <div class="quotes__head">
            <h3 class="h3">
              Aparece em <span class="muted">{used.length || ''}</span>
            </h3>
          </div>
          {used.length ? (
            <ul class="mini-list">
              {used.map(([bid, at]) => (
                <li key={bid}>
                  <a class="mini-row" href={budgetHref(boardId, bid)} onClick={close}>
                    <span class="mini-row__name">{w.budgets[bid].name}</span>
                    <span class="muted">
                      {STATUS[w.budgets[bid].status || 'open']}
                      {at ? `, ${dateStr(at)}` : ''}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p class="muted">Ainda não está em nenhum orçamento.</p>
          )}
        </section>

        <div class="drawer__end">
          <button class="btn" onClick={() => ui.set({ addToBudget: { mode: 'toBudget', materialIds: [m.id] } })}>
            <Icon i={ListPlus} size={17} />
            Adicionar a um orçamento
          </button>
          <button class="btn btn--ghost btn--danger-text" onClick={remove}>
            <Icon i={Trash2} size={17} />
            Tirar da lista geral
          </button>
        </div>
      </div>
    </>
  );
}

/* ---------------- incluir materiais num orçamento ---------------- */

export function AddToBudgetDialog() {
  const { ui } = useBoard();
  const req = useStore(ui, (s) => s.addToBudget);
  const key = useRequestKey(req);
  return req ? <AddToBudgetForm key={key} req={req} /> : null;
}

function AddToBudgetForm({ req }) {
  const { session, ui, boardId } = useBoard();
  const w = useWorkspace();
  const budgets = w.budgetList.filter((b) => (b.status || 'open') !== 'archived');
  const [target, setTarget] = useState(() => req.budgetId || budgets[0]?.id || '');
  const [picked, setPicked] = useState(() => new Set());
  const [query, setQuery] = useState('');
  const open = true;
  const close = () => ui.set({ addToBudget: null });

  // modo "pick": escolher materiais da lista geral para o orçamento aberto
  const q = normalize(query);
  const candidates = req?.mode === 'pick' ? w.materialList.filter((m) => !q || normalize(m.name).includes(q)) : [];
  const inBudget = (m) => !!(req?.budgetId && m.budgets && m.budgets[req.budgetId]);

  const submit = async () => {
    const ids = req.mode === 'pick' ? [...picked] : req.materialIds;
    const bid = req.mode === 'pick' ? req.budgetId : target;
    if (!ids.length || !bid) return;
    await session.actions.addMaterialsToBudget(bid, ids);
    close();
    const name = w.budgets[bid]?.name || 'orçamento';
    if (req.mode === 'pick') toast(`${plural(ids.length, 'material adicionado', 'materiais adicionados')}`);
    else
      toast(`${plural(ids.length, 'material adicionado', 'materiais adicionados')} em ${name}`, {
        action: { label: 'Abrir', fn: () => (location.hash = budgetHref(boardId, bid)) },
      });
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      title={req?.mode === 'pick' ? 'Adicionar da lista geral' : 'Adicionar a um orçamento'}
      size={req?.mode === 'pick' ? 'lg' : 'sm'}
      actions={
        <>
          <button class="btn" onClick={close}>
            Cancelar
          </button>
          <button class="btn btn--primary" disabled={req?.mode === 'pick' ? !picked.size : !target} onClick={submit}>
            {req?.mode === 'pick' ? (picked.size ? `Adicionar ${plural(picked.size, 'material', 'materiais')}` : 'Adicionar') : 'Adicionar'}
          </button>
        </>
      }
    >
      {req?.mode === 'pick' ? (
        <>
          <label class="search search--block">
            <Icon i={Search} size={17} />
            <input type="search" data-autofocus placeholder="Buscar na lista geral" value={query} onInput={(e) => setQuery(e.currentTarget.value)} aria-label="Buscar material" />
          </label>
          {w.materialList.length ? (
            <ul class="pick-list">
              {candidates.map((m) => {
                const already = inBudget(m);
                return (
                  <li key={m.id}>
                    <label class={`pick-row ${already ? 'is-off' : ''}`}>
                      <input
                        type="checkbox"
                        disabled={already}
                        checked={picked.has(m.id)}
                        onChange={() =>
                          setPicked((s) => {
                            const n = new Set(s);
                            if (n.has(m.id)) n.delete(m.id);
                            else n.add(m.id);
                            return n;
                          })
                        }
                      />
                      <span class="pick-row__name">{m.name}</span>
                      <span class="muted">{already ? 'já está neste orçamento' : unitShort(m.unit || 'un')}</span>
                    </label>
                  </li>
                );
              })}
              {!candidates.length && <li class="muted pick-empty">Nada encontrado.</li>}
            </ul>
          ) : (
            <p class="muted">A lista geral ainda está vazia. Ela se forma conforme os materiais entram nos orçamentos.</p>
          )}
        </>
      ) : (
        <>
          <p class="dialog__text">{req ? `${plural(req.materialIds.length, 'material vai', 'materiais vão')} para o orçamento escolhido, com a quantidade usada da última vez.` : ''}</p>
          {budgets.length ? (
            <div class="budget-pick" role="radiogroup" aria-label="Orçamento">
              {budgets.map((b) => (
                <label key={b.id} class={`share-opt ${target === b.id ? 'is-on' : ''}`}>
                  <input type="radio" name="budget-target" checked={target === b.id} onChange={() => setTarget(b.id)} />
                  <span>
                    <strong>{b.name}</strong>
                    <span class="muted">
                      {ownerOf(b) ? `${ownerOf(b)}, ` : ''}
                      {STATUS[b.status || 'open'].toLowerCase()}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          ) : (
            <p class="muted">Ainda não há orçamentos abertos.</p>
          )}
          <button
            class="linklike new-budget-link"
            onClick={() => {
              const ids = req.materialIds;
              close();
              ui.set({ newBudget: { mode: 'materials', materialIds: ids } });
            }}
          >
            Ou criar um orçamento novo com esses materiais
          </button>
        </>
      )}
    </Dialog>
  );
}
