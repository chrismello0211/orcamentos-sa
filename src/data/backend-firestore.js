// Acesso ao Firebase: login anônimo + Firestore com cache offline e sincronia em tempo real.
import { initializeApp } from 'firebase/app';
import {
  initializeAuth,
  indexedDBLocalPersistence,
  browserLocalPersistence,
  inMemoryPersistence,
  onAuthStateChanged,
  signInAnonymously,
} from 'firebase/auth';
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  memoryLocalCache,
  doc,
  collection,
  onSnapshot,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  serverTimestamp,
  deleteField,
  getDocs,
  getDoc,
  waitForPendingWrites,
  Timestamp,
} from 'firebase/firestore';
import { firebaseConfig } from '../firebase-config.js';
import { ensureAppCheck } from '../lib/appcheck.js';

let instance = null;

function plain(data) {
  const out = {};
  for (const [k, v] of Object.entries(data || {})) {
    if (v instanceof Timestamp) out[k] = v.toMillis();
    else if (v && typeof v === 'object' && !Array.isArray(v)) out[k] = plain(v);
    else out[k] = v;
  }
  return out;
}

export function firestoreBackend() {
  if (instance) return instance;
  const app = initializeApp(firebaseConfig);

  let auth;
  try {
    auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence, inMemoryPersistence] });
  } catch {
    auth = initializeAuth(app, { persistence: inMemoryPersistence });
  }

  let db;
  try {
    db = initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
      ignoreUndefinedProperties: true,
    });
  } catch {
    db = initializeFirestore(app, { localCache: memoryLocalCache(), ignoreUndefinedProperties: true });
  }

  let signedOnce = false;
  const ready = new Promise((resolve, reject) => {
    let asked = false;
    onAuthStateChanged(
      auth,
      (user) => {
        if (user) {
          signedOnce = true;
          resolve(user);
          return;
        }
        // o login anônimo caiu no meio do uso (conta apagada, sessão perdida): entra de novo
        if (signedOnce) {
          signInAnonymously(auth).catch((err) => console.warn('[orçamentos] login de novo', err?.code || err));
          return;
        }
        if (asked) return;
        asked = true;
        signInAnonymously(auth).catch(reject);
      },
      reject,
    );
  });

  // Recusa do banco: renova o login do aparelho e tenta mais uma vez. Se for uma edição de algo
  // que outra pessoa excluiu, avisa isso em vez de "acesso negado".
  const denied = (err) => String(err?.code || '').includes('permission-denied');
  const renewAuth = async () => {
    if (auth.currentUser) await auth.currentUser.getIdToken(true);
    else await signInAnonymously(auth);
  };
  async function again(run, path) {
    try {
      return await run();
    } catch (err) {
      if (!denied(err)) throw err;
      console.warn('[orçamentos] gravação recusada, renovando o login', path || '', err?.message || '');
      try {
        await renewAuth();
      } catch {
        throw err;
      }
      try {
        return await run();
      } catch (err2) {
        if (denied(err2) && path) {
          const snap = await getDoc(ref(path)).catch(() => null);
          if (snap && !snap.exists()) {
            const gone = new Error('documento excluído');
            gone.code = 'not-found';
            throw gone;
          }
        }
        throw err2;
      }
    }
  }

  const ref = (path) => doc(db, path);

  // Arquivos (PDFs e fotos dos orçamentos): Cloud Storage, baixado só quando alguém usa.
  let storageP = null;
  const storage = () => {
    if (!storageP) {
      storageP = Promise.all([import('firebase/storage'), ensureAppCheck(), ready]).then(([m]) => ({ m, st: m.getStorage(app) }));
      storageP.catch(() => {
        storageP = null;
      });
    }
    return storageP;
  };

  const toOps = (b, op) => {
    if (op.op === 'set') b.set(ref(op.path), op.data, op.merge ? { merge: true } : {});
    else if (op.op === 'update') b.update(ref(op.path), op.data);
    else if (op.op === 'del') b.delete(ref(op.path));
  };

  instance = {
    kind: 'firestore',
    ready,
    uid: () => auth.currentUser?.uid || null,
    async getDoc(path) {
      const snap = await getDoc(ref(path));
      return { exists: snap.exists(), data: snap.exists() ? plain(snap.data({ serverTimestamps: 'estimate' })) : null };
    },
    /** Resolve quando tudo o que foi gravado chegou ao servidor. */
    flush: () => waitForPendingWrites(db),
    newId: (collPath) => doc(collection(db, collPath)).id,
    now: () => serverTimestamp(),
    delField: () => deleteField(),
    async getColl(path) {
      const snap = await getDocs(collection(db, path));
      return snap.docs.map((d) => ({ id: d.id, data: plain(d.data({ serverTimestamps: 'estimate' })) }));
    },
    watchDoc(path, onData, onError) {
      return onSnapshot(
        ref(path),
        { includeMetadataChanges: true },
        (snap) =>
          onData({
            exists: snap.exists(),
            data: snap.exists() ? plain(snap.data({ serverTimestamps: 'estimate' })) : null,
            fromCache: snap.metadata.fromCache,
            pending: snap.metadata.hasPendingWrites,
          }),
        onError,
      );
    },
    watchColl(path, onData, onError) {
      let first = true;
      return onSnapshot(
        collection(db, path),
        { includeMetadataChanges: true },
        (snap) => {
          const docs = snap.docs.map((d) => ({ id: d.id, data: plain(d.data({ serverTimestamps: 'estimate' })) }));
          const changes = first
            ? []
            : snap.docChanges().map((c) => ({
                type: c.type,
                id: c.doc.id,
                local: c.doc.metadata.hasPendingWrites,
                data: plain(c.doc.data({ serverTimestamps: 'estimate' })),
              }));
          if (!snap.metadata.fromCache) first = false;
          onData({ docs, changes, fromCache: snap.metadata.fromCache, pending: snap.metadata.hasPendingWrites });
        },
        onError,
      );
    },
    async putFile(path, blob, contentType) {
      const { m, st } = await storage();
      await m.uploadBytes(m.ref(st, path), blob, { contentType: contentType || blob.type || 'application/octet-stream' });
    },
    async fileUrl(path) {
      const { m, st } = await storage();
      return m.getDownloadURL(m.ref(st, path));
    },
    async delFile(path) {
      const { m, st } = await storage();
      try {
        await m.deleteObject(m.ref(st, path));
      } catch (err) {
        if (err?.code !== 'storage/object-not-found') throw err;
      }
    },
    set: (path, data, merge) => again(() => setDoc(ref(path), data, merge ? { merge: true } : {})),
    update: (path, data) => again(() => updateDoc(ref(path), data), path),
    del: (path) => again(() => deleteDoc(ref(path))),
    async batch(ops) {
      for (let i = 0; i < ops.length; i += 450) {
        const part = ops.slice(i, i + 450);
        await again(() => {
          const b = writeBatch(db);
          part.forEach((op) => toOps(b, op));
          return b.commit();
        });
      }
    },
  };
  return instance;
}
