// Liga o que a loja escreveu ("TIJOLO 8F", "CIM CP II 50KG") aos materiais do orçamento
// ("Tijolo cerâmico 8 furos", "Cimento 50 kg") e a loja do documento à do cadastro.
// Funciona sem internet; quando a IA também sugeriu uma ligação, as duas opiniões se somam.
import { normalize } from '../format.js';
import { onlyDigits } from './normalize.js';

// abreviações comuns em notas e orçamentos de material de construção
const ABBR = {
  tij: 'tijolo',
  tjl: 'tijolo',
  bl: 'bloco',
  blc: 'bloco',
  cim: 'cimento',
  cimt: 'cimento',
  arg: 'argamassa',
  argam: 'argamassa',
  cer: 'ceramico',
  ceram: 'ceramico',
  ceramica: 'ceramico',
  verg: 'vergalhao',
  ferro: 'vergalhao',
  arm: 'armacao',
  armac: 'armacao',
  tb: 'tubo',
  cano: 'tubo',
  conex: 'conexao',
  jo: 'joelho',
  joel: 'joelho',
  reg: 'registro',
  sold: 'soldavel',
  esg: 'esgoto',
  imp: 'impermeabilizante',
  imper: 'impermeabilizante',
  imperm: 'impermeabilizante',
  acril: 'acrilica',
  acrilico: 'acrilica',
  esm: 'esmalte',
  sint: 'sintetico',
  mad: 'madeira',
  euc: 'eucalipto',
  eucal: 'eucalipto',
  trat: 'tratado',
  tratada: 'tratado',
  paraf: 'parafuso',
  arr: 'arruela',
  flex: 'flexivel',
  disj: 'disjuntor',
  tom: 'tomada',
  interr: 'interruptor',
  lamp: 'lampada',
  fibroc: 'fibrocimento',
  fibrocim: 'fibrocimento',
  med: 'media',
  medio: 'media',
  gros: 'grossa',
  grosso: 'grossa',
  fino: 'fina',
  hidr: 'hidratada',
  hidratado: 'hidratada',
  rej: 'rejunte',
  porc: 'porcelanato',
  revest: 'revestimento',
  pedra: 'brita',
  britada: 'brita',
  furo: 'furo',
  fur: 'furo',
  galv: 'galvanizado',
  galvanizada: 'galvanizado',
  rec: 'recozido',
  quadr: 'quadro',
};

const STOP = new Set([
  'de', 'da', 'do', 'das', 'dos', 'com', 'para', 'pra', 'em', 'e', 'a', 'o', 'as', 'os', 'p', 'c', 's', 'no', 'na', 'nos', 'nas',
  'tipo', 'ref', 'cod', 'codigo', 'marca', 'cor', 'linha', 'modelo', 'mod', 'vista', 'prazo', 'avista', 'x', 'unid', 'unidade',
  'unidades', 'und', 'un', 'pc', 'pcs', 'peca', 'pecas', 'sc', 'saco', 'sacos', 'cx', 'caixa', 'caixas', 'item', 'produto', 'prod',
]);

const UNIT = new Map([
  ['kg', 'kg'], ['kgs', 'kg'], ['g', 'g'], ['gr', 'g'], ['mm', 'mm'], ['cm', 'cm'], ['m', 'm'], ['mt', 'm'], ['mts', 'm'], ['metro', 'm'],
  ['metros', 'm'], ['m2', 'm2'], ['m3', 'm3'], ['l', 'l'], ['lt', 'l'], ['lts', 'l'], ['litro', 'l'], ['litros', 'l'], ['ml', 'ml'],
  ['pol', 'pol'],
]);

function singular(w) {
  if (w.length <= 4) return w;
  if (w.endsWith('oes') || w.endsWith('aes')) return `${w.slice(0, -3)}ao`;
  if (w.endsWith('ais')) return `${w.slice(0, -2)}l`;
  if (w.endsWith('eis') && w.length > 5) return `${w.slice(0, -2)}l`;
  if (w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

/** Palavras significativas de uma descrição, já sem acento e com abreviações expandidas. */
export function tokens(text) {
  let s = normalize(text)
    .replace(/[²]/g, '2')
    .replace(/[³]/g, '3')
    .replace(/½/g, ' 1/2 ')
    .replace(/¼/g, ' 1/4 ')
    .replace(/¾/g, ' 3/4 ');
  s = s.replace(/(\d)\s*,\s*(\d)/g, '$1.$2'); // 2,5 -> 2.5
  s = s.replace(/(\d)\s*[x×*]\s*(?=\d)/g, '$1 x '); // 17x7 -> 17 x 7
  s = s.replace(/(\d+)\s*f(uros?)?\b/g, '$1 furo'); // 8f / 8 furos -> 8 furo
  s = s.replace(/(\d+(?:\.\d+)?)\s*(kgs?|gr|g|mm|cm|mts?|m2|m3|m|ml|lts?|l|pol|v|w)\b/g, '$1 $2'); // 50kg -> 50 kg
  s = s.replace(/["”″]/g, ' pol ');
  const out = [];
  for (let t of s.split(/[^a-z0-9./]+/)) {
    t = t.replace(/^[./]+|[./]+$/g, '');
    if (!t) continue;
    if (/^\d+(\.\d+)?(\/\d+)?$/.test(t)) {
      // "50.0" e "50" são o mesmo número
      out.push({ t: t.includes('/') ? t : String(Number(t)), k: 'num' });
      continue;
    }
    if (UNIT.has(t)) {
      out.push({ t: UNIT.get(t), k: 'unit' });
      continue;
    }
    if (STOP.has(t) || /^\d/.test(t)) continue;
    let w = ABBR[t] || singular(t);
    w = ABBR[w] || w;
    if (w.length < 2) continue;
    out.push({ t: w, k: 'word' });
  }
  return out;
}

function lev1(a, b) {
  // distância de edição <= 1?
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

function tokSim(x, y) {
  if (x.k !== y.k) return 0;
  if (x.t === y.t) return 1;
  if (x.k !== 'word') return 0;
  const a = x.t;
  const b = y.t;
  if (a.length >= 3 && b.length >= 3 && (a.startsWith(b) || b.startsWith(a))) return 0.85;
  if (a.length >= 5 && b.length >= 5 && lev1(a, b)) return 0.85;
  return 0;
}

const W = { word: 1, num: 1.3, unit: 0.25 };

function cover(X, Y) {
  let got = 0;
  let all = 0;
  for (const x of X) {
    const w = W[x.k];
    all += w;
    let best = 0;
    for (const y of Y) {
      const v = tokSim(x, y);
      if (v > best) best = v;
      if (best === 1) break;
    }
    got += w * best;
  }
  return all ? got / all : 0;
}

/** 0 a 1: o quanto a descrição da loja parece com o nome do material. */
export function similarity(lineText, itemText) {
  const A = tokens(lineText);
  const B = tokens(itemText);
  if (!A.length || !B.length) return 0;
  let score = 0.7 * cover(B, A) + 0.3 * cover(A, B);
  const numsA = new Set(A.filter((t) => t.k === 'num').map((t) => t.t));
  const numsB = B.filter((t) => t.k === 'num').map((t) => t.t);
  if (numsA.size && numsB.length) {
    const hit = numsB.filter((n) => numsA.has(n)).length;
    // medidas diferentes (3/8 x 5/16, 25 kg x 50 kg) quase sempre são produtos diferentes
    score *= hit === 0 ? 0.5 : 0.75 + (0.25 * hit) / numsB.length;
  }
  // a primeira palavra costuma ser o que o produto é (tijolo, cimento, tubo...)
  const headB = B.find((t) => t.k === 'word');
  const headA = A.filter((t) => t.k === 'word').slice(0, 3);
  if (headB && headA.some((t) => tokSim(t, headB) > 0)) score = Math.min(1, score + 0.08);
  else if (headB && headA.length) score *= 0.85;
  return Math.round(score * 1000) / 1000;
}

export const MATCH_MIN = 0.5; // abaixo disso, não liga sozinho
export const MATCH_SURE = 0.72; // acima disso, não pede para conferir

/**
 * Sugere, para cada linha de material, o item do orçamento correspondente.
 * Cada item do orçamento fica com no máximo uma linha (a de maior nota), menos quando a IA
 * ligou duas linhas ao mesmo material (partes dele, como um par A/B): aí as duas ficam,
 * marcadas com `joined`, e a conferência soma num preço só.
 * Devolve [{ key, itemId|null, score, suggestions: [{itemId, score}], joined? }].
 */
export function matchLines(lines, items) {
  const cands = [];
  const res = lines.map((l) => ({ key: l.key, itemId: null, score: 0, suggestions: [], by: null }));
  lines.forEach((l, li) => {
    if (l.kind === 'frete' || l.kind === 'desconto') return;
    const scores = items.map((it) => {
      const local = similarity(l.desc, `${it.name} ${it.spec || ''}`);
      const fromAi = l.ai?.itemId === it.id ? 0.58 + 0.42 * (l.ai.conf ?? 0.75) : 0;
      return { itemId: it.id, score: Math.max(local, fromAi), by: fromAi > local ? 'ai' : 'text' };
    });
    scores.sort((a, b) => b.score - a.score);
    res[li].suggestions = scores.filter((s) => s.score >= 0.25).slice(0, 4);
    for (const s of scores) if (s.score >= MATCH_MIN) cands.push({ li, ...s });
  });
  cands.sort((a, b) => b.score - a.score);
  const usedItem = new Set();
  const usedLine = new Set();
  for (const c of cands) {
    if (usedItem.has(c.itemId) || usedLine.has(c.li)) continue;
    usedItem.add(c.itemId);
    usedLine.add(c.li);
    Object.assign(res[c.li], { itemId: c.itemId, score: c.score, by: c.by });
  }
  // partes do mesmo material: só quando a IA ligou as duas linhas a ele, com segurança
  lines.forEach((l, li) => {
    const id = l.ai?.itemId;
    if (usedLine.has(li) || !id || l.kind === 'frete' || l.kind === 'desconto') return;
    const conf = l.ai.conf ?? 0.75;
    const holder = res.findIndex((r, ri) => r.itemId === id && lines[ri].ai?.itemId === id);
    if (holder < 0 || conf < 0.6) return;
    usedLine.add(li);
    Object.assign(res[li], { itemId: id, score: 0.58 + 0.42 * conf, by: 'ai', joined: true });
    res[holder].joined = true;
  });
  return res;
}

const GENERIC = new Set([
  'ltda', 'me', 'epp', 'eireli', 'sa', 's/a', 'mei', 'cia', 'comercio', 'comercial', 'com', 'de', 'da', 'do', 'das', 'dos', 'e',
  'material', 'materiais', 'construcao', 'construcoes', 'loja', 'lojas', 'deposito', 'industria', 'ind', 'distribuidora', 'dist',
  'servicos', 'servico', 'atacado', 'varejo', 'atacadista', 'grupo', 'empresa', 'importacao', 'exportacao', 'inovacao', 'em',
]);

function nameTokens(s) {
  return normalize(s)
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1 && !GENERIC.has(t));
}

/** 0 a 1: nomes de loja parecidos ("Boa Obra" x "BOA OBRA COMERCIO DE MATERIAL LTDA"). */
export function nameSimilarity(a, b) {
  const A = nameTokens(a);
  const B = nameTokens(b);
  if (!A.length || !B.length) return 0;
  if (A.join(' ') === B.join(' ')) return 1;
  const has = (t, list) => list.some((u) => u === t || (u.length >= 4 && t.length >= 4 && (u.startsWith(t) || t.startsWith(u))));
  const hit = A.filter((t) => has(t, B)).length;
  const dice = (2 * hit) / (A.length + B.length);
  const [S, L] = A.length <= B.length ? [A, B] : [B, A];
  // todas as palavras do nome curto (pelo menos duas) aparecem no nome comprido
  if (S.length >= 2 && S.every((t) => has(t, L))) return Math.max(dice, 0.8);
  // uma palavra só em comum ("Martins") é pouco para dizer que é a mesma loja
  return hit >= 2 ? dice : Math.min(dice, 0.5);
}

const phoneKey = (p) => {
  const d = onlyDigits(p);
  return d.length >= 8 ? d.slice(-8) : null;
};

const FREE_MAIL = /@(gmail|gmai|hotmail|outlook|live|yahoo|bol|uol|terra|icloud|ig)\./i;

/** Loja do cadastro que é a mesma do documento: { id, by } ou null. */
export function matchSupplier(found, suppliers, aiId = null) {
  if (!found) return null;
  const list = Object.values(suppliers || {});
  const tax = onlyDigits(found.cnpj);
  if (tax.length >= 11) {
    const s = list.find((x) => onlyDigits(x.cnpj) === tax);
    if (s) return { id: s.id, by: 'cnpj' };
  }
  const pk = phoneKey(found.phone);
  if (pk) {
    const s = list.find((x) =>
      String(x.phone || '')
        .split(/[/,;]| e /)
        .some((p) => phoneKey(p) === pk),
    );
    if (s) return { id: s.id, by: 'phone' };
  }
  const mail = String(found.email || '').toLowerCase();
  if (mail && !FREE_MAIL.test(mail)) {
    const dom = mail.split('@')[1];
    const s = dom && list.find((x) => String(x.email || '').toLowerCase().endsWith(`@${dom}`));
    if (s) return { id: s.id, by: 'email' };
  }
  let best = null;
  for (const x of list) {
    const sc = Math.max(nameSimilarity(found.name, x.name), nameSimilarity(found.tradeName, x.name));
    // CNPJ diferente dos dois lados: outra loja, mesmo com nome parecido
    const otherTax = onlyDigits(x.cnpj);
    if (tax.length >= 11 && otherTax.length >= 11 && otherTax !== tax) continue;
    if (sc >= 0.66 && (!best || sc > best.score)) best = { id: x.id, by: 'name', score: sc };
  }
  if (best) return { id: best.id, by: 'name' };
  if (aiId && list.some((x) => x.id === aiId)) return { id: aiId, by: 'ai' };
  return null;
}
