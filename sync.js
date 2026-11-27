/* Le Saint Lait — synchronisation entre téléphones (Firebase). Chargé seulement si config.js est présent. */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.4.0/firebase-app.js';
import { getAuth, GoogleAuthProvider, signInWithPopup, onAuthStateChanged, signOut } from 'https://www.gstatic.com/firebasejs/12.4.0/firebase-auth.js';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, onSnapshot, query, where, writeBatch, setDoc, serverTimestamp, arrayUnion } from 'https://www.gstatic.com/firebasejs/12.4.0/firebase-firestore.js';

const SL = window.SL, st = { user: null, etat: 'off', err: null, quand: 0 };
let H = null, db = null, auth = null, unsub = [], busy = false, again = false;

const items = id => doc(db, 'sl', 'data', 'items', id), meta = () => doc(db, 'sl', 'meta');
function stop() { unsub.forEach(f => { try { f(); } catch (e) {} }); unsub = []; }
function fail(e) {
  const refuse = e && e.code === 'permission-denied';
  st.etat = refuse ? 'refuse' : 'erreur'; st.err = e && (e.code || e.message) || 'erreur';
  if (refuse) { const S = H.getS(); S.sync.init = false; S.sync.h = {}; S.sync.mh = null; H.save(); stop(); }
  H.onStatus();
}
function listen() {
  const S = H.getS(), depuis = new Date(Math.max(0, (S.sync.last || 0) - 2000));
  st.etat = 'connexion'; H.onStatus();
  unsub.push(onSnapshot(query(collection(db, 'sl', 'data', 'items'), where('s', '>', depuis)), snap => {
    const S = H.getS(), docs = []; let mx = S.sync.last || 0;
    snap.docChanges().forEach(c => { if (c.type === 'removed' || c.doc.metadata.hasPendingWrites) return; const v = c.doc.data(); docs.push({ id: c.doc.id, k: v.k, x: !!v.x, d: v.d }); if (v.s && v.s.toMillis) mx = Math.max(mx, v.s.toMillis()); });
    const n = SL.syncApply(S, docs); S.sync.last = mx;
    if (!snap.metadata.fromCache) { S.sync.itemsVus = true; st.etat = 'ok'; st.quand = Date.now(); st.err = null; }
    ready(S); H.save(); H.onRemote(n); push();
  }, fail));
  unsub.push(onSnapshot(meta(), snap => {
    if (snap.metadata.hasPendingWrites) return;
    const S = H.getS(), local = SL.metaOf(S);
    if (snap.exists()) {
      const j = snap.data().j;
      if (j && j !== local) {
        /* L'autre téléphone a changé les réglages partagés : on les prend. Si celui-ci avait aussi des changements non envoyés, on fusionne les objectifs cochés. */
        const fusion = S.sync.mh === null || SL.hash(local) !== S.sync.mh;
        SL.metaApply(S, j, fusion); S.sync.mh = SL.hash(j); H.save(); H.onRemote(1);
      } else if (j) S.sync.mh = SL.hash(j);
    }
    if (!snap.metadata.fromCache) S.sync.metaVu = true;
    ready(S); push();
  }, fail));
}
/* On n'envoie rien avant d'avoir vu au moins une fois ce que contient la base : un téléphone neuf ne doit rien écraser. */
function ready(S) { if (!S.sync.init && S.sync.itemsVus && S.sync.metaVu) { S.sync.init = true; H.save(); } }
function push() {
  const S = H && H.getS(); if (!S || !st.user || !S.sync.init || !db) return;
  if (busy) { again = true; return; } busy = true;
  try {
    const { sets, dels } = SL.syncDiff(S), by = S.profil || 'maman';
    const ops = sets.map(r => ({ r, data: { k: r.k, d: r.d, x: false } })).concat(dels.map(id => ({ id, data: { x: true } })));
    for (let i = 0; i < ops.length; i += 400) {
      const part = ops.slice(i, i + 400), b = writeBatch(db);
      part.forEach(o => b.set(items(o.r ? o.r.id : o.id), Object.assign({ u: Date.now(), s: serverTimestamp(), by }, o.data)));
      b.commit().then(() => { st.quand = Date.now(); if (st.etat !== 'refuse') st.etat = 'ok'; H.onStatus(); }).catch(fail);
      SL.syncMark(S, part.filter(o => o.r).map(o => o.r), part.filter(o => !o.r).map(o => o.id));
    }
    const j = SL.metaOf(S), h = SL.hash(j);
    if (S.sync.mh !== h) { setDoc(meta(), { j, u: Date.now(), by }).catch(fail); S.sync.mh = h; }
    if (ops.length) H.save();
  } finally { busy = false; if (again) { again = false; push(); } }
}
const api = {
  status: () => st, push,
  async signIn() { try { await signInWithPopup(auth, new GoogleAuthProvider()); } catch (e) { st.err = e.code || e.message; H.onStatus(); throw e; } },
  async signOut() { stop(); await signOut(auth); },
  async allow(email) { await setDoc(doc(db, 'acces', 'liste'), { emails: arrayUnion(String(email).trim().toLowerCase()) }, { merge: true }); }
};
export function start(hooks) {
  H = hooks;
  const app = initializeApp(window.FB_CONFIG); auth = getAuth(app);
  try { db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }); } catch (e) { db = initializeFirestore(app, {}); }
  onAuthStateChanged(auth, u => { stop(); st.user = u ? { email: u.email, nom: u.displayName || '' } : null; st.etat = u ? 'connexion' : 'off'; st.err = null; H.onStatus(); if (u) listen(); });
  window.SLSync = api; return api;
}
