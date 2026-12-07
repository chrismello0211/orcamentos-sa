// Aba "Fornecedores" e o painel de cada loja (contato e condições de compra).
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useBoard, useDerived } from '../ctx.js';
import { useStore } from '../data/store.js';
import { Drawer, Icon, TextField, NumberField, Field, Segmented, toast, confirmAction, colorFor } from '../ui/kit.jsx';
import { money, cents, plural, waLink, telLink, safeUrl, hostOf, normalize, pct, initials } from '../lib/format.js';
import { imageToLogo, imageFromTransfer } from '../lib/image.js';
import { qtyLabel } from '../lib/units.js';
import { supplierStats, storeCost, bestOption, qtyOf } from '../lib/analysis.js';
import { SupplierTerms } from './item-drawer.jsx';
import { Plus, X, Trash2, ExternalLink, MessageCircle, Phone, Store, Truck, TriangleAlert, Mail, MapPin, ImagePlus, Search, BookUser } from 'lucide';

const BULK_LABEL = { yes: 'Sim', partial: 'Em parte', no: 'Não' };
const mapsLink = (address) => (address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}` : null);
const mailLink = (email) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim()) ? `mailto:${String(email).trim()}` : null);

/** Logotipo da loja: o enviado, o ícone do site ou as iniciais. */
export function SupplierLogo({ s, size = 44 }) {
  const [failed, setFailed] = useState(false);
  const host = hostOf(s?.url);
  const style = { width: `${size}px`, height: `${size}px` };
  useEffect(() => setFailed(false), [host]);
  if (s?.logo) return <img class="slogo" src={s.logo} alt="" style={style} />;
  if (host && !failed)
    return (
      <img
        class="slogo slogo--site"
        src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=128`}
        alt=""
        style={style}
        referrerpolicy="no-referrer"
        onLoad={(e) => e.currentTarget.naturalWidth < 32 && setFailed(true)}
        onError={() => setFailed(true)}
      />
    );
  return (
    <span class="slogo slogo--initials" style={{ ...style, '--av': colorFor(s?.name || '?'), fontSize: `${Math.round(size * 0.36)}px` }} aria-hidden="true">
      {initials(s?.name || '?')}
    </span>
  );
}

export function SuppliersView() {
  const { ui } = useBoard();
  const d = useDerived();
  const [query, setQuery] = useState('');
  const stats = useMemo(() => supplierStats({ items: d.itemList, suppliers: d.suppliers, index: d.index }), [d]);
  const list = useMemo(() => {
    const q = normalize(query);
    return [...d.supplierList]
      .filter((s) => !q || normalize([s.name, s.address, s.email, s.payment, s.notes].join(' ')).includes(q))
      .sort((a, b) => (stats.get(b.id)?.quotes || 0) - (stats.get(a.id)?.quotes || 0) || a.name.localeCompare(b.name, 'pt-BR'));
  }, [d, stats, query]);
  const noFreight = d.supplierList.filter((s) => !Number.isFinite(s.freight) && (stats.get(s.id)?.quotes || 0) > 0);

  if (!d.supplierList.length) {
    return (
      <section class="view">
        <div class="empty">
          <div class="empty__icon">
            <Icon i={BookUser} size={28} />
          </div>
          <h2 class="empty__title">O catálogo ainda está vazio</h2>
          <p class="empty__text">
            As lojas entram aqui quando vocês registram a primeira cotação. Também dá para cadastrar antes, com logotipo, contatos, prazo de entrega e forma de pagamento.
          </p>
          <div class="empty__actions">
            <button class="btn btn--primary btn--lg" onClick={() => ui.set({ supplierId: 'new' })}>
              <Icon i={Plus} />
              Cadastrar fornecedor
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section class="view" aria-label="Catálogo de fornecedores">
      <div class="view__head">
        <div>
          <h2 class="h2">Catálogo de fornecedores</h2>
          <p class="view__lede">Contatos e condições de cada empresa. Frete, pedido mínimo e desconto à vista entram na conta de Onde comprar.</p>
        </div>
        <div class="view__tools">
          {d.supplierList.length > 6 && (
            <label class="search search--sm">
              <Icon i={Search} size={16} />
              <input type="search" placeholder="Buscar fornecedor" value={query} onInput={(e) => setQuery(e.currentTarget.value)} aria-label="Buscar fornecedor" />
            </label>
          )}
          <button class="btn btn--primary" onClick={() => ui.set({ supplierId: 'new' })}>
            <Icon i={Plus} />
            Novo fornecedor
          </button>
        </div>
      </div>

      {noFreight.length > 0 && (
        <p class="notice">
          <Icon i={TriangleAlert} size={18} />
          <span>
            Falta o frete de {plural(noFreight.length, 'fornecedor', 'fornecedores')}: {noFreight.map((s) => s.name).join(', ')}. Sem ele, a sugestão de compra considera frete zero.
          </span>
        </p>
      )}

      <div class="catalog">
        {list.map((s) => (
          <SupplierCard key={s.id} s={s} st={stats.get(s.id)} total={d.itemList.length} onOpen={() => ui.set({ supplierId: s.id })} />
        ))}
      </div>
      {!list.length && <p class="tbl__empty">Nenhum fornecedor com essa busca.</p>}
    </section>
  );
}

function SupplierCard({ s, st = { quotes: 0, cheapest: 0, sub: 0, covered: 0 }, total, onOpen }) {
  const wa = waLink(s.phone);
  const tel = telLink(s.phone);
  const site = safeUrl(s.url);
  const mail = mailLink(s.email);
  const maps = mapsLink(s.address);
  const freight = !Number.isFinite(s.freight)
    ? null
    : s.freight === 0
      ? 'Grátis'
      : `${money(s.freight)}${Number.isFinite(s.freeShippingFrom) && s.freeShippingFrom > 0 ? `, grátis acima de ${money(s.freeShippingFrom)}` : ''}`;
  const facts = [
    ['Prazo de entrega', s.leadTime],
    ['Antecedência para pedir', s.orderAdvance],
    ['Pagamento', s.payment],
    ['Grandes quantidades', BULK_LABEL[s.bulk]],
    ['Frete', freight],
    ...(Number.isFinite(s.minOrder) && s.minOrder > 0 ? [['Pedido mínimo', money(s.minOrder)]] : []),
    ...(Number.isFinite(s.discountPct) && s.discountPct > 0 ? [['À vista', `${String(s.discountPct).replace('.', ',')}% de desconto`]] : []),
  ];
  return (
    <article
      class="scard"
      onClick={(e) => {
        if (!e.target.closest('a, button')) onOpen();
      }}
    >
      <header class="scard__head">
        <SupplierLogo s={s} size={52} />
        <div class="scard__title">
          <button class="scard__name" onClick={onOpen}>
            {s.name}
          </button>
          {site && (
            <a class="scard__site" href={site} target="_blank" rel="noopener noreferrer">
              {hostOf(site)}
            </a>
          )}
        </div>
      </header>
      {(s.phone || s.email || s.address) && (
        <ul class="scard__contact">
          {s.phone && (
            <li>
              <Icon i={Phone} size={15} />
              {tel ? <a href={tel}>{s.phone}</a> : <span>{s.phone}</span>}
              {wa && (
                <a class="scard__wa" href={wa} target="_blank" rel="noopener noreferrer">
                  <Icon i={MessageCircle} size={14} />
                  WhatsApp
                </a>
              )}
            </li>
          )}
          {s.email && (
            <li>
              <Icon i={Mail} size={15} />
              {mail ? <a href={mail}>{s.email}</a> : <span>{s.email}</span>}
            </li>
          )}
          {s.address && (
            <li>
              <Icon i={MapPin} size={15} />
              <a href={maps} target="_blank" rel="noopener noreferrer">
                {s.address}
              </a>
            </li>
          )}
        </ul>
      )}
      <dl class="scard__facts">
        {facts.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd class={v ? '' : 'is-empty'}>{v || 'não informado'}</dd>
          </div>
        ))}
      </dl>
      <footer class="scard__stats">
        {st.quotes ? (
          <>
            <span>
              <strong>{st.quotes}</strong> {st.quotes === 1 ? 'cotação' : 'cotações'}
            </span>
            <span>
              mais barata em <strong>{st.cheapest}</strong>
            </span>
            {st.covered > 0 && (
              <span title={`Comprando aqui os ${st.covered} materiais que esta loja cotou`}>
                tudo daqui: <strong class="num">{cents(st.sub)}</strong>
              </span>
            )}
          </>
        ) : (
          <span class="muted">Nenhuma cotação ainda</span>
        )}
      </footer>
    </article>
  );
}

function LogoEditor({ s, save }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const use = async (file) => {
    if (!file) return;
    setBusy(true);
    try {
      const logo = await imageToLogo(file);
      save({ logo });
      toast('Logotipo atualizado');
    } catch {
      toast('Não deu para usar essa imagem. Tente um PNG ou JPG.', { tone: 'bad' });
    } finally {
      setBusy(false);
    }
  };
  // colar a imagem (Ctrl+V) enquanto o painel está aberto
  useEffect(() => {
    const onPaste = (e) => {
      const file = imageFromTransfer(e.clipboardData);
      if (file) {
        e.preventDefault();
        use(file);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [s.id]);
  return (
    <div
      class={`logo-edit ${over ? 'is-over' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        use(imageFromTransfer(e.dataTransfer));
      }}
    >
      <button class="logo-edit__img" onClick={() => input.current?.click()} aria-label="Trocar logotipo" title="Trocar logotipo">
        <SupplierLogo s={s} size={68} />
        <span class="logo-edit__badge">
          <Icon i={ImagePlus} size={14} />
        </span>
      </button>
      <div class="logo-edit__text">
        <div class="logo-edit__btns">
          <button class="btn btn--sm" onClick={() => input.current?.click()} disabled={busy}>
            {busy ? 'Enviando…' : s.logo ? 'Trocar logotipo' : 'Enviar logotipo'}
          </button>
          {s.logo && (
            <button class="btn btn--ghost btn--sm" onClick={() => save({ logo: null })}>
              Remover
            </button>
          )}
        </div>
        <p class="field__hint">Ou copie a imagem do logotipo (no site da empresa, por exemplo) e cole aqui com Ctrl+V.</p>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          use(e.currentTarget.files?.[0]);
          e.currentTarget.value = '';
        }}
      />
    </div>
  );
}

export function SupplierDrawer() {
  const { ui } = useBoard();
  const supplierId = useStore(ui, (s) => s.supplierId);
  const d = useDerived();
  const supplier = supplierId && supplierId !== 'new' ? d.suppliers[supplierId] : null;
  const open = supplierId === 'new' || !!supplier;
  const close = () => ui.set({ supplierId: null });
  useEffect(() => {
    if (supplierId && supplierId !== 'new' && !supplier && Object.keys(d.suppliers).length) close();
  }, [supplierId, supplier]);
  return (
    <Drawer open={open} onClose={close} labelledBy="sup-title" class="drawer--supplier">
      {supplierId === 'new' ? <NewSupplier close={close} /> : supplier && <SupplierPanel key={supplier.id} s={supplier} d={d} close={close} />}
    </Drawer>
  );
}

function NewSupplier({ close }) {
  const { session, ui } = useBoard();
  const d = useDerived();
  const [name, setName] = useState('');
  const dup = Object.values(d.suppliers).find((s) => normalize(s.name) === normalize(name));
  const submit = (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    if (dup) {
      ui.set({ supplierId: dup.id });
      return;
    }
    const id = session.actions.addSupplier({ name: name.trim() });
    toast(`Fornecedor cadastrado (${name.trim()})`);
    ui.set({ supplierId: id });
  };
  return (
    <>
      <header class="drawer__head">
        <h2 id="sup-title" class="h2">
          Novo fornecedor
        </h2>
        <button class="icon-btn" aria-label="Fechar" onClick={close}>
          <Icon i={X} />
        </button>
      </header>
      <form class="drawer__body" onSubmit={submit}>
        <Field label="Nome da empresa" htmlFor="ns-name" hint={dup ? 'Essa empresa já está no catálogo. Continuar abre o cadastro dela.' : 'Depois você completa logotipo, contatos e condições.'}>
          <input id="ns-name" class="input" data-autofocus value={name} maxLength={120} onInput={(e) => setName(e.currentTarget.value)} placeholder="Ex.: Leroy Merlin, Casa do Construtor" />
        </Field>
        <div class="form-actions">
          <button type="button" class="btn btn--ghost" onClick={close}>
            Cancelar
          </button>
          <button class="btn btn--primary" disabled={!name.trim()}>
            {dup ? 'Abrir cadastro' : 'Cadastrar'}
          </button>
        </div>
      </form>
    </>
  );
}

function SupplierPanel({ s, d, close }) {
  const { session, ui } = useBoard();
  const a = session.actions;
  const save = (patch) => a.updateSupplier(s.id, patch);
  const wa = waLink(s.phone);
  const tel = telLink(s.phone);
  const site = safeUrl(s.url);

  const rows = useMemo(() => {
    const out = [];
    for (const it of d.itemList) {
      const opts = d.index.get(it.id) || [];
      const o = opts.find((x) => x.supplierId === s.id);
      if (!o) continue;
      const best = bestOption(opts);
      const valid = opts.filter((x) => x.valid).length;
      out.push({ it, o, best, isBest: o.valid && valid > 1 && best && o.price === best.price, diff: o.valid && best && valid > 1 ? o.price - best.price : null });
    }
    return out;
  }, [d, s.id]);
  const sub = rows.reduce((acc, r) => (r.o.valid ? acc + Math.round(qtyOf(r.it) * Math.round(r.o.price * 100)) : acc), 0);
  const cost = storeCost(sub, s);
  const covered = rows.filter((r) => r.o.valid).length;

  const remove = async () => {
    if (rows.length) {
      const ok = await confirmAction({
        title: `Excluir ${s.name}?`,
        message: `${rows.length === 1 ? 'A cotação deste fornecedor também será apagada' : `As ${rows.length} cotações deste fornecedor também serão apagadas`}, e os materiais marcados para comprar aqui ficam sem loja escolhida.`,
        confirm: 'Excluir fornecedor',
        danger: true,
      });
      if (!ok) return;
    }
    const name = s.name;
    const undo = a.deleteSupplier(s.id);
    close();
    toast(`Fornecedor excluído (${name})`, { action: { label: 'Desfazer', fn: undo } });
  };

  return (
    <>
      <header class="drawer__head">
        <span class="drawer__kicker">
          <Icon i={Store} size={16} />
          Fornecedor
        </span>
        <button class="icon-btn" aria-label="Fechar" onClick={close}>
          <Icon i={X} />
        </button>
      </header>
      <div class="drawer__body">
        <LogoEditor s={s} save={save} />
        <TextField id="sup-title" class="input--title" value={s.name} required maxLength={120} onSave={(v) => save({ name: v })} aria-label="Nome do fornecedor" />

        <h3 class="h3 section-title">Contato</h3>
        <div class="grid2">
          <Field label="WhatsApp ou telefone" htmlFor="sp-phone">
            <TextField id="sp-phone" value={s.phone || ''} inputMode="tel" placeholder="(11) 98765-4321" maxLength={60} onSave={(v) => save({ phone: v })} />
          </Field>
          <Field label="E-mail" htmlFor="sp-email">
            <TextField id="sp-email" value={s.email || ''} inputMode="email" placeholder="vendas@empresa.com.br" maxLength={200} onSave={(v) => save({ email: v })} />
          </Field>
          <Field label="Site ou link" htmlFor="sp-url">
            <TextField id="sp-url" value={s.url || ''} inputMode="url" placeholder="empresa.com.br" maxLength={1000} onSave={(v) => save({ url: v })} />
          </Field>
        </div>
        <Field label="Endereço" htmlFor="sp-address">
          <TextField id="sp-address" value={s.address || ''} placeholder="Rua, número, bairro, cidade" maxLength={500} onSave={(v) => save({ address: v })} />
        </Field>
        {(wa || site || mailLink(s.email) || s.address) && (
          <div class="contact-row">
            {wa && (
              <a class="btn btn--sm" href={wa} target="_blank" rel="noopener noreferrer">
                <Icon i={MessageCircle} size={16} />
                Abrir WhatsApp
              </a>
            )}
            {!wa && tel && (
              <a class="btn btn--sm" href={tel}>
                <Icon i={Phone} size={16} />
                Ligar
              </a>
            )}
            {mailLink(s.email) && (
              <a class="btn btn--sm" href={mailLink(s.email)}>
                <Icon i={Mail} size={16} />
                E-mail
              </a>
            )}
            {s.address && (
              <a class="btn btn--sm" href={mapsLink(s.address)} target="_blank" rel="noopener noreferrer">
                <Icon i={MapPin} size={16} />
                Ver no mapa
              </a>
            )}
            {site && (
              <a class="btn btn--sm" href={site} target="_blank" rel="noopener noreferrer">
                <Icon i={ExternalLink} size={16} />
                {hostOf(site)}
              </a>
            )}
          </div>
        )}

        <h3 class="h3 section-title">
          <Icon i={Truck} size={18} />
          Condições de compra
        </h3>
        <div class="grid2">
          <Field label="Prazo de entrega" htmlFor="sp-lead">
            <TextField id="sp-lead" value={s.leadTime || ''} placeholder="Ex.: 3 dias úteis" maxLength={120} onSave={(v) => save({ leadTime: v })} />
          </Field>
          <Field label="Antecedência mínima para pedir" htmlFor="sp-adv">
            <TextField id="sp-adv" value={s.orderAdvance || ''} placeholder="Ex.: 5 dias antes" maxLength={120} onSave={(v) => save({ orderAdvance: v })} />
          </Field>
          <Field label="Forma de pagamento" htmlFor="sp-pay">
            <TextField id="sp-pay" value={s.payment || ''} placeholder="Ex.: Pix, boleto 28 dias" maxLength={300} onSave={(v) => save({ payment: v })} />
          </Field>
          <div class="field">
            <span class="field__label">Atende grandes quantidades?</span>
            <Segmented
              size="sm"
              label="Atende grandes quantidades"
              value={s.bulk || ''}
              onChange={(v) => save({ bulk: s.bulk === v ? null : v })}
              options={[
                { value: 'yes', label: 'Sim' },
                { value: 'partial', label: 'Em parte' },
                { value: 'no', label: 'Não' },
              ]}
            />
          </div>
          <Field label="Frete" htmlFor="sp-freight" hint="Em branco se não souber; 0 se for grátis.">
            <NumberField id="sp-freight" money prefix="R$" placeholder="—" value={s.freight} onSave={(v) => save({ freight: v })} />
          </Field>
          <Field label="Frete grátis a partir de" htmlFor="sp-free">
            <NumberField id="sp-free" money prefix="R$" placeholder="—" value={s.freeShippingFrom} onSave={(v) => save({ freeShippingFrom: v })} />
          </Field>
          <Field label="Pedido mínimo" htmlFor="sp-min">
            <NumberField id="sp-min" money prefix="R$" placeholder="—" value={s.minOrder} onSave={(v) => save({ minOrder: v })} />
          </Field>
          <Field label="Desconto à vista" htmlFor="sp-disc">
            <NumberField id="sp-disc" suffix="%" placeholder="—" value={s.discountPct} onSave={(v) => save({ discountPct: v == null ? null : Math.min(v, 100) })} />
          </Field>
        </div>
        <Field label="Observações" htmlFor="sp-notes">
          <TextField id="sp-notes" multiline value={s.notes || ''} placeholder="Endereço, vendedor, horário…" maxLength={5000} onSave={(v) => save({ notes: v })} />
        </Field>

        <section class="sup-quotes">
          <div class="quotes__head">
            <h3 class="h3">
              Cotações desta loja <span class="muted">{rows.length || ''}</span>
            </h3>
          </div>
          {rows.length ? (
            <>
              <ul class="mini-list">
                {rows.map(({ it, o, isBest, diff }) => (
                  <li key={it.id}>
                    <button class="mini-row" onClick={() => ui.set({ supplierId: null, itemId: it.id })}>
                      <span class="mini-row__name">
                        {it.name}
                        <span class="muted"> {qtyLabel(qtyOf(it), it.unit)}</span>
                      </span>
                      <span class="mini-row__price num">
                        <span class={isBest ? 'marker' : ''}>{Number.isFinite(o.price) ? money(o.price) : '—'}</span>
                        {!o.valid && <span class="tag tag--bad">Em falta</span>}
                        {diff > 0 && <span class="mini-row__diff">+{pct(diff / (o.price - diff))}</span>}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              <div class="sup-total">
                <div>
                  <span class="muted">Comprando aqui tudo que foi cotado</span>
                  <span class="muted">
                    {covered} de {d.itemList.length} materiais
                  </span>
                </div>
                <dl class="costs">
                  <dt>Produtos</dt>
                  <dd class="num">{cents(cost.sub)}</dd>
                  {cost.discount > 0 && (
                    <>
                      <dt>Desconto à vista ({String(s.discountPct).replace('.', ',')}%)</dt>
                      <dd class="num">−{cents(cost.discount)}</dd>
                    </>
                  )}
                  <dt>Frete</dt>
                  <dd class="num">{!cost.freightKnown ? 'não informado' : cost.freight === 0 ? 'grátis' : cents(cost.freight)}</dd>
                  <dt class="costs__total">Total</dt>
                  <dd class="costs__total num">{cents(cost.total)}</dd>
                </dl>
                {!cost.minOk && <p class="qform__note">Abaixo do pedido mínimo: faltam {cents(cost.toMinOrder)}.</p>}
              </div>
            </>
          ) : (
            <p class="muted">Nenhuma cotação registrada para esta loja ainda.</p>
          )}
        </section>
      </div>
      <footer class="drawer__foot">
        <button class="btn btn--ghost btn--danger-text" onClick={remove}>
          <Icon i={Trash2} size={17} />
          Excluir fornecedor
        </button>
      </footer>
    </>
  );
}
