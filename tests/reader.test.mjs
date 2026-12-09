// Leitura de orçamentos: contas, frete, CNPJ e ligação com os materiais do orçamento.
// Os casos imitam os formatos que o pessoal recebe (foto de tela de um DAV, proposta do Bling,
// orçamento feito no Word e DANFE). Lojas, clientes, CNPJs e telefones são fictícios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeResult, validTaxId, formatTaxId, cleanDate, formatPhone, unitFromDesc } from '../src/lib/reader/normalize.js';
import { similarity, matchLines, matchSupplier, nameSimilarity, tokens, MATCH_SURE } from '../src/lib/reader/match.js';
import { buildPrompt, SCHEMA } from '../src/lib/reader/prompt.js';

const foto = {
  docType: 'orcamento',
  supplier: {
    name: 'BOA OBRA COMERCIO DE MATERIAL',
    cnpj: '11222333000181',
    phone: '8330001234',
    email: 'vendas.boaobra@gmail.com',
    address: 'RUA DAS FLORES, 100 - CENTRO',
    city: 'João Pessoa',
    state: 'PB',
    seller: 'MARIA',
  },
  number: '0000012345',
  date: '24/10/2026',
  items: [
    { desc: 'TIJOLO 8F', qty: 700, unit: 'UN', unitPrice: 1.7, total: 1190, kind: 'material' },
    { desc: 'AREIA (SACO)', qty: 104, unit: null, unitPrice: 7, total: 728, kind: 'material' },
    { desc: 'ARMACAO 3/8 X 17 X 7 (METRO)', qty: 3, unit: 'UN', unitPrice: 43, total: 129, kind: 'material' },
    { desc: 'CIMENTO 50kg (a vista)', qty: '5,000', unit: 'UN', unitPrice: '48,00', total: '240,00', kind: 'material' },
  ],
  subtotal: 2287,
  discount: 0,
  total: 2287,
};

const madeira = {
  docType: 'orcamento',
  supplier: { name: 'MADEIREIRA RIO VERDE', phone: '(81) 9 9000.1111', address: 'AV. CENTRAL, 50', city: 'Recife', state: 'PE' },
  customer: { name: 'CONDOMINIO EXEMPLO' },
  number: '1001/2026',
  date: '2026-12-08',
  validityDays: 5,
  payment: 'Á COMBINAR',
  delivery: 'Á COMBINAR',
  items: [
    { desc: 'EUCALIPTO TRATADO 14/16 7M', qty: 20, unit: null, unitPrice: null, total: 8680, kind: 'material' },
    { desc: 'FRETE', qty: null, unit: null, unitPrice: null, total: 400, kind: 'material' },
    { desc: '03', kind: 'outro' },
  ],
  total: 9080,
};

const danfe = {
  docType: 'nota_fiscal',
  supplier: { name: 'MOVEIS MODELO LTDA - EPP', tradeName: 'Móveis Modelo', cnpj: '44.555.666/0001-81', phone: '19 3000-2222', city: 'Campinas', state: 'SP' },
  customer: { name: 'ASSOCIACAO EXEMPLO', cnpj: '77.888.999/0001-81' },
  number: '000.001.234',
  date: '2026-12-01',
  items: [
    { desc: 'QUADRO DE AVISOS TRIPLO CARVALHO 1530X1130X100X15MM', code: 'QDA001.0001', qty: 1, unit: 'UN', unitPrice: 2150.25, total: 2150.25, kind: 'material' },
    { desc: 'ARMARIO DEPOSITO 450X1800X400X15MM', code: 'ARM001.0001', qty: 1, unit: 'UN', unitPrice: 540.5, total: 540.5, kind: 'material' },
  ],
  subtotal: 2690.75,
  freight: 423,
  discount: 0,
  total: 3113.75,
};

test('CNPJ e CPF: dígitos verificadores e formatação', () => {
  assert.equal(validTaxId('11222333000181'), true);
  assert.equal(validTaxId('44.555.666/0001-81'), true);
  assert.equal(validTaxId('77.888.999/0001-81'), true);
  assert.equal(validTaxId('11222333000182'), false);
  assert.equal(validTaxId('11111111111111'), false);
  assert.equal(formatTaxId('11222333000181'), '11.222.333/0001-81');
  assert.equal(formatPhone('8330001234'), '(83) 3000-1234');
  assert.equal(formatPhone('(81) 9 9000.1111'), '(81) 99000-1111');
  assert.equal(cleanDate('24/10/2026'), '2026-10-24');
  assert.equal(cleanDate('2026-02-30'), null);
  assert.equal(unitFromDesc('AREIA (SACO)'), 'saco');
  assert.equal(unitFromDesc('ARMACAO 3/8 X 17 X 7 (METRO)'), 'm');
});

test('foto de tela: números em texto, unidade na descrição, contas conferidas', () => {
  const r = normalizeResult(foto);
  assert.equal(r.supplier.cnpj, '11.222.333/0001-81');
  assert.equal(r.supplier.cnpjValid, true);
  assert.equal(r.supplier.phone, '(83) 3000-1234');
  assert.equal(r.doc.date, '2026-10-24');
  assert.equal(r.lines.length, 4);
  assert.deepEqual(
    r.lines.map((l) => [l.qty, l.unitPrice, l.total, l.check]),
    [
      [700, 1.7, 1190, 'ok'],
      [104, 7, 728, 'ok'],
      [3, 43, 129, 'ok'],
      [5, 48, 240, 'ok'],
    ],
  );
  assert.equal(r.lines[1].unit, 'saco');
  assert.equal(r.money.goodsSum, 2287);
  assert.equal(r.money.sumCheck, 'ok');
  assert.equal(r.money.totalCheck, 'ok');
});

test('orçamento do Word: preço unitário calculado, frete como item vai para o frete, validade em dias', () => {
  const r = normalizeResult(madeira);
  assert.equal(r.lines.length, 2, 'a linha vazia "03" some');
  assert.equal(r.lines[0].unitPrice, 434);
  assert.equal(r.lines[0].check, 'derived');
  assert.equal(r.lines[1].kind, 'frete');
  assert.equal(r.money.freight, 400);
  assert.equal(r.money.goodsSum, 8680);
  assert.equal(r.money.sumCheck, 'ok');
  assert.equal(r.money.totalCheck, 'ok');
  assert.equal(r.doc.validUntil, '2026-12-13');
});

test('DANFE: frete do quadro de impostos e total da nota', () => {
  const r = normalizeResult(danfe);
  assert.equal(r.money.freight, 423);
  assert.equal(r.money.sumCheck, 'ok');
  assert.equal(r.money.totalCheck, 'ok');
  assert.equal(r.supplier.display, 'Móveis Modelo');
  assert.equal(r.warnings.length, 0);
});

test('conta que não fecha: corrige pelo total quando a soma bate; senão avisa', () => {
  const misread = structuredClone(foto);
  misread.items[0].unitPrice = 1.07; // 7 lido como 0
  const r = normalizeResult(misread);
  assert.equal(r.lines[0].check, 'fixed');
  assert.equal(r.lines[0].unitPrice, 1.7);
  const bad = structuredClone(foto);
  bad.items[0].total = 1109;
  const r2 = normalizeResult(bad);
  assert.equal(r2.lines[0].check, 'mismatch');
  assert.equal(r2.money.sumCheck, 'mismatch');
  // quantidade lida errada (70 em vez de 700): 700 × 1,70 e 70 × 17,00 fecham; a pessoa escolhe
  const q = structuredClone(foto);
  q.items[0].qty = 70;
  const r3 = normalizeResult(q);
  assert.equal(r3.lines[0].check, 'mismatch');
  assert.deepEqual(r3.lines[0].alternatives, [
    { qty: 700, unitPrice: 1.7 },
    { qty: 70, unitPrice: 17 },
  ]);
  // quantidade com decimais estranhos não é alternativa: corrige a quantidade
  const q2 = structuredClone(foto);
  q2.items[2].qty = 8; // 3 lido como 8; 129 / 8 = 16,125 não é preço redondo
  const r4 = normalizeResult(q2);
  assert.equal(r4.lines[2].qty, 3);
  assert.equal(r4.lines[2].docQty, 8);
  assert.equal(r4.lines[2].check, 'fixed');
});

test('CNPJ do cliente no lugar da loja gera aviso', () => {
  const x = structuredClone(danfe);
  x.supplier.cnpj = x.customer.cnpj;
  const r = normalizeResult(x);
  assert.ok(r.warnings.some((w) => /igual ao do cliente/.test(w)));
});

test('tokens: abreviações, medidas e plurais', () => {
  const t = (s) => tokens(s).map((x) => x.t);
  assert.deepEqual(t('TIJOLO 8F'), ['tijolo', '8', 'furo']);
  assert.deepEqual(t('Tijolos cerâmicos 8 furos'), ['tijolo', 'ceramico', '8', 'furo']);
  assert.deepEqual(t('CIMENTO 50kg (a vista)'), ['cimento', '50', 'kg']);
  assert.deepEqual(t('ARMACAO 3/8 X 17 X 7'), ['armacao', '3/8', '17', '7']);
  assert.deepEqual(t('Tubo PVC 2,5"'), ['tubo', 'pvc', '2.5', 'pol']);
});

const budget = [
  { id: 'i1', name: 'Tijolo cerâmico 8 furos', qty: 1000, unit: 'un' },
  { id: 'i2', name: 'Areia média', qty: 3, unit: 'm³' },
  { id: 'i3', name: 'Cimento CP II 50 kg', qty: 10, unit: 'saco' },
  { id: 'i4', name: 'Vergalhão 5/16', qty: 12, unit: 'barra' },
  { id: 'i5', name: 'Coluna armada 7x17 3/8', qty: 3, unit: 'un' },
  { id: 'i6', name: 'Brita 1', qty: 2, unit: 'm³' },
];

test('liga cada item da loja ao material certo do orçamento', () => {
  const r = normalizeResult(foto);
  const m = matchLines(r.lines, budget);
  assert.deepEqual(
    m.map((x) => x.itemId),
    ['i1', 'i2', 'i5', 'i3'],
  );
  assert.ok(m[0].score >= MATCH_SURE, `tijolo ${m[0].score}`);
  assert.ok(m[3].score >= MATCH_SURE, `cimento ${m[3].score}`);
  // vergalhão 5/16 não é a armação 3/8
  assert.ok(similarity('ARMACAO 3/8 X 17 X 7', 'Vergalhão 5/16') < 0.3);
  assert.ok(similarity('CIMENTO 25kg', 'Cimento CP II 50 kg') < similarity('CIMENTO 50kg', 'Cimento CP II 50 kg'));
});

test('sem material parecido, fica sem ligação; a sugestão da IA pesa', () => {
  const r = normalizeResult(danfe);
  const m = matchLines(r.lines, budget);
  assert.deepEqual(
    m.map((x) => x.itemId),
    [null, null],
  );
  const lines = [{ key: 'a', desc: 'BL CER VED 9X19X29', kind: 'material', ai: { itemId: 'i1', conf: 0.8 } }];
  const m2 = matchLines(lines, budget);
  assert.equal(m2[0].itemId, 'i1');
  assert.equal(m2[0].by, 'ai');
});

test('cada material do orçamento recebe no máximo uma linha', () => {
  const lines = [
    { key: 'a', desc: 'Conversores de Midia Giga WDM Monomodo 20 Km - KGSD 1120 A', kind: 'material', ai: {} },
    { key: 'b', desc: 'Conversores de Midia Giga WDM Monomodo 20 Km - KGSD 1120 B', kind: 'material', ai: {} },
  ];
  const m = matchLines(lines, [{ id: 'c', name: 'Conversor de mídia gigabit monomodo', qty: 2, unit: 'un' }]);
  assert.equal(m.filter((x) => x.itemId === 'c').length, 1);
});

test('partes do mesmo material (par A/B): ficam juntas só quando a IA ligou as duas', () => {
  const conv = [{ id: 'c', name: 'Conversor de mídia gigabit monomodo', qty: 2, unit: 'un' }];
  const lines = [
    { key: 'a', desc: 'Conversores de Midia Giga WDM Monomodo 20 Km - KGSD 1120 A', kind: 'material', ai: { itemId: 'c', conf: 0.9 } },
    { key: 'b', desc: 'Conversores de Midia Giga WDM Monomodo 20 Km - KGSD 1120 B', kind: 'material', ai: { itemId: 'c', conf: 0.9 } },
  ];
  const m = matchLines(lines, conv);
  assert.deepEqual(
    m.map((x) => [x.itemId, !!x.joined]),
    [
      ['c', true],
      ['c', true],
    ],
  );
  // IA sem certeza na segunda linha: não junta
  const m2 = matchLines([lines[0], { ...lines[1], ai: { itemId: 'c', conf: 0.4 } }], conv);
  assert.deepEqual(
    m2.map((x) => x.itemId),
    ['c', null],
  );
  // só uma das linhas veio ligada pela IA: não junta
  const m3 = matchLines([{ ...lines[0], ai: {} }, lines[1]], conv);
  assert.equal(m3.filter((x) => x.itemId === 'c').length, 1);
});

test('loja do cadastro: CNPJ, telefone, e-mail próprio e nome', () => {
  const sup = {
    a: { id: 'a', name: 'Boa Obra Materiais', cnpj: '11.222.333/0001-81' },
    b: { id: 'b', name: 'Madeireira Rio Verde', phone: '(81) 99000-1111' },
    c: { id: 'c', name: 'Segura Telecom', email: 'vendas@seguratelecom.com.br' },
    d: { id: 'd', name: 'Obra Fácil' },
  };
  assert.deepEqual(matchSupplier({ name: 'X', cnpj: '11222333000181' }, sup), { id: 'a', by: 'cnpj' });
  assert.deepEqual(matchSupplier({ name: 'Madeireira', phone: '81990001111' }, sup), { id: 'b', by: 'phone' });
  assert.deepEqual(matchSupplier({ name: 'Segura Telecom e Segurança Eletrônica LTDA', email: 'joana@seguratelecom.com.br' }, sup), { id: 'c', by: 'email' });
  assert.equal(matchSupplier({ name: 'BOA OBRA COMERCIO DE MATERIAL' }, sup)?.id, 'a');
  assert.equal(matchSupplier({ name: 'OBRA & FILHOS' }, sup), null);
  assert.ok(nameSimilarity('Obra Fácil', 'BOA OBRA COMERCIO DE MATERIAL') < 0.66);
  // CNPJs diferentes: outra loja, mesmo com nome igual
  assert.equal(matchSupplier({ name: 'Boa Obra Materiais', cnpj: '44.555.666/0001-81' }, sup), null);
});

test('pedido para a IA leva a lista do orçamento e as lojas', () => {
  const p = buildPrompt({ items: budget, suppliers: [{ id: 'a', name: 'Boa | Obra', cnpj: '11.222.333/0001-81', phone: '' }], today: new Date('2026-12-08T12:00:00Z') });
  assert.match(p, /Hoje é 2026-12-08/);
  assert.match(p, /i1 \| Tijolo cerâmico 8 furos \| 1000 un/);
  assert.match(p, /a \| Boa \/ Obra \| 11.222.333\/0001-81 \| -/);
  assert.equal(SCHEMA.type, 'object');
  assert.ok(SCHEMA.properties.items.items.properties.itemId);
});
