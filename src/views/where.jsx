// Aba "Onde comprar": combina preço, frete, pedido mínimo e número de lojas.
import { useMemo, useState, useEffect } from 'preact/hooks';
import { useBoard, useDerived } from '../ctx.js';
import { Icon, NumberField, toast, confirmAction } from '../ui/kit.jsx';
import { money, cents, plural, joinPt, dateStr } from '../lib/format.js';

const freightText = (c) => (c.freightTBD ? 'a negociar' : !c.freightKnown ? 'não informado' : c.freight === 0 ? 'grátis' : cents(c.freight));

/** De onde veio o frete quando não é o do cadastro da loja. */
function freightSource(d, supplierId) {
  const s = d.costSuppliers?.[supplierId];
  if (!s?.freightFrom) return '';
  const doc = s.freightDocId ? d.docs?.[s.freightDocId] : null;
  return doc?.number ? ` (do orçamento nº ${doc.number})` : s.freightFrom === 'doc' ? ' (do orçamento lido)' : ' (deste orçamento)';
}
import { qtyLabel, unitShort } from '../lib/units.js';
import { optimize, planFromDecisions, qtyOf, toCents, overApproved } from '../lib/analysis.js';
import { nameWithCity, cityTag } from '../lib/places.js';
import { SupName } from '../ui/supname.jsx';
import { ApprovalNote } from './materials.jsx';
import { exportExcel } from '../lib/export-lazy.js';
import { budgetHref } from '../routes.js';
import { LumpStrip } from './lumps.jsx';
import { Check, FileSpreadsheet, Printer, TriangleAlert, Store, PackageCheck, Info, Copy, ShieldAlert } from 'lucide';

export function WhereView() {
  const { session, ui, boardId } = useBoard();
  const d = useDerived();
  const extra = d.board?.extraOrderCost || 0;
  const result = useMemo(() => optimize({ items: d.itemList, suppliers: d.costSuppliers, index: d.index, extraOrderCost: extra }), [d, extra]);
  const plan = useMemo(() => planFromDecisions({ items: d.itemList, suppliers: d.costSuppliers, index: d.index, tolerancePct: d.apTol }), [d]);
  const isSA = d.site === 'SA';
  const complete = result.perK.filter((o) => o.complete);
  const recK = result.recommended?.used ?? null;
  const [selK, setSelK] = useState(recK);
  useEffect(() => setSelK(recK), [recK, extra]);
  const selected = complete.find((o) => o.k === selK) || result.recommended;
  const isRecK = (k) => k === recK;
  const name = (id) => d.suppliers[id]?.name || 'Loja';

  if (!d.itemList.length || !result.recommended) {
    return (
      <section class="view">
        <div class="empty">
          <div class="empty__icon">
            <Icon i={Store} size={28} />
          </div>
          <h2 class="empty__title">{d.itemList.length ? 'Ainda não há preços para comparar' : 'Ainda não há materiais'}</h2>
          <p class="empty__text">
            {d.itemList.length
              ? 'Assim que vocês registrarem as cotações, aqui aparece a combinação de lojas que sai mais barata, já contando frete e pedido mínimo.'
              : 'Comece pela lista de materiais deste orçamento. Depois de cotar, aqui aparece onde vale a pena comprar cada coisa.'}
          </p>
          <div class="empty__actions">
            <a class="btn btn--primary" href={budgetHref(boardId, d.budget?.id)}>
              Ir para materiais e cotações
            </a>
          </div>
        </div>
      </section>
    );
  }

  const cheapest = result.cheapest;
  const maxTotal = Math.max(...complete.map((o) => o.total), 1);
  const singleBest = result.perK.find((o) => o.k === 1);
  const isRec = isRecK(selected.used);
  const changes = Object.entries(selected.assignment).filter(([itemId, sid]) => d.items[itemId]?.decision !== sid);
  const overwrites = changes.filter(([itemId]) => d.items[itemId]?.decision).length;

  const apply = async () => {
    if (!changes.length) {
      toast('Essas escolhas já estão no plano');
      return;
    }
    if (overwrites > 0) {
      const ok = await confirmAction({
        title: 'Trocar as lojas escolhidas?',
        message: `${plural(overwrites, 'material já tem', 'materiais já têm')} outra loja escolhida e ${overwrites === 1 ? 'vai' : 'vão'} mudar. Dá para desfazer logo em seguida.`,
        confirm: 'Usar esta combinação',
      });
      if (!ok) return;
    }
    const { changed, undo } = session.actions.applyAssignment(selected.assignment);
    toast(`Plano atualizado em ${plural(changed, 'material', 'materiais')}`, { action: { label: 'Desfazer', fn: undo } });
    document.getElementById('plano')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const diffVsCheapest = selected.total - cheapest.total;
  // REC: a combinação mostrada passa do limite da compra
  const recOver = d.rules.limitCents != null && selected.total > d.rules.limitCents;

  return (
    <section class="view where" aria-label="Onde comprar">
      {d.lumpList.length > 0 && <LumpStrip d={d} />}
      <div class="where__top">
        <div class="suggest">
          <p class="suggest__kicker">{isRec ? 'Sugestão' : `Combinação com ${plural(selected.used, 'loja', 'lojas')}`}</p>
          <h2 class="suggest__title">
            Comprar em {plural(selected.used, 'loja', 'lojas')} sai por <span class="suggest__total marker num">{cents(selected.total)}</span>
          </h2>
          <p class="suggest__sub">
            {selected.unknownFreight > 0 ? 'Inclui o frete e os descontos informados.' : 'Já inclui frete e desconto à vista.'}{' '}
            {selected.used < cheapest.used && diffVsCheapest > 0 && (
              <>
                Espalhar cada item na loja mais barata daria {cents(cheapest.total)}, só {cents(diffVsCheapest)} a menos, e em {plural(cheapest.used, 'loja', 'lojas')}.
              </>
            )}
            {selected.used < cheapest.used && diffVsCheapest <= 0 && (
              <>
                Sai mais barato até do que espalhar cada item na loja mais barata ({cents(cheapest.total)} em {plural(cheapest.used, 'loja', 'lojas')}), por causa do frete.
              </>
            )}
            {selected.used >= cheapest.used && selected.total <= cheapest.total && <>Aqui cada material já está na loja mais barata.</>}
            {selected.used >= cheapest.used && selected.total > cheapest.total && (
              <>Comprar cada item na loja mais barata sai por {cents(cheapest.total)}.</>
            )}
          </p>
          <ul class="suggest__stores">
            {selected.stores.map((st) => (
              <li key={st.supplierId} class="store-chip">
                <span class="store-chip__name">
                  <SupName s={d.suppliers[st.supplierId]} sa={isSA} />
                </span>
                <span class="store-chip__meta">
                  {plural(st.count, 'item', 'itens')}, <span class="num">{cents(st.total)}</span>
                  {st.freightKnown ? `, frete ${freightText(st)}${freightSource(d, st.supplierId)}` : st.freightTBD ? ', frete a negociar' : ''}
                </span>
                {!st.minOk && <span class="tag tag--bad">abaixo do mínimo</span>}
              </li>
            ))}
          </ul>
          <div class="suggest__actions">
            <button class="btn btn--primary btn--lg" onClick={apply}>
              <Icon i={Check} />
              Usar esta combinação
            </button>
            <span class="suggest__hint">Marca a loja de cada material no plano abaixo. Depois dá para trocar item por item.</span>
          </div>
          {(result.missing.length > 0 || selected.unknownFreight > 0 || !result.exact || result.forcedAuth.length > 0 || result.avoidedAuth > 0 || recOver) && (
            <ul class="suggest__warns">
              {recOver && (
                <li class="is-bad">
                  <Icon i={ShieldAlert} size={16} />
                  Passa de {money(d.rules.recLimit)}: no REC, esta compra vai precisar de aprovação.
                </li>
              )}
              {result.forcedAuth.length > 0 && (
                <li class="is-bad">
                  <Icon i={ShieldAlert} size={16} />
                  {result.forcedAuth.length === 1
                    ? `${result.forcedAuth[0].name} só tem preço acima do aprovado + ${d.tolerance}%: vai precisar de autorização.`
                    : `${result.forcedAuth.length} materiais só têm preço acima do aprovado + ${d.tolerance}%: vão precisar de autorização.`}
                </li>
              )}
              {result.avoidedAuth > 0 && (
                <li>
                  <Icon i={Info} size={16} />
                  Em {plural(result.avoidedAuth, 'material', 'materiais')}, a sugestão deixou de lado preços que passariam do limite, porque havia opção dentro dele.
                </li>
              )}
              {result.missing.length > 0 && (
                <li>
                  <Icon i={TriangleAlert} size={16} />
                  {plural(result.missing.length, 'material ainda sem cotação não entra', 'materiais ainda sem cotação não entram')} na conta.
                </li>
              )}
              {selected.unknownFreight > 0 && (
                <li>
                  <Icon i={Info} size={16} />
                  {plural(selected.unknownFreight, 'loja ainda não tem', 'lojas ainda não têm')} valor de frete (não informado ou a negociar). A conta considera frete zero para elas.
                </li>
              )}
              {!result.exact && (
                <li>
                  <Icon i={Info} size={16} />
                  Com muitas lojas, a conta usa uma aproximação muito boa, mas não testa todas as combinações.
                </li>
              )}
            </ul>
          )}
        </div>

        <div class="stores-chart">
          <h3 class="h3">Quantas lojas valem a pena?</h3>
          <p class="stores-chart__lede">Total de cada opção com tudo cotado, frete incluído. Toque numa linha para ver a combinação.</p>
          <ol class="bars">
            {complete.map((o, i) => {
              const prev = complete[i - 1];
              const delta = prev ? o.total - prev.total : null;
              const on = o.k === selected.used;
              return (
                <li key={o.k}>
                  <button class={`bar ${on ? 'is-on' : ''} ${isRecK(o.k) ? 'is-rec' : ''}`} onClick={() => setSelK(o.k)} aria-pressed={on} title={joinPt(o.stores.map((s) => name(s.supplierId)))}>
                    <span class="bar__label">{plural(o.k, 'loja', 'lojas')}</span>
                    <span class="bar__track">
                      <span class="bar__fill" style={{ width: `${Math.max(4, (o.total / maxTotal) * 100)}%` }} />
                    </span>
                    <span class="bar__value num">{cents(o.total)}</span>
                    <span class="bar__delta num">
                      {isRecK(o.k) ? <span class="tag tag--rec">sugestão</span> : delta != null ? (delta < 0 ? `−${cents(-delta)}` : `+${cents(delta)}`) : ''}
                    </span>
                    <span class="bar__stores">{joinPt(o.stores.map((s) => name(s.supplierId)))}</span>
                  </button>
                </li>
              );
            })}
          </ol>
          {singleBest && !singleBest.complete && (
            <p class="stores-chart__note">
              Nenhuma loja sozinha tem tudo. A que mais cobre é {name(singleBest.stores[0]?.supplierId)}, com {singleBest.covered} de {result.full} materiais.
            </p>
          )}
          <div class="extra-cost">
            <label for="extra-cost">Cada loja a mais custa</label>
            <NumberField id="extra-cost" money prefix="R$" value={extra || 0} allowEmpty={false} onSave={(v) => session.actions.updateBoard({ extraOrderCost: v || 0 })} />
            <p class="field__hint">Use para pesar o trabalho de buscar em mais um lugar (deslocamento, tempo). Vale para todos os orçamentos.</p>
            {isSA ? (
              <>
                <label for="tolerance">Tolerância sobre o aprovado</label>
                <NumberField id="tolerance" suffix="%" value={d.tolerance} allowEmpty={false} onSave={(v) => session.actions.updateBoard({ tolerancePct: v ?? 10 })} />
                <p class="field__hint">Até esse percentual acima do valor aprovado, pode comprar sem pedir autorização. Vale para todos os orçamentos do SA.</p>
              </>
            ) : (
              <>
                <label for="rec-limit">No REC, precisa de aprovação acima de</label>
                <NumberField id="rec-limit" money prefix="R$" value={d.rules.recLimit} allowEmpty={false} onSave={(v) => session.actions.updateBoard({ recLimit: v ?? 700 })} />
                <p class="field__hint">Total da compra, com frete. Vale para todos os orçamentos do REC.</p>
              </>
            )}
          </div>
        </div>
      </div>

      <Plan plan={plan} d={d} />
    </section>
  );
}

/** REC: a compra toda passa do limite e precisa de aprovação. */
function RecBox({ plan, d }) {
  const { ui } = useBoard();
  const p = d.purchase;
  const limit = d.rules.recLimit;
  const copy = async () => {
    const lines = plan.groups.map((g) => `• ${nameWithCity(d.suppliers[g.supplierId])}: ${plural(g.rows.length, 'item', 'itens')}, ${cents(g.total)}${g.freight ? ` (com frete de ${cents(g.freight)})` : ''}`);
    const excess = p.projected - Math.round(limit * 100);
    const text = [
      `Pedido de aprovação (REC): ${d.budget?.name || d.board?.title || 'Orçamento'} (${dateStr(Date.now())})`,
      `Compra total: ${cents(p.projected)}. Limite: ${money(limit)}${excess > 0 ? `; passa em ${cents(excess)}` : ''}.`,
      ...(lines.length ? ['', 'Lojas escolhidas:', ...lines] : []),
      ...(p.pending > 0 ? ['', `Ainda sem loja: ${plural(plan.undecided.length, 'material', 'materiais')}, ${cents(p.pending)} pelo menor preço.`] : []),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      toast('Pedido copiado. É só colar no Teams ou no e-mail.');
    } catch {
      toast('Não deu para copiar. Tente de novo.', { tone: 'bad' });
    }
  };
  return (
    <article class="authbox" aria-labelledby="rec-title">
      <header class="authbox__head">
        <Icon i={ShieldAlert} size={20} />
        <div>
          <h3 id="rec-title" class="h3">
            A compra passa de {money(limit)}: precisa de aprovação
          </h3>
          <p class="authbox__lede">
            Total <strong class="num">{cents(p.projected)}</strong>
            {p.pending > 0 ? (
              <>
                : {cents(p.decided)} nas lojas escolhidas, com frete, e {cents(p.pending)} pelo menor preço do que ainda está sem loja.
              </>
            ) : (
              ', com frete.'
            )}
          </p>
        </div>
        <button class="btn btn--sm" onClick={copy}>
          <Icon i={Copy} size={16} />
          Copiar pedido
        </button>
      </header>
      {plan.groups.length > 0 && (
        <ul class="authbox__list">
          {plan.groups.map((g) => (
            <li key={g.supplierId}>
              <button class="linklike authbox__name" onClick={() => ui.set({ supplierId: g.supplierId })}>
                {nameWithCity(d.suppliers[g.supplierId])}
              </button>
              <span class="muted">{plural(g.rows.length, 'item', 'itens')}</span>
              <span class="authbox__nums num">{cents(g.total)}</span>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

function AuthBox({ plan, d }) {
  const { ui } = useBoard();
  const name = (id) => nameWithCity(d.suppliers[id]) || 'Loja';
  const copy = async () => {
    const lines = plan.needAuth.flatMap((r) => [
      `• ${r.item.name} (${qtyLabel(qtyOf(r.item), r.item.unit)})`,
      `   Aprovado ${cents(r.approval.total)}; cotado ${cents(r.line)} (+${Math.round(r.over * 100)}%)`,
      `   Loja: ${name(r.supplierId)}`,
    ]);
    const apr = plan.needAuth.reduce((s, r) => s + r.approval.total, 0);
    const got = plan.needAuth.reduce((s, r) => s + r.line, 0);
    const text = [
      `Pedido de autorização: ${d.budget?.name || d.board?.title || 'Orçamento'} (${dateStr(Date.now())})`,
      `${plan.needAuth.length === 1 ? 'Material acima' : 'Materiais acima'} do valor aprovado + ${d.tolerance}%:`,
      '',
      ...lines,
      '',
      `Total: aprovado ${cents(apr)}; cotado ${cents(got)} (${cents(got - apr)} a mais).`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      toast('Pedido copiado. É só colar no Teams ou no e-mail.');
    } catch {
      toast('Não deu para copiar. Tente de novo.', { tone: 'bad' });
    }
  };
  return (
    <article class="authbox" aria-labelledby="auth-title">
      <header class="authbox__head">
        <Icon i={ShieldAlert} size={20} />
        <div>
          <h3 id="auth-title" class="h3">
            {plan.needAuth.length === 1 ? '1 material precisa de autorização' : `${plan.needAuth.length} materiais precisam de autorização`}
          </h3>
          <p class="authbox__lede">O preço escolhido passa do valor aprovado + {d.tolerance}%.</p>
        </div>
        <button class="btn btn--sm" onClick={copy}>
          <Icon i={Copy} size={16} />
          Copiar pedido
        </button>
      </header>
      <ul class="authbox__list">
        {plan.needAuth.map((r) => (
          <li key={r.item.id}>
            <button class="linklike authbox__name" onClick={() => ui.set({ itemId: r.item.id })}>
              {r.item.name}
            </button>
            <span class="muted">{qtyLabel(qtyOf(r.item), r.item.unit)}</span>
            <span class="authbox__nums num">
              aprovado {cents(r.approval.total)}, plano {cents(r.line)} <strong>+{Math.round(r.over * 100)}%</strong>
            </span>
          </li>
        ))}
      </ul>
    </article>
  );
}

function Plan({ plan, d }) {
  const { session, ui } = useBoard();
  const a = session.actions;
  const name = (id) => d.suppliers[id]?.name || 'Loja';
  const decidedTotal = plan.groups.reduce((acc, g) => acc + g.rows.length, 0);
  const boughtCount = d.itemList.filter((i) => i.bought).length;

  const exportNow = async () => {
    try {
      await exportExcel(d, d.budget ? `${d.board?.title || 'Orçamentos'} - ${d.budget.name}` : d.board?.title || 'Orçamentos');
    } catch (err) {
      console.error(err);
      toast('Não deu para gerar o Excel. Tente de novo.', { tone: 'bad' });
    }
  };

  const select = (it, value) => a.setDecision(it.id, value || null);

  const optionSelect = (it) => {
    const opts = (d.index.get(it.id) || []).filter((o) => Number.isFinite(o.price) && o.price > 0);
    return (
      <select class="select select--sm plan__select" value={it.decision || ''} onChange={(e) => select(it, e.currentTarget.value)} aria-label={`Loja para ${it.name}`}>
        <option value="">Sem loja</option>
        {opts.map((o, i) => (
          <option key={o.supplierId} value={o.supplierId}>
            {/* preço antes da cidade: o seletor fechado corta o fim do texto */}
            {d.suppliers[o.supplierId]?.name || 'Loja'} ({money(o.price)}){o.quote.availability === 'out' ? ', em falta' : ''}
            {cityTag(d.suppliers[o.supplierId]) ? ` — ${cityTag(d.suppliers[o.supplierId])}` : ''}
          </option>
        ))}
      </select>
    );
  };

  return (
    <section class="plan" id="plano" aria-labelledby="plan-title">
      <div class="print-head" aria-hidden="true">
        <strong>{d.budget?.name || d.board?.title || 'Orçamentos'}</strong>
        <span>
          {d.board?.title && d.budget ? `${d.board.title}, ` : ''}orçamento do {d.site}. Impresso em {dateStr(Date.now())}.
        </span>
      </div>
      <div class="plan__head">
        <div>
          <h2 id="plan-title" class="h2">
            Plano de compra
          </h2>
          <p class="view__lede">
            {decidedTotal ? (
              <>
                {plural(decidedTotal, 'material', 'materiais')} com loja escolhida
                {boughtCount ? `, ${plural(boughtCount, 'já comprado', 'já comprados')}` : ''}.
              </>
            ) : (
              'Nenhuma loja escolhida ainda. Use a sugestão acima ou escolha item por item.'
            )}
          </p>
        </div>
        <div class="plan__total">
          <span class="muted">Total do plano</span>
          <strong class="num">{cents(plan.total)}</strong>
          {plan.withApprovalCount > 0 && (
            <span class={`plan__appr ${plan.approvedLines > plan.approvedTotal ? 'is-over' : ''}`}>
              {plan.withApprovalCount === plan.decidedCount ? 'Aprovado' : `Aprovado (${plural(plan.withApprovalCount, 'item', 'itens')})`}: <span class="num">{cents(plan.approvedTotal)}</span>
            </span>
          )}
          {d.purchase && (
            <span class={`plan__appr ${d.purchase.over ? 'is-over' : ''}`}>
              {d.purchase.over ? 'Passa do limite do REC' : 'Dentro do limite do REC'}: <span class="num">{money(d.rules.recLimit)}</span>
            </span>
          )}
        </div>
        <div class="plan__tools">
          <button class="btn" onClick={exportNow}>
            <Icon i={FileSpreadsheet} />
            Exportar Excel
          </button>
          <button class="btn" onClick={() => window.print()}>
            <Icon i={Printer} />
            Imprimir
          </button>
        </div>
      </div>

      {plan.needAuth.length > 0 && <AuthBox plan={plan} d={d} />}
      {d.purchase?.over && <RecBox plan={plan} d={d} />}

      {plan.groups.map((g) => (
        <article key={g.supplierId} class="pgroup">
          <header class="pgroup__head">
            <button class="pgroup__name" onClick={() => ui.set({ supplierId: g.supplierId })}>
              <SupName s={d.suppliers[g.supplierId]} sa={d.site === 'SA'} />
            </button>
            <span class="muted pgroup__count">{plural(g.rows.length, 'item', 'itens')}</span>
            <strong class="pgroup__total num">{cents(g.total)}</strong>
          </header>
          <div class="pgroup__rows">
            {g.rows.map(({ item: it, option, line, unavailable }) => (
              <div key={it.id} class={`prow ${it.bought ? 'is-bought' : ''}`}>
                <label class="prow__check" title={it.bought ? 'Comprado' : 'Marcar como comprado'}>
                  <input type="checkbox" checked={!!it.bought} onChange={(e) => a.setBought(it.id, e.currentTarget.checked)} aria-label={`${it.name} comprado`} />
                </label>
                <button class="prow__name" onClick={() => ui.set({ itemId: it.id })}>
                  {it.name}
                  {unavailable && <span class="tag tag--bad">em falta</span>}
                </button>
                <span class="prow__qty num">{qtyLabel(qtyOf(it), it.unit)}</span>
                <span class="prow__unit num">
                  {money(option.price)}/{unitShort(it.unit)}
                </span>
                {optionSelect(it)}
                <span class="prow__line num">
                  {cents(line)}
                  {d.approvals.get(it.id) && <ApprovalNote ap={d.approvals.get(it.id)} item={it} price={option.price} compliance={option.compliance} />}
                </span>
              </div>
            ))}
          </div>
          <footer class="pgroup__foot">
            <span>
              Produtos <span class="num">{cents(g.sub)}</span>
            </span>
            {g.discount > 0 && (
              <span>
                Desconto à vista <span class="num">−{cents(g.discount)}</span>
              </span>
            )}
            <span>
              Frete{' '}
              <span class="num">{freightText(g)}</span>
              {freightSource(d, g.supplierId) && <span class="muted">{freightSource(d, g.supplierId)}</span>}
            </span>
            {g.toFreeShipping > 0 && <span class="pgroup__tip">Faltam {cents(g.toFreeShipping)} para o frete grátis</span>}
            {!g.minOk && <span class="pgroup__warn">Abaixo do pedido mínimo: faltam {cents(g.toMinOrder)}</span>}
          </footer>
        </article>
      ))}

      {plan.undecided.length > 0 && (
        <article class="pgroup pgroup--open">
          <header class="pgroup__head">
            <span class="pgroup__name">Ainda sem loja</span>
            <span class="muted">{plural(plan.undecided.length, 'item', 'itens')}</span>
          </header>
          <div class="pgroup__rows">
            {plan.undecided.map(({ item: it, best }) => (
              <div key={it.id} class={`prow ${it.bought ? 'is-bought' : ''}`}>
                <label class="prow__check">
                  <input type="checkbox" checked={!!it.bought} onChange={(e) => a.setBought(it.id, e.currentTarget.checked)} aria-label={`${it.name} comprado`} />
                </label>
                <button class="prow__name" onClick={() => ui.set({ itemId: it.id })}>
                  {it.name}
                </button>
                <span class="prow__qty num">{qtyLabel(qtyOf(it), it.unit)}</span>
                <span class="prow__unit num muted" title="Menor preço cotado">
                  {money(best.price)}/{unitShort(it.unit)}
                </span>
                {optionSelect(it)}
                <span class="prow__line num muted">{cents(Math.round(qtyOf(it) * toCents(best.price)))}</span>
              </div>
            ))}
          </div>
        </article>
      )}

      {plan.noQuotes.length > 0 && (
        <article class="pgroup pgroup--muted">
          <header class="pgroup__head">
            <span class="pgroup__name">Sem cotação</span>
            <span class="muted">{plural(plan.noQuotes.length, 'item', 'itens')}</span>
          </header>
          <p class="pgroup__list">
            {plan.noQuotes.map((it, i) => (
              <span key={it.id}>
                <button class="linklike" onClick={() => ui.set({ itemId: it.id, itemFocus: 'quote' })}>
                  {it.name}
                </button>
                {i < plan.noQuotes.length - 1 ? ', ' : ''}
              </span>
            ))}
          </p>
        </article>
      )}
    </section>
  );
}
