// Formatação e leitura de números/textos no padrão brasileiro.

const brl = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const dec = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 });
const dec2 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "R$ 1.234,56" (com espaço não separável entre R$ e o número). */
export function money(v) {
  if (v == null || !Number.isFinite(v)) return '—';
  return brl.format(v);
}

/** Centavos inteiros -> "R$ 1.234,56". */
export function cents(v) {
  return money(v == null ? null : v / 100);
}

/** "32,90" — para preencher campos de preço. */
export function moneyInput(v) {
  if (v == null || !Number.isFinite(v)) return '';
  return dec2.format(v);
}

/** "1.234,5" */
export function num(v) {
  if (v == null || !Number.isFinite(v)) return '';
  return dec.format(v);
}

/** Percentual curto: 0.0512 -> "5%" ; 0.004 -> "0,4%" */
export function pct(ratio) {
  if (!Number.isFinite(ratio)) return '';
  const p = ratio * 100;
  const s = Math.abs(p) < 1 ? dec.format(Math.round(p * 10) / 10) : dec.format(Math.round(p));
  return `${s}%`;
}

/**
 * Lê números escritos de qualquer jeito: "R$ 1.234,56", "1234,5", "32.90", "1.500", "10".
 * Retorna null quando não há número.
 */
export function parseNumber(input) {
  if (input == null) return null;
  if (typeof input === 'number') return Number.isFinite(input) ? input : null;
  let s = String(input).trim();
  if (!s) return null;
  const negative = /^-/.test(s.replace(/^R\$\s*/i, ''));
  s = s.replace(/[^\d.,]/g, '');
  if (!/\d/.test(s)) return null;
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma >= 0 && lastDot >= 0) {
    if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
  } else if (lastComma >= 0) {
    const parts = s.split(',');
    s = parts.length > 2 ? parts.join('') : parts.join('.');
  } else if (lastDot >= 0) {
    const parts = s.split('.');
    if (parts.length > 2) s = parts.join('');
    else if (parts[1].length === 3 && parts[0] !== '' && parts[0] !== '0') s = parts.join('');
  }
  s = s.replace(/^\./, '0.').replace(/\.$/, '');
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return negative ? -n : n;
}

/** Texto sem acentos e em minúsculas, para busca. */
export function normalize(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

export function plural(n, one, many) {
  return `${num(n)} ${n === 1 ? one : many}`;
}

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const dayMonth = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short' });
const fullDate = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
const timeFmt = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });

/** "agora", "há 5 min", "há 2 h", "ontem", "3 de dez." */
export function relTime(ms, now = Date.now()) {
  if (!ms) return '';
  const diff = now - ms;
  if (diff < 45 * 1000) return 'agora';
  if (diff < HOUR) return `há ${Math.max(1, Math.round(diff / MIN))} min`;
  if (diff < DAY && new Date(ms).getDate() === new Date(now).getDate()) return `há ${Math.round(diff / HOUR)} h`;
  if (diff < 2 * DAY) return `ontem, ${timeFmt.format(ms)}`;
  return dayMonth.format(ms).replace('.', '');
}

export function dateStr(ms) {
  return ms ? fullDate.format(ms) : '';
}

/** Link de WhatsApp a partir de um telefone brasileiro. */
export function waLink(phone, text) {
  let d = String(phone || '').replace(/\D/g, '');
  if (!d) return null;
  if (d.length === 10 || d.length === 11) d = `55${d}`;
  if (d.length < 12) return null;
  const q = text ? `?text=${encodeURIComponent(text)}` : '';
  return `https://wa.me/${d}${q}`;
}

export function telLink(phone) {
  const d = String(phone || '').replace(/[^\d+]/g, '');
  return d.length >= 8 ? `tel:${d}` : null;
}

/** Garante http(s):// e devolve null se não parecer um link. */
export function safeUrl(url) {
  const s = String(url || '').trim();
  if (!s) return null;
  const withProto = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  try {
    const u = new URL(withProto);
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) return null;
    return u.href;
  } catch {
    return null;
  }
}

export function hostOf(url) {
  const u = safeUrl(url);
  if (!u) return '';
  return new URL(u).hostname.replace(/^www\./, '');
}

/** Iniciais para avatar: "Alinny Souza" -> "AS"; "Pri" -> "PR". */
export function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** Lista em português: ["A","B","C"] -> "A, B e C". */
export function joinPt(list) {
  const a = list.filter(Boolean);
  if (a.length <= 1) return a.join('');
  return `${a.slice(0, -1).join(', ')} e ${a[a.length - 1]}`;
}
