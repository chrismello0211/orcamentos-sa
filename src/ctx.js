import { createContext } from 'preact';
import { useContext, useMemo } from 'preact/hooks';
import { useStore } from './data/store.js';
import { buildIndex, itemStatus, bestOption, qtyOf, toCents, approvalOf, complianceOf, DEFAULT_TOLERANCE } from './lib/analysis.js';
import { normalize } from './lib/format.js';

export const BoardCtx = createContext(null);
export const useBoard = () => useContext(BoardCtx);

/** Dados derivados do quadro (listas ordenadas, índice de cotações, situação). */
export function useDerived() {
  const { session } = useBoard();
  const { items, suppliers, quotes, board } = useStore(session.store, (s) => ({ items: s.items, suppliers: s.suppliers, quotes: s.quotes, board: s.board }));
  return useMemo(() => {
    const itemList = Object.values(items).sort((a, b) => (a.order || 0) - (b.order || 0) || String(a.id).localeCompare(String(b.id)));
    const quoteList = Object.values(quotes);
    const tolerance = Number.isFinite(board?.tolerancePct) ? board.tolerancePct : DEFAULT_TOLERANCE;
    const index = buildIndex(itemList, suppliers, quoteList, tolerance);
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
      const ap = approvalOf(it, tolerance);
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
    const categories = [...new Set(itemList.map((i) => i.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const knownNames = [...new Set([...itemList, ...quoteList, ...supplierList].flatMap((d) => [d.createdBy, d.updatedBy]).filter(Boolean))];
    return {
      items,
      suppliers,
      quotes,
      board,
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
      approvals,
      authItems,
      approvedSum,
      approvedCount,
    };
  }, [items, suppliers, quotes, board]);
}

export function matchesSearch(item, q, suppliers, index) {
  if (!q) return true;
  const hay = normalize([item.name, item.spec, item.category, item.notes, ...(index.get(item.id) || []).map((o) => suppliers[o.supplierId]?.name)].join(' '));
  return q
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => hay.includes(w));
}

/** Explica um erro do Firebase em português simples. */
export function explainError(err) {
  const code = err?.code || '';
  if (code.includes('permission-denied')) return 'O acesso foi negado. Confira se o link está completo.';
  if (code.includes('unavailable') || code.includes('network')) return 'Parece que a internet caiu. Tente de novo em instantes.';
  if (code.includes('operation-not-allowed') || code.includes('admin-restricted')) return 'O login anônimo está desativado no Firebase.';
  if (code.includes('resource-exhausted') || code.includes('quota')) return 'O limite diário gratuito do banco foi atingido. Volta a funcionar amanhã.';
  return 'Tente de novo em instantes.';
}
