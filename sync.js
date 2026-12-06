/* Le Saint Lait — synchronisation entre téléphones (Firebase). Chargé seulement si config.js est présent. */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.4.0/firebase-app.js';
import { getAuth, GoogleAuthProvider, signInWithPopup, signInAnonymously, onAuthStateChanged, signOut } from 'https://www.gstatic.com/firebasejs/12.4.0/firebase-auth.js';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, onSnapshot, query, where, writeBatch, setDoc, getDoc, getDocs, deleteDoc, serverTimestamp, arrayUnion, arrayRemove } from 'https://www.gstatic.com/firebasejs/12.4.0/firebase-firestore.js';

const SL = window.SL, st = { user: null, etat: 'off', err: null, quand: 0 };
let H = null, db = null, auth = null, unsub = [], busy = false, again = false;

const items = id => doc(db, 'sl', 'data', 'items', id), meta = () => doc(db, 'sl', 'meta');
let metaPret = false, complet = false, force = false, tRetry = null, essais = 0, repEnCours = false, tRep = null, volontaire = false;
const auPlus = (p, ms) => Promise.race([p, new Promise(r => setTimeout(r, ms))]); /* ne jamais rester bloqué sur le réseau */
/* ---------- Liaison auto-réparante ----------
   Chaque téléphone relié possède une clé secrète qui ne quitte pas ce téléphone, déposée dans la liste d'accès.
   Si sa connexion à la base saute, il se représente tout seul avec sa clé : il est ré-accepté sans code, par la base elle-même si ses règles le permettent, sinon par n'importe quel autre appareil relié qui a l'appli ouverte. */
function cleDe(S) { if (!S.sync.cle) { const a = new Uint8Array(16); crypto.getRandomValues(a); S.sync.cle = Array.from(a, b => b.toString(16).padStart(2, '0')).join(''); H.save(); } return S.sync.cle; }
function nouveauCode() { const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let c = ''; for (let i = 0; i < 6; i++) c += abc[Math.floor(Math.random() * abc.length)]; return c; }
/* Ce téléphone est relié et la base répond : il y dépose sa clé (une fois par identité). */
/* Chaque appareil relié se présente dans la liste « appareils » : nom, profil, version, dernière visite (au plus toutes les 10 minutes). */
let vuEnvoye = 0, vuSig = '';
function presence() {
  const S = H.getS(), u = auth && auth.currentUser; if (!u) return;
  const type = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) ? 'Téléphone' : 'Ordinateur', sig = u.uid + type + S.profil + (window.SL_VERSION || '');
  if (sig === vuSig && Date.now() - vuEnvoye < 10 * 60000) return; vuEnvoye = Date.now(); vuSig = sig; /* tout de suite si le profil ou la version change */
  setDoc(doc(db, 'appareils', u.uid), { type, profil: S.profil || 'maman', email: u.email || '', v: window.SL_VERSION || '', vu: serverTimestamp() }, { merge: true }).catch(() => {});
}
function inscrit() {
  presence();
  const S = H.getS(), u = auth.currentUser; if (!u) return; const k = cleDe(S);
  if (!S.sync.lie) { S.sync.lie = true; H.save(); }
  /* La clé de cet appareil, rangée à son nom : sert à le reconnaître s'il perd sa connexion, et à lui retirer l'accès proprement. Réessayée jusqu'à réussite. */
  if (S.sync.cleDoc !== u.uid && !inscrit.cleEnCours) { inscrit.cleEnCours = true; setDoc(doc(db, 'cles', u.uid), { k }).then(() => { H.getS().sync.cleDoc = u.uid; H.save(); }).catch(() => {}).then(() => { inscrit.cleEnCours = false; }); }
  if (S.sync.cleOk === u.uid || inscrit.enCours === u.uid) return;
  inscrit.enCours = u.uid; /* une seule tentative à la fois */
  setDoc(doc(db, 'acces', 'liste'), { cles: arrayUnion(k), uids: arrayUnion(u.uid) }, { merge: true }).then(() => { H.getS().sync.cleOk = u.uid; H.save(); }).catch(() => {}).then(() => { inscrit.enCours = null; });
}
/* La connexion a sauté sur un téléphone qui était relié : il se reconnecte tout seul et redemande l'accès avec sa clé. */
async function repare() {
  const S = H.getS(); if (volontaire || !S.sync.cle || !S.sync.lie || repEnCours || !auth || auth.currentUser) return;
  repEnCours = true; st.etat = 'reparation'; H.onStatus();
  try { await signInAnonymously(auth); } catch (e) { repEnCours = false; clearTimeout(tRep); tRep = setTimeout(repare, 30000); }
}
async function redemande(u) {
  const S = H.getS(), k = cleDe(S);
  try { await auPlus(setDoc(doc(db, 'cles', u.uid), { k }), 4000); } catch (e) {}
  /* Une demande par identité : un vieux code (d'une identité précédente, ou déjà traité) ne doit jamais empêcher d'en déposer une nouvelle. */
  if (!S.sync.code || S.sync.codeUid !== u.uid) { S.sync.code = nouveauCode(); S.sync.codeUid = u.uid; S.sync.auto = true; H.save(); }
  try { await auPlus(setDoc(doc(db, 'demandes', S.sync.code), { uid: u.uid, de: S.profil || 'maman', quand: Date.now(), cle: k, auto: true }), 4000); } catch (e) {}
  repEnCours = false;
}
/* Côté appareils reliés : accepter tout seul un téléphone connu qui revient, et signaler les autres demandes. */
async function traiteDemandes(dem) {
  const frais = dem.filter(d => d.uid && Date.now() - (d.quand || 0) < 24 * 3600000);
  st.demandes = frais.filter(d => !d.cle || !d.auto).filter(d => Date.now() - (d.quand || 0) < 30 * 60000).map(d => ({ code: d.code, de: d.de || '', quand: d.quand }));
  const connus = frais.filter(d => d.cle && d.auto);
  if (connus.length) { try { const l = (await getDoc(doc(db, 'acces', 'liste'))).data() || {}, cles = l.cles || []; for (const d of connus) if (cles.includes(d.cle)) { await setDoc(doc(db, 'acces', 'liste'), { uids: arrayUnion(d.uid) }, { merge: true }); await deleteDoc(doc(db, 'demandes', d.code)); } } catch (e) {} }
  H.onStatus();
}
function stop() { unsub.forEach(f => { try { f(); } catch (e) {} }); unsub = []; }
function fail(e) {
  const refuse = e && e.code === 'permission-denied';
  st.etat = refuse ? 'refuse' : 'erreur'; st.err = e && (e.code || e.message) || 'erreur';
  /* Refus : on arrête d'envoyer tant que la base n'a pas répondu de nouveau, mais on garde la mémoire de ce qui est déjà parti (pas de renvoi complet). */
  if (refuse) { const S = H.getS(); S.sync.init = false; S.sync.itemsVus = false; S.sync.metaVu = false; H.save(); }
  stop(); plusTard(); H.onStatus();
}
/* Une panne ne doit jamais couper la synchro jusqu'à la prochaine ouverture : on réessaie tout seul, de plus en plus espacé (15 s … 5 min). */
function plusTard() { if (tRetry) return; const d = Math.min(300000, 15000 * Math.pow(2, essais++)); tRetry = setTimeout(() => { tRetry = null; relance(); }, d); }
function relance() { if (tRetry) { clearTimeout(tRetry); tRetry = null; } if (auth && auth.currentUser) { stop(); listen(); } }
function listen() {
  const S = H.getS();
  /* Une fois par jour (ou à la demande), on relit toute la base au lieu des seules nouveautés : c'est le filet qui rattrape une note perdue. */
  /* Première ouverture de cette version : on laisse d'abord le téléphone envoyer tout ce qu'il a en attente (comme avant), la première relecture complète vient 10 minutes plus tard. */
  if (S.sync.full === undefined) S.sync.full = Date.now() - 20 * 3600000 + 600000;
  complet = force || Date.now() - S.sync.full > 20 * 3600000;
  const depuis = new Date(complet ? 0 : Math.max(0, (S.sync.last || 0) - 2000));
  st.etat = 'connexion'; H.onStatus();
  unsub.push(onSnapshot(query(collection(db, 'sl', 'data', 'items'), where('s', '>', depuis)), { includeMetadataChanges: true }, snap => {
    if (window.SL_PERIME) return;
    const S = H.getS(), docs = []; let mx = S.sync.last || 0;
    snap.docChanges().forEach(c => { if (c.type === 'removed' || c.doc.metadata.hasPendingWrites) return; const v = c.doc.data(), s = v.s && v.s.toMillis ? v.s.toMillis() : 0; docs.push({ id: c.doc.id, k: v.k, x: !!v.x, d: v.d, s }); mx = Math.max(mx, s); });
    const n = SL.syncApply(S, docs, S.sync.last || 0); S.sync.last = mx;
    if (!snap.metadata.fromCache) {
      S.sync.itemsVus = true; st.etat = 'ok'; st.quand = Date.now(); st.err = null; essais = 0; if (S.sync.code) { const auto = S.sync.auto, code = S.sync.code; delete S.sync.code; delete S.sync.auto; delete S.sync.codeUid; deleteDoc(doc(db, 'demandes', code)).catch(() => {}); if (!auto) H.onPaired && H.onPaired(); }
      inscrit();
      if (complet) { const vus = new Set(); snap.forEach(d => { if (!d.metadata.hasPendingWrites) vus.add(d.id); }); st.repare = SL.syncHeal(S, vus); S.sync.full = Date.now(); complet = false; force = false; }
    }
    ready(S); H.save(); H.onRemote(n); H.onStatus(); push();
  }, fail));
  unsub.push(onSnapshot(meta(), { includeMetadataChanges: true }, snap => {
    if (window.SL_PERIME || snap.metadata.hasPendingWrites) return;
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
  unsub.push(onSnapshot(collection(db, 'demandes'), snap => { const dem = []; snap.forEach(d => dem.push(Object.assign({ code: d.id }, d.data()))); traiteDemandes(dem); }, () => {}));
}
/* On n'envoie rien avant d'avoir vu au moins une fois ce que contient la base : un téléphone neuf ne doit rien écraser. */
function ready(S) { if (!S.sync.init && S.sync.itemsVus && S.sync.metaVu) { S.sync.init = true; H.save(); } }
function push() {
  if (window.SL_PERIME) return; /* fenêtre restée sur une ancienne version : elle n'envoie plus rien (voir app.js, verGarde) */
  const S = H && H.getS(); if (!S || !st.user || !S.sync.init || !db) return;
  if (busy) { again = true; return; } busy = true;
  try {
    const { sets, dels } = SL.syncDiff(S), by = S.profil || 'maman';
    const ops = sets.map(r => ({ r, data: { k: r.k, d: r.d, x: false } })).concat(dels.map(id => ({ id, data: { x: true } })));
    for (let i = 0; i < ops.length; i += 400) {
      const part = ops.slice(i, i + 400), b = writeBatch(db);
      part.forEach(o => b.set(items(o.r ? o.r.id : o.id), Object.assign({ u: Date.now(), s: serverTimestamp(), by }, o.data)));
      const sets = part.filter(o => o.r).map(o => o.r), dels = part.filter(o => !o.r).map(o => o.id);
      b.commit().then(() => { SL.syncAck(H.getS(), sets, dels); H.save(); st.quand = Date.now(); if (st.etat !== 'refuse') st.etat = 'ok'; H.onStatus(); })
        .catch(e => { SL.syncRequeue(H.getS(), sets.map(r => r.id).concat(dels)); H.save(); fail(e); });
      SL.syncMark(S, sets, dels, Date.now());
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
  presence: () => { try { presence(); } catch (e) {} },
  status: () => { const S = H && H.getS(); st.attente = S ? SL.syncAttente(S) : 0; st.depuis = S && S.sync.qt || 0; return st; }, push,
  /* Relit toute la base et renvoie ce qui y manque. */
  full() { force = true; relance(); },
  async signIn() { volontaire = false; try { await signInWithPopup(auth, new GoogleAuthProvider()); } catch (e) { st.err = e.code || e.message; H.onStatus(); throw e; } },
  async signOut() { volontaire = true; stop(); await signOut(auth); },
  /* Liaison par code : ce téléphone demande l'accès, un appareil déjà relié l'accepte en tapant le code. Aucune fenêtre Google. */
  async pair() {
    volontaire = false;
    if (!auth.currentUser) await signInAnonymously(auth);
    const S = H.getS();
    if (!S.sync.code || (S.sync.codeUid && S.sync.codeUid !== auth.currentUser.uid) || S.sync.auto) {
      const code = nouveauCode(), k = cleDe(S);
      await setDoc(doc(db, 'demandes', code), { uid: auth.currentUser.uid, de: S.profil || 'maman', quand: Date.now(), cle: k });
      setDoc(doc(db, 'cles', auth.currentUser.uid), { k }).catch(() => {});
      S.sync.code = code; S.sync.codeUid = auth.currentUser.uid; delete S.sync.auto; H.save();
    }
    return S.sync.code;
  },
  retry() { essais = 0; const S = H.getS(), u = auth && auth.currentUser; if (u && S.sync.auto && st.etat === 'refuse') redemande(u).then(relance); else relance(); },
  async approve(code) {
    const c = String(code).trim().toUpperCase().replace(/[^A-Z0-9]/g, ''), ref = doc(db, 'demandes', c), snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('inconnu');
    const d = snap.data(), ajout = { uids: arrayUnion(d.uid) }; if (d.cle) ajout.cles = arrayUnion(d.cle);
    await setDoc(doc(db, 'acces', 'liste'), ajout, { merge: true }); await deleteDoc(ref);
  },
  async refuse(code) { await deleteDoc(doc(db, 'demandes', String(code))); },
  /* Liste des appareils autorisés : ceux qui se sont présentés, plus les anciens accès sans présentation. */
  async appareils() {
    const l = (await getDoc(doc(db, 'acces', 'liste'))).data() || {}, uids = l.uids || [], moi = auth.currentUser && auth.currentUser.uid, out = [];
    const ap = {}; (await getDocs(collection(db, 'appareils'))).forEach(d => { ap[d.id] = d.data(); });
    const vu = x => !x || !x.vu ? 0 : x.vu.toMillis ? x.vu.toMillis() : typeof x.vu === 'number' ? x.vu : 0;
    for (const id of uids) out.push(Object.assign({ uid: id, moi: id === moi, connu: !!ap[id] }, ap[id] || {}, { vu: vu(ap[id]) }));
    for (const id in ap) if (!uids.includes(id) && ap[id].email && id === moi) out.push(Object.assign({ uid: id, moi: true, connu: true, proprio: true }, ap[id], { vu: vu(ap[id]) }));
    return out.sort((a, b) => (b.moi - a.moi) || (b.vu - a.vu));
  },
  /* Retirer un appareil : il perd l'accès et sa clé ne permet plus de se reconnecter tout seul. */
  async retirer(uid) {
    if (auth.currentUser && uid === auth.currentUser.uid) throw new Error('moi');
    let k = null; try { const c = await getDoc(doc(db, 'cles', uid)); k = c.exists() ? c.data().k : null; } catch (e) {}
    const maj = { uids: arrayRemove(uid) }; if (k) maj.cles = arrayRemove(k);
    await setDoc(doc(db, 'acces', 'liste'), maj, { merge: true });
    try { await deleteDoc(doc(db, 'appareils', uid)); } catch (e) {}
  },
  async allow(email) { await setDoc(doc(db, 'acces', 'liste'), { emails: arrayUnion(String(email).trim().toLowerCase()) }, { merge: true }); }
};
export function start(hooks) {
  H = hooks;
  /* Ce qui était parti sans accusé de réception à la dernière fermeture repart à cette ouverture. */
  try { if (SL.syncRequeue(H.getS())) H.save(); } catch (e) {}
  /* Retour du réseau ou retour au premier plan : après une panne, ou après plus de 30 s en arrière-plan (la connexion peut être morte sans que le téléphone le sache), on se rebranche à neuf. */
  let cache = 0;
  const reveil = dort => { if (!auth || !auth.currentUser) return; if (st.etat === 'erreur' || st.etat === 'refuse' || dort > 30000) { essais = 0; relance(); } else push(); };
  window.addEventListener('online', () => reveil(60000));
  document.addEventListener('visibilitychange', () => { if (document.hidden) cache = Date.now(); else { reveil(cache ? Date.now() - cache : 0); cache = 0; } });
  window.__veille = reveil; /* pour les tests : simule un retour après « dort » millisecondes en arrière-plan */
  const app = initializeApp(window.FB_CONFIG); auth = getAuth(app);
  try { db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }); } catch (e) { db = initializeFirestore(app, {}); }
  onAuthStateChanged(auth, async u => {
    stop(); st.user = u ? { email: u.email || '', nom: u.displayName || '', anonyme: !!u.isAnonymous } : null; st.etat = u ? 'connexion' : 'off'; st.err = null; st.demandes = []; H.onStatus();
    if (!u) return repare();
    const S = H.getS();
    /* Nouvelle identité sur un téléphone qui était relié (connexion perdue puis rétablie) : il redemande l'accès avec sa clé avant d'écouter. */
    if (u.isAnonymous && S.sync.lie && S.sync.cle && S.sync.cleOk !== u.uid) await redemande(u);
    listen();
  });
  window.SLSync = api; return api;
}
