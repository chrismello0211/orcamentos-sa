// Pedido de orçamento em PDF: a lista de materiais para mandar às lojas, sem preços nem link do quadro.
// Carregado só quando alguém abre "Lista em PDF para as lojas" (o gerador de PDF é grande).
import { jsPDF } from 'jspdf';
import { num } from './format.js';
import { qtyOf } from './analysis.js';
import { unitShort } from './units.js';

// As fontes padrão do PDF só têm os caracteres do Latin-1 e alguns do Windows-1252.
const EXTRA = new Set([...'–—‘’‚“”„•…€™‰ŒœŠšŽžŸƒˆ˜†‡']);
const SWAP = { '⌀': 'Ø', '≥': '>=', '≤': '<=', '≈': '~', '−': '-', '‐': '-', '‑': '-', '″': '"', '′': "'", '\u00a0': ' ', '\u202f': ' ' };
export function pdfText(v) {
  return [...String(v ?? '').normalize('NFC')]
    .map((c) => SWAP[c] ?? (c.charCodeAt(0) <= 255 || EXTRA.has(c) ? c : '?'))
    .join('')
    .replace(/[\u0000-\u0008\u000b-\u001f]/g, '');
}

/** Nome de arquivo só com letras, números, espaço, ponto, traço e sublinhado. */
export function rfqFileName(budgetName) {
  const clean = String(budgetName || 'materiais')
    .normalize('NFC')
    .replace(/[^\p{L}\p{N} ._-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return `Pedido de orçamento - ${clean || 'materiais'}.pdf`;
}

// cores do app
const INK = [24, 33, 58];
const INK2 = [71, 80, 106];
const INK3 = [99, 107, 130];
const LINE = [214, 219, 230];
const SOFT = [238, 241, 246];
const FILLIN = [246, 248, 253];
const YELLOW = [255, 228, 94];

/** Marca do app: quadrado amarelo arredondado com uma etiqueta de preço. */
function brandMark(doc, x, y, s) {
  doc.setFillColor(...YELLOW);
  doc.roundedRect(x, y, s, s, s * 0.24, s * 0.24, 'F');
  // etiqueta: casa deitada com furo
  const k = s / 10;
  doc.setDrawColor(...INK);
  doc.setLineWidth(0.32);
  doc.setLineJoin('round');
  doc.lines(
    [
      [3.6 * k, 0],
      [2.6 * k, 2.6 * k],
      [-2.6 * k, 2.6 * k],
      [-3.6 * k, 0],
    ],
    x + 2.1 * k,
    y + 2.4 * k,
    [1, 1],
    'S',
    true,
  );
  doc.setFillColor(...INK);
  doc.circle(x + 3.4 * k, y + 5 * k, 0.55 * k, 'F');
}

/**
 * items: materiais na ordem da lista. Devolve um Blob (application/pdf).
 * opts: { title: nome do orçamento, by: quem pede, date: Date }
 */
export function buildRfqPdf(items, { title = '', by = '', date = new Date() } = {}) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  doc.setProperties({ title: pdfText(`Pedido de orçamento - ${title}`), creator: 'Orçamentos' });
  const W = 210;
  const H = 297;
  const M = 15;
  const R = W - M;
  // colunas: nº | material | qtd | un | preço unit. | total
  const cols = [
    { key: 'n', w: 9, align: 'right', label: 'Nº' },
    { key: 'name', w: 0, align: 'left', label: 'Material' },
    { key: 'qty', w: 16, align: 'right', label: 'Qtd' },
    { key: 'unit', w: 13, align: 'left', label: 'Un' },
    { key: 'price', w: 28, align: 'right', label: 'Preço unit. (R$)' },
    { key: 'total', w: 28, align: 'right', label: 'Total (R$)' },
  ];
  cols[1].w = R - M - cols.reduce((s, c) => s + c.w, 0);
  let x = M;
  for (const c of cols) {
    c.x = x;
    x += c.w;
  }
  const PAD = 2.2;
  const fillX = cols[4].x;
  const fillW = cols[4].w + cols[5].w;

  const text = (t, px, py, o = {}) => doc.text(pdfText(t), px, py, o);
  const color = (c) => doc.setTextColor(c[0], c[1], c[2]);

  // ----- cabeçalho -----
  let y = M;
  brandMark(doc, M, y, 10);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(19);
  color(INK);
  text('Pedido de orçamento', M + 14, y + 7.4);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  color(INK3);
  text(date.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' }), R, y + 4.2, { align: 'right' });
  if (by) text(`Solicitado por ${by}`, R, y + 8.6, { align: 'right' });
  y += 16;
  if (title) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12.5);
    color(INK2);
    const tl = doc.splitTextToSize(pdfText(title), R - M);
    doc.text(tl, M, y);
    y += tl.length * 5.6;
  }
  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.3);
  doc.line(M, y, R, y);
  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  color(INK2);
  const intro = doc.splitTextToSize(
    pdfText(
      'Por favor, preencha o preço unitário de cada material e devolva este pedido com o frete, o prazo de entrega, a forma de pagamento e a validade da proposta. Se não trabalhar com algum item, deixe a linha em branco.',
    ),
    R - M,
  );
  doc.text(intro, M, y);
  y += intro.length * 4.4 + 4;

  // ----- tabela -----
  const head = () => {
    doc.setFillColor(...SOFT);
    doc.rect(M, y, R - M, 8.5, 'F');
    doc.setDrawColor(185, 193, 211);
    doc.setLineWidth(0.3);
    doc.line(M, y + 8.5, R, y + 8.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.3);
    color(INK2);
    for (const c of cols) {
      const tx = c.align === 'right' ? c.x + c.w - PAD : c.x + PAD;
      text(c.label, tx, y + 5.6, { align: c.align });
    }
    y += 8.5;
  };
  head();

  const bottom = H - M - 9;
  items.forEach((it, i) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    const nameLines = doc.splitTextToSize(pdfText(it.name), cols[1].w - PAD * 2);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    const specLines = it.spec ? doc.splitTextToSize(pdfText(it.spec), cols[1].w - PAD * 2).slice(0, 6) : [];
    const h = Math.max(10, 4.6 + nameLines.length * 4.1 + specLines.length * 3.5 + 2.6);
    if (y + h > bottom) {
      doc.addPage();
      y = M;
      head();
    }
    // colunas da loja preencher, em azul bem claro
    doc.setFillColor(...FILLIN);
    doc.rect(fillX, y, fillW, h, 'F');
    const base = y + 5.6;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    color(INK3);
    text(String(i + 1), cols[0].x + cols[0].w - PAD, base, { align: 'right' });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    color(INK);
    doc.text(nameLines, cols[1].x + PAD, base);
    if (specLines.length) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      color(INK3);
      doc.text(specLines, cols[1].x + PAD, base + nameLines.length * 4.1 - 0.2);
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    color(INK);
    const q = Number(it.qty);
    text(Number.isFinite(q) && q > 0 ? num(qtyOf(it)) : '', cols[2].x + cols[2].w - PAD, base, { align: 'right' });
    color(INK2);
    text(unitShort(it.unit), cols[3].x + PAD, base);
    // linha para escrever o preço e o total
    doc.setDrawColor(196, 204, 222);
    doc.setLineWidth(0.2);
    doc.line(cols[4].x + 4, y + h - 2.8, cols[4].x + cols[4].w - PAD, y + h - 2.8);
    doc.line(cols[5].x + 4, y + h - 2.8, cols[5].x + cols[5].w - PAD, y + h - 2.8);
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.15);
    doc.line(M, y + h, R, y + h);
    y += h;
  });

  // ----- dados da proposta (duas colunas) -----
  const fields = [
    ['Loja', 'Contato / telefone'],
    ['Frete', 'Prazo de entrega'],
    ['Forma de pagamento', 'Validade da proposta'],
    ['Total geral (R$)', ''],
  ];
  const boxH = 11.5;
  const need = 16 + fields.length * (boxH + 3);
  if (y + need > bottom) {
    doc.addPage();
    y = M;
  } else {
    y += 9;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  color(INK);
  text('Dados da proposta', M, y + 3);
  const tw = doc.getTextWidth('Dados da proposta');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  color(INK3);
  text('preenchidos pela loja', M + tw + 2.5, y + 3);
  y += 7;
  const gap = 5;
  const half = (R - M - gap) / 2;
  for (const [a, b] of fields) {
    [a, b].forEach((label, k) => {
      if (!label) return;
      const bx = M + k * (half + gap);
      doc.setFillColor(...FILLIN);
      doc.setDrawColor(...LINE);
      doc.setLineWidth(0.25);
      doc.roundedRect(bx, y, half, boxH, 1.6, 1.6, 'FD');
      doc.setFontSize(7.6);
      color(INK3);
      text(label, bx + 2.6, y + 3.9);
    });
    y += boxH + 3;
  }

  // ----- rodapé com página -----
  const pages = doc.getNumberOfPages();
  for (let pg = 1; pg <= pages; pg++) {
    doc.setPage(pg);
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.2);
    doc.line(M, H - M + 0.5, R, H - M + 0.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    color(INK3);
    text(`${title ? `${title}, ` : ''}${items.length} ${items.length === 1 ? 'material' : 'materiais'}`, M, H - M + 5);
    text(`Página ${pg} de ${pages}`, R, H - M + 5, { align: 'right' });
  }
  return doc.output('blob');
}
