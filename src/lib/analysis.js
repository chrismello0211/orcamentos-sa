// Cálculos de cotação: melhor preço por material, situação de cada item e
// "onde comprar" — a combinação de lojas mais barata contando frete, frete grátis,
// pedido mínimo, desconto à vista e (opcional) um custo extra por loja.
// Todo dinheiro aqui é em centavos inteiros para não acumular erro de arredondamento.

export const TARGET_QUOTES = 2;

export function toCents(v) {
  return v == null || !Number.isFinite(v) ? null : Math.round(v * 100);
}

export function qtyOf(item) {
  const q = Number(item?.qty);
  return Number.isFinite(q) && q > 0 ? q : 1;
}

export const DEFAULT_TOLERANCE = 10;
export const DEFAULT_REC_LIMIT = 700;

/** Para onde é o orçamento. Os antigos (sem a escolha) são do SA. */
export const siteOf = (budget) => (budget?.site === 'REC' ? 'REC' : 'SA');

/**
 * Regras de aprovação de cada lugar:
 * - SA: cada material tem um valor aprovado e pode passar até a tolerância (10%);
 * - REC: sem valor por material; a compra toda acima do limite (R$ 700) precisa de aprovação.
 * `apTol` vai para as contas abaixo: a tolerância no SA, `false` no REC (desliga o valor por item).
 */
export function rulesOf(budget, board) {
  const site = siteOf(budget);
  const tolerance = Number.isFinite(board?.tolerancePct) ? board.tolerancePct : DEFAULT_TOLERANCE;
  const limit = Number.isFinite(board?.recLimit) && board.recLimit >= 0 ? board.recLimit : DEFAULT_REC_LIMIT;
  return { site, tolerance, apTol: site === 'REC' ? false : tolerance, recLimit: limit, limitCents: site === 'REC' ? Math.round(limit * 100) : null };
}

/**
 * Valor aprovado do material. `approvedPer` diz se o número digitado é por unidade ou o total do item.
 * Devolve centavos: total aprovado e limite (aprovado + tolerância). Com `tolerancePct === false`
 * (orçamento do REC), não há valor por material.
 */
export function approvalOf(item, tolerancePct = DEFAULT_TOLERANCE) {
  if (tolerancePct === false) return null;
  const a = Number(item?.approved);
  if (!Number.isFinite(a) || a <= 0) return null;
  const qty = qtyOf(item);
  const per = item.approvedPer === 'unit' ? 'unit' : 'total';
  const tol = Number.isFinite(tolerancePct) && tolerancePct >= 0 ? tolerancePct : DEFAULT_TOLERANCE;
  const total = per === 'unit' ? Math.round(a * 100 * qty) : Math.round(a * 100);
  return { per, total, unit: total / 100 / qty, limit: Math.round(total * (1 + tol / 100)), tol };
}

/** ok = dentro do aprovado; tol = acima, mas dentro da tolerância; auth = precisa de autorização. */
export function complianceOf(approval, item, price) {
  if (!approval || !Number.isFinite(price) || price <= 0) return null;
  const line = Math.round(qtyOf(item) * toCents(price));
  if (line <= approval.total) return 'ok';
  if (line <= approval.limit) return 'tol';
  return 'auth';
}

/** Quanto o preço passa do aprovado (0.12 = 12% acima). */
export function overApproved(approval, item, price) {
  if (!approval || !Number.isFinite(price)) return null;
  const line = Math.round(qtyOf(item) * toCents(price));
  return (line - approval.total) / approval.total;
}

/** Uma cotação conta para comparação se tem preço e não está em falta. */
export function isValidQuote(q) {
  return Number.isFinite(q?.price) && q.price > 0 && q.availability !== 'out';
}

/**
 * Índice por material: opções ordenadas (válidas primeiro, mais barata primeiro).
 * Ignora cotações de materiais/lojas que foram excluídos.
 */
export function buildIndex(items, suppliers, quotes, tolerancePct = DEFAULT_TOLERANCE) {
  const byItem = new Map();
  const itemById = new Map();
  for (const it of items) {
    byItem.set(it.id, []);
    itemById.set(it.id, { it, approval: approvalOf(it, tolerancePct) });
  }
  for (const q of quotes) {
    const list = byItem.get(q.itemId);
    if (!list || !suppliers[q.supplierId]) continue;
    const { it, approval } = itemById.get(q.itemId);
    list.push({ quote: q, supplierId: q.supplierId, price: q.price, valid: isValidQuote(q), compliance: complianceOf(approval, it, q.price) });
  }
  for (const list of byItem.values()) {
    list.sort((a, b) => {
      if (a.valid !== b.valid) return a.valid ? -1 : 1;
      const pa = Number.isFinite(a.price) ? a.price : Infinity;
      const pb = Number.isFinite(b.price) ? b.price : Infinity;
      return pa - pb;
    });
  }
  return byItem;
}

/** Situação do material: none | one | ok | decided | bought */
export function itemStatus(item, options, target = TARGET_QUOTES) {
  if (item.bought) return 'bought';
  const priced = options.filter((o) => Number.isFinite(o.price) && o.price > 0);
  if (item.decision && options.some((o) => o.supplierId === item.decision && o.valid)) return 'decided';
  if (priced.length >= target) return 'ok';
  if (priced.length === 1) return 'one';
  return priced.length ? 'ok' : 'none';
}

export const STATUS_LABEL = {
  none: 'Sem cotação',
  one: 'Só 1 cotação',
  ok: 'Cotado',
  decided: 'Loja escolhida',
  bought: 'Comprado',
};

/** Melhor opção válida do material (ou null). */
export function bestOption(options) {
  return options.find((o) => o.valid) || null;
}

function termsOf(s) {
  const n = (v) => (Number.isFinite(v) && v > 0 ? Math.round(v * 100) : null);
  return {
    freight: Number.isFinite(s?.freight) && s.freight >= 0 ? Math.round(s.freight * 100) : null,
    freeFrom: n(s?.freeShippingFrom),
    minOrder: n(s?.minOrder),
    discountPct: Number.isFinite(s?.discountPct) && s.discountPct > 0 ? Math.min(s.discountPct, 100) : 0,
  };
}

/** Custo de comprar `sub` centavos numa loja, aplicando as condições dela. */
export function storeCost(sub, supplier) {
  const t = termsOf(supplier);
  const discount = t.discountPct ? Math.round((sub * t.discountPct) / 100) : 0;
  const freeShipping = t.freeFrom != null && sub >= t.freeFrom;
  const freight = t.freight != null && !freeShipping ? t.freight : 0;
  const minOk = t.minOrder == null || sub >= t.minOrder;
  return {
    sub,
    discount,
    discountPct: t.discountPct,
    freight,
    freightKnown: t.freight != null || freeShipping,
    // "a negociar": sem valor ainda; na conta entra como zero, como o não informado
    freightTBD: t.freight == null && !freeShipping && !!supplier?.freightTBD,
    freeShipping,
    toFreeShipping: t.freeFrom != null && !freeShipping && t.freight ? t.freeFrom - sub : null,
    minOk,
    toMinOrder: minOk ? 0 : t.minOrder - sub,
    total: sub - discount + freight,
  };
}

/**
 * Procura a melhor forma de comprar o que falta.
 * - Até 14 lojas: testa todas as combinações (resultado exato).
 * - Acima disso: parte de "todas as lojas" e vai tirando a que menos faz falta.
 */
export function optimize({ items, suppliers, index, extraOrderCost = 0 }) {
  const extra = Math.max(0, Math.round((Number(extraOrderCost) || 0) * 100));
  const pending = items.filter((it) => !it.bought);
  const rowsSrc = [];
  const missing = [];
  const forcedAuth = [];
  let avoidedAuth = 0;
  for (const it of pending) {
    let opts = (index.get(it.id) || []).filter((o) => o.valid);
    if (!opts.length) {
      missing.push(it);
      continue;
    }
    const within = opts.filter((o) => o.compliance !== 'auth');
    if (within.length && within.length < opts.length) {
      opts = within;
      avoidedAuth++;
    } else if (!within.length) forcedAuth.push(it);
    rowsSrc.push({ item: it, opts });
  }
  const sids = [...new Set(rowsSrc.flatMap((r) => r.opts.map((o) => o.supplierId)))];
  const n = sids.length;
  const base = { missing, forcedAuth, avoidedAuth, considered: rowsSrc.map((r) => r.item), supplierIds: sids, exact: n <= 14 };
  if (!n) return { ...base, cheapest: null, recommended: null, perK: [], singles: new Map() };

  const bitOf = new Map(sids.map((s, i) => [s, i]));
  // Dentro de um conjunto de lojas, cada material vai para a mais barata já com o desconto à vista
  // dela (R$ 10,00 com 10% sai mais barato que R$ 9,50 sem desconto).
  const offOf = (sid) => termsOf(suppliers[sid]).discountPct;
  const rows = rowsSrc.map((r) => ({
    id: r.item.id,
    qty: qtyOf(r.item),
    opts: r.opts
      .map((o) => ({ b: bitOf.get(o.supplierId), cents: toCents(o.price), eff: toCents(o.price) * (1 - offOf(o.supplierId) / 100) }))
      .sort((x, y) => x.eff - y.eff),
  }));
  const sup = sids.map((id) => suppliers[id]);
  const full = rows.length;

  const evaluate = (on) => {
    const sub = new Array(n).fill(0);
    const cnt = new Array(n).fill(0);
    const assign = new Array(full);
    let covered = 0;
    for (let r = 0; r < full; r++) {
      const row = rows[r];
      let pick = null;
      for (const o of row.opts) {
        if (on[o.b]) {
          pick = o;
          break;
        }
      }
      if (!pick) {
        assign[r] = -1;
        continue;
      }
      assign[r] = pick.b;
      covered++;
      sub[pick.b] += Math.round(row.qty * pick.cents);
      cnt[pick.b]++;
    }
    let total = 0;
    let used = 0;
    let feasible = true;
    let unknownFreight = 0;
    const stores = [];
    for (let b = 0; b < n; b++) {
      if (!cnt[b]) continue;
      used++;
      const c = storeCost(sub[b], sup[b]);
      total += c.total;
      if (!c.minOk) feasible = false;
      if (!c.freightKnown) unknownFreight++;
      stores.push({ supplierId: sids[b], count: cnt[b], ...c });
    }
    stores.sort((a, b) => b.count - a.count || b.sub - a.sub);
    return {
      covered,
      complete: covered === full,
      used,
      total,
      feasible,
      unknownFreight,
      stores,
      score: total + extra * Math.max(0, used - 1),
      assignment: Object.fromEntries(rows.map((row, r) => [row.id, assign[r] >= 0 ? sids[assign[r]] : null])),
    };
  };

  const betterForK = (a, b) => {
    if (!b) return true;
    if (a.covered !== b.covered) return a.covered > b.covered;
    if (a.feasible !== b.feasible) return a.feasible;
    return a.total < b.total;
  };
  const betterOverall = (a, b) => {
    if (!b) return true;
    if (a.feasible !== b.feasible) return a.feasible;
    if (a.score !== b.score) return a.score < b.score;
    return a.used < b.used;
  };

  const on = new Uint8Array(n);
  const perK = new Map();
  let recommended = null;
  const consider = (ev) => {
    if (betterForK(ev, perK.get(ev.used))) perK.set(ev.used, ev);
    if (ev.complete && betterOverall(ev, recommended)) recommended = ev;
  };

  on.fill(1);
  const cheapest = evaluate(on);

  if (n <= 14) {
    const limit = 1 << n;
    for (let mask = 1; mask < limit; mask++) {
      let bits = 0;
      for (let b = 0; b < n; b++) {
        on[b] = (mask >> b) & 1;
        bits += on[b];
      }
      const ev = evaluate(on);
      if (ev.used !== bits) continue; // alguma loja ficou sem itens: mesma coisa que uma combinação menor
      consider(ev);
    }
  } else {
    on.fill(1);
    let current = cheapest;
    const dropUnused = (ev) => {
      const usedSet = new Set(ev.stores.map((s) => s.supplierId));
      sids.forEach((s, b) => {
        if (!usedSet.has(s)) on[b] = 0;
      });
    };
    dropUnused(current);
    consider(current);
    for (;;) {
      let next = null;
      let nextB = -1;
      for (let b = 0; b < n; b++) {
        if (!on[b]) continue;
        on[b] = 0;
        const ev = evaluate(on);
        on[b] = 1;
        if (!ev.complete) continue;
        if (!next || betterOverall(ev, next)) {
          next = ev;
          nextB = b;
        }
      }
      if (!next) break;
      on[nextB] = 0;
      dropUnused(next);
      current = next;
      consider(current);
    }
    // uma loja só: avalia cada uma (cobertura parcial)
    for (let b = 0; b < n; b++) {
      on.fill(0);
      on[b] = 1;
      const ev = evaluate(on);
      if (betterForK(ev, perK.get(1))) perK.set(1, ev);
    }
  }

  // Cada loja sozinha (para "tudo num lugar só" e estatísticas de fornecedores)
  const singles = new Map();
  for (let b = 0; b < n; b++) {
    on.fill(0);
    on[b] = 1;
    singles.set(sids[b], evaluate(on));
  }

  const perKList = [...perK.entries()].sort((a, b) => a[0] - b[0]).map(([k, ev]) => ({ k, ...ev }));
  return { ...base, full, cheapest, recommended, perK: perKList, singles, extra };
}

/**
 * Plano atual, montado a partir das escolhas ("comprar em") de cada material.
 */
export function planFromDecisions({ items, suppliers, index, tolerancePct = DEFAULT_TOLERANCE }) {
  const groups = new Map();
  const undecided = [];
  const noQuotes = [];
  for (const it of items) {
    const opts = index.get(it.id) || [];
    const chosen = it.decision ? opts.find((o) => o.supplierId === it.decision && Number.isFinite(o.price) && o.price > 0) : null;
    if (chosen) {
      if (!groups.has(chosen.supplierId)) groups.set(chosen.supplierId, { supplierId: chosen.supplierId, rows: [], sub: 0, bought: 0 });
      const g = groups.get(chosen.supplierId);
      const line = Math.round(qtyOf(it) * toCents(chosen.price));
      const approval = approvalOf(it, tolerancePct);
      g.rows.push({ item: it, option: chosen, line, unavailable: !chosen.valid, approval, compliance: complianceOf(approval, it, chosen.price), over: overApproved(approval, it, chosen.price) });
      g.sub += line;
      if (it.bought) g.bought++;
    } else if (opts.some((o) => o.valid)) {
      undecided.push({ item: it, best: bestOption(opts), staleDecision: !!it.decision });
    } else {
      noQuotes.push(it);
    }
  }
  let total = 0;
  const list = [...groups.values()].map((g) => {
    const cost = storeCost(g.sub, suppliers[g.supplierId]);
    total += cost.total;
    return { ...g, ...cost };
  });
  list.sort((a, b) => b.rows.length - a.rows.length || b.sub - a.sub);
  const decidedCount = list.reduce((s, g) => s + g.rows.length, 0);
  const rows = list.flatMap((g) => g.rows.map((r) => ({ ...r, supplierId: g.supplierId })));
  const needAuth = rows.filter((r) => r.compliance === 'auth');
  const withApproval = rows.filter((r) => r.approval);
  const approvedTotal = withApproval.reduce((s, r) => s + r.approval.total, 0);
  const approvedLines = withApproval.reduce((s, r) => s + r.line, 0);
  // o que falta escolher, pelo menor preço (sem frete): dá a ideia do total da compra
  const pendingBest = undecided.reduce((s, u) => s + (u.item.bought ? 0 : Math.round(qtyOf(u.item) * toCents(u.best.price))), 0);
  return { groups: list, undecided, noQuotes, total, projected: total + pendingBest, pendingBest, decidedCount, needAuth, approvedTotal, approvedLines, withApprovalCount: withApproval.length };
}

/** Números por fornecedor para a aba Fornecedores. */
export function supplierStats({ items, suppliers, index }) {
  const stats = new Map(Object.keys(suppliers).map((id) => [id, { quotes: 0, cheapest: 0, sub: 0, covered: 0, chosen: 0 }]));
  for (const it of items) {
    const opts = index.get(it.id) || [];
    const best = bestOption(opts);
    for (const o of opts) {
      const s = stats.get(o.supplierId);
      if (!s) continue;
      if (Number.isFinite(o.price) && o.price > 0) s.quotes++;
      if (o.valid) {
        s.covered++;
        s.sub += Math.round(qtyOf(it) * toCents(o.price));
        if (best && o.price === best.price) s.cheapest++;
      }
    }
    if (it.decision && stats.has(it.decision)) stats.get(it.decision).chosen++;
  }
  return stats;
}

/**
 * Resumo de um orçamento para a lista de orçamentos (contagens; dinheiro em centavos).
 * ready = materiais com `target` cotações ou mais; decided = com loja escolhida que tem preço.
 */
export function budgetSummary({ items, quotes = [], suppliers, tolerancePct = DEFAULT_TOLERANCE, target = TARGET_QUOTES, index }) {
  const idx = index || buildIndex(items, suppliers, quotes, tolerancePct);
  const out = { items: items.length, ready: 0, decided: 0, bought: 0, auth: 0, plan: 0, projected: 0, best: 0, approved: 0, activityAt: 0 };
  const seen = (t) => {
    if (Number.isFinite(t) && t > out.activityAt) out.activityAt = t;
  };
  for (const it of items) {
    const opts = idx.get(it.id) || [];
    const priced = opts.filter((o) => Number.isFinite(o.price) && o.price > 0).length;
    if (priced >= target) out.ready++;
    const chosen = it.decision ? opts.find((o) => o.supplierId === it.decision && Number.isFinite(o.price) && o.price > 0) : null;
    if (chosen) out.decided++;
    if (it.bought) out.bought++;
    const best = bestOption(opts);
    if (best) out.best += Math.round(qtyOf(it) * toCents(best.price));
    const ap = approvalOf(it, tolerancePct);
    if (ap) {
      out.approved += ap.total;
      const ref = chosen || best;
      if (ref && complianceOf(ap, it, ref.price) === 'auth') out.auth++;
    }
    seen(it.updatedAt);
  }
  for (const q of quotes) seen(q.updatedAt);
  const plan = planFromDecisions({ items, suppliers, index: idx, tolerancePct });
  out.plan = plan.total;
  out.projected = plan.projected;
  return out;
}

/**
 * Compra do REC: total das lojas escolhidas (com frete) mais o menor preço do que ainda está
 * sem loja. `over` = passa do limite (precisa de aprovação). Centavos.
 */
export function purchaseCheck(plan, limitCents) {
  if (limitCents == null) return null;
  return { limit: limitCents, decided: plan.total, projected: plan.projected, pending: plan.pendingBest, over: plan.projected > limitCents, decidedOver: plan.total > limitCents };
}
