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

const INK = [24, 33, 58];
const INK2 = [71, 80, 106];
const INK3 = [115, 123, 146];
const LINE = [205, 211, 224];
const SOFT = [243, 245, 250];

/**
 * items: materiais na ordem da lista. Devolve um Blob (application/pdf).
 * opts: { title: nome do orçamento, date: Date }
 */
export function buildRfqPdf(items, { title = '', date = new Date() } = {}) {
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
    { key: 'qty', w: 17, align: 'right', label: 'Qtd' },
    { key: 'unit', w: 13, align: 'left', label: 'Un' },
    { key: 'price', w: 27, align: 'right', label: 'Preço unit. (R$)' },
    { key: 'total', w: 27, align: 'right', label: 'Total (R$)' },
  ];
  cols[1].w = R - M - cols.reduce((s, c) => s + c.w, 0);
  let x = M;
  for (const c of cols) {
    c.x = x;
    x += c.w;
  }
  const PAD = 2;

  const text = (t, px, py, o = {}) => doc.text(pdfText(t), px, py, o);
  const color = (c) => doc.setTextColor(c[0], c[1], c[2]);

  // ----- cabeçalho -----
  let y = M + 4;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  color(INK);
  text('Pedido de orçamento', M, y + 3);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  color(INK3);
  text(`Data: ${date.toLocaleDateString('pt-BR')}`, R, y + 3, { align: 'right' });
  y += 10;
  if (title) {
    doc.setFontSize(12.5);
    color(INK2);
    const tl = doc.splitTextToSize(pdfText(title), R - M);
    doc.text(tl, M, y + 2);
    y += tl.length * 5.4;
  }
  y += 3;
  doc.setFontSize(9.5);
  color(INK2);
  const intro = doc.splitTextToSize(
    pdfText(
      'Por favor, informe o preço unitário de cada material e devolva este pedido com o frete, o prazo de entrega, a forma de pagamento e a validade da proposta. Se não trabalhar com algum item, deixe a linha em branco.',
    ),
    R - M,
  );
  doc.text(intro, M, y + 2);
  y += intro.length * 4.4 + 4;

  // ----- tabela -----
  const head = () => {
    doc.setFillColor(...SOFT);
    doc.rect(M, y, R - M, 8, 'F');
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.25);
    doc.line(M, y + 8, R, y + 8);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    color(INK2);
    for (const c of cols) {
      const tx = c.align === 'right' ? c.x + c.w - PAD : c.x + PAD;
      text(c.label, tx, y + 5.3, { align: c.align });
    }
    y += 8;
  };
  head();

  const bottom = H - M - 8;
  items.forEach((it, i) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    const nameLines = doc.splitTextToSize(pdfText(it.name), cols[1].w - PAD * 2);
    doc.setFontSize(8);
    const specLines = it.spec ? doc.splitTextToSize(pdfText(it.spec), cols[1].w - PAD * 2).slice(0, 6) : [];
    const h = Math.max(9, 4.2 + nameLines.length * 4.1 + specLines.length * 3.5 + 2.2);
    if (y + h > bottom) {
      doc.addPage();
      y = M;
      head();
    }
    const base = y + 5.4;
    doc.setFontSize(9.5);
    color(INK3);
    text(String(i + 1), cols[0].x + cols[0].w - PAD, base, { align: 'right' });
    color(INK);
    doc.text(nameLines, cols[1].x + PAD, base);
    if (specLines.length) {
      doc.setFontSize(8);
      color(INK3);
      doc.text(specLines, cols[1].x + PAD, base + nameLines.length * 4.1 - 0.4);
    }
    doc.setFontSize(9.5);
    color(INK);
    const q = Number(it.qty);
    text(Number.isFinite(q) && q > 0 ? num(qtyOf(it)) : '', cols[2].x + cols[2].w - PAD, base, { align: 'right' });
    text(unitShort(it.unit), cols[3].x + PAD, base);
    // espaços para a loja preencher
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.2);
    doc.line(cols[4].x + 3, y + h - 2.6, cols[4].x + cols[4].w - PAD, y + h - 2.6);
    doc.line(cols[5].x + 3, y + h - 2.6, cols[5].x + cols[5].w - PAD, y + h - 2.6);
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.15);
    doc.line(M, y + h, R, y + h);
    y += h;
  });

  // ----- dados da proposta -----
  const fields = ['Loja', 'Contato / telefone', 'Frete', 'Prazo de entrega', 'Forma de pagamento', 'Validade da proposta', 'Total geral'];
  const need = 12 + fields.length * 9;
  if (y + need > bottom) {
    doc.addPage();
    y = M;
  } else {
    y += 8;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  color(INK);
  text('Dados da proposta (preenchido pela loja)', M, y + 4);
  y += 9;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  for (const f of fields) {
    color(INK2);
    text(`${f}:`, M, y + 5);
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.2);
    doc.line(M + 45, y + 5.6, R, y + 5.6);
    y += 9;
  }

  // ----- rodapé com página -----
  const pages = doc.getNumberOfPages();
  for (let pg = 1; pg <= pages; pg++) {
    doc.setPage(pg);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    color(INK3);
    text(`${items.length} ${items.length === 1 ? 'material' : 'materiais'}`, M, H - M + 2);
    text(`Página ${pg} de ${pages}`, R, H - M + 2, { align: 'right' });
  }
  return doc.output('blob');
}
