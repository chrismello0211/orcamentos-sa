// Um quadro (espaço de trabalho) aberto: orçamentos, lista geral de materiais, fornecedores
// e presença em tempo real; o orçamento aberto carrega seus itens e cotações.
import { createStore } from './store.js';
import { cleanUnit } from '../lib/units.js';
import { normalize } from '../lib/format.js';
import { budgetSummary, rulesOf } from '../lib/analysis.js';
import { normSupplier } from '../lib/places.js';

const ONLINE_MS = 75 * 1000;
const STALE_PRESENCE_MS = 24 * 60 * 60 * 1000;
const LEGACY_BUDGET_ID = 'orcamentoinicial0000';

/**
 * Versão do formato dos dados. Quando ela sobe, o app grava `appMin` no quadro e
 * abas com versões antigas se atualizam antes de gravar qualquer coisa no formato velho.
 */
export const APP_SCHEMA = 2;

async function sha256hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Senha do quadro: não diferencia maiúsculas nem espaços nas pontas. */
export function normalizePassword(pw) {
  return String(pw ?? '')
    .normalize('NFC')
    .trim()
    .toLowerCase();
}

/** Chave guardada no aparelho (nunca a senha em si); as regras do banco conferem o hash dela. */
export function passwordKey(boardId, pw) {
  return sha256hex(`orc-senha|${boardId}|${normalizePassword(pw)}`);
}

/** Gravações que criam/trocam a senha e já deixam este aparelho dentro. */
async function lockOps(backend, boardId, pw, v, by) {
  const base = `boards/${boardId}`;
  const key = await passwordKey(boardId, pw);
  const hash = await sha256hex(key);
  const t = backend.now();
  return [
    { op: 'set', path: `${base}/private/lock`, data: { hash, v, createdAt: t, createdBy: by, updatedAt: t, updatedBy: by } },
    { op: 'update', path: base, data: { lockV: v, lockSeq: v, lockBy: by, lockAt: t, updatedAt: t, updatedBy: by } },
    { op: 'set', path: `${base}/members/${backend.uid()}`, data: { v, key, name: by, at: t } },
  ];
}

/** Tira o quadro deste aparelho: se tiver senha, ela volta a ser pedida aqui. Não apaga nada do quadro. */
export async function forgetBoard(backend, boardId) {
  try {
    await backend.ready;
    await backend.del(`boards/${boardId}/members/${backend.uid()}`);
  } catch {
    /* sem conexão ou sem senha: só sai da lista do aparelho */
  }
}
export { sha256hex };

export function randomId(len = 22) {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => abc[b % abc.length]).join('');
}

export function clientId() {
  try {
    let id = sessionStorage.getItem('orc:client');
    if (!id) {
      id = randomId(16);
      sessionStorage.setItem('orc:client', id);
    }
    return id;
  } catch {
    return randomId(16);
  }
}

/** Chave de material: mesmo nome (sem acentos/maiúsculas/espaços extras) = mesmo material. */
export function materialKey(name) {
  return normalize(name).replace(/\s+/g, ' ').trim();
}

/** Id fixo a partir da chave: duas pessoas cadastrando o mesmo material caem no mesmo documento. */
export function materialIdOf(key) {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < key.length; i++) {
    const c = key.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
  }
  return `m${h1.toString(36)}${h2.toString(36)}`.padEnd(20, '0').slice(0, 24);
}

const str = (v, max) => String(v ?? '').trim().slice(0, max);
const numOrNull = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

function cleanItem(d) {
  const out = {};
  if ('name' in d) out.name = str(d.name, 300) || 'Sem nome';
  if ('spec' in d) out.spec = str(d.spec, 2000);
  if ('notes' in d) out.notes = str(d.notes, 5000);
  if ('category' in d) out.category = str(d.category, 80);
  if ('unit' in d) out.unit = cleanUnit(d.unit);
  if ('qty' in d) out.qty = numOrNull(d.qty) ?? 1;
  if ('decision' in d) out.decision = d.decision || null;
  if ('bought' in d) out.bought = !!d.bought;
  if ('approved' in d) {
    const v = numOrNull(d.approved);
    out.approved = v != null && v > 0 ? v : null;
  }
  if ('approvedPer' in d) out.approvedPer = d.approvedPer === 'unit' ? 'unit' : 'total';
  if ('materialId' in d) out.materialId = d.materialId ? str(d.materialId, 64) : null;
  return out;
}

const BULK = ['yes', 'partial', 'no'];

function cleanSupplier(d) {
  const out = {};
  if ('name' in d) out.name = str(d.name, 120) || 'Sem nome';
  for (const k of ['phone']) if (k in d) out[k] = str(d[k], 60);
  for (const k of ['cnpj']) if (k in d) out[k] = str(d[k], 30);
  for (const k of ['contact']) if (k in d) out[k] = str(d[k], 120);
  for (const k of ['url']) if (k in d) out[k] = str(d[k], 1000);
  for (const k of ['email']) if (k in d) out[k] = str(d[k], 200);
  for (const k of ['address']) if (k in d) out[k] = str(d[k], 500);
  for (const k of ['leadTime', 'orderAdvance', 'sector', 'dimension', 'city']) if (k in d) out[k] = str(d[k], 120);
  if ('deliversSA' in d) out.deliversSA = !!d.deliversSA;
  if ('freightTBD' in d) out.freightTBD = !!d.freightTBD;
  for (const k of ['payment']) if (k in d) out[k] = str(d[k], 300);
  for (const k of ['notes']) if (k in d) out[k] = str(d[k], 5000);
  if ('bulk' in d) out.bulk = BULK.includes(d.bulk) ? d.bulk : null;
  if ('logo' in d) out.logo = typeof d.logo === 'string' && d.logo.startsWith('data:image/') && d.logo.length <= 200000 ? d.logo : null;
  for (const k of ['freight', 'freeShippingFrom', 'minOrder', 'discountPct']) if (k in d) out[k] = numOrNull(d[k]);
  return out;
}

function cleanQuote(d) {
  const out = {};
  if ('price' in d) out.price = numOrNull(d.price);
  if ('availability' in d) out.availability = ['ok', 'order', 'out'].includes(d.availability) ? d.availability : 'ok';
  if ('url' in d) out.url = str(d.url, 1000);
  if ('notes' in d) out.notes = str(d.notes, 2000);
  // de onde veio (orçamento lido): documento, quantidade e unidade da loja, descrição como ela escreveu
  if ('docId' in d) out.docId = d.docId ? str(d.docId, 64) : null;
  if ('docQty' in d) out.docQty = numOrNull(d.docQty);
  if ('docUnit' in d) out.docUnit = d.docUnit ? str(d.docUnit, 40) : null;
  if ('docDesc' in d) out.docDesc = str(d.docDesc, 500);
  return out;
}

const DOC_TYPES = ['orcamento', 'proposta', 'pedido', 'nota_fiscal', 'cupom', 'recibo', 'mensagem', 'tabela_precos', 'outro'];
const LINE_ACTIONS = ['quote', 'new', 'skip', 'freight'];

/** Registro de um documento lido (orçamento, proposta, nota) guardado no orçamento. */
function cleanDocRecord(d) {
  const out = {};
  if ('type' in d) out.type = DOC_TYPES.includes(d.type) ? d.type : 'outro';
  for (const k of ['number']) if (k in d) out[k] = str(d[k], 60);
  for (const k of ['date', 'validUntil']) if (k in d) out[k] = /^\d{4}-\d{2}-\d{2}$/.test(d[k] || '') ? d[k] : null;
  for (const k of ['payment', 'delivery']) if (k in d) out[k] = str(d[k], 200);
  for (const k of ['subtotal', 'discount', 'freight', 'total', 'goodsSum']) if (k in d) out[k] = numOrNull(d[k]);
  if ('model' in d) out.model = str(d.model, 40);
  if ('lines' in d) {
    out.lines = (Array.isArray(d.lines) ? d.lines : []).slice(0, 200).map((l) => ({
      desc: str(l.desc, 300),
      code: str(l.code, 60),
      qty: numOrNull(l.qty),
      unit: str(l.unit, 40),
      unitPrice: numOrNull(l.unitPrice),
      total: numOrNull(l.total),
      action: LINE_ACTIONS.includes(l.action) ? l.action : 'skip',
      itemId: l.itemId ? str(l.itemId, 64) : null,
    }));
  }
  if ('files' in d) {
    out.files = (Array.isArray(d.files) ? d.files : []).slice(0, 10).map((f) => ({
      path: str(f.path, 300),
      name: str(f.name, 160),
      type: str(f.type, 100),
      size: numOrNull(f.size),
    }));
  }
  return out;
}

const STATUSES = ['open', 'done', 'archived'];

const withoutId = ({ id, ...rest }) => rest;

export function openBoard({ backend, boardId, getMe, onError }) {
  const base = `boards/${boardId}`;
  const me = clientId();
  const store = createStore({
    status: 'loading', // loading | ready | locked | notfound | error | outdated
    error: null,
    board: null,
    access: 'unknown', // unknown | open | member | locked
    budgets: {},
    suppliers: {},
    materials: {},
    presence: {},
    loaded: { budgets: false, suppliers: false, materials: false },
    budgetId: null,
    budgetState: 'idle', // idle | loading | ready
    items: {},
    quotes: {},
    docs: {},
    pending: false,
    fromCache: true,
    flash: {},
  });

  const pendingBy = {};
  const fromCacheBy = {};
  const unsubs = [];
  let budgetUnsubs = [];
  let flashTimer = null;
  let disposed = false;

  const fail = (what) => (err) => {
    console.error(`[orçamentos] ${what}`, err);
    onError?.(what, err);
  };
  let denied = [];
  const listenError = (err) => {
    console.error('[orçamentos] listener', err);
    // sem permissão de repente: alguém pode ter colocado senha no quadro; confere de novo
    const now = Date.now();
    denied = denied.filter((t) => now - t < 30000);
    if (err?.code === 'permission-denied' && store.get().board && denied.length < 2) {
      denied.push(now);
      memberV = 0;
      stopColls();
      checkAccess(store.get().board);
      return;
    }
    store.set({ status: 'error', error: err });
  };

  const cleanFlash = () => {
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => {
      const now = Date.now();
      const f = store.get().flash;
      const next = {};
      let changed = false;
      for (const [k, t] of Object.entries(f)) {
        if (now - t < 1800) next[k] = t;
        else changed = true;
      }
      if (changed) store.set({ flash: next });
      if (Object.keys(next).length) cleanFlash();
    }, 1900);
  };

  const onColl = (coll, { budget = null } = {}) => (snap) => {
    if (disposed) return;
    const s = store.get();
    if (budget && s.budgetId !== budget) return; // resposta atrasada de um orçamento que já foi fechado
    pendingBy[coll] = snap.pending;
    fromCacheBy[coll] = snap.fromCache;
    const obj = {};
    if (coll === 'presence') {
      const prev = s.presence;
      const now = Date.now();
      for (const d of snap.docs) {
        if (d.id === me) continue;
        const p = prev[d.id];
        const lastSeen = d.data.lastSeen || 0;
        const seenAt = !p ? lastSeen : p.lastSeen !== lastSeen ? now : p.seenAt;
        obj[d.id] = { id: d.id, ...d.data, seenAt };
        if (now - lastSeen > STALE_PRESENCE_MS && lastSeen) backend.del(`${base}/presence/${d.id}`).catch(() => {});
      }
    } else if (coll === 'suppliers') {
      // cadastros antigos: "Dimensão / setor" num campo só vira dimensão + setor
      for (const d of snap.docs) obj[d.id] = normSupplier({ id: d.id, ...d.data });
    } else {
      for (const d of snap.docs) obj[d.id] = { id: d.id, ...d.data };
    }
    const patch = {
      [coll]: obj,
      pending: Object.values(pendingBy).some(Boolean),
      fromCache: Object.values(fromCacheBy).some(Boolean),
    };
    if (coll in s.loaded && !s.loaded[coll]) patch.loaded = { ...s.loaded, [coll]: true };
    if (budget && s.budgetState === 'loading' && coll === 'items') patch.budgetState = 'ready';
    if (coll !== 'presence' && snap.changes.length) {
      const now = Date.now();
      let flash = null;
      for (const c of snap.changes) {
        if (c.local || c.type === 'removed') continue;
        flash = flash || { ...s.flash };
        flash[c.id] = now;
        if (coll === 'quotes' && c.data?.itemId) flash[c.data.itemId] = now;
      }
      if (flash) {
        patch.flash = flash;
        cleanFlash();
      }
    }
    store.set(patch);
  };

  const meta = (isNew) => {
    const name = str(getMe()?.name, 60);
    const t = backend.now();
    return isNew ? { createdAt: t, createdBy: name, updatedAt: t, updatedBy: name } : { updatedAt: t, updatedBy: name };
  };
  const p = (coll, id) => `${base}/${coll}/${id}`;
  const bpath = (budgetId) => `${base}/budgets/${budgetId}`;
  const ip = (budgetId, id) => `${bpath(budgetId)}/items/${id}`;
  const qp = (budgetId, id) => `${bpath(budgetId)}/quotes/${id}`;
  const dp = (budgetId, id) => `${bpath(budgetId)}/docs/${id}`;
  const active = () => store.get().budgetId;
  const summaryOf = (items, quotes = [], budget = null) => {
    const st = store.get();
    // REC não tem valor aprovado por material (apTol = false)
    const { apTol } = rulesOf(budget, st.board);
    return budgetSummary({ items, quotes, suppliers: st.suppliers, tolerancePct: apTol, target: st.board?.targetQuotes || undefined });
  };

  /* ---------- lista geral de materiais ---------- */
  // Devolve as operações que registram (ou atualizam) os materiais na lista geral.
  const materialOps = (list, budgetId, { usedAt = backend.now() } = {}) => {
    const mats = store.get().materials;
    const byKey = new Map(Object.values(mats).map((m) => [m.key, m.id]));
    const seen = new Set();
    const ops = [];
    const ids = list.map((d) => {
      const key = materialKey(d.name);
      if (!key) return null;
      const id = byKey.get(key) || materialIdOf(key);
      if (!seen.has(id)) {
        seen.add(id);
        const exists = !!mats[id];
        const data = {
          key,
          budgets: { [budgetId]: usedAt },
          lastUsedAt: usedAt,
          lastBudgetId: budgetId,
          lastQty: numOrNull(d.qty) ?? 1,
          ...(d.unit ? { unit: cleanUnit(d.unit) } : {}),
          ...(d.category ? { category: str(d.category, 80) } : {}),
          ...(numOrNull(d.approved) ? { lastApproved: numOrNull(d.approved), lastApprovedPer: d.approvedPer === 'unit' ? 'unit' : 'total' } : {}),
          updatedAt: backend.now(),
          updatedBy: str(getMe()?.name, 60),
        };
        // (sem "prices: {}" aqui: num merge, um mapa vazio apagaria os preços já guardados)
        if (!exists) Object.assign(data, { name: str(d.name, 300), createdAt: backend.now(), createdBy: str(getMe()?.name, 60) });
        ops.push({ op: 'set', path: p('materials', id), data, merge: true });
      }
      return id;
    });
    return { ops, ids };
  };

  /* ---------- carga e migração ---------- */
  // Versões antigas guardavam itens e cotações direto no quadro: move tudo para um orçamento.
  const migrateLegacy = async () => {
    // espera a lista de orçamentos e a lista geral chegarem (para não duplicar nada)
    for (let i = 0; i < 40 && !disposed; i++) {
      const { loaded } = store.get();
      if (loaded.budgets && loaded.materials && loaded.suppliers) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    if (disposed) return;
    const [items, quotes] = await Promise.all([backend.getColl(`${base}/items`), backend.getColl(`${base}/quotes`)]);
    if (!items.length && !quotes.length) return;
    const B = LEGACY_BUDGET_ID;
    const ops = [];
    const itemData = items.map((d) => ({ id: d.id, ...d.data }));
    if (!store.get().budgets[B]) {
      // quem começou a lista e quando (o item mais antigo)
      const first = [...itemData].sort((a, b) => (a.createdAt || Infinity) - (b.createdAt || Infinity))[0];
      const created = first && Number.isFinite(first.createdAt) ? { createdAt: first.createdAt, createdBy: str(first.createdBy, 60) || str(getMe()?.name, 60) } : {};
      const summary = summaryOf(
        itemData,
        quotes.map((q) => ({ id: q.id, ...q.data })),
      );
      ops.push({ op: 'set', path: bpath(B), data: { name: 'Orçamento inicial', status: 'open', ...meta(true), ...created, summary }, merge: true });
    }
    const { ops: mops, ids } = materialOps(itemData, B);
    ops.push(...mops);
    itemData.forEach((it, i) => {
      ops.push({ op: 'set', path: ip(B, it.id), data: { ...withoutId(it), materialId: ids[i] } });
      ops.push({ op: 'del', path: `${base}/items/${it.id}` });
    });
    const matOf = new Map(itemData.map((it, i) => [it.id, ids[i]]));
    for (const q of quotes) {
      ops.push({ op: 'set', path: qp(B, q.id), data: q.data });
      ops.push({ op: 'del', path: `${base}/quotes/${q.id}` });
      const mid = matOf.get(q.data.itemId);
      if (mid && Number.isFinite(q.data.price) && q.data.price > 0) {
        ops.push({
          op: 'set',
          path: p('materials', mid),
          data: { prices: { [q.data.supplierId]: { price: q.data.price, at: q.data.updatedAt || Date.now(), budgetId: B } } },
          merge: true,
        });
      }
    }
    await backend.batch(ops);
  };

  /* ---------- acesso (senha do quadro) ---------- */
  let collUnsubs = [];
  let collsOn = false;
  let migrated = false;
  let memberV = 0; // versão da senha que este aparelho já confirmou
  let accessCheck = 0;
  let schemaWritten = false;

  const startColls = () => {
    if (collsOn || disposed) return;
    collsOn = true;
    for (const coll of ['budgets', 'suppliers', 'materials', 'presence']) {
      collUnsubs.push(backend.watchColl(`${base}/${coll}`, onColl(coll), coll === 'presence' ? () => {} : listenError));
    }
    const B = store.get().budgetId;
    if (B) watchBudget(B);
    if (!migrated) {
      migrated = true;
      setTimeout(() => migrateLegacy().catch((err) => console.error('[orçamentos] migração', err)), 800);
    }
    beat();
  };
  const stopColls = () => {
    if (!collsOn) return;
    collsOn = false;
    collUnsubs.forEach((u) => u());
    collUnsubs = [];
    budgetUnsubs.forEach((u) => u());
    budgetUnsubs = [];
    for (const k of Object.keys(pendingBy)) if (k !== 'board') delete pendingBy[k];
    const B = store.get().budgetId;
    store.set({
      budgets: {},
      suppliers: {},
      materials: {},
      presence: {},
      items: {},
      quotes: {},
      docs: {},
      loaded: { budgets: false, suppliers: false, materials: false },
      budgetState: B ? 'loading' : 'idle',
    });
  };
  const grant = (how) => {
    store.set({ access: how, status: 'ready' });
    startColls();
    const b = store.get().board;
    // marca o formato dos dados no quadro (uma vez): abas antigas se atualizam sozinhas
    if (!schemaWritten && b && (b.appMin || 0) < APP_SCHEMA) {
      schemaWritten = true;
      backend.update(base, { appMin: APP_SCHEMA }).catch(() => {});
    }
  };
  const lock = () => {
    stopColls();
    store.set({ access: 'locked', status: 'locked' });
  };
  const checkAccess = async (board) => {
    const v = board.lockV || 0;
    if (!v) return grant('open');
    if (memberV === v) return grant('member');
    const n = ++accessCheck;
    let ok = false;
    try {
      const m = await backend.getDoc(`${base}/members/${backend.uid()}`);
      ok = !!(m.exists && m.data?.v === v);
    } catch {
      ok = false;
    }
    if (disposed || n !== accessCheck || (store.get().board?.lockV || 0) !== v) return undefined;
    if (ok) {
      memberV = v;
      return grant('member');
    }
    return lock();
  };

  backend.ready
    .then(() => {
      if (disposed) return;
      unsubs.push(
        backend.watchDoc(
          base,
          (snap) => {
            if (disposed) return;
            pendingBy.board = snap.pending;
            if (snap.exists) {
              const prevV = store.get().board?.lockV || 0;
              const first = !store.get().board;
              store.set({ board: snap.data });
              if ((snap.data.appMin || 0) > APP_SCHEMA) {
                // outra pessoa já usa uma versão mais nova do app, com dados num formato novo
                stopColls();
                store.set({ status: 'outdated' });
                return;
              }
              if (first || (snap.data.lockV || 0) !== prevV || store.get().status === 'outdated') checkAccess(snap.data);
            } else if (!snap.fromCache) store.set({ status: 'notfound' });
          },
          listenError,
        ),
      );
    })
    .catch((err) => {
      console.error('[orçamentos] auth', err);
      store.set({ status: 'error', error: err });
    });

  /* ---------- presença ---------- */
  let presenceTab = 'orcamentos';
  let beatTimer = null;
  const beat = () => {
    const who = getMe();
    if (!who?.name || document.visibilityState !== 'visible' || !collsOn) return;
    backend
      .set(p('presence', me), { name: str(who.name, 60), color: str(who.color, 20), tab: str(presenceTab, 30), lastSeen: backend.now() })
      .catch(() => {});
  };
  const onVisible = () => document.visibilityState === 'visible' && beat();
  const onHide = () => collsOn && backend.del(p('presence', me)).catch(() => {});
  backend.ready.then(() => {
    if (disposed) return;
    beat();
    beatTimer = setInterval(beat, 30000);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pagehide', onHide);
  });

  const watchBudget = (budgetId) => {
    budgetUnsubs.forEach((u) => u());
    budgetUnsubs = [];
    budgetUnsubs.push(backend.watchColl(`${bpath(budgetId)}/items`, onColl('items', { budget: budgetId }), listenError));
    budgetUnsubs.push(backend.watchColl(`${bpath(budgetId)}/quotes`, onColl('quotes', { budget: budgetId }), listenError));
    // documentos lidos: se as regras do banco ainda não conhecem esta parte, só fica sem a lista
    budgetUnsubs.push(backend.watchColl(`${bpath(budgetId)}/docs`, onColl('docs', { budget: budgetId }), (err) => console.warn('[orçamentos] documentos', err?.code || err)));
  };

  const restore = (docs) => backend.batch(docs.map(([path, data]) => ({ op: 'set', path, data }))).catch(fail('desfazer'));

  const supplierDefaults = {
    name: '',
    phone: '',
    cnpj: '',
    contact: '',
    email: '',
    url: '',
    address: '',
    city: '',
    dimension: '',
    sector: '',
    deliversSA: false,
    leadTime: '',
    orderAdvance: '',
    payment: '',
    notes: '',
    bulk: null,
    logo: null,
    freight: null,
    freeShippingFrom: null,
    minOrder: null,
    discountPct: null,
  };

  const itemDefaults = { name: '', spec: '', notes: '', category: '', unit: 'un', qty: 1, decision: null, bought: false, approved: null, approvedPer: 'total', materialId: null };

  const actions = {
    setTab(tab) {
      if (tab === presenceTab) return;
      presenceTab = tab;
      beat();
    },
    heartbeat: beat,

    updateBoard(patch) {
      const out = {};
      if ('title' in patch) out.title = str(patch.title, 120) || 'Orçamentos';
      if ('extraOrderCost' in patch) out.extraOrderCost = Math.max(0, numOrNull(patch.extraOrderCost) || 0);
      if ('tolerancePct' in patch) out.tolerancePct = Math.min(100, Math.max(0, numOrNull(patch.tolerancePct) ?? 10));
      if ('recLimit' in patch) out.recLimit = Math.max(0, numOrNull(patch.recLimit) ?? 700);
      return backend.update(base, { ...out, ...meta(false) }).catch(fail('salvar o quadro'));
    },

    /* ----- senha do quadro ----- */
    /** Confere a senha (as regras do banco recusam se estiver errada) e libera este aparelho. */
    async enterPassword(pw) {
      const v = store.get().board?.lockV || 0;
      if (!v) return true;
      const key = await passwordKey(boardId, pw);
      const write = backend.set(`${base}/members/${backend.uid()}`, { v, key, name: str(getMe()?.name, 60), at: backend.now() });
      const timeout = new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('timeout'), { code: 'unavailable' })), 15000));
      await Promise.race([write, timeout]);
      memberV = v;
      grant('member');
      return true;
    },
    /** Cria ou troca a senha. Quem troca continua dentro; os outros digitam a nova uma vez. */
    async setPassword(pw) {
      const b = store.get().board || {};
      const v = Math.max(b.lockSeq || 0, b.lockV || 0) + 1;
      const ops = await lockOps(backend, boardId, pw, v, str(getMe()?.name, 60));
      memberV = v; // evita pedir a senha para quem acabou de criar
      try {
        await backend.batch(ops);
      } catch (err) {
        memberV = b.lockV || 0;
        throw err;
      }
    },
    /** Tira o quadro deste aparelho (a senha volta a ser pedida aqui). */
    forgetDevice() {
      memberV = 0;
      return forgetBoard(backend, boardId);
    },
    /** Tira a senha: o link volta a bastar. */
    removePassword() {
      return backend.update(base, { lockV: 0, lockBy: str(getMe()?.name, 60), lockAt: backend.now(), ...meta(false) });
    },

    /* ----- orçamentos ----- */
    openBudget(budgetId) {
      if (store.get().budgetId === budgetId) return;
      budgetUnsubs.forEach((u) => u());
      budgetUnsubs = [];
      delete pendingBy.items;
      delete pendingBy.quotes;
      delete pendingBy.docs;
      store.set({ budgetId, budgetState: budgetId ? 'loading' : 'idle', items: {}, quotes: {}, docs: {} });
      if (!budgetId) return;
      backend.ready.then(() => {
        if (disposed || store.get().budgetId !== budgetId || !collsOn) return; // sem acesso ainda: abre quando liberar
        watchBudget(budgetId);
      });
    },
    closeBudget() {
      actions.openBudget(null);
    },

    /** Cria um orçamento (opcionalmente já com materiais) e devolve o id. `site`: 'SA' ou 'REC'. */
    createBudget({ name, items = [], owner, site = 'SA' }) {
      const where = site === 'REC' ? 'REC' : 'SA';
      const id = backend.newId(`${base}/budgets`);
      const t0 = Date.now();
      const docs = [];
      const ops = [];
      if (items.length) {
        const { ops: mops, ids } = materialOps(items, id);
        ops.push(...mops);
        items.forEach((d, i) => {
          const itemId = backend.newId(`${bpath(id)}/items`);
          const data = { ...itemDefaults, ...cleanItem({ ...d, materialId: ids[i] }), order: t0 + i };
          docs.push({ id: itemId, ...data });
          ops.push({ op: 'set', path: ip(id, itemId), data: { ...data, ...meta(true) } });
        });
      }
      const summary = { ...summaryOf(docs, [], { site: where }), activityAt: t0 };
      const who = str(owner, 60) || str(getMe()?.name, 60);
      ops.unshift({ op: 'set', path: bpath(id), data: { name: str(name, 160) || 'Novo orçamento', status: 'open', site: where, ...(who ? { owner: who } : {}), summary, ...meta(true) } });
      backend.batch(ops).catch(fail('criar o orçamento'));
      return id;
    },

    /** Recalcula o resumo de um orçamento que não está aberto (lendo itens e cotações). */
    async refreshSummary(budgetId) {
      if (!budgetId || !store.get().budgets[budgetId]) return;
      const [items, quotes] = await Promise.all([backend.getColl(`${bpath(budgetId)}/items`), backend.getColl(`${bpath(budgetId)}/quotes`)]);
      const summary = summaryOf(
        items.map((d) => ({ id: d.id, ...d.data })),
        quotes.map((d) => ({ id: d.id, ...d.data })),
        store.get().budgets[budgetId],
      );
      summary.activityAt = Math.max(summary.activityAt, Date.now());
      await actions.writeSummary(budgetId, summary);
    },

    updateBudget(budgetId, patch) {
      const out = {};
      if ('name' in patch) out.name = str(patch.name, 160) || 'Orçamento';
      if ('status' in patch) out.status = STATUSES.includes(patch.status) ? patch.status : 'open';
      if ('notes' in patch) out.notes = str(patch.notes, 2000);
      if ('owner' in patch) out.owner = str(patch.owner, 60);
      if ('site' in patch) out.site = patch.site === 'REC' ? 'REC' : 'SA';
      return backend.update(bpath(budgetId), { ...out, ...meta(false) }).catch(fail('salvar o orçamento'));
    },

    /** Resumo do orçamento (contagens e totais) para a lista de orçamentos. Não mexe em "atualizado por". */
    writeSummary(budgetId, summary) {
      return backend.update(bpath(budgetId), { summary }).catch(() => {});
    },

    /** Exclui o orçamento com itens e cotações. Devolve "desfazer". */
    async deleteBudget(budgetId) {
      const budget = store.get().budgets[budgetId];
      if (!budget) return () => {};
      const [items, quotes, docs] = await Promise.all([
        backend.getColl(`${bpath(budgetId)}/items`),
        backend.getColl(`${bpath(budgetId)}/quotes`),
        backend.getColl(`${bpath(budgetId)}/docs`).catch(() => []),
      ]);
      const mats = store.get().materials;
      const matIds = [...new Set(items.map((it) => it.data.materialId).filter((mid) => mid && mats[mid]))];
      await backend.batch([
        ...quotes.map((q) => ({ op: 'del', path: qp(budgetId, q.id) })),
        ...items.map((it) => ({ op: 'del', path: ip(budgetId, it.id) })),
        ...docs.map((dd) => ({ op: 'del', path: dp(budgetId, dd.id) })),
        ...matIds.map((mid) => ({ op: 'update', path: p('materials', mid), data: { [`budgets.${budgetId}`]: backend.delField() } })),
        { op: 'del', path: bpath(budgetId) },
      ]);
      // os arquivos originais só somem depois do tempo de desfazer
      const files = docs.flatMap((dd) => (dd.data.files || []).map((f) => f.path)).filter(Boolean);
      const later = files.length ? setTimeout(() => files.forEach((f) => backend.delFile?.(f).catch(() => {})), 20000) : null;
      return () => {
        clearTimeout(later);
        return backend
          .batch([
            { op: 'set', path: bpath(budgetId), data: withoutId(budget) },
            ...items.map((it) => ({ op: 'set', path: ip(budgetId, it.id), data: it.data })),
            ...quotes.map((q) => ({ op: 'set', path: qp(budgetId, q.id), data: q.data })),
            ...docs.map((dd) => ({ op: 'set', path: dp(budgetId, dd.id), data: dd.data })),
            ...matIds.map((mid) => ({ op: 'update', path: p('materials', mid), data: { [`budgets.${budgetId}`]: backend.now() } })),
          ])
          .catch(fail('desfazer'));
      };
    },

    /** Cria uma cópia só com os materiais (sem cotações nem escolhas). */
    async duplicateBudget(budgetId, name, owner, site) {
      const items = await backend.getColl(`${bpath(budgetId)}/items`);
      const list = items
        .map((d) => d.data)
        .sort((a, b) => (a.order || 0) - (b.order || 0))
        .map(({ name: n, spec, notes, category, unit, qty, approved, approvedPer }) => ({ name: n, spec, notes, category, unit, qty, approved, approvedPer }));
      const from = store.get().budgets[budgetId];
      return actions.createBudget({ name, items: list, owner, site: site || (from?.site === 'REC' ? 'REC' : 'SA') });
    },

    /* ----- itens do orçamento aberto ----- */
    addItem(data, budgetId = active()) {
      const id = backend.newId(`${bpath(budgetId)}/items`);
      const { ops, ids } = materialOps([data], budgetId);
      ops.push({ op: 'set', path: ip(budgetId, id), data: { ...itemDefaults, ...cleanItem({ ...data, materialId: ids[0] }), order: Date.now(), ...meta(true) } });
      backend.batch(ops).catch(fail('adicionar o material'));
      return id;
    },

    addItems(list, budgetId = active()) {
      const t0 = Date.now();
      const { ops, ids } = materialOps(list, budgetId);
      list.forEach((d, i) => {
        ops.push({
          op: 'set',
          path: ip(budgetId, backend.newId(`${bpath(budgetId)}/items`)),
          data: { ...itemDefaults, ...cleanItem({ ...d, materialId: ids[i] }), order: t0 + i, ...meta(true) },
        });
      });
      return backend.batch(ops).catch(fail('importar a lista'));
    },

    updateItem(id, patch) {
      const B = active();
      const s = store.get();
      const item = s.items[id];
      const ops = [{ op: 'update', path: ip(B, id), data: { ...cleanItem(patch), ...meta(false) } }];
      // nome corrigido num material usado só aqui: corrige também na lista geral
      if (item && 'name' in patch && item.materialId) {
        const m = s.materials[item.materialId];
        const newKey = materialKey(patch.name);
        if (m && newKey && newKey !== m.key && Object.keys(m.budgets || {}).length <= 1) {
          const { ops: mops, ids } = materialOps([{ ...item, ...patch }], B);
          ops.push(...mops);
          // material novo herda os preços e as observações do antigo
          if (!s.materials[ids[0]] && (Object.keys(m.prices || {}).length || m.notes)) {
            ops.push({ op: 'set', path: p('materials', ids[0]), data: { ...(m.prices ? { prices: m.prices } : {}), ...(m.notes ? { notes: m.notes } : {}) }, merge: true });
          }
          if (ids[0] !== item.materialId) ops.push({ op: 'update', path: ip(B, id), data: { materialId: ids[0] } }, { op: 'del', path: p('materials', item.materialId) });
        }
      }
      return backend.batch(ops).catch(fail('salvar o material'));
    },

    /** Exclui o material e as cotações dele. Devolve uma função para desfazer. */
    deleteItem(id) {
      const B = active();
      const s = store.get();
      const item = s.items[id];
      if (!item) return () => {};
      const qs = Object.values(s.quotes).filter((q) => q.itemId === id);
      const ops = [{ op: 'del', path: ip(B, id) }, ...qs.map((q) => ({ op: 'del', path: qp(B, q.id) }))];
      const mid = item.materialId;
      const keepMat = Object.values(s.items).some((it) => it.id !== id && it.materialId === mid);
      const touchMat = mid && s.materials[mid] && !keepMat;
      if (touchMat) ops.push({ op: 'update', path: p('materials', mid), data: { [`budgets.${B}`]: backend.delField() } });
      backend.batch(ops).catch(fail('excluir o material'));
      return () =>
        backend
          .batch([
            { op: 'set', path: ip(B, id), data: withoutId(item) },
            ...qs.map((q) => ({ op: 'set', path: qp(B, q.id), data: withoutId(q) })),
            ...(touchMat ? [{ op: 'update', path: p('materials', mid), data: { [`budgets.${B}`]: backend.now() } }] : []),
          ])
          .catch(fail('desfazer'));
    },

    /** Cria ou atualiza a cotação de uma loja para um material (e guarda o preço na lista geral). */
    saveQuote(itemId, supplierId, data) {
      const B = active();
      const s = store.get();
      const id = `${itemId}_${supplierId}`;
      const exists = s.quotes[id];
      const ops = [
        exists
          ? { op: 'update', path: qp(B, id), data: { ...cleanQuote(data), ...meta(false) } }
          : { op: 'set', path: qp(B, id), data: { itemId, supplierId, price: null, availability: 'ok', url: '', notes: '', ...cleanQuote(data), ...meta(true) } },
      ];
      const mid = s.items[itemId]?.materialId;
      const price = numOrNull(data.price);
      if (mid && s.materials[mid] && price > 0) {
        ops.push({ op: 'update', path: p('materials', mid), data: { [`prices.${supplierId}`]: { price, at: backend.now(), budgetId: B } } });
      }
      backend.batch(ops).catch(fail('salvar a cotação'));
      return id;
    },

    deleteQuote(id) {
      const B = active();
      const s = store.get();
      const q = s.quotes[id];
      if (!q) return () => {};
      const item = s.items[q.itemId];
      const ops = [{ op: 'del', path: qp(B, id) }];
      const clearDecision = item && item.decision === q.supplierId;
      if (clearDecision) ops.push({ op: 'update', path: ip(B, item.id), data: { decision: null, ...meta(false) } });
      const m = item?.materialId ? s.materials[item.materialId] : null;
      const matPrice = m?.prices?.[q.supplierId];
      const dropPrice = m && matPrice && matPrice.budgetId === B;
      if (dropPrice) ops.push({ op: 'update', path: p('materials', m.id), data: { [`prices.${q.supplierId}`]: backend.delField() } });
      backend.batch(ops).catch(fail('excluir a cotação'));
      return () =>
        backend
          .batch([
            { op: 'set', path: qp(B, id), data: withoutId(q) },
            ...(clearDecision ? [{ op: 'update', path: ip(B, item.id), data: { decision: q.supplierId } }] : []),
            ...(dropPrice ? [{ op: 'update', path: p('materials', m.id), data: { [`prices.${q.supplierId}`]: matPrice } }] : []),
          ])
          .catch(fail('desfazer'));
    },

    setDecision(itemId, supplierId) {
      return backend.update(ip(active(), itemId), { decision: supplierId || null, ...meta(false) }).catch(fail('salvar a escolha'));
    },

    setBought(itemId, bought) {
      return backend.update(ip(active(), itemId), { bought: !!bought, ...meta(false) }).catch(fail('salvar'));
    },

    /** Aplica várias escolhas de uma vez ({ itemId: supplierId }). Devolve "desfazer". */
    applyAssignment(assignment) {
      const B = active();
      const s = store.get();
      const prev = {};
      const ops = [];
      for (const [itemId, supplierId] of Object.entries(assignment)) {
        const it = s.items[itemId];
        if (!it || it.decision === supplierId) continue;
        prev[itemId] = it.decision || null;
        ops.push({ op: 'update', path: ip(B, itemId), data: { decision: supplierId || null, ...meta(false) } });
      }
      if (ops.length) backend.batch(ops).catch(fail('aplicar o plano'));
      return {
        changed: ops.length,
        undo: () =>
          backend
            .batch(Object.entries(prev).map(([itemId, d]) => ({ op: 'update', path: ip(B, itemId), data: { decision: d } })))
            .catch(fail('desfazer')),
      };
    },

    /* ----- lista geral de materiais ----- */
    addMaterial(data) {
      const key = materialKey(data.name);
      if (!key) return null;
      const mats = store.get().materials;
      const same = Object.values(mats).find((m) => m.key === key);
      if (same) return same.id;
      const id = materialIdOf(key);
      if (mats[id]) return id;
      backend
        .set(p('materials', id), {
          name: str(data.name, 300),
          key,
          unit: cleanUnit(data.unit || 'un'),
          category: str(data.category, 80),
          budgets: {},
          prices: {},
          ...meta(true),
        })
        .catch(fail('adicionar à lista geral'));
      return id;
    },

    updateMaterial(id, patch) {
      const out = {};
      if ('unit' in patch) out.unit = cleanUnit(patch.unit);
      if ('category' in patch) out.category = str(patch.category, 80);
      if ('notes' in patch) out.notes = str(patch.notes, 2000);
      if ('name' in patch) {
        out.name = str(patch.name, 300) || 'Sem nome';
        out.key = materialKey(out.name);
      }
      return backend.update(p('materials', id), { ...out, ...meta(false) }).catch(fail('salvar o material'));
    },

    deleteMaterial(id) {
      const m = store.get().materials[id];
      if (!m) return () => {};
      backend.del(p('materials', id)).catch(fail('excluir da lista geral'));
      return () => restore([[p('materials', id), withoutId(m)]]);
    },

    /** Inclui materiais da lista geral num orçamento existente. */
    addMaterialsToBudget(budgetId, materialIds) {
      const mats = store.get().materials;
      const list = materialIds
        .map((id) => mats[id])
        .filter(Boolean)
        .map((m) => ({ name: m.name, unit: m.unit || 'un', category: m.category || '', qty: m.lastQty || 1 }));
      const done = actions.addItems(list, budgetId);
      // o orçamento de destino não está aberto: atualiza o resumo dele na lista
      if (budgetId !== active()) done.then(() => actions.refreshSummary(budgetId)).catch(() => {});
      return done;
    },

    /* ----- orçamento lido de um documento da loja ----- */
    /**
     * Grava a conferência de um documento lido: a loja (nova ou completada), materiais novos,
     * as cotações, o frete deste orçamento e o registro do documento.
     * supplier: { id } para loja do cadastro (com `patch` opcional) ou { data } para cadastrar.
     * lines: [{ key, action: 'quote'|'new'|'skip'|'freight', itemId, item: {name, qty, unit}, price, notes, docQty, docUnit, docDesc }]
     * Devolve { docId, supplierId, saved, created, done } (done: promessa da gravação).
     */
    importDocument({ supplier, lines, doc = {}, freight = null }) {
      const B = active();
      const s = store.get();
      if (!B) throw new Error('sem orçamento aberto');
      const ops = [];
      let supplierId = supplier?.id && s.suppliers[supplier.id] ? supplier.id : null;
      if (!supplierId) {
        supplierId = backend.newId(`${base}/suppliers`);
        ops.push({ op: 'set', path: p('suppliers', supplierId), data: { ...supplierDefaults, ...cleanSupplier(supplier?.data || {}), ...meta(true) } });
      } else if (supplier.patch && Object.keys(supplier.patch).length) {
        ops.push({ op: 'update', path: p('suppliers', supplierId), data: { ...cleanSupplier(supplier.patch), ...meta(false) } });
      }
      const docId = backend.newId(`${bpath(B)}/docs`);
      const now = backend.now();
      const t0 = Date.now();
      const newOnes = lines.filter((l) => l.action === 'new' && l.item?.name);
      const itemOf = new Map();
      if (newOnes.length) {
        const { ops: mops, ids } = materialOps(
          newOnes.map((l) => l.item),
          B,
        );
        ops.push(...mops);
        newOnes.forEach((l, i) => {
          const itemId = backend.newId(`${bpath(B)}/items`);
          itemOf.set(l.key, { itemId, materialId: ids[i] });
          ops.push({ op: 'set', path: ip(B, itemId), data: { ...itemDefaults, ...cleanItem({ ...l.item, materialId: ids[i] }), order: t0 + i, ...meta(true) } });
        });
      }
      let saved = 0;
      for (const l of lines) {
        if (l.action !== 'quote' && l.action !== 'new') continue;
        const created = itemOf.get(l.key);
        const itemId = created ? created.itemId : l.itemId;
        if (!itemId || (!created && !s.items[itemId])) continue;
        const qid = `${itemId}_${supplierId}`;
        const data = cleanQuote({ price: l.price, availability: 'ok', notes: l.notes || '', docId, docQty: l.docQty, docUnit: l.docUnit, docDesc: l.docDesc || '' });
        if (s.quotes[qid]) ops.push({ op: 'update', path: qp(B, qid), data: { ...data, ...meta(false) } });
        else ops.push({ op: 'set', path: qp(B, qid), data: { itemId, supplierId, price: null, availability: 'ok', url: '', notes: '', ...data, ...meta(true) } });
        const mid = created ? created.materialId : s.items[itemId]?.materialId;
        const price = numOrNull(l.price);
        if (mid && price > 0) {
          // material novo: a operação da lista geral está neste mesmo lote (merge); o que já existe: update
          if (created || !s.materials[mid]) ops.push({ op: 'set', path: p('materials', mid), data: { prices: { [supplierId]: { price, at: now, budgetId: B } } }, merge: true });
          else ops.push({ op: 'update', path: p('materials', mid), data: { [`prices.${supplierId}`]: { price, at: now, budgetId: B } } });
        }
        saved++;
      }
      const fv = numOrNull(freight?.value);
      if (freight?.apply && fv != null && fv >= 0) {
        ops.push({ op: 'update', path: bpath(B), data: { [`freights.${supplierId}`]: { value: fv, docId }, ...meta(false) } });
      }
      const main = backend.batch(ops);
      main.catch(fail('salvar o orçamento lido'));
      // linhas do registro apontam para os materiais (inclusive os criados agora)
      const recLines = (doc.lines || []).map((l) => ({ ...l, itemId: l.itemId || itemOf.get(l.key)?.itemId || null }));
      // o registro do documento vai à parte: se ele falhar, as cotações continuam salvas
      const record = backend
        .set(dp(B, docId), { supplierId, ...cleanDocRecord({ ...doc, lines: recLines, files: [] }), ...meta(true) })
        .then(() => true)
        .catch((err) => {
          console.warn('[orçamentos] registro do documento', err?.code || err);
          return false;
        });
      // done: true quando as cotações e o registro foram gravados (aí os arquivos podem ir)
      return { docId, supplierId, budgetId: B, saved, created: newOnes.length, done: main.then(() => record, () => false) };
    },

    /** Guarda os arquivos originais (já enviados) no registro do documento. */
    setDocFiles(budgetId, docId, files) {
      return backend.update(dp(budgetId, docId), { files: cleanDocRecord({ files }).files });
    },

    /** Envia os arquivos originais do documento (PDF, fotos) e guarda no registro. */
    async uploadDocFiles(budgetId, docId, files) {
      if (!backend.putFile || !files?.length) return [];
      const out = [];
      for (const [i, f] of files.entries()) {
        const safe = String(f.name || `arquivo-${i + 1}`)
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^\w.-]+/g, '_')
          .slice(-80);
        const path = `${base}/docs/${docId}/${i + 1}-${safe}`;
        await backend.putFile(path, f.blob, f.type);
        out.push({ path, name: f.name, type: f.type, size: f.blob.size });
      }
      await actions.setDocFiles(budgetId, docId, out);
      return out;
    },

    /** Endereço para abrir um arquivo guardado. */
    fileUrl(path) {
      if (!backend.fileUrl) return Promise.reject(new Error('sem arquivos'));
      return backend.fileUrl(path);
    },

    /**
     * Apaga um documento lido e os preços que vieram dele (as cotações que ainda apontam
     * para ele), como se a leitura não tivesse acontecido. Materiais criados continuam.
     * Devolve "desfazer".
     */
    deleteDocRecord(docId) {
      const B = active();
      const s = store.get();
      const rec = s.docs[docId];
      if (!rec) return () => {};
      const budget = s.budgets[B];
      const freightOf = budget?.freights?.[rec.supplierId];
      const dropFreight = freightOf && freightOf.docId === docId;
      const qs = Object.values(s.quotes).filter((q) => q.docId === docId);
      const ops = [{ op: 'del', path: dp(B, docId) }, ...qs.map((q) => ({ op: 'del', path: qp(B, q.id) }))];
      // loja escolhida que dependia desses preços volta a ficar sem escolha
      const undecide = qs.map((q) => s.items[q.itemId]).filter((it) => it && it.decision === rec.supplierId);
      for (const it of undecide) ops.push({ op: 'update', path: ip(B, it.id), data: { decision: null, ...meta(false) } });
      if (dropFreight) ops.push({ op: 'update', path: bpath(B), data: { [`freights.${rec.supplierId}`]: backend.delField() } });
      backend.batch(ops).catch(fail('apagar o documento'));
      const files = (rec.files || []).map((f) => f.path).filter(Boolean);
      const later = files.length ? setTimeout(() => files.forEach((f) => backend.delFile?.(f).catch(() => {})), 15000) : null;
      return () => {
        clearTimeout(later);
        backend
          .batch([
            { op: 'set', path: dp(B, docId), data: withoutId(rec) },
            ...qs.map((q) => ({ op: 'set', path: qp(B, q.id), data: withoutId(q) })),
            ...undecide.map((it) => ({ op: 'update', path: ip(B, it.id), data: { decision: rec.supplierId } })),
            ...(dropFreight ? [{ op: 'update', path: bpath(B), data: { [`freights.${rec.supplierId}`]: freightOf } }] : []),
          ])
          .catch(fail('desfazer'));
      };
    },

    /** Frete de uma loja só neste orçamento (null volta a usar o frete do cadastro). */
    setBudgetFreight(supplierId, value) {
      const B = active();
      const v = numOrNull(value);
      return backend
        .update(bpath(B), { [`freights.${supplierId}`]: v == null ? backend.delField() : { value: v, docId: null }, ...meta(false) })
        .catch(fail('salvar o frete'));
    },

    /**
     * Orçamento que a loja mandou só com o valor total (sem preço por item).
     * Fica guardado no orçamento para comparar, mas não entra em soma nenhuma.
     */
    saveLump(id, data) {
      const B = active();
      const lid = id || `l${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      const amount = numOrNull(data.amount);
      const rec = {
        supplierId: str(data.supplierId, 64),
        amount: amount == null ? null : Math.round(amount * 100) / 100,
        freight: data.freight === 'incl' || data.freight === 'excl' ? data.freight : null,
        note: str(data.note, 500),
        by: str(getMe()?.name, 60),
        at: Date.now(),
      };
      backend.update(bpath(B), { [`lumps.${lid}`]: rec, ...meta(false) }).catch(fail('salvar o valor total'));
      return lid;
    },
    removeLump(id) {
      const B = active();
      const old = store.get().budgets[B]?.lumps?.[id];
      backend.update(bpath(B), { [`lumps.${id}`]: backend.delField(), ...meta(false) }).catch(fail('excluir o valor total'));
      return () => old && backend.update(bpath(B), { [`lumps.${id}`]: old, ...meta(false) }).catch(fail('desfazer'));
    },

    /* ----- fornecedores ----- */
    addSupplier(data) {
      const id = backend.newId(`${base}/suppliers`);
      const doc = { ...supplierDefaults, ...cleanSupplier(data), ...meta(true) };
      backend.set(p('suppliers', id), doc).catch(fail('cadastrar o fornecedor'));
      return id;
    },

    updateSupplier(id, patch) {
      return backend.update(p('suppliers', id), { ...cleanSupplier(patch), ...meta(false) }).catch(fail('salvar o fornecedor'));
    },

    /** Exclui o fornecedor, as cotações dele no orçamento aberto e as escolhas que apontavam para ele. */
    deleteSupplier(id) {
      const B = active();
      const s = store.get();
      const sup = s.suppliers[id];
      if (!sup) return () => {};
      const qs = B ? Object.values(s.quotes).filter((q) => q.supplierId === id) : [];
      const its = B ? Object.values(s.items).filter((it) => it.decision === id) : [];
      backend
        .batch([
          { op: 'del', path: p('suppliers', id) },
          ...qs.map((q) => ({ op: 'del', path: qp(B, q.id) })),
          ...its.map((it) => ({ op: 'update', path: ip(B, it.id), data: { decision: null, ...meta(false) } })),
        ])
        .catch(fail('excluir o fornecedor'));
      return () =>
        backend
          .batch([
            { op: 'set', path: p('suppliers', id), data: withoutId(sup) },
            ...qs.map((q) => ({ op: 'set', path: qp(B, q.id), data: withoutId(q) })),
            ...its.map((it) => ({ op: 'update', path: ip(B, it.id), data: { decision: id } })),
          ])
          .catch(fail('desfazer'));
    },
  };

  const dispose = () => {
    disposed = true;
    unsubs.forEach((u) => u());
    collUnsubs.forEach((u) => u());
    budgetUnsubs.forEach((u) => u());
    clearInterval(beatTimer);
    clearTimeout(flashTimer);
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('pagehide', onHide);
    onHide();
  };

  /** Espera o que foi gravado chegar ao servidor (para recarregar a página sem perder nada). */
  const flush = (ms = 10000) => Promise.race([backend.flush().then(() => true), new Promise((r) => setTimeout(() => r(false), ms))]);

  return { store, actions, dispose, boardId, flush };
}

/** Quem está com o quadro aberto agora (sem repetir nomes). */
export function onlinePeople(presence, myName, now = Date.now()) {
  const seen = new Map();
  for (const pr of Object.values(presence)) {
    const t = Math.max(pr.seenAt || 0, pr.lastSeen || 0);
    if (!pr.name || now - t > ONLINE_MS) continue;
    const key = pr.name.trim().toLowerCase();
    if (myName && key === myName.trim().toLowerCase()) continue;
    if (!seen.has(key) || seen.get(key).t < t) seen.set(key, { name: pr.name, tab: pr.tab, t });
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

export async function createBoard(backend, { title, by, password }) {
  await backend.ready;
  const id = randomId(22);
  const t = backend.now();
  await backend.set(`boards/${id}`, {
    title: str(title, 120) || 'Orçamentos',
    extraOrderCost: 0,
    targetQuotes: 2,
    tolerancePct: 10,
    appMin: APP_SCHEMA,
    createdAt: t,
    createdBy: str(by, 60),
    updatedAt: t,
    updatedBy: str(by, 60),
  });
  // senha já na criação (opcional): quem cria fica dentro
  if (normalizePassword(password)) await backend.batch(await lockOps(backend, id, password, 1, str(by, 60)));
  return id;
}
