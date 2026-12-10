// Aba "Fornecedores" e o painel de cada loja (contato e condições de compra).
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useBoard, useDerived, useWorkspace } from '../ctx.js';
import { useStore } from '../data/store.js';
import { Drawer, Icon, TextField, NumberField, Field, Segmented, toast, confirmAction, colorFor } from '../ui/kit.jsx';
import { money, cents, plural, waLink, telLink, safeUrl, hostOf, normalize, pct, initials, relTime } from '../lib/format.js';
import { imageToLogo, imageFromTransfer } from '../lib/image.js';
import { qtyLabel, unitShort } from '../lib/units.js';
import { storeCost, bestOption, qtyOf } from '../lib/analysis.js';
import { supplierCity, cityFromAddress, dimensionOptions, sectorOptions } from '../lib/places.js';
import { SupplierTerms } from './item-drawer.jsx';
import { Plus, X, Trash2, ExternalLink, MessageCircle, Phone, Store, Truck, TriangleAlert, Mail, MapPin, ImagePlus, Search, BookUser, Tag } from 'lucide';

const BULK_LABEL = { yes: 'Sim', partial: 'Em parte', no: 'Não' };
const mapsLink = (address) => (address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}` : null);
const mailLink = (email) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim()) ? `mailto:${String(email).trim()}` : null);

/** Logotipo da loja: o enviado, o ícone do site ou as iniciais. */
export function SupplierLogo({ s, size = 44 }) {
  // guarda para qual site o ícone falhou (trocar o site tenta de novo)
  const [failedHost, setFailedHost] = useState(null);
  const host = hostOf(s?.url);
  const style = { width: `${size}px`, height: `${size}px` };
  if (s?.logo) return <img class="slogo" src={s.logo} alt="" style={style} />;
  if (host && failedHost !== host)
    return (
      <img
        key={host}
        class="slogo slogo--site"
        src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=128`}
        alt=""
        style={style}
        referrerpolicy="no-referrer"
        onLoad={(e) => e.currentTarget.naturalWidth < 32 && setFailedHost(host)}
        onError={() => setFailedHost(host)}
      />
    );
  return (
    <span class="slogo slogo--initials" style={{ ...style, '--av': colorFor(s?.name || '?'), fontSize: `${Math.round(size * 0.36)}px` }} aria-hidden="true">
      {initials(s?.name || '?')}
    </span>
  );
}

/** Números de cada loja a partir da lista geral (último preço de cada material). */
export function catalogStats(materialList, suppliers) {
  const stats = new Map(Object.keys(suppliers).map((id) => [id, { priced: 0, cheapest: 0, lastAt: 0 }]));
  for (const m of materialList) {
    const prices = Object.entries(m.prices || {}).filter(([sid, p]) => suppliers[sid] && Number.isFinite(p?.price) && p.price > 0);
    if (!prices.length) continue;
    const min = Math.min(...prices.map(([, p]) => p.price));
    for (const [sid, p] of prices) {
      const st = stats.get(sid);
      st.priced++;
      if (prices.length > 1 && p.price === min) st.cheapest++;
      if ((p.at || 0) > st.lastAt) st.lastAt = p.at || 0;
    }
  }
  return stats;
}

export function SuppliersView() {
  const { ui } = useBoard();
  const w = useWorkspace();
  const [query, setQuery] = useState('');
  const [dim, setDim] = useState('');
  const [sector, setSector] = useState('');
  const [onlySA, setOnlySA] = useState(false);
  const stats = useMemo(() => catalogStats(w.materialList, w.suppliers), [w.materialList, w.suppliers]);
  const countBy = (list, key) => {
    const count = new Map();
    for (const s of list) if (s[key]) count.set(s[key], (count.get(s[key]) || 0) + 1);
    return [...count.entries()].sort((a, b) => a[0].localeCompare(b[0], 'pt-BR'));
  };
  const dims = useMemo(() => countBy(w.supplierList, 'dimension'), [w.supplierList]);
  // setores aparecem quando uma dimensão está escolhida
  const sectors = useMemo(() => (dim ? countBy(w.supplierList.filter((s) => s.dimension === dim), 'sector') : []), [w.supplierList, dim]);
  const saCount = w.supplierList.filter((s) => s.deliversSA).length;
  useEffect(() => {
    if (dim && !dims.some(([k]) => k === dim)) setDim('');
    if (sector && !sectors.some(([k]) => k === sector)) setSector('');
  }, [dims, sectors]);
  const list = useMemo(() => {
    const q = normalize(query);
    return [...w.supplierList]
      .filter(
        (s) =>
          (!dim || s.dimension === dim) &&
          (!sector || s.sector === sector) &&
          (!onlySA || s.deliversSA) &&
          (!q || normalize([s.name, supplierCity(s), s.dimension, s.sector, s.address, s.email, s.payment, s.notes].join(' ')).includes(q)),
      )
      .sort((a, b) => (stats.get(b.id)?.priced || 0) - (stats.get(a.id)?.priced || 0) || a.name.localeCompare(b.name, 'pt-BR'));
  }, [w.supplierList, stats, query, dim, sector, onlySA]);

  if (!w.supplierList.length) {
    return (
      <section class="view">
        <div class="empty">
          <div class="empty__icon">
            <Icon i={BookUser} size={28} />
          </div>
          <h2 class="empty__title">O catálogo ainda está vazio</h2>
          <p class="empty__text">
            As lojas entram aqui quando vocês registram a primeira cotação. Também dá para cadastrar antes, com logotipo, contatos, dimensão ou setor, prazo de entrega e forma de pagamento.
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
          <p class="view__lede">Contatos e condições de cada empresa, valendo para todos os orçamentos. Frete, pedido mínimo e desconto à vista entram na conta de Onde comprar.</p>
        </div>
        <button class="btn btn--primary" onClick={() => ui.set({ supplierId: 'new' })}>
          <Icon i={Plus} />
          Novo fornecedor
        </button>
      </div>

      {(w.supplierList.length > 4 || dims.length > 0 || saCount > 0) && (
        <div class="toolbar">
          <label class="search">
            <Icon i={Search} size={17} />
            <input type="search" placeholder="Buscar fornecedor ou cidade" value={query} onInput={(e) => setQuery(e.currentTarget.value)} aria-label="Buscar fornecedor ou cidade" />
            {query && (
              <button class="icon-btn icon-btn--sm" aria-label="Limpar busca" onClick={() => setQuery('')}>
                <Icon i={X} size={15} />
              </button>
            )}
          </label>
          {(dims.length > 0 || saCount > 0) && (
            <div class="filters" role="group" aria-label="Filtrar por dimensão">
              <button
                class={`fchip ${!dim && !onlySA ? 'is-on' : ''}`}
                aria-pressed={!dim && !onlySA}
                onClick={() => {
                  setDim('');
                  setSector('');
                  setOnlySA(false);
                }}
              >
                Todos
                <span class="fchip__n">{w.supplierList.length}</span>
              </button>
              {dims.map(([k, n]) => (
                <button
                  key={k}
                  class={`fchip ${dim === k ? 'is-on' : ''}`}
                  aria-pressed={dim === k}
                  onClick={() => {
                    setDim(dim === k ? '' : k);
                    setSector('');
                  }}
                >
                  {k}
                  <span class="fchip__n">{n}</span>
                </button>
              ))}
              {saCount > 0 && (
                <button class={`fchip ${onlySA ? 'is-on' : ''}`} aria-pressed={onlySA} onClick={() => setOnlySA(!onlySA)}>
                  <Icon i={Truck} size={14} />
                  Entrega no SA
                  <span class="fchip__n">{saCount}</span>
                </button>
              )}
            </div>
          )}
          {sectors.length > 0 && (
            <div class="filters filters--sub" role="group" aria-label={`Setores de ${dim}`}>
              <span class="filters__label">Setor</span>
              {sectors.map(([k, n]) => (
                <button key={k} class={`fchip fchip--sm ${sector === k ? 'is-on' : ''}`} aria-pressed={sector === k} onClick={() => setSector(sector === k ? '' : k)}>
                  {k}
                  <span class="fchip__n">{n}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div class="catalog">
        {list.map((s) => (
          <SupplierCard key={s.id} s={s} st={stats.get(s.id)} onOpen={() => ui.set({ supplierId: s.id })} />
        ))}
      </div>
      {!list.length && <p class="tbl__empty">Nenhum fornecedor com esse filtro.</p>}
    </section>
  );
}

function SupplierCard({ s, st = { priced: 0, cheapest: 0, lastAt: 0 }, onOpen }) {
  const wa = waLink(s.phone);
  const tel = telLink(s.phone);
  const site = safeUrl(s.url);
  const mail = mailLink(s.email);
  const maps = mapsLink(s.address);
  const city = supplierCity(s);
  const freight = !Number.isFinite(s.freight)
    ? s.freightTBD
      ? 'A negociar'
      : null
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
          {city && (
            <span class="scard__city" title="Cidade da loja">
              <Icon i={MapPin} size={14} />
              {city}
            </span>
          )}
          {site && (
            <a class="scard__site" href={site} target="_blank" rel="noopener noreferrer">
              {hostOf(site)}
            </a>
          )}
          {(s.dimension || s.sector || s.deliversSA) && (
            <span class="scard__tags">
              {(s.dimension || s.sector) && (
                <span class="scard__sector" title={[s.dimension && `Dimensão: ${s.dimension}`, s.sector && `Setor: ${s.sector}`].filter(Boolean).join('. ')}>
                  <Icon i={Tag} size={13} />
                  <span>
                    {s.dimension}
                    {s.dimension && s.sector && <span class="scard__sep" aria-hidden="true">›</span>}
                    {s.sector}
                  </span>
                </span>
              )}
              {s.deliversSA && (
                <span class="scard__sector scard__sa">
                  <Icon i={Truck} size={13} />
                  <span>Entrega no SA</span>
                </span>
              )}
            </span>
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
        {st.priced ? (
          <>
            <span>
              <strong>{st.priced}</strong> {st.priced === 1 ? 'material com preço' : 'materiais com preço'}
            </span>
            {st.cheapest > 0 && (
              <span>
                mais barata em <strong>{st.cheapest}</strong>
              </span>
            )}
            {st.lastAt > 0 && <span class="muted">última cotação {relTime(st.lastAt)}</span>}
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
  const { ui, session } = useBoard();
  const supplierId = useStore(ui, (s) => s.supplierId);
  const d = useDerived();
  // Novo fornecedor: o cadastro inteiro já aberto; ele é criado quando ganha nome, com o que
  // já tiver sido preenchido, e o painel continua o mesmo (sem perder o campo em que se está).
  const [draft, setDraft] = useState(null);
  const fromNew = useRef(null);
  const isNew = supplierId === 'new';
  useEffect(() => {
    if (isNew) {
      setDraft({ id: null, name: '' });
      fromNew.current = null;
    }
  }, [isNew]);
  const supplier = supplierId && !isNew ? d.suppliers[supplierId] : null;
  const justCreated = !!supplierId && supplierId === fromNew.current;
  const s = isNew ? draft : supplier || (justCreated ? draft : null);
  const open = isNew || !!s;
  const close = () => ui.set({ supplierId: null });
  useEffect(() => {
    if (supplierId && !isNew && !supplier && !justCreated && Object.keys(d.suppliers).length) close();
  }, [supplierId, supplier]);
  const dupOf = (name) => (name ? Object.values(d.suppliers).find((x) => normalize(x.name) === normalize(name)) : null);
  const draftSave = (patch) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    const name = (next.name || '').trim();
    if (!name || dupOf(name)) return;
    const { id: _none, ...data } = next;
    const id = session.actions.addSupplier({ ...data, name });
    fromNew.current = id;
    toast(`Fornecedor cadastrado (${name})`);
    ui.set({ supplierId: id });
  };
  return (
    <Drawer open={open} onClose={close} labelledBy="sup-title" class="drawer--supplier">
      {s && (
        <SupplierPanel
          key={isNew || justCreated ? 'new' : s.id}
          s={s}
          d={d}
          close={close}
          draftSave={isNew ? draftSave : null}
          dup={isNew ? dupOf((draft?.name || '').trim()) : null}
        />
      )}
    </Drawer>
  );
}

function SupplierPanel({ s, d, close, draftSave = null, dup = null }) {
  const isNew = !!draftSave;
  const { session, ui } = useBoard();
  const w = useWorkspace();
  const a = session.actions;
  const [showAll, setShowAll] = useState(false);
  const dimOpts = useMemo(() => dimensionOptions(w.supplierList), [w.supplierList]);
  const secOpts = useMemo(() => sectorOptions(s.dimension, w.supplierList), [w.supplierList, s.dimension]);
  const addrCity = cityFromAddress(s.address);
  const recent = useMemo(
    () =>
      w.materialList
        .map((m) => ({ m, p: m.prices?.[s.id] }))
        .filter(({ p }) => Number.isFinite(p?.price) && p.price > 0)
        .map(({ m, p }) => {
          const others = Object.entries(m.prices || {}).filter(([sid, q]) => sid !== s.id && w.suppliers[sid] && Number.isFinite(q?.price) && q.price > 0);
          const min = Math.min(...others.map(([, q]) => q.price));
          return { m, p, isBest: others.length > 0 && p.price <= min, diff: others.length && p.price > min ? p.price - min : 0, min };
        })
        .sort((x, y) => (y.p.at || 0) - (x.p.at || 0)),
    [w.materialList, w.suppliers, s.id],
  );
  const save = draftSave || ((patch) => a.updateSupplier(s.id, patch));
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
    if (rows.length || recent.length) {
      const ok = await confirmAction({
        title: `Excluir ${s.name}?`,
        message: 'Ele sai do catálogo, as cotações dele deixam de contar em todos os orçamentos e os materiais marcados para comprar aqui ficam sem loja escolhida.',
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
          {isNew ? 'Novo fornecedor' : 'Fornecedor'}
        </span>
        <button class="icon-btn" aria-label="Fechar" onClick={close}>
          <Icon i={X} />
        </button>
      </header>
      <div class="drawer__body">
        <LogoEditor s={s} save={save} />
        <TextField
          id="sup-title"
          class="input--title"
          value={s.name}
          required
          maxLength={120}
          placeholder={isNew ? 'Nome da empresa' : undefined}
          data-autofocus={isNew ? true : undefined}
          onSave={(v) => save({ name: v })}
          aria-label="Nome do fornecedor"
        />
        {isNew &&
          (dup ? (
            <p class="newsup-dup" role="alert">
              Essa empresa já está no catálogo.
              <button class="btn btn--sm" onClick={() => ui.set({ supplierId: dup.id })}>
                Abrir o cadastro dela
              </button>
            </p>
          ) : (
            <p class="field__hint">Comece pelo nome: o cadastro é salvo assim que ele estiver preenchido.</p>
          ))}
        <div class="grid2">
          <Field label="Cidade" htmlFor="sp-city" hint={!s.city && addrCity ? `Sem preencher, vale a do endereço: ${addrCity}.` : 'Aparece ao lado do nome na hora de escolher a loja.'}>
            <TextField id="sp-city" value={s.city || ''} placeholder={addrCity || 'Ex.: Olinda'} maxLength={120} onSave={(v) => save({ city: v })} />
          </Field>
          <div class="field">
            <span class="field__label">Entrega no SA?</span>
            <label class={`toggle ${s.deliversSA ? 'is-on' : ''}`}>
              <input type="checkbox" checked={!!s.deliversSA} onChange={(e) => save({ deliversSA: e.currentTarget.checked })} />
              <Icon i={Truck} size={16} />
              Entrega no SA
            </label>
          </div>
          {/* salvar os dois juntos grava o cadastro antigo (um campo só) já separado */}
          <Field label="Dimensão" htmlFor="sp-dim" hint="Ex.: Estrutura. No catálogo dá para filtrar por aqui.">
            <TextField id="sp-dim" value={s.dimension || ''} list="dim-list" placeholder="Ex.: Estrutura" maxLength={120} onSave={(v) => save({ dimension: v, sector: s.sector || '' })} />
            <datalist id="dim-list">
              {dimOpts.map((x) => (
                <option key={x} value={x} />
              ))}
            </datalist>
          </Field>
          <Field label="Setor" htmlFor="sp-sector" hint={secOpts.length ? 'Toque no campo para ver os setores desta dimensão.' : 'Ex.: Telhas metálicas, Madeireiras, Vidros.'}>
            <TextField id="sp-sector" value={s.sector || ''} list="sector-list" placeholder={secOpts[0]?.[0] ? `Ex.: ${secOpts[0][0]}` : 'Ex.: Telhas metálicas'} maxLength={120} onSave={(v) => save({ sector: v, dimension: s.dimension || '' })} />
            <datalist id="sector-list">
              {secOpts.map(([x, hint]) => (
                <option key={x} value={x} label={hint || undefined} />
              ))}
            </datalist>
          </Field>
        </div>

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
          <Field label="Frete" htmlFor="sp-freight" hint={s.freightTBD ? 'Quando acertarem o valor, é só digitar.' : 'Em branco se não souber; 0 se for grátis.'}>
            <NumberField
              id="sp-freight"
              money
              prefix="R$"
              placeholder={s.freightTBD ? 'a negociar' : '—'}
              value={s.freight}
              onSave={(v) => save(v == null ? { freight: null } : { freight: v, freightTBD: false })}
            />
            <label class={`toggle toggle--sm ${s.freightTBD ? 'is-on' : ''}`}>
              <input type="checkbox" checked={!!s.freightTBD} onChange={(e) => save(e.currentTarget.checked ? { freightTBD: true, freight: null } : { freightTBD: false })} />
              A negociar
            </label>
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

        {d.budget && !isNew && (
        <section class="sup-quotes">
          <div class="quotes__head">
            <h3 class="h3">
              Cotações em {d.budget.name} <span class="muted">{rows.length || ''}</span>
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
                  <dd class="num">{cost.freightTBD ? 'a negociar' : !cost.freightKnown ? 'não informado' : cost.freight === 0 ? 'grátis' : cents(cost.freight)}</dd>
                  <dt class="costs__total">Total</dt>
                  <dd class="costs__total num">{cents(cost.total)}</dd>
                </dl>
                {!cost.minOk && <p class="qform__note">Abaixo do pedido mínimo: faltam {cents(cost.toMinOrder)}.</p>}
              </div>
            </>
          ) : (
            <p class="muted">Nenhuma cotação desta loja neste orçamento.</p>
          )}
        </section>
        )}

        {!isNew && (
        <section class="sup-quotes">
          <div class="quotes__head">
            <h3 class="h3">
              Últimos preços desta loja <span class="muted">{recent.length || ''}</span>
            </h3>
            {recent.length > 0 && <span class="quotes__hint">da lista geral, todos os orçamentos</span>}
          </div>
          {recent.length ? (
            <>
              <ul class="mini-list">
                {(showAll ? recent : recent.slice(0, 12)).map(({ m, p, isBest, diff, min }) => (
                  <li key={m.id}>
                    <button class="mini-row" onClick={() => ui.set({ supplierId: null, materialId: m.id })}>
                      <span class="mini-row__name">
                        {m.name}
                        <span class="muted"> {p.at ? relTime(p.at) : ''}</span>
                      </span>
                      <span class="mini-row__price num">
                        <span class={isBest ? 'marker' : ''}>{money(p.price)}</span>
                        <span class="muted">/{unitShort(m.unit || 'un')}</span>
                        {diff > 0 && <span class="mini-row__diff">+{pct(diff / min)}</span>}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {recent.length > 12 && (
                <button class="linklike show-all" onClick={() => setShowAll((v) => !v)}>
                  {showAll ? 'Mostrar menos' : `Mostrar todos (${recent.length})`}
                </button>
              )}
            </>
          ) : (
            <p class="muted">Nenhum preço desta loja ainda. Os preços aparecem aqui conforme vocês cotam materiais nos orçamentos.</p>
          )}
        </section>
        )}
      </div>
      {!isNew && (
        <footer class="drawer__foot">
          <button class="btn btn--ghost btn--danger-text" onClick={remove}>
            <Icon i={Trash2} size={17} />
            Excluir fornecedor
          </button>
        </footer>
      )}
    </>
  );
}
