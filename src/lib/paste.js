// Transforma uma lista colada (Excel, Word, WhatsApp, e-mail) em materiais.
import { parseNumber, normalize } from './format.js';
import { knownUnit, isCountUnit } from './units.js';

const NUM = '(\\d+(?:[.,]\\d+)?)';
const HEADER_WORDS = /^(item|itens|material|materiais|produto|produtos|descri[cç][aã]o|qtd|qtde|quant|quantidade|unidade|und|un|obs|observa[cç][aã]o|especifica[cç][aã]o|marca)$/i;
const HEADER_HINT = /\b(item|material|produto|descri[cç][aã]o|qtd|qtde|quantidade|unidade|valor|aprovado|pre[cç]o|total|unit[aá]rio|obs)\b/i;

/** Linha de cabeçalho: nenhuma coluna com número e pelo menos uma palavra típica de título. */
function isHeaderRow(cols) {
  const filled = cols.map((c) => c.trim()).filter(Boolean);
  if (!filled.length || filled.some((c) => /\d/.test(c))) return false;
  return filled.some((c) => HEADER_HINT.test(normalize(c)));
}

function cleanName(s) {
  const t = String(s || '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,;:\-–—]+|[\s,;:\-–—]+$/g, '')
    .trim();
  return t ? t.charAt(0).toLocaleUpperCase('pt-BR') + t.slice(1) : t;
}

function isNumeric(s) {
  return /^\s*(?:R\$\s*)?\d[\d.,]*\s*$/.test(s);
}

function stripBullet(line) {
  return line
    .replace(/^[\s\-–—•*·▪●◦►✓✔☐□]+(?=\S)/, '')
    .replace(/^\d{1,3}\s*[.)-]\s+(?=\D)/, '')
    .trim();
}

const MONEY_RE = /R\$\s*\d[\d.]*(?:,\d{1,2})?/i;

/** Linha com colunas (Excel/planilha): acha quantidade, unidade, nome, valor aprovado e detalhes. */
function fromColumns(cols) {
  if (cols.every((c) => HEADER_WORDS.test(normalize(c).replace(/[.:]/g, ''))) || isHeaderRow(cols)) return null;
  const numericIdx = cols.map((c, i) => (isNumeric(c) ? i : -1)).filter((i) => i >= 0);
  // "1 | Cimento | 10 | sacos": a primeira coluna numérica é o número da linha
  let qtyIdx = numericIdx[0] ?? -1;
  if (numericIdx.length >= 2 && numericIdx[0] === 0 && !/R\$/i.test(cols[numericIdx[1]])) qtyIdx = numericIdx[1];
  // coluna com R$ antes da quantidade? então a quantidade é a primeira sem R$
  if (qtyIdx >= 0 && /R\$/i.test(cols[qtyIdx])) qtyIdx = numericIdx.find((i) => !/R\$/i.test(cols[i]) && i !== 0) ?? -1;
  const qty = qtyIdx >= 0 ? parseNumber(cols[qtyIdx]) : null;
  const skipIdx = new Set(numericIdx);
  // colunas de valor: as numéricas depois da quantidade (ou com R$)
  const moneyIdx = numericIdx.filter((i) => i > qtyIdx && i !== qtyIdx);
  let approved = null;
  let approvedPer = null;
  if (moneyIdx.length >= 2) {
    const a = parseNumber(cols[moneyIdx[0]]);
    const b = parseNumber(cols[moneyIdx[1]]);
    const q = qty || 1;
    if (a && b && Math.abs(a * q - b) <= Math.max(0.05, b * 0.01)) {
      approved = a;
      approvedPer = 'unit';
    } else {
      approved = a;
    }
  } else if (moneyIdx.length === 1) {
    approved = parseNumber(cols[moneyIdx[0]]);
  }
  let unit = null;
  let unitIdx = -1;
  cols.forEach((c, i) => {
    if (unitIdx === -1 && i !== qtyIdx && knownUnit(c)) {
      unit = knownUnit(c);
      unitIdx = i;
    }
  });
  const texts = cols
    .map((c, i) => ({ c: c.trim(), i }))
    .filter(({ c, i }) => c && !skipIdx.has(i) && i !== unitIdx);
  if (!texts.length) return null;
  const nameCol = texts[0];
  const rest = texts.slice(1).map((t) => t.c);
  const sub = fromFree(nameCol.c);
  return {
    name: sub.name,
    qty: qty ?? sub.qty,
    unit: unit || sub.unit,
    spec: rest.join(', '),
    approved: approved && approved > 0 ? approved : sub.approved ?? null,
    approvedPer: approved ? approvedPer : sub.approvedPer ?? null,
  };
}

/** Linha de texto livre: "10 sacos de cimento", "Cimento CP-II - 10 sc", "Fita isolante (5 un)". */
export function fromFree(line) {
  // valor em reais na linha ("... - R$ 350,00") vira o valor aprovado
  const money = String(line).match(MONEY_RE);
  if (money) {
    const rest = String(line)
      .replace(MONEY_RE, ' ')
      .replace(/\b(aprovado|valor|vlr|total|unit[aá]rio)\b\s*:?/gi, ' ')
      .replace(/\s*[-–—|:;,]\s*$/, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    const r = fromFreeText(rest);
    return { ...r, approved: parseNumber(money[0]), approvedPer: null };
  }
  return { ...fromFreeText(line), approved: null, approvedPer: null };
}

function fromFreeText(line) {
  let m;
  const text = line.trim();

  // "10 sacos de cimento", "2x fita", "10kg de argamassa", "1,5 m de cabo"
  m = text.match(new RegExp(`^${NUM}\\s*(?:x\\b|×)?\\s*([A-Za-zÀ-ÿ²³]+\\.?)?\\s+(?:(?:de|do|da)\\s+)?(.+)$`, 'i'));
  if (m) {
    const qty = parseNumber(m[1]);
    const maybeUnit = m[2];
    const unit = maybeUnit ? knownUnit(maybeUnit) : null;
    if (maybeUnit && !unit) {
      // a palavra não é unidade: faz parte do nome ("10 lâmpadas LED")
      return { name: cleanName(`${maybeUnit} ${m[3]}`), qty, unit: 'un', spec: '' };
    }
    return { name: cleanName(m[3]), qty, unit: unit || 'un', spec: '' };
  }

  // "Cimento CP-II - 10 sacos", "Fita isolante: 5", "Tinta | 3 latas", "Lixa qtd 10"
  m = text.match(new RegExp(`^(.+?)\\s*(?:[-–—:|=]|\\bqtd?e?\\.?|\\bquant(?:idade)?\\.?)\\s*${NUM}\\s*([A-Za-zÀ-ÿ²³]+\\.?)?\\s*$`, 'i'));
  if (m && cleanName(m[1])) {
    const unit = m[3] ? knownUnit(m[3]) : null;
    if (!m[3] || unit) return { name: cleanName(m[1]), qty: parseNumber(m[2]), unit: unit || 'un', spec: '' };
  }

  // "Fita isolante (5 un)" / "Fita isolante (5)"
  m = text.match(new RegExp(`^(.+?)\\s*\\(\\s*${NUM}\\s*([A-Za-zÀ-ÿ²³]+\\.?)?\\s*\\)\\s*$`, 'i'));
  if (m) {
    const unit = m[3] ? knownUnit(m[3]) : null;
    if (!m[3] || unit) return { name: cleanName(m[1]), qty: parseNumber(m[2]), unit: unit || 'un', spec: '' };
  }

  // "Fita isolante x5" / "Fita isolante 5x"
  m = text.match(/^(.+?)\s+(?:x\s*(\d+)|(\d+)\s*x)\s*$/i);
  if (m) return { name: cleanName(m[1]), qty: parseNumber(m[2] || m[3]), unit: 'un', spec: '' };

  // "Disjuntor 20A 4 unidades" — só com unidades de contagem (evita confundir "Tinta 18 L")
  m = text.match(new RegExp(`^(.+?)\\s+${NUM}\\s*([A-Za-zÀ-ÿ]+\\.?)\\s*$`, 'i'));
  if (m && isCountUnit(m[3])) return { name: cleanName(m[1]), qty: parseNumber(m[2]), unit: knownUnit(m[3]), spec: '' };

  return { name: cleanName(text), qty: null, unit: 'un', spec: '' };
}

/* ---------- tabelas com cabeçalho ---------- */

const ROLE_TESTS = [
  ['approved', /aprovad/],
  ['unitValue', /(unit[aá]rio|v\.?\s*unit|pre[cç]o\s*(un|unit)|valor\s*(un|unit)|vl\.?\s*un)/],
  ['totalValue', /(total|valor\s*global|vl\.?\s*tot)/],
  ['qty', /^(qtd|qtde|qde|quant|quantidade)/],
  ['unit', /^(un|und|unid|unidade|medida|u\.?\s*m\.?|unid\.?\s*medida)\.?$/],
  ['name', /(descri|material|materiais|produto|insumo|^nome|especifica[cç][aã]o do|^item\s+descri)/],
  ['spec', /(obs|observa|marca|especifica|detalhe|refer|modelo)/],
  ['category', /(categoria|grupo|setor|dimens|classe)/],
  ['index', /^(item|itens|n|n[ºo°]|num|numero|#|seq|c[oó]d|codigo|código)\.?$/],
];

function headerRoles(cols) {
  const roles = {};
  cols.forEach((raw, i) => {
    const c = normalize(raw).replace(/[:]/g, '').trim();
    if (!c) return;
    for (const [role, re] of ROLE_TESTS) {
      if (re.test(c) && roles[role] == null) {
        // "valor unitário aprovado" -> aprovado por unidade
        if (role === 'approved' && /unit|un\b/.test(c)) roles.approvedUnit = true;
        roles[role] = i;
        break;
      }
    }
  });
  return roles;
}

const SKIP_ROW = /^(total|subtotal|sub-total|total geral|valor total|soma)\b/i;

function fromHeaderRow(cols, roles, headerLen) {
  // linha com colunas a mais que o cabeçalho (ex.: número da linha sem título): desloca
  let shift = 0;
  if (cols.length > headerLen && roles.name != null) {
    const diff = cols.length - headerLen;
    if (isNumeric(String(cols[roles.name] ?? '')) && !isNumeric(String(cols[roles.name + diff] ?? ''))) shift = diff;
  }
  const get = (r) => (roles[r] != null ? String(cols[roles[r] + shift] ?? '').trim() : '');
  let name = get('name');
  if (!name && roles.index != null && roles.name == null) {
    // coluna "Item" com texto (não é número da linha): é o nome
    const v = get('index');
    if (v && !/^\d+([.,]\d+)?$/.test(v)) name = v;
  }
  if (!name) {
    // sem coluna de nome reconhecida: maior texto da linha
    name = cols
      .map((c, i) => ({ c: String(c || '').trim(), i }))
      .filter(({ c, i }) => c && !isNumeric(c) && !Object.values(roles).includes(i))
      .sort((a, b) => b.c.length - a.c.length)[0]?.c || '';
  }
  name = cleanName(stripBullet(name));
  if (!name || SKIP_ROW.test(name)) return null;
  const qty = parseNumber(get('qty'));
  const unitRaw = get('unit');
  const sub = fromFree(name);
  let approved = null;
  let approvedPer = null;
  if (roles.approved != null) {
    approved = parseNumber(get('approved'));
    approvedPer = roles.approvedUnit ? 'unit' : 'total';
  } else if (roles.totalValue != null && parseNumber(get('totalValue'))) {
    approved = parseNumber(get('totalValue'));
    approvedPer = 'total';
  } else if (roles.unitValue != null && parseNumber(get('unitValue'))) {
    approved = parseNumber(get('unitValue'));
    approvedPer = 'unit';
  }
  return {
    name: qty != null ? name : sub.name,
    qty: qty ?? sub.qty,
    unit: unitRaw ? knownUnit(unitRaw) || unitRaw.slice(0, 40) : sub.unit,
    spec: get('spec'),
    category: get('category'),
    approved: approved && approved > 0 ? approved : null,
    approvedPer: approved && approved > 0 ? approvedPer : null,
  };
}

function splitCols(line, sep) {
  if (sep === '\t') return line.split('\t');
  // ; ou , respeitando aspas
  const out = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (q && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else q = !q;
    } else if (ch === sep && !q) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

/** Converte CSV (; ou ,) em texto separado por tabulação, como o que vem do Excel. */
export function csvToTsv(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  const sample = lines.slice(0, 10).join('\n');
  const sep = (sample.match(/\t/g) || []).length ? '\t' : (sample.match(/;/g) || []).length >= (sample.match(/,/g) || []).length ? ';' : ',';
  return lines.map((l) => splitCols(l, sep).map((c) => c.replace(/\t/g, ' ').trim()).join('\t')).join('\n');
}

/**
 * Recebe o texto colado e devolve [{ name, qty, unit, spec, category, approved, approvedPer }].
 * qty null = não informado (vira 1 ao importar).
 */
export function parseList(text) {
  const lines = String(text || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter((l) => l.trim());
  const tabbed = lines.filter((l) => l.includes('\t')).length;
  const out = [];

  // Tabela com cabeçalho (Excel, Word, CSV): usa os nomes das colunas
  if (tabbed >= Math.max(1, Math.ceil(lines.length * 0.5))) {
    let roles = null;
    let headerAt = -1;
    let headerLen = 0;
    for (let i = 0; i < Math.min(lines.length, 8); i++) {
      const cols = lines[i].split('\t');
      if (isHeaderRow(cols)) {
        const r = headerRoles(cols);
        if (r.name != null || r.qty != null || r.approved != null || r.totalValue != null) {
          roles = r;
          headerAt = i;
          headerLen = cols.length;
          break;
        }
      }
    }
    if (roles) {
      for (const line of lines.slice(headerAt + 1)) {
        const cols = line.split('\t');
        if (isHeaderRow(cols)) continue;
        const row = fromHeaderRow(cols, roles, headerLen);
        if (row) out.push(finish(row));
      }
      return out;
    }
  }

  for (const raw of lines) {
    const hasTabs = raw.includes('\t');
    const line = hasTabs ? raw : stripBullet(raw);
    if (!line.trim()) continue;
    let row = null;
    if (hasTabs) {
      row = fromColumns(line.split('\t'));
    } else if (/;/.test(line) && line.split(';').length >= 2) {
      row = fromColumns(line.split(';'));
    } else if (/ {3,}/.test(line)) {
      row = fromColumns(line.split(/ {3,}/));
    } else if (/\.{4,}/.test(line)) {
      // "Cimento ........ 10 sc"
      row = fromFree(line.replace(/\s*\.{4,}\s*/, ' - '));
    } else {
      if (HEADER_WORDS.test(normalize(line).replace(/[.:]/g, ''))) continue;
      row = fromFree(line);
    }
    if (!row || !row.name || SKIP_ROW.test(row.name)) continue;
    out.push(finish(row));
  }
  return out;
}

function finish(row) {
  const r = { category: '', ...row };
  if (r.qty != null && (!Number.isFinite(r.qty) || r.qty <= 0)) r.qty = null;
  r.name = r.name.slice(0, 300);
  r.spec = (r.spec || '').slice(0, 2000);
  r.category = (r.category || '').slice(0, 80);
  return r;
}
