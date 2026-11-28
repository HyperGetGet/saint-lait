/* Le Saint Lait — synchronisation entre téléphones (Firebase). Chargé seulement si config.js est présent. */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.4.0/firebase-app.js';
import { getAuth, GoogleAuthProvider, signInWithPopup, signInAnonymously, onAuthStateChanged, signOut } from 'https://www.gstatic.com/firebasejs/12.4.0/firebase-auth.js';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, onSnapshot, query, where, writeBatch, setDoc, getDoc, deleteDoc, serverTimestamp, arrayUnion } from 'https://www.gstatic.com/firebasejs/12.4.0/firebase-firestore.js';

const SL = window.SL, st = { user: null, etat: 'off', err: null, quand: 0 };
let H = null, db = null, auth = null, unsub = [], busy = false, again = false;

const items = id => doc(db, 'sl', 'data', 'items', id), meta = () => doc(db, 'sl', 'meta');
let metaPret = false;
function stop() { unsub.forEach(f => { try { f(); } catch (e) {} }); unsub = []; }
function fail(e) {
  const refuse = e && e.code === 'permission-denied';
  st.etat = refuse ? 'refuse' : 'erreur'; st.err = e && (e.code || e.message) || 'erreur';
  if (refuse) { const S = H.getS(); S.sync.init = false; S.sync.h = {}; S.sync.mh = null; delete S.sync.mb; delete S.sync.mt; H.save(); stop(); }
  H.onStatus();
}
function listen() {
  const S = H.getS(), depuis = new Date(Math.max(0, (S.sync.last || 0) - 2000));
  st.etat = 'connexion'; H.onStatus();
  unsub.push(onSnapshot(query(collection(db, 'sl', 'data', 'items'), where('s', '>', depuis)), { includeMetadataChanges: true }, snap => {
    const S = H.getS(), docs = []; let mx = S.sync.last || 0;
    snap.docChanges().forEach(c => { if (c.type === 'removed' || c.doc.metadata.hasPendingWrites) return; const v = c.doc.data(); docs.push({ id: c.doc.id, k: v.k, x: !!v.x, d: v.d }); if (v.s && v.s.toMillis) mx = Math.max(mx, v.s.toMillis()); });
    const n = SL.syncApply(S, docs); S.sync.last = mx;
    if (!snap.metadata.fromCache) { S.sync.itemsVus = true; st.etat = 'ok'; st.quand = Date.now(); st.err = null; if (S.sync.code) { delete S.sync.code; H.onPaired && H.onPaired(); } }
    ready(S); H.save(); H.onRemote(n); H.onStatus(); push();
  }, fail));
  unsub.push(onSnapshot(meta(), { includeMetadataChanges: true }, snap => {
    if (snap.metadata.hasPendingWrites) return;
    const S = H.getS(), m = snap.exists() ? snap.data().m : null;
    if (m) {
      /* Réglage par réglage : on prend ce qui est plus récent dans la base, on garde ce qui est plus récent ici. */
      if (SL.metaMerge(S, m, Date.now())) { H.save(); H.onRemote(1); }
      metaPret = true;
    } else if (!snap.metadata.fromCache) {
      /* La base n'a pas encore le nouveau format : ce téléphone y dépose ses réglages, datés au plus bas pour que tout vrai changement passe devant. */
      SL.metaInit(S); const tout = SL.metaFields(S), o = {}; for (const k in tout) { S.sync.mb[k] = tout[k]; if (!S.sync.mt[k]) S.sync.mt[k] = 1; o[k] = { v: tout[k], t: S.sync.mt[k] }; }
      /* Un seul appareil fait ce premier dépôt : celui du compte propriétaire (l'ordinateur). Les téléphones attendent qu'il soit fait. */
      if (st.user && st.user.email && S.sync.init) { setDoc(meta(), { m: o, j: SL.metaOf(S), u: Date.now(), by: S.profil || 'maman' }, { merge: true }).catch(fail); S.sync.mp = {}; metaPret = true; }
      H.save();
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
    /* Réglages partagés : on n'envoie que ceux qui ont changé ici, chacun avec sa date (les autres ne sont pas touchés dans la base). */
    if (metaPret) {
      const ch = SL.metaStamp(S, Date.now());
      if (ch.length) { setDoc(meta(), { m: SL.metaOut(S, ch), j: SL.metaOf(S), u: Date.now(), by }, { merge: true }).catch(fail); S.sync.mp = {}; H.save(); }
    }
    if (ops.length) H.save();
  } finally { busy = false; if (again) { again = false; push(); } }
}
const api = {
  status: () => st, push,
  async signIn() { try { await signInWithPopup(auth, new GoogleAuthProvider()); } catch (e) { st.err = e.code || e.message; H.onStatus(); throw e; } },
  async signOut() { stop(); await signOut(auth); },
  /* Liaison par code : ce téléphone demande l'accès, un appareil déjà relié l'accepte en tapant le code. Aucune fenêtre Google. */
  async pair() {
    if (!auth.currentUser) await signInAnonymously(auth);
    const S = H.getS();
    if (!S.sync.code) {
      const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let code = ''; for (let i = 0; i < 6; i++) code += abc[Math.floor(Math.random() * abc.length)];
      await setDoc(doc(db, 'demandes', code), { uid: auth.currentUser.uid, de: S.profil || 'maman', quand: Date.now() });
      S.sync.code = code; H.save();
    }
    return S.sync.code;
  },
  retry() { if (auth.currentUser) { stop(); listen(); } },
  async approve(code) {
    const c = String(code).trim().toUpperCase().replace(/[^A-Z0-9]/g, ''), ref = doc(db, 'demandes', c), snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('inconnu');
    await setDoc(doc(db, 'acces', 'liste'), { uids: arrayUnion(snap.data().uid) }, { merge: true }); await deleteDoc(ref);
  },
  async allow(email) { await setDoc(doc(db, 'acces', 'liste'), { emails: arrayUnion(String(email).trim().toLowerCase()) }, { merge: true }); }
};
export function start(hooks) {
  H = hooks;
  const app = initializeApp(window.FB_CONFIG); auth = getAuth(app);
  try { db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }); } catch (e) { db = initializeFirestore(app, {}); }
  onAuthStateChanged(auth, u => { stop(); st.user = u ? { email: u.email || '', nom: u.displayName || '', anonyme: !!u.isAnonymous } : null; st.etat = u ? 'connexion' : 'off'; st.err = null; H.onStatus(); if (u) listen(); });
  window.SLSync = api; return api;
}
