import { createContext } from 'preact';
import { useContext, useMemo } from 'preact/hooks';
import { useStore } from './data/store.js';
import { buildIndex, itemStatus, bestOption, qtyOf, toCents, approvalOf, complianceOf, rulesOf, planFromDecisions, purchaseCheck } from './lib/analysis.js';
import { normalize } from './lib/format.js';
import { supplierCity } from './lib/places.js';

export const BoardCtx = createContext(null);
export const useBoard = () => useContext(BoardCtx);

/** Dados derivados do quadro (listas ordenadas, índice de cotações, situação). */
export function useDerived() {
  const { session } = useBoard();
  const { items, suppliers, quotes, board, budget, materials, docs } = useStore(session.store, (s) => ({
    items: s.items,
    suppliers: s.suppliers,
    quotes: s.quotes,
    board: s.board,
    budget: s.budgetId ? s.budgets[s.budgetId] || null : null,
    materials: s.materials,
    docs: s.docs,
  }));
  return useMemo(() => {
    const itemList = Object.values(items).sort((a, b) => (a.order || 0) - (b.order || 0) || String(a.id).localeCompare(String(b.id)));
    const quoteList = Object.values(quotes);
    // SA: valor aprovado por material + tolerância; REC: só o total da compra (apTol = false)
    const rules = rulesOf(budget, board);
    const { tolerance, apTol } = rules;
    const index = buildIndex(itemList, suppliers, quoteList, apTol);
    const status = new Map();
    const approvals = new Map();
    const authItems = new Set();
    const counts = { all: itemList.length, none: 0, one: 0, ok: 0, decided: 0, bought: 0, auth: 0 };
    let bestSum = 0;
    let withQuote = 0;
    let readyCount = 0;
    let approvedSum = 0;
    let approvedCount = 0;
    const target = board?.targetQuotes || 2;
    for (const it of itemList) {
      const opts = index.get(it.id) || [];
      const st = itemStatus(it, opts, target);
      status.set(it.id, st);
      counts[st]++;
      const best = bestOption(opts);
      if (best) {
        withQuote++;
        bestSum += Math.round(qtyOf(it) * toCents(best.price));
      }
      if (st !== 'none' && st !== 'one') readyCount++;
      const ap = approvalOf(it, apTol);
      if (ap) {
        approvals.set(it.id, ap);
        approvedSum += ap.total;
        approvedCount++;
        // o preço que conta: o da loja escolhida, ou o menor
        const chosen = it.decision ? opts.find((o) => o.supplierId === it.decision && Number.isFinite(o.price)) : null;
        const ref = chosen || best;
        if (ref && complianceOf(ap, it, ref.price) === 'auth') {
          authItems.add(it.id);
          counts.auth++;
        }
      }
    }
    const supplierList = Object.values(suppliers).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    const costSuppliers = withBudgetFreight(suppliers, budget?.freights);
    // REC: a compra toda (lojas escolhidas + o que falta escolher) contra o limite
    const purchase = rules.limitCents != null ? purchaseCheck(planFromDecisions({ items: itemList, suppliers: costSuppliers, index, tolerancePct: false }), rules.limitCents) : null;
    // Orçamentos que vieram só com o valor total: ficam à parte, não entram em soma nenhuma
    const lumpList = Object.entries(budget?.lumps || {})
      .filter(([, l]) => l && typeof l === 'object' && suppliers[l.supplierId])
      .map(([id, l]) => ({ id, ...l }))
      .sort((a, b) => (a.amount ?? Infinity) - (b.amount ?? Infinity));
    const docList = Object.values(docs || {}).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const categories = [...new Set(itemList.map((i) => i.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const knownNames = [...new Set([...itemList, ...quoteList, ...supplierList].flatMap((d) => [d.createdBy, d.updatedBy]).filter(Boolean))];
    return {
      items,
      suppliers,
      quotes,
      board,
      budget,
      materials,
      itemList,
      quoteList,
      supplierList,
      index,
      status,
      counts,
      bestSum,
      withQuote,
      readyCount,
      categories,
      knownNames,
      target,
      tolerance,
      apTol,
      rules,
      site: rules.site,
      purchase,
      approvals,
      authItems,
      approvedSum,
      approvedCount,
      costSuppliers,
      docs: docs || {},
      docList,
      lumpList,
    };
  }, [items, suppliers, quotes, board, budget, materials, docs]);
}

/**
 * Lojas com o frete deste orçamento (vindo do documento lido ou digitado no orçamento)
 * no lugar do frete do cadastro. É o que vale para "Onde comprar" e para a planilha.
 */
export function withBudgetFreight(suppliers, freights) {
  if (!freights || typeof freights !== 'object') return suppliers;
  let out = null;
  for (const [id, f] of Object.entries(freights)) {
    const s = suppliers[id];
    const v = Number(f?.value);
    if (!s || !Number.isFinite(v) || v < 0) continue;
    out = out || { ...suppliers };
    out[id] = { ...s, freight: v, freightTBD: false, freeShippingFrom: null, freightFrom: f.docId ? 'doc' : 'budget', freightDocId: f.docId || null, catalogFreight: s.freight ?? null };
  }
  return out || suppliers;
}

/** Atividade mais recente de um orçamento (para ordenar a lista). */
export const budgetActivity = (b) => Math.max(b?.summary?.activityAt || 0, b?.updatedAt || 0, b?.createdAt || 0);

/** Dados do quadro inteiro: orçamentos, lista geral de materiais e fornecedores. */
export function useWorkspace() {
  const { session } = useBoard();
  const { budgets, materials, suppliers, board, loaded } = useStore(session.store, (s) => ({
    budgets: s.budgets,
    materials: s.materials,
    suppliers: s.suppliers,
    board: s.board,
    loaded: s.loaded,
  }));
  return useMemo(() => {
    const budgetList = Object.values(budgets).sort((a, b) => budgetActivity(b) - budgetActivity(a));
    const materialList = Object.values(materials).sort((a, b) => String(a.name).localeCompare(String(b.name), 'pt-BR'));
    const supplierList = Object.values(suppliers).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    const openCount = budgetList.filter((b) => (b.status || 'open') === 'open').length;
    return { budgets, budgetList, openCount, materials, materialList, suppliers, supplierList, board, loaded };
  }, [budgets, materials, suppliers, board, loaded]);
}

export function matchesSearch(item, q, suppliers, index) {
  if (!q) return true;
  const hay = normalize([item.name, item.spec, item.category, item.notes, ...(index.get(item.id) || []).map((o) => `${suppliers[o.supplierId]?.name || ''} ${supplierCity(suppliers[o.supplierId])}`)].join(' '));
  return q
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => hay.includes(w));
}

/** Explica um erro do Firebase em português simples. */
export function explainError(err, { opening = false } = {}) {
  const code = err?.code || '';
  if (opening && code.includes('permission-denied')) return 'O acesso foi negado. Confira se o link está completo.';
  if (code.includes('not-found')) return 'Outra pessoa excluiu isso enquanto você editava. A tela já foi atualizada.';
  if (code.includes('permission-denied')) return 'O banco recusou a gravação. Recarregue a página e tente de novo; se continuar, avise quem cuida do app.';
  if (code.includes('unavailable') || code.includes('network')) return 'Parece que a internet caiu. Tente de novo em instantes.';
  if (code.includes('operation-not-allowed') || code.includes('admin-restricted')) return 'O login anônimo está desativado no Firebase.';
  if (code.includes('resource-exhausted') || code.includes('quota')) return 'O limite diário gratuito do banco foi atingido. Volta a funcionar amanhã.';
  return 'Tente de novo em instantes.';
}
