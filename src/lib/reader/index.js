// Leitura de um orçamento de loja, do arquivo até a sugestão pronta para conferir.
import { buildPrompt } from './prompt.js';
import { normalizeResult } from './normalize.js';
import { matchLines, matchSupplier } from './match.js';

export { prepareFiles, textPart, releaseParts, filesFromTransfer, FileProblem, ACCEPT } from './files.js';

/** Junta a leitura crua com o orçamento: contas conferidas, itens ligados e loja reconhecida. */
export function analyze(raw, { items = [], suppliers = {}, meta = null } = {}) {
  const result = normalizeResult(raw || {}, { itemIds: new Set(items.map((i) => i.id)), supplierIds: new Set(Object.keys(suppliers)) });
  const matches = matchLines(result.lines, items);
  result.lines.forEach((l, i) => {
    l.match = matches[i];
  });
  result.supplierMatch = matchSupplier(result.supplier, suppliers, result.supplier.catalogId);
  result.meta = meta;
  return result;
}

/** Começa a baixar a parte da IA (enquanto a pessoa escolhe o arquivo). */
export function warmUp() {
  if (typeof window !== 'undefined' && window.__orcMockReader) return;
  import('./ai.js').catch(() => {});
}

/**
 * Lê os arquivos preparados. `ctx` traz os materiais do orçamento e as lojas do cadastro.
 * Em testes, `window.__orcMockReader(parts, ctx)` substitui a IA.
 */
export async function readDocument(parts, { items = [], suppliers = {} } = {}, { signal, onStage } = {}) {
  const prompt = buildPrompt({ items, suppliers: Object.values(suppliers) });
  let raw;
  let meta;
  if (typeof window !== 'undefined' && typeof window.__orcMockReader === 'function') {
    onStage?.('sending', 'teste');
    raw = await window.__orcMockReader(parts, { items, suppliers, prompt });
    meta = { model: 'teste' };
  } else {
    const { readWithAI } = await import('./ai.js');
    const r = await readWithAI(parts, prompt, { signal, onStage });
    raw = r.json;
    meta = { model: r.model, ms: r.ms, usage: r.usage, tries: r.tries?.length ? r.tries : undefined };
  }
  // testes: guarda a resposta crua para conferir a qualidade da leitura
  if (typeof window !== 'undefined' && window.__orcKeepRaw) window.__orcLastRaw = { raw, meta };
  if (signal?.aborted) {
    const err = new Error('Leitura cancelada.');
    err.code = 'aborted';
    throw err;
  }
  return analyze(raw, { items, suppliers, meta });
}
