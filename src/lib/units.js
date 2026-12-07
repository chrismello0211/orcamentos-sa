import { normalize, num } from './format.js';

// [forma guardada, singular, plural, apelidos]
const DEFS = [
  ['un', 'un', 'un', ['u', 'un', 'und', 'unid', 'unidade', 'unidades', 'unds', 'uns']],
  ['peça', 'peça', 'peças', ['pc', 'pç', 'pcs', 'pçs', 'peca', 'pecas', 'peça', 'peças']],
  ['caixa', 'caixa', 'caixas', ['cx', 'cxs', 'caixa', 'caixas']],
  ['pacote', 'pacote', 'pacotes', ['pct', 'pcts', 'pac', 'pacote', 'pacotes']],
  ['saco', 'saco', 'sacos', ['sc', 'scs', 'saco', 'sacos']],
  ['rolo', 'rolo', 'rolos', ['rl', 'rolo', 'rolos']],
  ['lata', 'lata', 'latas', ['lata', 'latas']],
  ['galão', 'galão', 'galões', ['gl', 'gal', 'galao', 'galão', 'galoes', 'galões']],
  ['balde', 'balde', 'baldes', ['bd', 'balde', 'baldes']],
  ['kit', 'kit', 'kits', ['kit', 'kits']],
  ['par', 'par', 'pares', ['par', 'pares']],
  ['jogo', 'jogo', 'jogos', ['jg', 'jogo', 'jogos']],
  ['conjunto', 'conjunto', 'conjuntos', ['cj', 'conj', 'conjunto', 'conjuntos']],
  ['resma', 'resma', 'resmas', ['resma', 'resmas']],
  ['fardo', 'fardo', 'fardos', ['fd', 'fardo', 'fardos']],
  ['dúzia', 'dúzia', 'dúzias', ['dz', 'duzia', 'dúzia', 'duzias', 'dúzias']],
  ['frasco', 'frasco', 'frascos', ['fr', 'frasco', 'frascos']],
  ['tubo', 'tubo', 'tubos', ['tubo', 'tubos']],
  ['barra', 'barra', 'barras', ['br', 'barra', 'barras']],
  ['folha', 'folha', 'folhas', ['fl', 'fls', 'folha', 'folhas']],
  ['bloco', 'bloco', 'blocos', ['bloco', 'blocos']],
  ['milheiro', 'milheiro', 'milheiros', ['milheiro', 'milheiros', 'mil']],
  ['m', 'm', 'm', ['m', 'mt', 'mts', 'metro', 'metros']],
  ['m²', 'm²', 'm²', ['m2', 'm²', 'mq']],
  ['m³', 'm³', 'm³', ['m3', 'm³']],
  ['kg', 'kg', 'kg', ['kg', 'kgs', 'kilo', 'kilos', 'quilo', 'quilos']],
  ['g', 'g', 'g', ['g', 'gr', 'grs', 'grama', 'gramas']],
  ['L', 'L', 'L', ['l', 'lt', 'lts', 'litro', 'litros']],
  ['ml', 'ml', 'ml', ['ml']],
];

const ALIAS = new Map();
const BY_KEY = new Map();
for (const [key, one, many, aliases] of DEFS) {
  BY_KEY.set(key, { key, one, many });
  for (const a of aliases) ALIAS.set(normalize(a), key);
}

/** Sugestões que aparecem no campo de unidade. */
export const UNIT_SUGGESTIONS = ['un', 'peça', 'caixa', 'pacote', 'saco', 'rolo', 'lata', 'galão', 'kit', 'par', 'jogo', 'resma', 'm', 'm²', 'kg', 'L'];

/** Unidades que contam coisas (usadas para achar quantidade no fim da linha). */
const COUNT_UNITS = new Set(['un', 'peça', 'caixa', 'pacote', 'saco', 'rolo', 'lata', 'galão', 'balde', 'kit', 'par', 'jogo', 'conjunto', 'resma', 'fardo', 'dúzia', 'frasco', 'tubo', 'barra', 'folha', 'bloco', 'milheiro']);

/** Devolve a forma guardada da unidade, ou null se não for uma unidade conhecida. */
export function knownUnit(text) {
  const k = normalize(String(text || '').replace(/\.$/, ''));
  return ALIAS.get(k) || null;
}

export function isCountUnit(text) {
  const k = knownUnit(text);
  return !!k && COUNT_UNITS.has(k);
}

/** Normaliza o que a pessoa digitou ("sacos" -> "saco"); mantém textos desconhecidos. */
export function cleanUnit(text) {
  const t = String(text || '').trim();
  if (!t) return 'un';
  return knownUnit(t) || t.slice(0, 40);
}

/** "10 sacos", "1 saco", "2,5 m", "3 un". */
export function qtyLabel(qty, unit) {
  const q = Number.isFinite(qty) ? qty : 1;
  const def = BY_KEY.get(unit) || BY_KEY.get(knownUnit(unit));
  const u = def ? (q === 1 ? def.one : def.many) : unit || 'un';
  return `${num(q)} ${u}`;
}

/** Unidade curta para "R$ 32,90/saco". */
export function unitShort(unit) {
  const def = BY_KEY.get(unit) || BY_KEY.get(knownUnit(unit));
  return def ? def.one : unit || 'un';
}
