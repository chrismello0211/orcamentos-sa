// Cidade da loja, dimensão/setor e regras do SA e do REC (dados fictícios).
import test from 'node:test';
import assert from 'node:assert/strict';
import { cityFromAddress, supplierCity, nameWithCity, cityTag, titleCity, splitLegacySector, normSupplier, sectorOptions, dimensionOptions } from '../src/lib/places.js';
import { rulesOf, siteOf, approvalOf, buildIndex, planFromDecisions, budgetSummary, purchaseCheck } from '../src/lib/analysis.js';

test('cidade lida do endereço', () => {
  const cases = [
    ['Av.Beira Mar - 10 - Bairro Novo - Olinda/PE', 'Olinda'],
    ['AV. CENTRAL, 50 — RECIFE/PE', 'Recife'],
    ['Rua das Flores, 100, Centro, João Pessoa - PB', 'João Pessoa'],
    ['Rua X, 10 - Boa Vista - Recife-PE, 50000-000', 'Recife'],
    ['Av. Brasil, 1000, Rio de Janeiro, RJ', 'Rio de Janeiro'],
    ['RUA X - CENTRO - JABOATAO DOS GUARARAPES/PE', 'Jaboatao dos Guararapes'],
    ['RUA DO SOL, 10 - CENTRO - GOIANA/PE', 'Goiana'],
    ['Rua sem cidade, 10', ''],
    ['', ''],
  ];
  for (const [i, o] of cases) assert.equal(cityFromAddress(i), o, i);
  assert.equal(titleCity('SAO LOURENCO DA MATA'), 'Sao Lourenco da Mata');
  assert.equal(titleCity('Olinda'), 'Olinda');
});

test('cidade da loja: a do cadastro vale mais que a do endereço; não repete no nome', () => {
  const s = { name: 'Loja Exemplo', city: '', address: 'Av. Beira Mar, 10 - Olinda/PE' };
  assert.equal(supplierCity(s), 'Olinda');
  assert.equal(supplierCity({ ...s, city: 'Paulista' }), 'Paulista');
  assert.equal(nameWithCity(s), 'Loja Exemplo — Olinda');
  assert.equal(nameWithCity({ ...s, name: 'Loja Exemplo Olinda' }), 'Loja Exemplo Olinda');
  assert.equal(cityTag({ ...s, name: 'Loja Exemplo Olinda' }), '');
  assert.equal(nameWithCity({ name: 'Sem endereço' }), 'Sem endereço');
});

test('campo antigo "Dimensão / setor" vira dimensão + setor', () => {
  assert.deepEqual(splitLegacySector('Estrutura'), { dimension: 'Estrutura', sector: '' });
  assert.deepEqual(splitLegacySector('ESTRUTURA'), { dimension: 'Estrutura', sector: '' });
  assert.deepEqual(splitLegacySector('Telhas metálicas'), { dimension: 'Estrutura', sector: 'Telhas metálicas' });
  assert.deepEqual(splitLegacySector('Madeireiras (tábuas e caibros)'), { dimension: 'Estrutura', sector: 'Madeireiras' });
  assert.deepEqual(splitLegacySector('Estrutura / Vidros'), { dimension: 'Estrutura', sector: 'Vidros' });
  assert.deepEqual(splitLegacySector('Segurança Eletronica'), { dimension: 'Segurança Eletronica', sector: '' });
  assert.deepEqual(splitLegacySector(''), { dimension: '', sector: '' });
  // cadastro novo (já tem dimensão) fica como está
  const novo = { id: 'a', name: 'X', dimension: 'Estrutura', sector: 'Vidros' };
  assert.equal(normSupplier(novo), novo);
  assert.deepEqual(normSupplier({ id: 'b', name: 'Y', sector: 'Concreto usinado' }), { id: 'b', name: 'Y', sector: 'Concreto usinado', dimension: 'Estrutura' });
});

test('sugestões de setor seguem a dimensão', () => {
  const list = [
    { dimension: 'Estrutura', sector: 'Formas de madeira' },
    { dimension: 'Elétrica', sector: 'Cabos' },
  ];
  const est = sectorOptions('estrutura', list).map(([n]) => n);
  assert.ok(est.includes('Telhas metálicas'));
  assert.ok(est.includes('Formas de madeira'));
  assert.ok(!est.includes('Cabos'));
  assert.deepEqual(sectorOptions('Elétrica', list), [['Cabos', '']]);
  assert.deepEqual(dimensionOptions(list), ['Elétrica', 'Estrutura']);
});

test('SA: valor aprovado por material; REC: só o total da compra', () => {
  assert.equal(siteOf({}), 'SA');
  assert.equal(siteOf({ site: 'REC' }), 'REC');
  const sa = rulesOf({ site: 'SA' }, { tolerancePct: 10 });
  const rec = rulesOf({ site: 'REC' }, {});
  assert.equal(sa.apTol, 10);
  assert.equal(sa.limitCents, null);
  assert.equal(rec.apTol, false);
  assert.equal(rec.recLimit, 700);
  assert.equal(rec.limitCents, 70000);
  assert.equal(rulesOf({ site: 'REC' }, { recLimit: 1000 }).limitCents, 100000);
  const item = { id: 'i', qty: 2, approved: 100, approvedPer: 'total' };
  assert.ok(approvalOf(item, sa.apTol));
  assert.equal(approvalOf(item, rec.apTol), null);
});

test('REC: compra acima de R$ 700 (lojas escolhidas com frete + menor preço do resto)', () => {
  const suppliers = { a: { id: 'a', name: 'A', freight: 50 }, b: { id: 'b', name: 'B', freight: 0 } };
  const items = [
    { id: 'x', name: 'Cimento', qty: 10, approved: 300, decision: 'a' },
    { id: 'y', name: 'Areia', qty: 2, approved: 300 },
  ];
  const quotes = [
    { itemId: 'x', supplierId: 'a', price: 48 },
    { itemId: 'y', supplierId: 'b', price: 120 },
    { itemId: 'y', supplierId: 'a', price: 130 },
  ];
  const idx = buildIndex(items, suppliers, quotes, false);
  const plan = planFromDecisions({ items, suppliers, index: idx, tolerancePct: false });
  assert.equal(plan.total, 48000 + 5000); // 10 × 48 + frete 50
  assert.equal(plan.pendingBest, 24000); // areia: 2 × 120, ainda sem loja
  assert.equal(plan.projected, 77000);
  assert.equal(plan.needAuth.length, 0); // sem valor por material no REC
  const chk = purchaseCheck(plan, 70000);
  assert.equal(chk.over, true);
  assert.equal(chk.decidedOver, false);
  assert.equal(purchaseCheck(plan, null), null);
  const sm = budgetSummary({ items, quotes, suppliers, tolerancePct: false });
  assert.equal(sm.approved, 0);
  assert.equal(sm.auth, 0);
  assert.equal(sm.projected, 77000);
  // o mesmo orçamento no SA: o cimento passa do aprovado (300 + 10%) e pede autorização
  const smSA = budgetSummary({ items, quotes, suppliers, tolerancePct: 10 });
  assert.equal(smSA.auth, 1);
});
