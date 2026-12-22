// Gera as planilhas .xlsx: a de um orçamento (mapa de cotação, plano, cotações, lojas)
// e a geral (orçamentos, lista geral de materiais com preços, catálogo de fornecedores).
import ExcelJS from 'exceljs';
import { buildIndex, bestOption, planFromDecisions, qtyOf, storeCost, approvalOf, complianceOf, rulesOf, siteOf } from './analysis.js';
import { nameWithCity, supplierCity } from './places.js';
import { qtyLabel, unitShort } from './units.js';
import { safeUrl } from './format.js';

const BRL = '"R$" #,##0.00';
const INK = 'FF18213A';
const MUTED = 'FF5B6478';
const LINE = 'FFDDE2EA';
const PEN = 'FF2B45C8';
const MARKER = 'FFFFE45E';
const OK = 'FF16804F';
const HEAD_FILL = 'FFEEF1F6';

const AVAIL = { ok: 'Disponível', order: 'Sob encomenda', out: 'Em falta' };
const BULK = { yes: 'Sim', partial: 'Em parte', no: 'Não' };
const COMPLIANCE = { ok: 'Dentro do aprovado', tol: 'Dentro da tolerância', auth: 'Precisa de autorização' };
const TOL_FILL = 'FFFDF0D9';
const AUTH_FILL = 'FFFCE8EA';

function headerRow(ws, values, rowNumber) {
  const row = ws.getRow(rowNumber);
  row.values = values;
  row.font = { bold: true, color: { argb: INK } };
  row.alignment = { vertical: 'middle', wrapText: true };
  row.height = 30;
  row.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEAD_FILL } };
    cell.border = { bottom: { style: 'thin', color: { argb: LINE } } };
  });
  return row;
}

function titleRows(ws, title, subtitle) {
  ws.getCell('A1').value = title;
  ws.getCell('A1').font = { bold: true, size: 15, color: { argb: INK } };
  ws.getCell('A2').value = subtitle;
  ws.getCell('A2').font = { size: 10, color: { argb: MUTED } };
}

/** O Excel não guarda fuso: grava a hora como ela aparece aqui (horário local). */
function localDate(ms) {
  const d = new Date(ms);
  return new Date(ms - d.getTimezoneOffset() * 60000);
}

function stamp() {
  return new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

export async function exportExcel(d, title) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Orçamentos';
  wb.created = new Date();
  const items = d.itemList;
  const suppliers = d.costSuppliers || d.suppliers;
  const tol = Number.isFinite(d.tolerance) ? d.tolerance : 10;
  // REC: sem valor aprovado por material (apTol = false); vale o limite da compra toda
  const rules = d.rules || rulesOf(d.budget, d.board);
  const apTol = rules.apTol;
  const index = d.index || buildIndex(items, suppliers, d.quoteList, apTol);
  const hasApproval = items.some((it) => approvalOf(it, apTol));
  const name = (id) => nameWithCity(suppliers[id]) || 'Loja';

  // Lojas que aparecem em alguma cotação, mais cotadas primeiro
  const count = new Map();
  for (const q of d.quoteList) if (d.items[q.itemId] && suppliers[q.supplierId]) count.set(q.supplierId, (count.get(q.supplierId) || 0) + 1);
  const sups = [...d.supplierList].sort((a, b) => (count.get(b.id) || 0) - (count.get(a.id) || 0) || a.name.localeCompare(b.name, 'pt-BR'));

  /* ---------- 1. Mapa de cotação ---------- */
  const ws = wb.addWorksheet('Mapa de cotação', { views: [{ state: 'frozen', xSplit: 1, ySplit: 4 }] });
  titleRows(ws, title, `Mapa de cotação (preço por unidade). Gerado em ${stamp()}. Amarelo = menor preço; verde = loja escolhida.`);
  const fixed = ['Material', 'Especificação', 'Qtd', 'Unidade', ...(hasApproval ? ['Aprovado (total)', `Limite (+${tol}%)`] : [])];
  const tail = ['Menor preço', 'Loja escolhida', 'Preço escolhido', 'Total escolhido', 'Situação', ...(hasApproval ? ['Valor aprovado'] : [])];
  const F = fixed.length;
  headerRow(ws, [...fixed, ...sups.map((s) => nameWithCity(s)), ...tail], 4);
  ws.getColumn(1).width = 34;
  ws.getColumn(2).width = 26;
  ws.getColumn(3).width = 8;
  ws.getColumn(4).width = 10;
  if (hasApproval) {
    ws.getColumn(5).width = 15;
    ws.getColumn(6).width = 15;
  }
  sups.forEach((_, i) => (ws.getColumn(F + 1 + i).width = 15));
  const t0 = F + 1 + sups.length;
  [14, 22, 15, 16, 16, 22].forEach((w, i) => (ws.getColumn(t0 + i).width = w));

  const STATUS = { none: 'Sem cotação', one: 'Só 1 cotação', ok: 'Cotado', decided: 'Loja escolhida', bought: 'Comprado' };
  let r = 5;
  for (const it of items) {
    const opts = index.get(it.id) || [];
    const best = bestOption(opts);
    const validCount = opts.filter((o) => o.valid).length;
    const chosen = it.decision ? opts.find((o) => o.supplierId === it.decision && Number.isFinite(o.price)) : null;
    const row = ws.getRow(r);
    row.getCell(1).value = it.name;
    row.getCell(2).value = it.spec || '';
    row.getCell(3).value = qtyOf(it);
    row.getCell(4).value = unitShort(it.unit);
    const ap = approvalOf(it, apTol);
    if (hasApproval && ap) {
      row.getCell(5).value = ap.total / 100;
      row.getCell(5).numFmt = BRL;
      row.getCell(6).value = ap.limit / 100;
      row.getCell(6).numFmt = BRL;
    }
    sups.forEach((s, i) => {
      const o = opts.find((x) => x.supplierId === s.id);
      const cell = row.getCell(F + 1 + i);
      if (!o || !Number.isFinite(o.price)) return;
      cell.value = o.price;
      cell.numFmt = BRL;
      if (!o.valid) {
        cell.font = { strike: true, color: { argb: MUTED } };
        cell.note = AVAIL[o.quote.availability] || 'Indisponível';
      }
      if (o.compliance === 'auth') cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AUTH_FILL } };
      if (o.valid && validCount > 1 && best && o.price === best.price) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: MARKER } };
      if (o.compliance === 'auth') cell.note = 'Passa do aprovado + tolerância: precisa de autorização';
      if (it.decision === s.id) {
        cell.font = { ...(cell.font || {}), bold: true, color: { argb: OK } };
        cell.border = { top: { style: 'thin', color: { argb: OK } }, bottom: { style: 'thin', color: { argb: OK } }, left: { style: 'thin', color: { argb: OK } }, right: { style: 'thin', color: { argb: OK } } };
      }
    });
    if (best) {
      row.getCell(t0).value = best.price;
      row.getCell(t0).numFmt = BRL;
    }
    row.getCell(t0 + 1).value = chosen ? name(chosen.supplierId) : '';
    if (chosen) {
      row.getCell(t0 + 2).value = chosen.price;
      row.getCell(t0 + 2).numFmt = BRL;
      row.getCell(t0 + 3).value = { formula: `${ws.getColumn(3).letter}${r}*${ws.getColumn(t0 + 2).letter}${r}`, result: qtyOf(it) * chosen.price };
      row.getCell(t0 + 3).numFmt = BRL;
    }
    row.getCell(t0 + 4).value = STATUS[d.status?.get(it.id)] || '';
    if (hasApproval && ap) {
      const ref = chosen || best;
      const comp = ref ? complianceOf(ap, it, ref.price) : null;
      const c = row.getCell(t0 + 5);
      c.value = comp ? COMPLIANCE[comp] : 'Sem preço';
      if (comp === 'auth') {
        c.font = { bold: true, color: { argb: 'FFC4313B' } };
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AUTH_FILL } };
      } else if (comp === 'tol') c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: TOL_FILL } };
    }
    row.alignment = { vertical: 'top', wrapText: true };
    r++;
  }
  // Totais por loja
  const foot = ws.getRow(r + 1);
  foot.getCell(1).value = 'Se comprar tudo nesta loja';
  foot.getCell(1).font = { bold: true };
  sups.forEach((s, i) => {
    let sum = 0;
    let n = 0;
    for (const it of items) {
      const o = (index.get(it.id) || []).find((x) => x.supplierId === s.id && x.valid);
      if (o) {
        sum += qtyOf(it) * o.price;
        n++;
      }
    }
    const c = foot.getCell(F + 1 + i);
    c.value = Math.round(sum * 100) / 100;
    c.numFmt = BRL;
    c.font = { bold: true };
    const c2 = ws.getRow(r + 2).getCell(F + 1 + i);
    c2.value = `${n} de ${items.length} itens`;
    c2.font = { size: 9, color: { argb: MUTED } };
  });
  if (items.length) {
    ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + items.length, column: t0 + (hasApproval ? 5 : 4) } };
  }

  /* ---------- 2. Plano de compra ---------- */
  const plan = planFromDecisions({ items, suppliers, index, tolerancePct: apTol });
  const wp = wb.addWorksheet('Plano de compra');
  titleRows(
    wp,
    title,
    `Plano de compra (lojas escolhidas), orçamento do ${rules.site}. Gerado em ${stamp()}.${
      rules.site === 'REC' ? ` No REC, compra acima de R$ ${String(rules.recLimit).replace('.', ',')} precisa de aprovação.` : ''
    }`,
  );
  [36, 18, 14, 16, 12, 16, 24].forEach((w, i) => (wp.getColumn(i + 1).width = w));
  let pr = 4;
  const money = (cell, v) => {
    cell.value = Math.round(v) / 100;
    cell.numFmt = BRL;
  };
  for (const g of plan.groups) {
    const h = wp.getRow(pr);
    h.getCell(1).value = name(g.supplierId);
    h.getCell(1).font = { bold: true, size: 12, color: { argb: PEN } };
    h.getCell(2).value = `${g.rows.length} ${g.rows.length === 1 ? 'item' : 'itens'}`;
    h.getCell(2).font = { color: { argb: MUTED } };
    pr++;
    headerRow(wp, ['Material', 'Quantidade', 'Preço un.', 'Total', 'Comprado', ...(hasApproval ? ['Aprovado', 'Situação'] : [])], pr);
    pr++;
    for (const row of g.rows) {
      const x = wp.getRow(pr);
      x.getCell(1).value = row.item.name + (row.unavailable ? ' (em falta)' : '');
      x.getCell(2).value = qtyLabel(qtyOf(row.item), row.item.unit);
      x.getCell(3).value = row.option.price;
      x.getCell(3).numFmt = BRL;
      money(x.getCell(4), row.line);
      x.getCell(5).value = row.item.bought ? 'Sim' : '';
      if (hasApproval && row.approval) {
        money(x.getCell(6), row.approval.total);
        x.getCell(7).value = COMPLIANCE[row.compliance] || '';
        if (row.compliance === 'auth') x.getCell(7).font = { bold: true, color: { argb: 'FFC4313B' } };
      }
      pr++;
    }
    const cost = storeCost(g.sub, suppliers[g.supplierId]);
    const lines = [
      ['Produtos', cost.sub],
      ...(cost.discount ? [[`Desconto à vista (${suppliers[g.supplierId]?.discountPct}%)`, -cost.discount]] : []),
      ['Frete', cost.freeShipping ? 0 : cost.freight, cost.freeShipping ? 'grátis' : cost.freightKnown ? null : cost.freightTBD ? 'a negociar' : 'não informado'],
      ['Total da loja', cost.total],
    ];
    for (const [label, v, text] of lines) {
      const x = wp.getRow(pr);
      x.getCell(3).value = label;
      x.getCell(3).alignment = { horizontal: 'right' };
      if (text) x.getCell(4).value = text;
      else money(x.getCell(4), v);
      if (label === 'Total da loja') {
        x.getCell(3).font = { bold: true };
        x.getCell(4).font = { bold: true };
      }
      pr++;
    }
    if (!cost.minOk) {
      wp.getRow(pr).getCell(1).value = `Atenção: abaixo do pedido mínimo (faltam R$ ${(cost.toMinOrder / 100).toFixed(2).replace('.', ',')})`;
      wp.getRow(pr).getCell(1).font = { color: { argb: 'FFC4313B' } };
      pr++;
    }
    pr++;
  }
  const tot = wp.getRow(pr);
  tot.getCell(3).value = 'Total do plano';
  tot.getCell(3).font = { bold: true, size: 12 };
  tot.getCell(3).alignment = { horizontal: 'right' };
  money(tot.getCell(4), plan.total);
  tot.getCell(4).font = { bold: true, size: 12 };
  if (rules.site === 'REC') {
    const over = plan.projected > rules.limitCents;
    const x = wp.getRow(pr + 1);
    x.getCell(1).value = over
      ? `Passa de R$ ${String(rules.recLimit).replace('.', ',')}: a compra precisa de aprovação${plan.pendingBest ? ' (contando o menor preço do que ainda está sem loja)' : ''}.`
      : `Dentro do limite do REC (R$ ${String(rules.recLimit).replace('.', ',')}).`;
    x.getCell(1).font = over ? { bold: true, color: { argb: 'FFC4313B' } } : { color: { argb: MUTED } };
    pr++;
  }
  pr += 2;
  if (plan.needAuth.length) {
    wp.getRow(pr).getCell(1).value = `Precisam de autorização (acima do aprovado + ${tol}%)`;
    wp.getRow(pr).getCell(1).font = { bold: true, color: { argb: 'FFC4313B' } };
    pr++;
    for (const r2 of plan.needAuth) {
      const x = wp.getRow(pr);
      x.getCell(1).value = r2.item.name;
      x.getCell(2).value = qtyLabel(qtyOf(r2.item), r2.item.unit);
      x.getCell(3).value = name(r2.supplierId);
      money(x.getCell(4), r2.line);
      money(x.getCell(6), r2.approval.total);
      x.getCell(7).value = `+${Math.round(r2.over * 100)}%`;
      pr++;
    }
    pr++;
  }
  if (plan.undecided.length) {
    wp.getRow(pr).getCell(1).value = 'Ainda sem loja escolhida';
    wp.getRow(pr).getCell(1).font = { bold: true };
    pr++;
    for (const u of plan.undecided) {
      const x = wp.getRow(pr);
      x.getCell(1).value = u.item.name;
      x.getCell(2).value = qtyLabel(qtyOf(u.item), u.item.unit);
      x.getCell(3).value = u.best ? `menor: ${name(u.best.supplierId)}` : '';
      if (u.best) {
        x.getCell(4).value = u.best.price;
        x.getCell(4).numFmt = BRL;
      }
      pr++;
    }
    pr++;
  }
  if (plan.noQuotes.length) {
    wp.getRow(pr).getCell(1).value = 'Sem cotação';
    wp.getRow(pr).getCell(1).font = { bold: true };
    pr++;
    for (const it of plan.noQuotes) {
      wp.getRow(pr).getCell(1).value = it.name;
      wp.getRow(pr).getCell(2).value = qtyLabel(qtyOf(it), it.unit);
      pr++;
    }
  }

  /* ---------- 3. Cotações ---------- */
  const wq = wb.addWorksheet('Cotações', { views: [{ state: 'frozen', ySplit: 1 }] });
  headerRow(wq, ['Material', 'Loja', 'Preço un.', 'Qtd', 'Unidade', 'Total', 'Disponibilidade', 'Link', 'Observação', 'Cotado por', 'Atualizado em'], 1);
  [32, 22, 13, 8, 10, 14, 16, 28, 30, 14, 18].forEach((w, i) => (wq.getColumn(i + 1).width = w));
  let qr = 2;
  for (const it of items) {
    for (const o of index.get(it.id) || []) {
      const q = o.quote;
      const x = wq.getRow(qr);
      x.getCell(1).value = it.name;
      x.getCell(2).value = name(o.supplierId);
      if (Number.isFinite(q.price)) {
        x.getCell(3).value = q.price;
        x.getCell(3).numFmt = BRL;
        x.getCell(6).value = { formula: `C${qr}*D${qr}`, result: q.price * qtyOf(it) };
        x.getCell(6).numFmt = BRL;
      }
      x.getCell(4).value = qtyOf(it);
      x.getCell(5).value = unitShort(it.unit);
      x.getCell(7).value = AVAIL[q.availability] || '';
      const link = safeUrl(q.url);
      if (link) x.getCell(8).value = { text: link, hyperlink: link };
      x.getCell(9).value = q.notes || '';
      x.getCell(10).value = q.updatedBy || q.createdBy || '';
      const t = q.updatedAt || q.createdAt;
      if (t) {
        x.getCell(11).value = localDate(t);
        x.getCell(11).numFmt = 'dd/mm/yyyy hh:mm';
      }
      qr++;
    }
  }
  if (qr > 2) wq.autoFilter = { from: { row: 1, column: 1 }, to: { row: qr - 1, column: 11 } };

  /* ---------- 4. Orçamentos que vieram só com o valor total (não entram nas somas) ---------- */
  const lumps = d.lumpList || [];
  if (lumps.length) {
    const wt = wb.addWorksheet('Só valor total');
    headerRow(wt, ['Loja', 'Cidade', 'Valor total', 'Frete', 'Observação', 'Registrado por', 'Em'], 1);
    [30, 18, 15, 18, 40, 16, 18].forEach((w, i) => (wt.getColumn(i + 1).width = w));
    lumps.forEach((l, i) => {
      const x = wt.getRow(i + 2);
      const s = d.suppliers[l.supplierId];
      x.getCell(1).value = s?.name || '';
      x.getCell(2).value = s ? supplierCity(s) : '';
      if (Number.isFinite(l.amount)) {
        x.getCell(3).value = l.amount;
        x.getCell(3).numFmt = BRL;
      }
      x.getCell(4).value = l.freight === 'incl' ? 'Incluso' : l.freight === 'excl' ? 'À parte' : 'Não informado';
      x.getCell(5).value = l.note || '';
      x.getCell(6).value = l.by || '';
      if (l.at) {
        x.getCell(7).value = localDate(l.at);
        x.getCell(7).numFmt = 'dd/mm/yyyy hh:mm';
      }
    });
    const n = wt.getRow(lumps.length + 3);
    n.getCell(1).value = 'A loja mandou só o total do pedido, sem o preço de cada material. Esses valores não entram nas somas das outras abas.';
    n.getCell(1).font = { italic: true, size: 10, color: { argb: MUTED } };
  }

  catalogSheet(wb, sups);

  await download(wb, title);
}

/** Aba "Catálogo de fornecedores" (com logotipo). */
function catalogSheet(wb, sups) {
  const wl = wb.addWorksheet('Catálogo de fornecedores', { views: [{ state: 'frozen', ySplit: 1, xSplit: 2 }] });
  headerRow(
    wl,
    ['Logo', 'Fornecedor', 'Cidade', 'Dimensão', 'Setor', 'Entrega no SA', 'Telefone/WhatsApp', 'E-mail', 'Endereço', 'Site', 'Prazo de entrega', 'Antecedência para pedir', 'Pagamento', 'Grandes quantidades', 'Frete', 'Frete grátis a partir de', 'Pedido mínimo', 'Desconto à vista (%)', 'Observações'],
    1,
  );
  [9, 26, 16, 16, 24, 10, 18, 26, 34, 24, 16, 18, 22, 14, 12, 14, 14, 12, 30].forEach((w, i) => (wl.getColumn(i + 1).width = w));
  sups.forEach((s, i) => {
    const rowN = i + 2;
    const x = wl.getRow(rowN);
    x.height = 42;
    x.alignment = { vertical: 'middle', wrapText: true };
    x.getCell(2).value = s.name;
    x.getCell(2).font = { bold: true };
    x.getCell(3).value = supplierCity(s);
    x.getCell(4).value = s.dimension || '';
    x.getCell(5).value = s.sector || '';
    x.getCell(6).value = s.deliversSA ? 'Sim' : '';
    x.getCell(7).value = s.phone || '';
    x.getCell(8).value = s.email ? { text: s.email, hyperlink: `mailto:${s.email}` } : '';
    x.getCell(9).value = s.address || '';
    const link = safeUrl(s.url);
    if (link) x.getCell(10).value = { text: link, hyperlink: link };
    x.getCell(11).value = s.leadTime || '';
    x.getCell(12).value = s.orderAdvance || '';
    x.getCell(13).value = s.payment || '';
    x.getCell(14).value = BULK[s.bulk] || '';
    [['freight', 15], ['freeShippingFrom', 16], ['minOrder', 17]].forEach(([k, c]) => {
      if (Number.isFinite(s[k])) {
        x.getCell(c).value = s[k];
        x.getCell(c).numFmt = BRL;
      }
    });
    if (!Number.isFinite(s.freight) && s.freightTBD) x.getCell(15).value = 'a negociar';
    if (Number.isFinite(s.discountPct)) x.getCell(18).value = s.discountPct;
    x.getCell(19).value = s.notes || '';
    const m = /^data:image\/(png|jpe?g|gif);base64,(.+)$/.exec(s.logo || '');
    if (m) {
      try {
        const id = wb.addImage({ base64: m[2], extension: m[1] === 'jpg' ? 'jpeg' : m[1] });
        wl.addImage(id, { tl: { col: 0.15, row: rowN - 1 + 0.12 }, ext: { width: 46, height: 46 }, editAs: 'oneCell' });
      } catch {
        /* logo inválido: segue sem imagem */
      }
    }
  });
  if (sups.length) wl.autoFilter = { from: { row: 1, column: 2 }, to: { row: sups.length + 1, column: 19 } };
}

async function download(wb, title) {
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const safeTitle =
    String(title || 'Orcamentos')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\w\s-]/g, '')
      .replace(/\s+/g, ' ')
      .trim() || 'Orcamentos';
  const day = localDate(Date.now()).toISOString().slice(0, 10);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${safeTitle} - ${day}.xlsx`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1500);
}

const BUDGET_STATUS = { open: 'Em andamento', done: 'Concluído', archived: 'Arquivado' };

/** Planilha geral: orçamentos, lista geral de materiais (com o último preço de cada loja) e catálogo. */
export async function exportGeneral(w, title) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Orçamentos';
  wb.created = new Date();
  const suppliers = w.suppliers;

  /* ---------- 1. Orçamentos ---------- */
  const wo = wb.addWorksheet('Orçamentos', { views: [{ state: 'frozen', ySplit: 4 }] });
  titleRows(wo, title, `Todos os orçamentos. Gerado em ${stamp()}.`);
  headerRow(wo, ['Orçamento', 'Para', 'Responsável', 'Situação', 'Criado por', 'Criado em', 'Materiais', 'Com 2+ cotações', 'Com loja escolhida', 'Comprados', 'Plano (lojas escolhidas)', 'Menores preços', 'Aprovado', 'Para autorizar'], 4);
  [40, 8, 16, 15, 16, 13, 11, 14, 16, 12, 18, 16, 16, 18].forEach((x, i) => (wo.getColumn(i + 1).width = x));
  let r = 5;
  for (const b of w.budgetList) {
    const x = wo.getRow(r);
    const sm = b.summary || {};
    const rules = rulesOf(b, w.board);
    x.getCell(1).value = b.name;
    x.getCell(1).font = { bold: true };
    x.getCell(2).value = siteOf(b);
    x.getCell(3).value = (b.owner || b.createdBy || '').trim();
    x.getCell(4).value = BUDGET_STATUS[b.status || 'open'];
    x.getCell(5).value = b.createdBy || '';
    if (b.createdAt) {
      x.getCell(6).value = localDate(b.createdAt);
      x.getCell(6).numFmt = 'dd/mm/yyyy';
    }
    if (b.summary) {
      x.getCell(7).value = sm.items || 0;
      x.getCell(8).value = sm.ready || 0;
      x.getCell(9).value = sm.decided || 0;
      x.getCell(10).value = sm.bought || 0;
      [[11, sm.plan], [12, sm.best], [13, rules.site === 'REC' ? 0 : sm.approved]].forEach(([c, v]) => {
        if (v > 0) {
          x.getCell(c).value = Math.round(v) / 100;
          x.getCell(c).numFmt = BRL;
        }
      });
      // REC: a compra toda acima do limite; SA: materiais acima do aprovado + tolerância
      const recTotal = sm.projected || Math.max(sm.plan || 0, sm.best || 0);
      const over = rules.site === 'REC' ? recTotal > rules.limitCents : sm.auth > 0;
      x.getCell(14).value = rules.site === 'REC' ? (over ? `compra acima de R$ ${String(rules.recLimit).replace('.', ',')}` : '') : sm.auth || 0;
      if (over) x.getCell(14).font = { bold: true, color: { argb: 'FFC4313B' } };
    }
    r++;
  }
  if (w.budgetList.length) wo.autoFilter = { from: { row: 4, column: 1 }, to: { row: r - 1, column: 14 } };

  /* ---------- 2. Lista geral ---------- */
  const priced = new Map();
  for (const m of w.materialList) for (const [sid, p] of Object.entries(m.prices || {})) if (suppliers[sid] && p?.price > 0) priced.set(sid, (priced.get(sid) || 0) + 1);
  const sups = [...w.supplierList].sort((a, b) => (priced.get(b.id) || 0) - (priced.get(a.id) || 0) || a.name.localeCompare(b.name, 'pt-BR'));
  const priceSups = sups.filter((s) => priced.get(s.id));
  const wm = wb.addWorksheet('Lista geral', { views: [{ state: 'frozen', xSplit: 1, ySplit: 4 }] });
  titleRows(wm, title, `Lista geral de materiais com o último preço de cada loja (por unidade). Gerado em ${stamp()}. Amarelo = menor preço.`);
  const fixed = ['Material', 'Unidade', 'Categoria', 'Orçamentos', 'Último orçamento', 'Última qtd', 'Último aprovado (un.)', 'Menor preço', 'Loja do menor preço', 'Data do menor preço'];
  headerRow(wm, [...fixed, ...priceSups.map((s) => nameWithCity(s))], 4);
  [36, 10, 16, 11, 30, 10, 16, 14, 22, 14].forEach((x, i) => (wm.getColumn(i + 1).width = x));
  priceSups.forEach((_, i) => (wm.getColumn(fixed.length + 1 + i).width = 15));
  r = 5;
  for (const m of w.materialList) {
    const x = wm.getRow(r);
    const used = Object.keys(m.budgets || {}).filter((b) => w.budgets[b]);
    const last = w.budgets[m.lastBudgetId] && used.includes(m.lastBudgetId) ? w.budgets[m.lastBudgetId] : null;
    const prices = Object.entries(m.prices || {})
      .filter(([sid, p]) => suppliers[sid] && p?.price > 0)
      .sort((a, b) => a[1].price - b[1].price);
    x.getCell(1).value = m.name;
    x.getCell(2).value = unitShort(m.unit || 'un');
    x.getCell(3).value = m.category || '';
    x.getCell(4).value = used.length;
    x.getCell(5).value = last ? last.name : '';
    if (Number.isFinite(m.lastQty)) x.getCell(6).value = m.lastQty;
    if (Number.isFinite(m.lastApproved) && m.lastApproved > 0) {
      x.getCell(7).value = Math.round((m.lastApprovedPer === 'unit' ? m.lastApproved : m.lastApproved / (m.lastQty || 1)) * 100) / 100;
      x.getCell(7).numFmt = BRL;
    }
    if (prices.length) {
      const [sid, p] = prices[0];
      x.getCell(8).value = p.price;
      x.getCell(8).numFmt = BRL;
      x.getCell(9).value = nameWithCity(suppliers[sid]);
      if (p.at) {
        x.getCell(10).value = localDate(p.at);
        x.getCell(10).numFmt = 'dd/mm/yyyy';
      }
    }
    priceSups.forEach((s, i) => {
      const p = m.prices?.[s.id];
      if (!(p?.price > 0)) return;
      const c = x.getCell(fixed.length + 1 + i);
      c.value = p.price;
      c.numFmt = BRL;
      if (prices.length > 1 && p.price === prices[0][1].price) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: MARKER } };
      if (p.at) c.note = `Cotado em ${new Date(p.at).toLocaleDateString('pt-BR')}${w.budgets[p.budgetId] ? ` (${w.budgets[p.budgetId].name})` : ''}`;
    });
    x.alignment = { vertical: 'top', wrapText: true };
    r++;
  }
  if (w.materialList.length) wm.autoFilter = { from: { row: 4, column: 1 }, to: { row: r - 1, column: fixed.length + priceSups.length } };

  /* ---------- 3. Catálogo ---------- */
  catalogSheet(wb, sups);

  await download(wb, title);
}
