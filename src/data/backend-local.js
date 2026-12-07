// Banco local (localStorage + BroadcastChannel) com a mesma interface do Firestore.
// Serve para testar o app sem internet: abra com ?local na URL.
// Abas diferentes do mesmo navegador sincronizam entre si.

const KEY = 'orc-local-db-v1';
const NOW = { __now: true };
const DEL = { __del: true };

function load() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}');
  } catch {
    return {};
  }
}

export function localBackend() {
  let db = load();
  const listeners = new Set();
  const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('orc-local') : null;
  let counter = 0;

  const resolveNow = (data) => {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return data;
    const out = {};
    for (const [k, v] of Object.entries(data)) {
      if (v && v.__now) out[k] = Date.now();
      else if (v && v.__del) continue;
      else out[k] = resolveNow(v);
    }
    return out;
  };
  const deepMerge = (a, b) => {
    const out = { ...(a || {}) };
    for (const [k, v] of Object.entries(b)) {
      if (v && v.__del) delete out[k];
      else if (v && typeof v === 'object' && !Array.isArray(v) && !v.__now && out[k] && typeof out[k] === 'object') out[k] = deepMerge(out[k], v);
      else out[k] = v && v.__now ? Date.now() : resolveNow(v);
    }
    return out;
  };
  // update com caminhos "a.b.c" (igual ao Firestore)
  const applyUpdate = (doc, patch) => {
    const out = JSON.parse(JSON.stringify(doc));
    for (const [path, v] of Object.entries(patch)) {
      const keys = path.split('.');
      let cur = out;
      for (let i = 0; i < keys.length - 1; i++) {
        if (!cur[keys[i]] || typeof cur[keys[i]] !== 'object') cur[keys[i]] = {};
        cur = cur[keys[i]];
      }
      const last = keys[keys.length - 1];
      if (v && v.__del) delete cur[last];
      else cur[last] = v && v.__now ? Date.now() : resolveNow(v);
    }
    return out;
  };

  const notify = (changed, origin) => {
    for (const l of listeners) l.fire(changed, origin);
  };

  const persist = (changed) => {
    localStorage.setItem(KEY, JSON.stringify(db));
    // manda os próprios dados: o localStorage pode demorar a chegar nas outras abas
    channel?.postMessage({ docs: changed.map((path) => [path, db[path] ?? null]) });
    queueMicrotask(() => notify(changed, 'local'));
  };

  channel?.addEventListener('message', (e) => {
    const docs = e.data?.docs || [];
    for (const [path, data] of docs) {
      if (data == null) delete db[path];
      else db[path] = data;
    }
    notify(docs.map(([path]) => path), 'remote');
  });

  const apply = (op, changed) => {
    if (op.op === 'del') {
      delete db[op.path];
    } else if (op.op === 'update') {
      if (!db[op.path]) throw Object.assign(new Error('not-found'), { code: 'not-found' });
      db[op.path] = applyUpdate(db[op.path], op.data);
    } else {
      db[op.path] = op.merge ? deepMerge(db[op.path], op.data) : resolveNow(op.data);
    }
    changed.push(op.path);
  };

  const run = (ops) =>
    new Promise((resolve, reject) => {
      const changed = [];
      try {
        ops.forEach((op) => apply(op, changed));
      } catch (err) {
        reject(err);
        return;
      }
      persist(changed);
      resolve();
    });

  return {
    kind: 'local',
    ready: Promise.resolve({ uid: 'local' }),
    newId: () => `${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 10)}`.slice(0, 20).padEnd(20, 'x'),
    now: () => NOW,
    delField: () => DEL,
    async getColl(path) {
      const prefix = `${path}/`;
      return Object.keys(db)
        .filter((p) => p.startsWith(prefix) && !p.slice(prefix.length).includes('/'))
        .map((p) => ({ id: p.slice(prefix.length), data: JSON.parse(JSON.stringify(db[p])) }));
    },
    watchDoc(path, onData) {
      const emit = () => onData({ exists: !!db[path], data: db[path] ? { ...db[path] } : null, fromCache: false, pending: false });
      const l = { fire: (changed) => changed.includes(path) && emit() };
      listeners.add(l);
      queueMicrotask(emit);
      return () => listeners.delete(l);
    },
    watchColl(path, onData) {
      const prefix = `${path}/`;
      const inColl = (p) => p.startsWith(prefix) && !p.slice(prefix.length).includes('/');
      const snapshot = () =>
        Object.keys(db)
          .filter(inColl)
          .map((p) => ({ id: p.slice(prefix.length), data: { ...db[p] } }));
      let known = new Set(snapshot().map((d) => d.id));
      const l = {
        fire: (changed, origin) => {
          const mine = changed.filter(inColl);
          if (!mine.length) return;
          const docs = snapshot();
          const now = new Set(docs.map((d) => d.id));
          const changes = mine.map((p) => {
            const id = p.slice(prefix.length);
            const type = !now.has(id) ? 'removed' : known.has(id) ? 'modified' : 'added';
            return { type, id, local: origin === 'local', data: db[p] ? { ...db[p] } : {} };
          });
          known = now;
          // escritas locais não piscam (iguais ao Firestore, que marca como pendentes)
          onData({ docs, changes: changes.filter((c) => !c.local), fromCache: false, pending: false });
        },
      };
      listeners.add(l);
      queueMicrotask(() => onData({ docs: snapshot(), changes: [], fromCache: false, pending: false }));
      return () => listeners.delete(l);
    },
    set: (path, data, merge) => run([{ op: 'set', path, data, merge }]),
    update: (path, data) => run([{ op: 'update', path, data }]),
    del: (path) => run([{ op: 'del', path }]),
    batch: (ops) => run(ops),
  };
}
