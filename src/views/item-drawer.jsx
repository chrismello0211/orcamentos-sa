// Painel de um material: dados do item, cotações e a escolha de onde comprar.
import { useEffect, useRef, useState } from 'preact/hooks';
import { DocSource } from './import-doc.jsx';
import { useBoard, useDerived } from '../ctx.js';
import { useStore } from '../data/store.js';
import { Drawer, Icon, TextField, NumberField, Segmented, SupplierField, Field, toast, useNow } from '../ui/kit.jsx';
import { money, cents, pct, parseNumber, moneyInput, normalize, relTime, dateStr, safeUrl, hostOf } from '../lib/format.js';
import { qtyLabel, unitShort, UNIT_SUGGESTIONS } from '../lib/units.js';
import { bestOption, qtyOf, toCents, STATUS_LABEL, approvalOf, complianceOf } from '../lib/analysis.js';
import { ApprovalNote } from './materials.jsx';
import { SupName } from '../ui/supname.jsx';
import { X, Plus, Pencil, Trash2, ExternalLink, Check, PackageCheck, Truck } from 'lucide';

const AVAIL = [
  { value: 'ok', label: 'Disponível' },
  { value: 'order', label: 'Sob encomenda' },
  { value: 'out', label: 'Em falta' },
];

export function ItemDrawer() {
  const { ui } = useBoard();
  const itemId = useStore(ui, (s) => s.itemId);
  const d = useDerived();
  const item = itemId ? d.items[itemId] : null;
  const close = () => ui.set({ itemId: null, itemFocus: null });
  useEffect(() => {
    if (itemId && !item && d.itemList.length) close();
  }, [itemId, item]);
  return (
    <Drawer open={!!item} onClose={close} labelledBy="item-title" class="drawer--item">
      {item && <ItemPanel key={item.id} item={item} d={d} close={close} />}
    </Drawer>
  );
}

function ItemPanel({ item, d, close }) {
  const { session, ui } = useBoard();
  const a = session.actions;
  const focus = useStore(ui, (s) => s.itemFocus);
  const now = useNow(30000);
  const opts = d.index.get(item.id) || [];
  const status = d.status.get(item.id);
  const best = bestOption(opts);
  const validCount = opts.filter((o) => o.valid).length;
  const qty = qtyOf(item);
  const [formOpen, setFormOpen] = useState(focus === 'quote' || opts.length === 0);
  const [editing, setEditing] = useState(null);
  const [showDetails, setShowDetails] = useState(false);

  const remove = () => {
    const name = item.name;
    const undo = a.deleteItem(item.id);
    close();
    toast(`“${name}” excluído`, { action: { label: 'Desfazer', fn: undo } });
  };

  return (
    <>
      <header class="drawer__head">
        <span class={`status-pill st-${status}`}>
          <span class={`dot st-${status}`} />
          {STATUS_LABEL[status]}
        </span>
        <button class="icon-btn" aria-label="Fechar" onClick={close}>
          <Icon i={X} />
        </button>
      </header>

      <div class="drawer__body">
        <TextField
          id="item-title"
          class="input--title"
          value={item.name}
          required
          maxLength={300}
          onSave={(v) => a.updateItem(item.id, { name: v })}
          aria-label="Nome do material"
        />

        <div class="grid3">
          <Field label="Quantidade" htmlFor="it-qty">
            <NumberField id="it-qty" value={item.qty ?? 1} allowEmpty={false} onSave={(v) => a.updateItem(item.id, { qty: v || 1 })} />
          </Field>
          <Field label="Unidade" htmlFor="it-unit">
            <TextField id="it-unit" value={item.unit || 'un'} list="unit-list-drawer" maxLength={40} onSave={(v) => a.updateItem(item.id, { unit: v || 'un' })} />
            <datalist id="unit-list-drawer">
              {UNIT_SUGGESTIONS.map((u) => (
                <option key={u} value={u} />
              ))}
            </datalist>
          </Field>
          <Field label="Categoria" htmlFor="it-cat">
            <TextField id="it-cat" value={item.category || ''} list="cat-list" placeholder="Opcional" maxLength={80} onSave={(v) => a.updateItem(item.id, { category: v })} />
            <datalist id="cat-list">
              {d.categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
        </div>

        <ApprovedField item={item} d={d} />

        {showDetails || item.spec || item.notes ? (
          <>
            <Field label="Especificação" htmlFor="it-spec">
              <TextField
                id="it-spec"
                multiline
                value={item.spec || ''}
                placeholder="Medida, modelo, marca preferida…"
                maxLength={2000}
                onSave={(v) => a.updateItem(item.id, { spec: v })}
              />
            </Field>
            <Field label="Observações" htmlFor="it-notes">
              <TextField id="it-notes" multiline value={item.notes || ''} placeholder="Recados para quem vai cotar" maxLength={5000} onSave={(v) => a.updateItem(item.id, { notes: v })} />
            </Field>
          </>
        ) : (
          <button class="linklike details-toggle" onClick={() => setShowDetails(true)}>
            Adicionar especificação ou observação
          </button>
        )}

        <section class="quotes" aria-labelledby="quotes-title">
          <div class="quotes__head">
            <h3 id="quotes-title" class="h3">
              Cotações <span class="muted">{opts.length || ''}</span>
            </h3>
            {opts.length > 0 && <span class="quotes__hint">{item.decision ? 'Loja escolhida marcada' : 'Toque no círculo da loja onde vai comprar'}</span>}
          </div>

          {opts.length > 0 && (
            <ul class="qlist">
              {opts.map((o) => {
                const s = d.costSuppliers[o.supplierId];
                const isBest = o.valid && validCount > 1 && best && o.price === best.price;
                const chosen = item.decision === o.supplierId;
                const diff = o.valid && best && !isBest && validCount > 1 ? o.price - best.price : null;
                if (editing === o.quote.id) {
                  return (
                    <li key={o.supplierId} class="qcard is-editing">
                      <QuoteForm item={item} d={d} quote={o.quote} onDone={() => setEditing(null)} />
                    </li>
                  );
                }
                const link = safeUrl(o.quote.url);
                return (
                  <li key={o.supplierId} class={`qcard ${chosen ? 'is-chosen' : ''} ${o.valid ? '' : 'is-off'}`}>
                    <button
                      class="qcard__pick"
                      role="radio"
                      aria-checked={chosen}
                      aria-label={chosen ? `${s?.name} é a loja escolhida. Toque para desmarcar` : `Escolher ${s?.name} para comprar`}
                      title={chosen ? 'Loja escolhida. Toque para desmarcar' : 'Escolher esta loja para comprar'}
                      onClick={() => a.setDecision(item.id, chosen ? null : o.supplierId)}
                      disabled={!Number.isFinite(o.price)}
                    >
                      {chosen && <Icon i={Check} size={14} stroke={3} />}
                    </button>
                    <div class="qcard__main">
                      <div class="qcard__top">
                        <button class="qcard__store" onClick={() => ui.set({ supplierId: o.supplierId })}>
                          <SupName s={s} sa={d.site === 'SA'} />
                        </button>
                        <span class="qcard__price num">
                          <span class={isBest ? 'marker' : ''}>{Number.isFinite(o.price) ? money(o.price) : 'sem preço'}</span>
                          <span class="qcard__per">/{unitShort(item.unit)}</span>
                        </span>
                      </div>
                      <div class="qcard__mid">
                        <span class="qcard__tags">
                          {o.quote.availability === 'order' && <span class="tag tag--warn">Sob encomenda</span>}
                          {o.quote.availability === 'out' && <span class="tag tag--bad">Em falta</span>}
                          {isBest && <span class="tag tag--best">Menor preço</span>}
                          {d.approvals.get(item.id) && Number.isFinite(o.price) && (
                            <ApprovalNote ap={d.approvals.get(item.id)} item={item} price={o.price} compliance={o.compliance} />
                          )}
                          {diff != null && diff > 0 && (
                            <span class="qcard__diff" title={`${money(diff)} a mais por unidade que o menor preço`}>
                              {pct(diff / best.price)} acima do menor
                            </span>
                          )}
                          <SupplierTerms s={s} />
                        </span>
                        {Number.isFinite(o.price) && <span class="qcard__total num">{cents(Math.round(qty * toCents(o.price)))}</span>}
                      </div>
                      {o.quote.notes && <p class="qcard__notes">{o.quote.notes}</p>}
                      {o.quote.docId && <DocSource quote={o.quote} d={d} />}
                      <div class="qcard__foot">
                        <span class="qcard__meta">
                          {o.quote.updatedBy || o.quote.createdBy || 'Alguém'}, {relTime(o.quote.updatedAt || o.quote.createdAt, now)}
                        </span>
                        <span class="qcard__actions">
                          {link && (
                            <a class="icon-btn icon-btn--sm" href={link} target="_blank" rel="noopener noreferrer" title={`Abrir ${hostOf(link)}`} aria-label="Abrir link da cotação">
                              <Icon i={ExternalLink} size={16} />
                            </a>
                          )}
                          <button class="icon-btn icon-btn--sm" aria-label="Editar cotação" title="Editar" onClick={() => setEditing(o.quote.id)}>
                            <Icon i={Pencil} size={16} />
                          </button>
                          <button
                            class="icon-btn icon-btn--sm"
                            aria-label="Apagar cotação"
                            title="Apagar"
                            onClick={() => {
                              const undo = a.deleteQuote(o.quote.id);
                              toast(`Cotação apagada (${s?.name})`, { action: { label: 'Desfazer', fn: undo } });
                            }}
                          >
                            <Icon i={Trash2} size={16} />
                          </button>
                        </span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {formOpen ? (
            <div class="qcard qcard--form">
              <QuoteForm
                item={item}
                d={d}
                autoFocus={focus === 'quote'}
                onDone={(saved) => {
                  if (!saved || opts.length + 1 >= d.target) setFormOpen(false);
                  ui.set({ itemFocus: null });
                }}
              />
            </div>
          ) : (
            <button class="btn btn--dashed" onClick={() => setFormOpen(true)}>
              <Icon i={Plus} size={18} />
              Adicionar cotação
            </button>
          )}
        </section>

        <div class="drawer__end">
          <label class={`toggle ${item.bought ? 'is-on' : ''}`}>
            <input type="checkbox" checked={!!item.bought} onChange={(e) => a.setBought(item.id, e.currentTarget.checked)} />
            <Icon i={PackageCheck} size={18} />
            {item.bought ? 'Comprado' : 'Marcar como comprado'}
          </label>
          <button class="btn btn--ghost btn--danger-text" onClick={remove}>
            <Icon i={Trash2} size={17} />
            Excluir material
          </button>
          <p class="drawer__meta">
            Adicionado por {item.createdBy || 'alguém'}
            {item.createdAt ? ` em ${dateStr(item.createdAt)}` : ''}
            {item.updatedBy && item.updatedAt && item.updatedAt - (item.createdAt || 0) > 60000 ? `. Última alteração: ${item.updatedBy}, ${relTime(item.updatedAt, now)}` : ''}
          </p>
        </div>
      </div>

    </>
  );
}

function ApprovedField({ item, d }) {
  const { session } = useBoard();
  const per = item.approvedPer === 'unit' ? 'unit' : 'total';
  const ap = d.approvals.get(item.id);
  const save = (patch) => session.actions.updateItem(item.id, patch);
  // REC: não há valor aprovado por material, só o limite da compra toda
  if (d.site === 'REC') {
    return (
      <p class="field__hint appr-rec">
        Orçamento do REC: não tem valor aprovado por material. Se a compra toda passar de {money(d.rules.recLimit)}, ela precisa de aprovação (o aviso aparece em Onde comprar).
      </p>
    );
  }
  return (
    <div class="field appr-field">
      <label class="field__label" for="it-appr">
        Valor aprovado
      </label>
      <div class="appr-field__row">
        <NumberField id="it-appr" money prefix="R$" placeholder="—" value={item.approved ?? null} onSave={(v) => save({ approved: v, approvedPer: per })} />
        <Segmented
          size="sm"
          label="O valor aprovado é"
          value={per}
          onChange={(v) => save({ approvedPer: v })}
          options={[
            { value: 'total', label: 'Total do item' },
            { value: 'unit', label: 'Por unidade' },
          ]}
        />
      </div>
      <p class="field__hint">
        {ap ? (
          <>
            {per === 'total' ? `${money(ap.unit)} por ${unitShort(item.unit)}. ` : `${cents(ap.total)} no total. `}
            Até {cents(ap.limit)} (+{d.tolerance}%) não precisa de autorização.
          </>
        ) : (
          `Se a lista tiver o valor aprovado, preencha aqui: o app avisa quando um preço passar de +${d.tolerance}%.`
        )}
      </p>
    </div>
  );
}

export function SupplierTerms({ s, short = true }) {
  if (!s) return null;
  const parts = [];
  if (!Number.isFinite(s.freight) && s.freightTBD) parts.push('Frete a negociar');
  if (Number.isFinite(s.freight)) {
    if (s.freight === 0) parts.push('Frete grátis');
    else parts.push(`Frete ${money(s.freight)}${Number.isFinite(s.freeShippingFrom) && s.freeShippingFrom > 0 ? `, grátis acima de ${money(s.freeShippingFrom)}` : ''}`);
  }
  if (Number.isFinite(s.discountPct) && s.discountPct > 0) parts.push(`${String(s.discountPct).replace('.', ',')}% à vista`);
  if (!short && Number.isFinite(s.minOrder) && s.minOrder > 0) parts.push(`Mínimo ${money(s.minOrder)}`);
  if (!parts.length) return null;
  return (
    <span class="terms">
      <Icon i={Truck} size={14} />
      {parts.join('; ')}
    </span>
  );
}

/** Formulário de cotação (nova ou edição). */
function QuoteForm({ item, d, quote = null, onDone, autoFocus }) {
  const { session, ui } = useBoard();
  const a = session.actions;
  const editingSupplier = quote ? d.suppliers[quote.supplierId] : null;
  const [store, setStore] = useState(editingSupplier?.name || '');
  // loja escolhida na lista (duas lojas com o mesmo nome em cidades diferentes não se confundem)
  const [pickedId, setPickedId] = useState(null);
  const [price, setPrice] = useState(quote && Number.isFinite(quote.price) ? moneyInput(quote.price) : '');
  const [avail, setAvail] = useState(quote?.availability || 'ok');
  const [url, setUrl] = useState(quote?.url || '');
  const [notes, setNotes] = useState(quote?.notes || '');
  const [more, setMore] = useState(!!(quote?.url || quote?.notes));
  const [error, setError] = useState('');
  const storeRef = useRef(null);
  const priceRef = useRef(null);

  useEffect(() => {
    if (autoFocus && !quote) setTimeout(() => storeRef.current?.focus(), 60);
  }, []);

  const n = parseNumber(price);
  const match = (pickedId && d.suppliers[pickedId]) || Object.values(d.suppliers).find((s) => normalize(s.name) === normalize(store));
  const already = !quote && match ? d.quotes[`${item.id}_${match.id}`] : null;
  const total = n ? Math.round(qtyOf(item) * Math.round(n * 100)) : null;

  const save = (e) => {
    e.preventDefault();
    const name = store.trim();
    if (!quote && !name) {
      setError('Informe a loja.');
      storeRef.current?.focus();
      return;
    }
    if (avail !== 'out' && !(n > 0)) {
      setError('Informe o preço por unidade.');
      priceRef.current?.focus();
      return;
    }
    const supplierId = quote ? quote.supplierId : match ? match.id : a.addSupplier({ name });
    a.saveQuote(item.id, supplierId, { price: n > 0 ? n : null, availability: avail, url: url.trim(), notes: notes.trim() });
    toast(quote ? 'Cotação atualizada' : `Cotação salva (${name})`);
    if (!quote) {
      setStore('');
      setPickedId(null);
      setPrice('');
      setAvail('ok');
      setUrl('');
      setNotes('');
      setMore(false);
      setError('');
      setTimeout(() => storeRef.current?.focus(), 30);
    }
    onDone?.(true);
  };

  return (
    <form class="qform" onSubmit={save} noValidate>
      <div class="qform__row">
        <Field label="Loja" htmlFor={`qf-store-${quote?.id || 'new'}`} class="qform__store">
          {quote ? (
            <div class="input input--static">{editingSupplier?.name}</div>
          ) : (
            <SupplierField
              id={`qf-store-${quote?.id || 'new'}`}
              inputRef={storeRef}
              suppliers={d.suppliers}
              value={store}
              onInput={(v) => {
                setStore(v);
                setPickedId(null);
                setError('');
              }}
              onPick={(s) => {
                setStore(s.name);
                setPickedId(s.id);
                setTimeout(() => priceRef.current?.focus(), 20);
              }}
            />
          )}
        </Field>
        <Field label={`Preço por ${unitShort(item.unit)}`} htmlFor={`qf-price-${quote?.id || 'new'}`} class="qform__price">
          <div class="affix">
            <span class="affix__pre">R$</span>
            <input
              ref={priceRef}
              id={`qf-price-${quote?.id || 'new'}`}
              class="input affix__input num"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0,00"
              value={price}
              onInput={(e) => {
                setPrice(e.currentTarget.value);
                setError('');
              }}
              onBlur={() => n != null && setPrice(moneyInput(n))}
            />
          </div>
        </Field>
      </div>
      {total != null && qtyOf(item) !== 1 && (
        <p class="qform__total">
          {qtyLabel(qtyOf(item), item.unit)} = <strong class="num">{cents(total)}</strong>
        </p>
      )}
      {n > 0 && d.approvals.get(item.id) && (
        <p class="qform__appr">
          <ApprovalNote ap={d.approvals.get(item.id)} item={item} price={n} compliance={complianceOf(d.approvals.get(item.id), item, n)} long />
        </p>
      )}
      {already && <p class="qform__note">Essa loja já tem cotação para este material. Salvar vai atualizar o preço.</p>}
      {!quote && store.trim() && !match && <p class="qform__note qform__note--new">“{store.trim()}” é uma loja nova e vai ser cadastrada.</p>}
      <Segmented label="Disponibilidade" size="sm" value={avail} onChange={setAvail} options={AVAIL} />
      {more ? (
        <div class="qform__more">
          <Field label="Link (opcional)" htmlFor={`qf-url-${quote?.id || 'new'}`}>
            <input id={`qf-url-${quote?.id || 'new'}`} class="input" type="url" inputMode="url" placeholder="https://" value={url} onInput={(e) => setUrl(e.currentTarget.value)} />
          </Field>
          <Field label="Observação (opcional)" htmlFor={`qf-notes-${quote?.id || 'new'}`}>
            <input
              id={`qf-notes-${quote?.id || 'new'}`}
              class="input"
              placeholder="Marca, prazo, preço no Pix…"
              value={notes}
              maxLength={2000}
              onInput={(e) => setNotes(e.currentTarget.value)}
            />
          </Field>
        </div>
      ) : (
        <button type="button" class="linklike" onClick={() => setMore(true)}>
          Adicionar link ou observação
        </button>
      )}
      {error && (
        <p class="qform__error" role="alert">
          {error}
        </p>
      )}
      <div class="qform__actions">
        {(quote || onDone) && (
          <button type="button" class="btn btn--ghost" onClick={() => onDone?.(false)}>
            {quote ? 'Cancelar' : 'Fechar'}
          </button>
        )}
        <button class="btn btn--primary">{quote ? 'Salvar alterações' : 'Salvar cotação'}</button>
      </div>
    </form>
  );
}
