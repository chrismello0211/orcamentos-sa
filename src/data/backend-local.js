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

let filesDbP = null;
function filesDb() {
  if (!filesDbP) {
    filesDbP = new Promise((resolve, reject) => {
      const req = indexedDB.open('orc-local-files', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('files');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return filesDbP;
}
const idbReq = (req) =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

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

  const apply = (op, changed, target = db) => {
    if (op.op === 'del') {
      delete target[op.path];
    } else if (op.op === 'update') {
      if (!target[op.path]) throw Object.assign(new Error('not-found'), { code: 'not-found' });
      target[op.path] = applyUpdate(target[op.path], op.data);
    } else {
      target[op.path] = op.merge ? deepMerge(target[op.path], op.data) : resolveNow(op.data);
    }
    changed.push(op.path);
  };

  // "Aparelho" (no Firestore é o usuário anônimo): um por navegador.
  let myUid = null;
  try {
    myUid = localStorage.getItem('orc-local-uid');
    if (!myUid) {
      myUid = `u${Math.random().toString(36).slice(2, 12)}`;
      localStorage.setItem('orc-local-uid', myUid);
    }
  } catch {
    myUid = `u${Math.random().toString(36).slice(2, 12)}`;
  }
  const denied = () => Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
  const sha = async (text) => {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
  };
  const lockedFor = (state, board) => {
    const v = state[board]?.lockV || 0;
    if (!v) return false;
    return state[`${board}/members/${myUid}`]?.v !== v;
  };
  // imita as regras do Firestore para a senha do quadro
  const check = async (ops) => {
    for (const op of ops) {
      const m = /^(boards\/[^/]+)(\/.*)?$/.exec(op.path);
      if (!m) continue;
      const [, board, rest = ''] = m;
      if (rest.startsWith('/members/')) continue;
      if (rest === '' && !db[board]) continue;
      if (lockedFor(db, board)) throw denied();
    }
    const members = ops.filter((op) => /\/members\//.test(op.path) && op.op !== 'del');
    if (!members.length) return;
    const after = JSON.parse(JSON.stringify(db));
    ops.forEach((op) => apply(op, [], after));
    for (const op of members) {
      const [, board, uid] = /^(boards\/[^/]+)\/members\/([^/]+)$/.exec(op.path) || [];
      const v = after[board]?.lockV || 0;
      const lock = after[`${board}/private/lock`];
      if (uid !== myUid || !v || op.data?.v !== v || !lock || (await sha(String(op.data?.key || ''))) !== lock.hash) throw denied();
    }
  };

  const run = async (ops) => {
    await check(ops);
    const changed = [];
    ops.forEach((op) => apply(op, changed));
    persist(changed);
  };

  return {
    kind: 'local',
    ready: Promise.resolve({ uid: myUid }),
    uid: () => myUid,
    async getDoc(path) {
      if (/\/private\//.test(path)) throw denied();
      return { exists: !!db[path], data: db[path] ? JSON.parse(JSON.stringify(db[path])) : null };
    },
    flush: () => Promise.resolve(),
    // arquivos ficam no IndexedDB deste navegador (só para testar sem internet)
    async putFile(path, blob, contentType) {
      const fdb = await filesDb();
      await idbReq(fdb.transaction('files', 'readwrite').objectStore('files').put({ blob: new Blob([blob], { type: contentType || blob.type }), at: Date.now() }, path));
    },
    async fileUrl(path) {
      const fdb = await filesDb();
      const rec = await idbReq(fdb.transaction('files').objectStore('files').get(path));
      if (!rec) {
        const err = new Error('arquivo não encontrado');
        err.code = 'storage/object-not-found';
        throw err;
      }
      return URL.createObjectURL(rec.blob);
    },
    async delFile(path) {
      const fdb = await filesDb();
      await idbReq(fdb.transaction('files', 'readwrite').objectStore('files').delete(path));
    },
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
