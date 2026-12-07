// Um quadro aberto: escuta tudo em tempo real e oferece as ações de escrita.
import { createStore } from './store.js';
import { cleanUnit } from '../lib/units.js';

const ONLINE_MS = 75 * 1000;
const STALE_PRESENCE_MS = 24 * 60 * 60 * 1000;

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
  return out;
}

const BULK = ['yes', 'partial', 'no'];

function cleanSupplier(d) {
  const out = {};
  if ('name' in d) out.name = str(d.name, 120) || 'Sem nome';
  for (const k of ['phone']) if (k in d) out[k] = str(d[k], 60);
  for (const k of ['url']) if (k in d) out[k] = str(d[k], 1000);
  for (const k of ['email']) if (k in d) out[k] = str(d[k], 200);
  for (const k of ['address']) if (k in d) out[k] = str(d[k], 500);
  for (const k of ['leadTime', 'orderAdvance']) if (k in d) out[k] = str(d[k], 120);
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
  return out;
}

const withoutId = ({ id, ...rest }) => rest;

export function openBoard({ backend, boardId, getMe, onError }) {
  const base = `boards/${boardId}`;
  const me = clientId();
  const store = createStore({
    status: 'loading',
    error: null,
    board: null,
    items: {},
    suppliers: {},
    quotes: {},
    presence: {},
    loaded: { items: false, suppliers: false, quotes: false },
    pending: false,
    fromCache: true,
    flash: {},
  });

  const pendingBy = {};
  const fromCacheBy = {};
  const unsubs = [];
  let flashTimer = null;
  let disposed = false;

  const fail = (what) => (err) => {
    console.error(`[orçamentos] ${what}`, err);
    onError?.(what, err);
  };

  const listenError = (err) => {
    console.error('[orçamentos] listener', err);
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

  const onColl = (coll) => (snap) => {
    if (disposed) return;
    const s = store.get();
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
    } else {
      for (const d of snap.docs) obj[d.id] = { id: d.id, ...d.data };
    }
    const patch = {
      [coll]: obj,
      pending: Object.values(pendingBy).some(Boolean),
      fromCache: Object.values(fromCacheBy).some(Boolean),
    };
    if (coll in s.loaded && !s.loaded[coll]) patch.loaded = { ...s.loaded, [coll]: true };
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

  backend.ready
    .then(() => {
      if (disposed) return;
      unsubs.push(
        backend.watchDoc(
          base,
          (snap) => {
            if (disposed) return;
            pendingBy.board = snap.pending;
            if (snap.exists) store.set({ board: snap.data, status: 'ready' });
            else if (!snap.fromCache) store.set({ status: 'notfound' });
          },
          listenError,
        ),
      );
      for (const coll of ['items', 'suppliers', 'quotes', 'presence']) {
        unsubs.push(backend.watchColl(`${base}/${coll}`, onColl(coll), coll === 'presence' ? () => {} : listenError));
      }
    })
    .catch((err) => {
      console.error('[orçamentos] auth', err);
      store.set({ status: 'error', error: err });
    });

  const meta = (isNew) => {
    const name = str(getMe()?.name, 60);
    const t = backend.now();
    return isNew ? { createdAt: t, createdBy: name, updatedAt: t, updatedBy: name } : { updatedAt: t, updatedBy: name };
  };
  const p = (coll, id) => `${base}/${coll}/${id}`;

  /* ---------- presença ---------- */
  let presenceTab = 'materiais';
  let beatTimer = null;
  const beat = () => {
    const who = getMe();
    if (!who?.name || document.visibilityState !== 'visible') return;
    backend
      .set(p('presence', me), { name: str(who.name, 60), color: str(who.color, 20), tab: str(presenceTab, 30), lastSeen: backend.now() })
      .catch(() => {});
  };
  const onVisible = () => document.visibilityState === 'visible' && beat();
  const onHide = () => backend.del(p('presence', me)).catch(() => {});
  backend.ready.then(() => {
    if (disposed) return;
    beat();
    beatTimer = setInterval(beat, 30000);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pagehide', onHide);
  });

  const restore = (docs) => backend.batch(docs.map(([path, data]) => ({ op: 'set', path, data }))).catch(fail('desfazer'));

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
      return backend.update(base, { ...out, ...meta(false) }).catch(fail('salvar o quadro'));
    },

    addItem(data) {
      const id = backend.newId(`${base}/items`);
      const doc = { name: '', spec: '', notes: '', category: '', unit: 'un', qty: 1, decision: null, bought: false, approved: null, approvedPer: 'total', ...cleanItem(data), order: Date.now(), ...meta(true) };
      backend.set(p('items', id), doc).catch(fail('adicionar o material'));
      return id;
    },

    addItems(list) {
      const t0 = Date.now();
      const ops = list.map((d, i) => ({
        op: 'set',
        path: p('items', backend.newId(`${base}/items`)),
        data: { name: '', spec: '', notes: '', category: '', unit: 'un', qty: 1, decision: null, bought: false, approved: null, approvedPer: 'total', ...cleanItem(d), order: t0 + i, ...meta(true) },
      }));
      return backend.batch(ops).catch(fail('importar a lista'));
    },

    updateItem(id, patch) {
      return backend.update(p('items', id), { ...cleanItem(patch), ...meta(false) }).catch(fail('salvar o material'));
    },

    /** Exclui o material e as cotações dele. Devolve uma função para desfazer. */
    deleteItem(id) {
      const s = store.get();
      const item = s.items[id];
      if (!item) return () => {};
      const qs = Object.values(s.quotes).filter((q) => q.itemId === id);
      backend.batch([{ op: 'del', path: p('items', id) }, ...qs.map((q) => ({ op: 'del', path: p('quotes', q.id) }))]).catch(fail('excluir o material'));
      return () => restore([[p('items', id), withoutId(item)], ...qs.map((q) => [p('quotes', q.id), withoutId(q)])]);
    },

    /** Cria ou atualiza a cotação de uma loja para um material. */
    saveQuote(itemId, supplierId, data) {
      const id = `${itemId}_${supplierId}`;
      const exists = store.get().quotes[id];
      if (exists) backend.update(p('quotes', id), { ...cleanQuote(data), ...meta(false) }).catch(fail('salvar a cotação'));
      else
        backend
          .set(p('quotes', id), { itemId, supplierId, price: null, availability: 'ok', url: '', notes: '', ...cleanQuote(data), ...meta(true) })
          .catch(fail('salvar a cotação'));
      return id;
    },

    deleteQuote(id) {
      const s = store.get();
      const q = s.quotes[id];
      if (!q) return () => {};
      const item = s.items[q.itemId];
      const ops = [{ op: 'del', path: p('quotes', id) }];
      const clearDecision = item && item.decision === q.supplierId;
      if (clearDecision) ops.push({ op: 'update', path: p('items', item.id), data: { decision: null, ...meta(false) } });
      backend.batch(ops).catch(fail('excluir a cotação'));
      return () =>
        backend
          .batch([
            { op: 'set', path: p('quotes', id), data: withoutId(q) },
            ...(clearDecision ? [{ op: 'update', path: p('items', item.id), data: { decision: q.supplierId } }] : []),
          ])
          .catch(fail('desfazer'));
    },

    addSupplier(data) {
      const id = backend.newId(`${base}/suppliers`);
      const doc = {
        name: '',
        phone: '',
        email: '',
        url: '',
        address: '',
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
        ...cleanSupplier(data),
        ...meta(true),
      };
      backend.set(p('suppliers', id), doc).catch(fail('cadastrar a loja'));
      return id;
    },

    updateSupplier(id, patch) {
      return backend.update(p('suppliers', id), { ...cleanSupplier(patch), ...meta(false) }).catch(fail('salvar a loja'));
    },

    /** Exclui a loja, as cotações dela e as escolhas que apontavam para ela. */
    deleteSupplier(id) {
      const s = store.get();
      const sup = s.suppliers[id];
      if (!sup) return () => {};
      const qs = Object.values(s.quotes).filter((q) => q.supplierId === id);
      const its = Object.values(s.items).filter((it) => it.decision === id);
      backend
        .batch([
          { op: 'del', path: p('suppliers', id) },
          ...qs.map((q) => ({ op: 'del', path: p('quotes', q.id) })),
          ...its.map((it) => ({ op: 'update', path: p('items', it.id), data: { decision: null, ...meta(false) } })),
        ])
        .catch(fail('excluir a loja'));
      return () =>
        backend
          .batch([
            { op: 'set', path: p('suppliers', id), data: withoutId(sup) },
            ...qs.map((q) => ({ op: 'set', path: p('quotes', q.id), data: withoutId(q) })),
            ...its.map((it) => ({ op: 'update', path: p('items', it.id), data: { decision: id } })),
          ])
          .catch(fail('desfazer'));
    },

    setDecision(itemId, supplierId) {
      return backend.update(p('items', itemId), { decision: supplierId || null, ...meta(false) }).catch(fail('salvar a escolha'));
    },

    setBought(itemId, bought) {
      return backend.update(p('items', itemId), { bought: !!bought, ...meta(false) }).catch(fail('salvar'));
    },

    /** Aplica várias escolhas de uma vez ({ itemId: supplierId }). Devolve "desfazer". */
    applyAssignment(assignment) {
      const s = store.get();
      const prev = {};
      const ops = [];
      for (const [itemId, supplierId] of Object.entries(assignment)) {
        const it = s.items[itemId];
        if (!it || it.decision === supplierId) continue;
        prev[itemId] = it.decision || null;
        ops.push({ op: 'update', path: p('items', itemId), data: { decision: supplierId || null, ...meta(false) } });
      }
      if (ops.length) backend.batch(ops).catch(fail('aplicar o plano'));
      return {
        changed: ops.length,
        undo: () =>
          backend
            .batch(Object.entries(prev).map(([itemId, d]) => ({ op: 'update', path: p('items', itemId), data: { decision: d } })))
            .catch(fail('desfazer')),
      };
    },
  };

  const dispose = () => {
    disposed = true;
    unsubs.forEach((u) => u());
    clearInterval(beatTimer);
    clearTimeout(flashTimer);
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('pagehide', onHide);
    onHide();
  };

  return { store, actions, dispose, boardId };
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

export async function createBoard(backend, { title, by }) {
  await backend.ready;
  const id = randomId(22);
  const t = backend.now();
  await backend.set(`boards/${id}`, {
    title: str(title, 120) || 'Orçamentos',
    extraOrderCost: 0,
    targetQuotes: 2,
    tolerancePct: 10,
    createdAt: t,
    createdBy: str(by, 60),
    updatedAt: t,
    updatedBy: str(by, 60),
  });
  return id;
}
