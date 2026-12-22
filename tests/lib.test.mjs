import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNumber, money, relTime, waLink, safeUrl, joinPt } from '../src/lib/format.js';
import { parseList } from '../src/lib/paste.js';
import { qtyLabel, cleanUnit } from '../src/lib/units.js';
import { buildIndex, optimize, planFromDecisions, storeCost, itemStatus } from '../src/lib/analysis.js';

test('parseNumber pt-BR', () => {
  const cases = [['R$ 1.234,56', 1234.56], ['1234,5', 1234.5], ['32.90', 32.9], ['1.500', 1500], ['0.500', 0.5], ['10', 10], ['1,5', 1.5], ['1.234.567', 1234567], ['  R$32,9 ', 32.9], ['abc', null], ['', null], ['1,234.56', 1234.56], [',5', 0.5]];
  for (const [i, o] of cases) assert.equal(parseNumber(i), o, i);
});

test('money & helpers', () => {
  assert.equal(money(1234.5).replace(/\s/g, ' '), 'R$ 1.234,50');
  assert.equal(waLink('(11) 98765-4321'), 'https://wa.me/5511987654321');
  assert.equal(safeUrl('leroymerlin.com.br/x'), 'https://leroymerlin.com.br/x');
  assert.equal(safeUrl('javascript:alert(1)'), null);
  assert.equal(joinPt(['A', 'B', 'C']), 'A, B e C');
  assert.equal(relTime(Date.now() - 5 * 60000), 'há 5 min');
});

test('units', () => {
  assert.equal(qtyLabel(10, 'saco'), '10 sacos');
  assert.equal(qtyLabel(1, 'saco'), '1 saco');
  assert.equal(qtyLabel(2.5, 'm'), '2,5 m');
  assert.equal(cleanUnit('Sacos'), 'saco');
  assert.equal(cleanUnit('cx'), 'caixa');
  assert.equal(cleanUnit('bobina'), 'bobina');
});

test('parseList free text', () => {
  const r = parseList(`Lista de materiais:
- 10 sacos de cimento CP-II
• 2x Fita isolante 19mm
3) Tinta acrílica branca 18L - 3 latas
Disjuntor 20A (4 un)
Lâmpada LED 9W x12
Argamassa AC-III 20kg: 15 sc
Cabo flexível 2,5mm 100m
10 lâmpadas tubulares
Disjuntor 32A 2 unidades
1,5 m de mangueira`);
  const simple = r.map((x) => [x.name, x.qty, x.unit]);
  assert.deepEqual(simple, [
    ['Lista de materiais', null, 'un'],
    ['Cimento CP-II', 10, 'saco'],
    ['Fita isolante 19mm', 2, 'un'],
    ['Tinta acrílica branca 18L', 3, 'lata'],
    ['Disjuntor 20A', 4, 'un'],
    ['Lâmpada LED 9W', 12, 'un'],
    ['Argamassa AC-III 20kg', 15, 'saco'],
    ['Cabo flexível 2,5mm 100m', null, 'un'],
    ['Lâmpadas tubulares', 10, 'un'],
    ['Disjuntor 32A', 2, 'un'],
    ['Mangueira', 1.5, 'm'],
  ]);
});

test('parseList excel columns', () => {
  const r = parseList('Material\tQtd\tUnidade\tObs\n1\tCimento CP-II 50kg\t10\tsacos\tVotoran\n2\tAreia média\t3\tm³\t\nCal hidratada\t5\tsc\tde 20kg');
  assert.deepEqual(r.map((x) => [x.name, x.qty, x.unit, x.spec]), [
    ['Cimento CP-II 50kg', 10, 'saco', 'Votoran'],
    ['Areia média', 3, 'm³', ''],
    ['Cal hidratada', 5, 'saco', 'de 20kg'],
  ]);
});

test('storeCost rules', () => {
  const c = storeCost(25000, { freight: 30, freeShippingFrom: 300, minOrder: 100, discountPct: 5 });
  assert.equal(c.total, 25000 - 1250 + 3000);
  assert.equal(c.toFreeShipping, 5000);
  const free = storeCost(30000, { freight: 30, freeShippingFrom: 300 });
  assert.equal(free.total, 30000);
  assert.equal(storeCost(5000, { minOrder: 100 }).minOk, false);
});

function fixture() {
  const items = [
    { id: 'a', name: 'Cimento', qty: 10 },
    { id: 'b', name: 'Areia', qty: 2 },
    { id: 'c', name: 'Fita', qty: 5 },
    { id: 'd', name: 'Tinta', qty: 1 },
    { id: 'e', name: 'Sem cotação', qty: 1 },
  ];
  const suppliers = {
    L: { name: 'Leroy', freight: 0 },
    C: { name: 'Casa', freight: 50 },
    T: { name: 'Tintas', freight: 40 },
  };
  const quotes = [
    { itemId: 'a', supplierId: 'L', price: 33 },
    { itemId: 'a', supplierId: 'C', price: 32 },
    { itemId: 'b', supplierId: 'L', price: 100 },
    { itemId: 'b', supplierId: 'C', price: 98 },
    { itemId: 'c', supplierId: 'L', price: 6 },
    { itemId: 'c', supplierId: 'C', price: 5.5 },
    { itemId: 'd', supplierId: 'L', price: 200 },
    { itemId: 'd', supplierId: 'T', price: 180 },
    { itemId: 'd', supplierId: 'C', price: 150, availability: 'out' },
  ];
  return { items, suppliers, quotes };
}

test('optimize picks consolidation when freight outweighs savings', () => {
  const { items, suppliers, quotes } = fixture();
  const index = buildIndex(items, suppliers, quotes);
  const r = optimize({ items, suppliers, index });
  assert.deepEqual(r.missing.map((i) => i.id), ['e']);
  // menor preço item a item: Casa (a,b,c) + Tintas (d) = 320+196+27.5 + 50 frete + 180 + 40 frete = 813.5
  assert.equal(r.cheapest.total, 81350);
  assert.equal(r.cheapest.used, 2);
  // tudo na Leroy: 330+200+30+200 = 760 (sem frete) -> melhor
  assert.equal(r.recommended.used, 1);
  assert.equal(r.recommended.total, 76000);
  assert.equal(r.recommended.assignment.d, 'L');
  assert.equal(r.perK[0].k, 1);
  assert.equal(r.perK[0].complete, true);
});

test('optimize respects extra cost per store & min order', () => {
  const { items, suppliers, quotes } = fixture();
  suppliers.L.freight = 200; // Leroy agora tem frete alto
  const index = buildIndex(items, suppliers, quotes);
  const r1 = optimize({ items, suppliers, index });
  assert.equal(r1.recommended.total, 81350); // Casa + Tintas
  const r2 = optimize({ items, suppliers, index, extraOrderCost: 100 });
  // Leroy sozinha 960 vs Casa+Tintas 813.5 + 100 = 913.5 -> ainda Casa+Tintas
  assert.equal(r2.recommended.used, 2);
  suppliers.T.minOrder = 500; // Tintas exige pedido mínimo de R$ 500 -> inviável
  const r3 = optimize({ items, suppliers, buildIndex: null, index: buildIndex(items, suppliers, quotes) });
  assert.equal(r3.recommended.feasible, true);
  assert.ok(!r3.recommended.stores.some((s) => s.supplierId === 'T'));
});

test('optimize counts the cash discount when choosing between stores', () => {
  // A: R$ 10,00 com 10% à vista (sai R$ 9,00); B: R$ 9,50 sem desconto. Os dois têm itens que só eles vendem.
  const items = [
    { id: 'x', name: 'X', qty: 100 },
    { id: 'onlyA', name: 'Só A', qty: 1 },
    { id: 'onlyB', name: 'Só B', qty: 1 },
  ];
  const suppliers = { A: { name: 'A', freight: 0, discountPct: 10 }, B: { name: 'B', freight: 0 } };
  const quotes = [
    { itemId: 'x', supplierId: 'A', price: 10 },
    { itemId: 'x', supplierId: 'B', price: 9.5 },
    { itemId: 'onlyA', supplierId: 'A', price: 20 },
    { itemId: 'onlyB', supplierId: 'B', price: 20 },
  ];
  const index = buildIndex(items, suppliers, quotes);
  const r = optimize({ items, suppliers, index });
  assert.equal(r.recommended.assignment.x, 'A');
  // A: (1000 + 20) - 10% = 918; B: 20 -> 938
  assert.equal(r.recommended.total, 93800);
});

test('greedy path for many suppliers', () => {
  const items = Array.from({ length: 30 }, (_, i) => ({ id: `i${i}`, name: `Item ${i}`, qty: 1 }));
  const suppliers = {};
  const quotes = [];
  for (let s = 0; s < 20; s++) suppliers[`s${s}`] = { name: `Loja ${s}`, freight: 20 };
  items.forEach((it, i) => {
    quotes.push({ itemId: it.id, supplierId: `s${i % 20}`, price: 10 });
    quotes.push({ itemId: it.id, supplierId: 's0', price: 11 });
  });
  const index = buildIndex(items, suppliers, quotes);
  const r = optimize({ items, suppliers, index });
  assert.equal(r.exact, false);
  assert.equal(r.recommended.used, 1);
  assert.equal(r.recommended.total, 28 * 1100 + 2 * 1000 + 2000);
});

test('plan from decisions & status', () => {
  const { items, suppliers, quotes } = fixture();
  items[0].decision = 'C';
  items[3].decision = 'C'; // em falta na Casa
  items[2].bought = true;
  items[2].decision = 'L';
  const index = buildIndex(items, suppliers, quotes);
  const plan = planFromDecisions({ items, suppliers, index });
  const casa = plan.groups.find((g) => g.supplierId === 'C');
  assert.equal(casa.rows.length, 2);
  assert.equal(casa.rows[1].unavailable, true);
  assert.equal(plan.undecided.length, 1);
  assert.equal(plan.noQuotes.length, 1);
  assert.equal(itemStatus(items[0], index.get('a')), 'decided');
  assert.equal(itemStatus(items[2], index.get('c')), 'bought');
  assert.equal(itemStatus(items[4], index.get('e')), 'none');
  assert.equal(itemStatus({ id: 'x' }, [{ price: 10, valid: true }]), 'one');
});

import { approvalOf, complianceOf } from '../src/lib/analysis.js';

test('approval and +10% tolerance', () => {
  const it = { id: 'a', qty: 10, approved: 350, approvedPer: 'total' };
  const ap = approvalOf(it, 10);
  assert.equal(ap.total, 35000);
  assert.equal(ap.limit, 38500);
  assert.equal(complianceOf(ap, it, 35), 'ok');
  assert.equal(complianceOf(ap, it, 38.5), 'tol');
  assert.equal(complianceOf(ap, it, 38.51), 'auth');
  const unit = approvalOf({ qty: 4, approved: 12.5, approvedPer: 'unit' }, 10);
  assert.equal(unit.total, 5000);
  assert.equal(approvalOf({ qty: 1, approved: null }), null);
});

test('optimizer avoids prices that need authorization when possible', () => {
  const items = [
    { id: 'a', name: 'A', qty: 1, approved: 100, approvedPer: 'total' },
    { id: 'b', name: 'B', qty: 1, approved: 100, approvedPer: 'total' },
  ];
  const suppliers = { X: { name: 'X', freight: 0 }, Y: { name: 'Y', freight: 0 } };
  const quotes = [
    { itemId: 'a', supplierId: 'X', price: 120 }, // passa do limite
    { itemId: 'a', supplierId: 'Y', price: 109 }, // dentro da tolerância
    { itemId: 'b', supplierId: 'X', price: 130 }, // só tem acima do limite
  ];
  const index = buildIndex(items, suppliers, quotes, 10);
  const r = optimize({ items, suppliers, index });
  assert.equal(r.recommended.assignment.a, 'Y');
  assert.deepEqual(r.forcedAuth.map((i) => i.id), ['b']);
  assert.equal(r.avoidedAuth, 1);
  items[0].decision = 'X';
  items[1].decision = 'X';
  const plan = planFromDecisions({ items, suppliers, index, tolerancePct: 10 });
  assert.equal(plan.needAuth.length, 2);
  assert.equal(plan.approvedTotal, 20000);
});

test('parseList reads approved values', () => {
  const r = parseList('Cimento\t10\tsc\t35,00\t350,00\nAreia\t3\tm³\tR$ 360,00\nTinta acrílica 18L - 3 latas - R$ 870,00\n1\tLixa 120\t10\tfolhas\t25');
  assert.deepEqual(r.map((x) => [x.name, x.qty, x.unit, x.approved, x.approvedPer]), [
    ['Cimento', 10, 'saco', 35, 'unit'],
    ['Areia', 3, 'm³', 360, null],
    ['Tinta acrílica 18L', 3, 'lata', 870, null],
    ['Lixa 120', 10, 'folha', 25, null],
  ]);
});

test('parseList skips header rows with value columns', () => {
  const r = parseList('Material\tQtd\tUnidade\tValor aprovado\nCimento\t10\tsacos\tR$ 330,00');
  assert.deepEqual(r.map((x) => [x.name, x.qty, x.approved]), [['Cimento', 10, 330]]);
});

import { csvToTsv } from '../src/lib/paste.js';

test('parseList uses header names (Excel with unit and total values)', () => {
  const r = parseList('Item\tDescrição\tUnidade\tQuantidade\tValor unitário\tValor total\n1\tCimento CP-II 50kg\tsc\t10\t35,00\t350,00\n2\tAreia média\tm³\t3\t120,00\t360,00\n\t\t\t\tTotal\t710,00');
  assert.deepEqual(r.map((x) => [x.name, x.qty, x.unit, x.approved, x.approvedPer]), [
    ['Cimento CP-II 50kg', 10, 'saco', 350, 'total'],
    ['Areia média', 3, 'm³', 360, 'total'],
  ]);
});

test('parseList with "valor aprovado unitário" header and CSV', () => {
  const tsv = csvToTsv('Material;Qtd;Un;Valor aprovado unitário;Obs\n"Tinta acrílica 18L, branca";3;lata;260,00;Suvinil\nFita crepe;6;un;7,50;');
  const r = parseList(tsv);
  assert.deepEqual(r.map((x) => [x.name, x.qty, x.unit, x.approved, x.approvedPer, x.spec]), [
    ['Tinta acrílica 18L, branca', 3, 'lata', 260, 'unit', 'Suvinil'],
    ['Fita crepe', 6, 'un', 7.5, 'unit', ''],
  ]);
});

test('parseList free text with dotted leaders and totals', () => {
  const r = parseList('Cimento ........ 10 sc\nAreia .......... 3 m³\nTOTAL: R$ 710,00');
  assert.deepEqual(r.map((x) => [x.name, x.qty, x.unit]), [
    ['Cimento', 10, 'saco'],
    ['Areia', 3, 'm³'],
  ]);
});
