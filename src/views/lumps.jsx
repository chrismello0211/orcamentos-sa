// Orçamentos que a loja mandou só com o valor total (sem preço por item).
// Ficam registrados no orçamento para comparar, mas não entram em soma nenhuma.
import { useEffect, useRef, useState } from 'preact/hooks';
import { useBoard } from '../ctx.js';
import { Dialog, Field, Icon, Segmented, SupplierField, toast } from '../ui/kit.jsx';
import { cents, moneyInput, normalize, parseNumber } from '../lib/format.js';
import { cityTag } from '../lib/places.js';
import { Plus, Receipt, Trash2 } from 'lucide';

const FREIGHT = { incl: 'frete incluso', excl: 'frete à parte' };

export function lumpFreight(l) {
  return FREIGHT[l.freight] || 'frete não informado';
}

/** Faixa na aba de materiais: os valores totais registrados e o botão para registrar outro. */
export function LumpStrip({ d }) {
  const [edit, setEdit] = useState(null); // null | 'new' | id
  const list = d.lumpList;
  const ref = d.withQuote ? d.bestSum : null;
  return (
    <div class={`lumps ${list.length ? '' : 'is-empty'}`}>
      {list.length > 0 && (
        <div class="lumps__head">
          <Icon i={Receipt} size={16} />
          <span>
            <strong>Orçamentos só com valor total</strong>
            <span class="muted"> | ficam à parte, não entram na soma</span>
          </span>
        </div>
      )}
      <div class="lumps__list">
        {list.map((l) => {
          const s = d.suppliers[l.supplierId];
          const diff = ref != null && Number.isFinite(l.amount) ? Math.round(l.amount * 100) - ref : null;
          return (
            <button key={l.id} class="lump" onClick={() => setEdit(l.id)} title="Editar ou excluir">
              <span class="lump__name">
                {s.name}
                {cityTag(s) && <span class="lump__city"> {cityTag(s)}</span>}
              </span>
              <strong class="lump__amount num">{Number.isFinite(l.amount) ? cents(Math.round(l.amount * 100)) : 'sem valor'}</strong>
              <span class="lump__meta">
                {lumpFreight(l)}
                {diff != null && diff !== 0 && (
                  <span class={diff < 0 ? 'lump__less' : 'lump__more'}>
                    {' '}
                    | {cents(Math.abs(diff))} {diff < 0 ? 'abaixo' : 'acima'} do menor preço de cada um
                  </span>
                )}
              </span>
              {l.note && <span class="lump__note">{l.note}</span>}
            </button>
          );
        })}
        <button class="btn btn--ghost btn--sm lumps__add" onClick={() => setEdit('new')}>
          <Icon i={Plus} size={15} />
          {list.length ? 'Outro valor total' : 'Loja mandou só o valor total?'}
        </button>
      </div>
      {edit && <LumpDialog d={d} id={edit === 'new' ? null : edit} close={() => setEdit(null)} />}
    </div>
  );
}

function LumpDialog({ d, id, close }) {
  const { session } = useBoard();
  const a = session.actions;
  const old = id ? d.lumpList.find((l) => l.id === id) : null;
  const oldSup = old ? d.suppliers[old.supplierId] : null;
  const [store, setStore] = useState(oldSup?.name || '');
  const [pickedId, setPickedId] = useState(oldSup?.id || null);
  const [amount, setAmount] = useState(old && Number.isFinite(old.amount) ? moneyInput(old.amount) : '');
  const [freight, setFreight] = useState(old?.freight || '');
  const [note, setNote] = useState(old?.note || '');
  const [error, setError] = useState('');
  const storeRef = useRef(null);
  const amountRef = useRef(null);
  useEffect(() => {
    setTimeout(() => (old ? amountRef : storeRef).current?.focus(), 40);
  }, []);

  const match = (pickedId && d.suppliers[pickedId]) || Object.values(d.suppliers).find((s) => normalize(s.name) === normalize(store));
  const save = (e) => {
    e.preventDefault();
    const name = store.trim();
    if (!name) {
      setError('Informe a loja.');
      storeRef.current?.focus();
      return;
    }
    const n = parseNumber(amount);
    if (!(n > 0)) {
      setError('Informe o valor total do orçamento.');
      amountRef.current?.focus();
      return;
    }
    const supplierId = match ? match.id : a.addSupplier({ name });
    a.saveLump(id, { supplierId, amount: n, freight: freight || null, note });
    toast(id ? 'Valor total atualizado' : `Valor total salvo (${name})`);
    close();
  };
  const remove = () => {
    const undo = a.removeLump(id);
    toast('Valor total excluído', { action: { label: 'Desfazer', fn: undo } });
    close();
  };

  return (
    <Dialog open onClose={close} title={id ? 'Orçamento só com valor total' : 'Loja mandou só o valor total'} size="sm">
      <form class="lump-form" onSubmit={save} noValidate>
        <p class="dialog__text">Para quando a loja manda o preço do pedido todo, sem o valor de cada material. Fica registrado aqui para comparar, mas não entra na soma.</p>
        <Field label="Loja" htmlFor="lump-store">
          <SupplierField
            id="lump-store"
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
              setTimeout(() => amountRef.current?.focus(), 20);
            }}
          />
        </Field>
        <Field label="Valor total do orçamento" htmlFor="lump-amount">
          <div class="affix">
            <span class="affix__pre">R$</span>
            <input
              ref={amountRef}
              id="lump-amount"
              class="input affix__input num"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0,00"
              value={amount}
              onInput={(e) => {
                setAmount(e.currentTarget.value);
                setError('');
              }}
            />
          </div>
        </Field>
        <Field label="O frete está incluso?">
          <Segmented
            label="Frete"
            value={freight}
            onChange={setFreight}
            options={[
              { value: 'incl', label: 'Incluso' },
              { value: 'excl', label: 'À parte' },
              { value: '', label: 'Não informado' },
            ]}
          />
        </Field>
        <Field label="Observação" htmlFor="lump-note" hint="Ex.: não cotou 2 itens, prazo de 10 dias, validade da proposta.">
          <textarea id="lump-note" class="input" rows={2} maxLength={500} value={note} onInput={(e) => setNote(e.currentTarget.value)} />
        </Field>
        {error && (
          <p class="qform__error" role="alert">
            {error}
          </p>
        )}
        <div class="lump-form__actions">
          {id && (
            <button type="button" class="btn btn--ghost btn--danger-text" onClick={remove}>
              <Icon i={Trash2} size={16} />
              Excluir
            </button>
          )}
          <span class="lump-form__gap" />
          <button type="button" class="btn" onClick={close}>
            Cancelar
          </button>
          <button class="btn btn--primary">Salvar</button>
        </div>
      </form>
    </Dialog>
  );
}
