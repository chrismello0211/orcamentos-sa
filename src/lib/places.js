// Cidade da loja, dimensão e setor do catálogo de fornecedores.
import { normalize } from './format.js';

const UF = 'AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO';
// "Olinda/PE", "Recife - PE", "Rio de Janeiro, RJ" (a cidade não tem vírgula nem traço)
const CITY_RE = new RegExp(`([A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ.' ]*?)\\s*(?:/|-|–|—|,)\\s*(?:${UF})\\b`, 'g');
const SMALL = new Set(['de', 'da', 'do', 'das', 'dos', 'e']);

/** "JOAO PESSOA" -> "Joao Pessoa"; o que já tem maiúsculas e minúsculas fica como está. */
export function titleCity(s) {
  const t = String(s || '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!t || t !== t.toUpperCase()) return t;
  return t
    .toLowerCase()
    .split(' ')
    .map((w, i) => (i > 0 && SMALL.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}

/** "Av. Beira Mar, 10 - Bairro Novo - Olinda/PE" -> "Olinda" (a última "Cidade/UF" do endereço). */
export function cityFromAddress(address) {
  let last = null;
  for (const m of String(address || '').matchAll(CITY_RE)) last = m[1];
  const city = String(last || '')
    .trim()
    .replace(/^[.'\s]+|[.'\s]+$/g, '');
  if (city.length < 3 || /^(rua|r|av|avenida|travessa|tv|rodovia|estrada|br|km|cep|n|nº)\b\.?/i.test(city)) return '';
  return titleCity(city);
}

/** Cidade da loja: a do cadastro ou, sem ela, a que dá para ler no endereço. */
export function supplierCity(s) {
  return titleCity(s?.city) || cityFromAddress(s?.address);
}

/** Nome com a cidade, para listas de texto ("Loja Exemplo — Olinda"); não repete se o nome já tem a cidade. */
export function nameWithCity(s, sep = ' — ') {
  const name = s?.name || '';
  const city = supplierCity(s);
  return city && !normalize(name).includes(normalize(city)) ? `${name}${sep}${city}` : name;
}

/** Cidade para mostrar ao lado do nome (vazia se o nome já diz a cidade). */
export function cityTag(s) {
  const city = supplierCity(s);
  return city && !normalize(s?.name).includes(normalize(city)) ? city : '';
}

/* ---------------- dimensão e setor ---------------- */

// Setores conhecidos de cada dimensão: [nome, exemplos]. Outras dimensões e setores podem ser
// digitados livremente; os que já foram usados no catálogo também viram sugestão.
export const DIMENSIONS = {
  Estrutura: [
    ['Aço para armaduras'],
    ['Estruturas metálicas', 'vigas, colunas, perfis de aço'],
    ['Telhas metálicas'],
    ['Calhas, rufos e pingadeiras'],
    ['Parafusos, pregos e chumbadores', 'em geral'],
    ['Componentes metálicos para caixas de passagem', 'tampas de AP, EG, BT, MT, grelhas coletoras…'],
    ['Concreto usinado'],
    ['Madeireiras', 'tábuas, caibros, madeirite rosa, naval e naval plastificado…'],
    ['Esquadrias de alumínio', 'portas, janelas, box para banheiros e vestiários…'],
    ['Vidros', 'janelas, box para banheiros e vestiários, espelhos…'],
  ],
};

const knownDimension = (v) => Object.keys(DIMENSIONS).find((k) => normalize(k) === normalize(v)) || null;

/**
 * O campo antigo "Dimensão / setor" guardava um texto só. Separa: dimensão conhecida
 * ("Estrutura"), setor conhecido ("Telhas metálicas" -> Estrutura / Telhas metálicas),
 * "Estrutura / Telhas" e, no resto, o texto vira a dimensão.
 */
export function splitLegacySector(value) {
  const v = String(value || '').trim();
  if (!v) return { dimension: '', sector: '' };
  const dim = knownDimension(v);
  if (dim) return { dimension: dim, sector: '' };
  const n = normalize(v);
  for (const [d, list] of Object.entries(DIMENSIONS)) {
    for (const [name] of list) {
      const k = normalize(name);
      if (n === k || n.startsWith(`${k} `) || n.startsWith(`${k}(`)) return { dimension: d, sector: name };
    }
  }
  const m = /^(.+?)\s*(?:\/|›|>|–|—|\s-\s)\s*(.+)$/.exec(v);
  if (m) return { dimension: knownDimension(m[1]) || m[1].trim(), sector: m[2].trim() };
  return { dimension: v, sector: '' };
}

/** Loja como vem do banco -> com dimensão e setor separados (cadastros antigos só tinham "sector"). */
export function normSupplier(s) {
  if (!s || typeof s.dimension === 'string') return s;
  return { ...s, ...splitLegacySector(s.sector) };
}

/** Sugestões de dimensão: as conhecidas e as usadas no catálogo. */
export function dimensionOptions(supplierList) {
  const set = new Map(Object.keys(DIMENSIONS).map((k) => [normalize(k), k]));
  for (const s of supplierList) if (s.dimension && !set.has(normalize(s.dimension))) set.set(normalize(s.dimension), s.dimension);
  return [...set.values()].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

/** Sugestões de setor para uma dimensão: [nome, exemplos]. */
export function sectorOptions(dimension, supplierList) {
  const dim = knownDimension(dimension);
  const out = new Map((dim ? DIMENSIONS[dim] : []).map(([name, hint]) => [normalize(name), [name, hint || '']]));
  for (const s of supplierList) {
    if (!s.sector || normalize(s.dimension) !== normalize(dimension)) continue;
    if (!out.has(normalize(s.sector))) out.set(normalize(s.sector), [s.sector, '']);
  }
  return [...out.values()];
}
