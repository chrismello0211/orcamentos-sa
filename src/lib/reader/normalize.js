// Arruma o que a leitura (IA ou digitação) devolveu: números no padrão certo, contas
// conferidas (quantidade × preço = total, soma dos itens = subtotal), frete e desconto
// separados dos materiais, CNPJ formatado e datas no formato AAAA-MM-DD.
import { parseNumber } from '../format.js';
import { cleanUnit } from '../units.js';
import { DOC_TYPES, LINE_KINDS } from './prompt.js';

export const r2 = (v) => Math.round(v * 100) / 100;
export const r4 = (v) => Math.round(v * 10000) / 10000;

/** Tolerância para comparar dinheiro: 2 centavos + 0,02% (arredondamentos de nota). */
export const tolFor = (v) => 0.021 + Math.abs(v || 0) * 0.0002;
export const near = (a, b, tol = tolFor(b)) => Math.abs(a - b) <= tol;

export function numOf(v) {
  if (v == null) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && /^\s*(null|n\/?a|-|—)?\s*$/i.test(v)) return null;
  return parseNumber(v);
}

export function strOf(v, max = 300) {
  if (v == null) return null;
  const s = String(v).replace(/\s+/g, ' ').trim();
  if (!s || /^(null|undefined|n\/?a|-|—|nenhum|não informado|nao informado)$/i.test(s)) return null;
  return s.slice(0, max);
}

export const onlyDigits = (s) => String(s ?? '').replace(/\D/g, '');

/** Confere os dígitos verificadores de CNPJ (14 dígitos) ou CPF (11). */
export function validTaxId(digits) {
  const d = onlyDigits(digits);
  if (d.length === 14) {
    if (/^(\d)\1+$/.test(d)) return false;
    const calc = (len) => {
      const w = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
      const sum = w.reduce((acc, wi, i) => acc + Number(d[i]) * wi, 0);
      const r = sum % 11;
      return r < 2 ? 0 : 11 - r;
    };
    return calc(12) === Number(d[12]) && calc(13) === Number(d[13]);
  }
  if (d.length === 11) {
    if (/^(\d)\1+$/.test(d)) return false;
    const calc = (len) => {
      let sum = 0;
      for (let i = 0; i < len; i++) sum += Number(d[i]) * (len + 1 - i);
      const r = (sum * 10) % 11;
      return r === 10 ? 0 : r;
    };
    return calc(9) === Number(d[9]) && calc(10) === Number(d[10]);
  }
  return false;
}

/** "11222333000181" -> "11.222.333/0001-81"; CPF -> "000.000.000-00"; outros ficam como vieram. */
export function formatTaxId(v) {
  const d = onlyDigits(v);
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return strOf(v, 30);
}

/** Telefone brasileiro legível: "8332353446" -> "(83) 3235-3446". */
export function formatPhone(v) {
  const raw = strOf(v, 60);
  if (!raw) return null;
  let d = onlyDigits(raw);
  if (d.length >= 12 && d.startsWith('55')) d = d.slice(2);
  if (d.length === 11) return d.replace(/^(\d{2})(\d{5})(\d{4})$/, '($1) $2-$3');
  if (d.length === 10) return d.replace(/^(\d{2})(\d{4})(\d{4})$/, '($1) $2-$3');
  return raw;
}

/** Aceita AAAA-MM-DD ou DD/MM/AAAA; devolve AAAA-MM-DD ou null. */
export function cleanDate(v) {
  const s = strOf(v, 40);
  if (!s) return null;
  let y;
  let m;
  let d;
  let hit = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (hit) [, y, m, d] = hit;
  else {
    hit = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
    if (!hit) return null;
    [, d, m, y] = hit;
    if (y.length === 2) y = `20${y}`;
  }
  const Y = Number(y);
  const M = Number(m);
  const D = Number(d);
  if (Y < 2000 || Y > 2100 || M < 1 || M > 12 || D < 1 || D > 31) return null;
  const dt = new Date(Date.UTC(Y, M - 1, D));
  if (dt.getUTCMonth() !== M - 1) return null;
  return `${Y}-${String(M).padStart(2, '0')}-${String(D).padStart(2, '0')}`;
}

export function addDays(iso, days) {
  if (!iso || !Number.isFinite(days)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + Math.round(days)));
  return dt.toISOString().slice(0, 10);
}

/** "2026-10-24" -> "24/10/2026" */
export function brDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

/** Tipo da linha pelo texto. Com `start`, só olha o começo (a IA já disse que é material). */
export function guessKind(desc, start = false) {
  const s = String(desc || '').toLowerCase().trim();
  const at = (re) => new RegExp(`${start ? '^' : '\\b'}(${re})\\b`).test(s);
  if (at('frete|entrega|transporte|carreto|taxa de entrega')) return 'frete';
  if (at('desconto')) return 'desconto';
  if (!start && at('m[aã]o de obra|instala[cç][aã]o|montagem|servi[cç]os?')) return 'servico';
  return 'material';
}

const UNIT_IN_DESC = /\((saco|sacos|sc|metro|metros|mt|m|m2|m²|m3|m³|un|und|unid|unidade|kg|lata|gal[aã]o|rolo|barra|br|p[cç]|pe[cç]a|caixa|cx|milheiro|mil|litro|l)\)/i;

/** Unidade escrita no meio da descrição: "AREIA (SACO)" -> "saco". */
export function unitFromDesc(desc) {
  const m = String(desc || '').match(UNIT_IN_DESC);
  return m ? cleanUnit(m[1]) : null;
}

const isNicePrice = (v) => Number.isFinite(v) && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;
const isNiceQty = (v) => Number.isFinite(v) && v > 0 && Math.abs(v * 1000 - Math.round(v * 1000)) < 1e-6;

/** Um item lido, com as contas conferidas. */
export function normalizeLine(raw = {}, i = 0, validItemIds = null) {
  const desc = strOf(raw.desc, 500) || '';
  const kindRaw = String(raw.kind || '').toLowerCase();
  const kind = LINE_KINDS.includes(kindRaw) ? (kindRaw === 'material' ? guessKind(desc, true) : kindRaw) : guessKind(desc);
  let qty = numOf(raw.qty);
  if (qty != null && qty <= 0) qty = null;
  let unitPrice = numOf(raw.unitPrice);
  let total = numOf(raw.total);
  if (kind === 'desconto') {
    if (unitPrice != null) unitPrice = Math.abs(unitPrice);
    if (total != null) total = Math.abs(total);
  }
  if (unitPrice != null && unitPrice < 0) unitPrice = null;
  if (total != null && total < 0) total = null;
  const unitRaw = strOf(raw.unit, 40);
  const unit = unitRaw ? cleanUnit(unitRaw) : unitFromDesc(desc);

  let check = 'ok';
  let docUnitPrice = null;
  let docTotal = total;
  if (unitPrice == null && total != null) {
    unitPrice = r4(total / (qty || 1));
    check = qty ? 'derived' : 'partial';
  } else if (total == null && unitPrice != null) {
    total = r2(unitPrice * (qty || 1));
    docTotal = null;
    check = qty ? 'ok' : 'partial';
  } else if (unitPrice != null && total != null && qty) {
    if (!near(unitPrice * qty, total)) check = 'mismatch';
  } else if (unitPrice == null && total == null) {
    check = 'noprice';
  }
  if (check === 'mismatch') docUnitPrice = unitPrice;

  const aiId = strOf(raw.itemId, 64);
  const conf = numOf(raw.matchConfidence);
  return {
    key: `l${i}`,
    desc,
    code: strOf(raw.code, 60),
    qty,
    unit,
    unitRaw,
    unitPrice,
    total,
    docTotal,
    docUnitPrice,
    kind,
    notes: strOf(raw.notes, 300),
    check,
    ai: {
      itemId: aiId && (!validItemIds || validItemIds.has(aiId)) ? aiId : null,
      conf: conf == null ? null : Math.min(1, Math.max(0, conf)),
      note: strOf(raw.matchNote, 200),
    },
  };
}

/**
 * Resultado arrumado da leitura.
 * @param raw JSON devolvido pela IA (ou montado à mão)
 * @param ctx { itemIds: Set, supplierIds: Set }
 */
export function normalizeResult(raw = {}, { itemIds = null, supplierIds = null } = {}) {
  const warnings = (Array.isArray(raw.warnings) ? raw.warnings : []).map((w) => strOf(w, 300)).filter(Boolean);
  const notes = (Array.isArray(raw.notes) ? raw.notes : []).map((w) => strOf(w, 300)).filter(Boolean);
  const lines = (Array.isArray(raw.items) ? raw.items : [])
    .map((it, i) => normalizeLine(it, i, itemIds))
    // linhas vazias (só numeração) não interessam
    .filter((l) => (l.desc && /[a-zà-ú]{2}/i.test(l.desc)) || l.total != null || l.unitPrice != null);

  // ----- loja -----
  const sp = raw.supplier || {};
  const taxDigits = onlyDigits(sp.cnpj);
  const supplier = {
    name: strOf(sp.name, 120),
    tradeName: strOf(sp.tradeName, 120),
    cnpj: taxDigits.length === 14 || taxDigits.length === 11 ? formatTaxId(taxDigits) : strOf(sp.cnpj, 30),
    cnpjValid: taxDigits.length === 14 || taxDigits.length === 11 ? validTaxId(taxDigits) : null,
    phone: formatPhone(sp.phone),
    email: strOf(sp.email, 200)?.toLowerCase() || null,
    address: [strOf(sp.address, 300), [strOf(sp.city, 80), strOf(sp.state, 2)?.toUpperCase()].filter(Boolean).join('/')].filter(Boolean).join(' — ') || null,
    city: strOf(sp.city, 80),
    website: strOf(sp.website, 300),
    seller: strOf(sp.seller, 120),
    catalogId: strOf(sp.catalogId, 64),
  };
  if (supplier.catalogId && supplierIds && !supplierIds.has(supplier.catalogId)) supplier.catalogId = null;
  // nome fantasia costuma ser como as pessoas chamam a loja
  supplier.display = supplier.tradeName && supplier.tradeName.length <= 40 ? supplier.tradeName : supplier.name;

  const customer = { name: strOf(raw.customer?.name, 160), cnpj: formatTaxId(raw.customer?.cnpj) };
  if (supplier.cnpj && customer.cnpj && onlyDigits(supplier.cnpj) === onlyDigits(customer.cnpj)) {
    warnings.push('O CNPJ da loja ficou igual ao do cliente. Confira os dados da loja.');
  }
  if (supplier.cnpjValid === false) warnings.push(`O CNPJ ${supplier.cnpj} não confere (pode ter sido lido errado).`);

  // ----- documento -----
  const date = cleanDate(raw.date);
  const validityDays = numOf(raw.validityDays);
  const doc = {
    type: DOC_TYPES[raw.docType] ? raw.docType : 'outro',
    number: strOf(raw.number, 60),
    date,
    validUntil: cleanDate(raw.validUntil) || (date && validityDays > 0 && validityDays < 400 ? addDays(date, validityDays) : null),
    validityDays: validityDays > 0 ? Math.round(validityDays) : null,
    payment: strOf(raw.payment, 200),
    delivery: strOf(raw.delivery, 200),
  };

  // ----- totais -----
  let freight = numOf(raw.freight);
  let discount = numOf(raw.discount);
  if (discount != null) discount = Math.abs(discount);
  const other = numOf(raw.otherCosts);
  const subtotal = numOf(raw.subtotal);
  const total = numOf(raw.total);
  const sum = (arr) => r2(arr.reduce((a, l) => a + (l.total ?? 0), 0));
  const freightLines = lines.filter((l) => l.kind === 'frete');
  const discLines = lines.filter((l) => l.kind === 'desconto');
  if (freight == null && freightLines.length) freight = sum(freightLines);
  if (discount == null && discLines.length) discount = sum(discLines);
  const goods = lines.filter((l) => l.kind !== 'frete' && l.kind !== 'desconto');
  let goodsSum = sum(goods);

  const expectedGoods = subtotal ?? (total != null ? r2(total - (freight || 0) - (other || 0) + (discount || 0)) : null);
  const sumOk = expectedGoods != null && near(goodsSum, expectedGoods);

  // conta da linha não fecha, mas os totais das linhas batem com o documento:
  // o total está certo; o erro está na quantidade ou no preço unitário.
  if (sumOk) {
    for (const l of goods) {
      if (l.check !== 'mismatch' || l.total == null || !l.qty) continue;
      const qAlt = l.unitPrice ? l.total / l.unitPrice : null;
      const pAlt = l.total / l.qty;
      const qNice = qAlt != null && isNiceQty(qAlt);
      const pNice = isNicePrice(pAlt);
      if (qNice && pNice) {
        // as duas leituras fecham a conta (700 × 1,70 ou 70 × 17,00): quem decide é a pessoa
        l.alternatives = [
          { qty: Math.round(qAlt * 1000) / 1000, unitPrice: l.unitPrice },
          { qty: l.qty, unitPrice: r4(pAlt) },
        ];
        continue;
      }
      if (qNice) {
        l.docQty = l.qty;
        l.qty = Math.round(qAlt * 1000) / 1000;
      } else {
        l.unitPrice = r4(pAlt);
      }
      l.check = 'fixed';
    }
    goodsSum = sum(goods);
  }
  const computedTotal = r2(goodsSum - (discount || 0) + (freight || 0) + (other || 0));
  const money = {
    subtotal,
    discount,
    freight,
    other,
    total,
    goodsSum,
    expectedGoods,
    sumCheck: expectedGoods == null ? 'unknown' : near(goodsSum, expectedGoods) ? 'ok' : 'mismatch',
    totalCheck: total == null ? 'unknown' : near(computedTotal, total) ? 'ok' : 'mismatch',
  };

  return { doc, supplier, customer, lines, money, notes, warnings };
}
