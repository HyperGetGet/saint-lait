/* Le Saint Lait — affichage et interactions. Toutes les données restent sur le téléphone. */
(function () {
  'use strict';
  const VERSION = '1.19.0', KEY = 'saintlait.v1', $ = s => document.querySelector(s), r = Math.round;
  window.SL_VERSION = VERSION;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let rev = 0; /* numéro de la dernière écriture connue sur le disque */
  let S, D, now, today, hm, C = {}, view = 'accueil', arg = null, PH = {}, timer = null, sel = {}, sheetKind = null;

  /* ---------- Stockage ---------- */
  const idb = {
    db: null,
    open() { return new Promise(res => { try { const q = indexedDB.open('saintlait', 1); q.onupgradeneeded = () => q.result.createObjectStore('kv'); q.onsuccess = () => { idb.db = q.result; res(); }; q.onerror = () => res(); } catch (e) { res(); } }); },
    set(k, v) { return new Promise(res => { if (!idb.db) return res(); try { const t = idb.db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = res; t.onerror = res; } catch (e) { res(); } }); },
    del(k) { return new Promise(res => { if (!idb.db) return res(); try { const t = idb.db.transaction('kv', 'readwrite'); t.objectStore('kv').delete(k); t.oncomplete = res; t.onerror = res; } catch (e) { res(); } }); },
    all() { return new Promise(res => { const o = {}; if (!idb.db) return res(o); try { const q = idb.db.transaction('kv').objectStore('kv').openCursor(); q.onsuccess = e => { const c = e.target.result; if (c) { o[c.key] = c.value; c.continue(); } else res(o); }; q.onerror = () => res(o); } catch (e) { res(o); } }); }
  };
  function load() {
    verGarde();
    try { S = JSON.parse(localStorage.getItem(KEY)); } catch (e) { S = null; try { const brut = localStorage.getItem(KEY); if (brut && brut.length > 300) localStorage.setItem(KEY + '.casse', brut); } catch (x) {} }
    try { rev = Number(localStorage.getItem(KEY + '.rev')) || 0; } catch (e) {}
    /* Filet de sécurité : à la première ouverture de chaque jour, une copie des données telles qu'elles étaient est gardée sur le téléphone (aujourd'hui + la veille), avant que la synchronisation ne touche à quoi que ce soit. */
    try { const brut = localStorage.getItem(KEY), j = SL.ymd(new Date()); if (brut && brut.length > 300) { let c1 = null; try { c1 = JSON.parse(localStorage.getItem(KEY + '.sauv1')); } catch (e) {} if (!c1 || c1.j !== j) { if (c1) localStorage.setItem(KEY + '.sauv2', JSON.stringify(c1)); localStorage.setItem(KEY + '.sauv1', JSON.stringify({ j, s: brut })); } } } catch (e) {}
    const def = SL.defaults(SL.ymd(new Date()));
    if (!S || !S.set) S = def;
    for (const k in def) if (S[k] === undefined) S[k] = def[k];
    for (const k in def.set) if (S.set[k] === undefined) S.set[k] = def.set[k];
    S.photos = S.photos || []; S.faces = S.faces || {}; S.sync = S.sync || { last: 0, h: {}, init: false, mh: null }; S.profil = S.profil || 'maman';
    SL.migrateIds(S); SL.consoFix(S);
  }
  /* ----- Enregistrement sur le téléphone : la base de tout. -----
     « rev » = numéro de la dernière écriture connue. Si une autre fenêtre de l'appli (appli installée + onglet du navigateur, par exemple) a écrit entre-temps,
     on ne l'écrase jamais : on réunit les deux. Si la mémoire est pleine, on libère les copies de sécurité et on réessaie. */
  let memAlerte = 0;
  function ecrit(txt) {
    try { localStorage.setItem(KEY, txt); return true; } catch (e) {}
    try { localStorage.removeItem(KEY + '.sauv2'); localStorage.setItem(KEY, txt); return true; } catch (e) {}
    try { localStorage.removeItem(KEY + '.sauv1'); localStorage.removeItem(KEY + '.casse'); localStorage.setItem(KEY, txt); return true; } catch (e) {}
    return false;
  }
  function fusion() {
    try {
      const T = JSON.parse(localStorage.getItem(KEY)); if (!T || !T.set) return;
      for (const k in SL.KINDS) { const nom = SL.KINDS[k], ici = new Set(S[nom].map(r => r.id)); for (const r of T[nom] || []) if (r.id && !ici.has(r.id)) S[nom].push(r); }
      S.growth.sort((a, b) => a.d < b.d ? -1 : 1);
    } catch (e) {}
  }
  /* ----- Une seule version à la fois sur cet appareil. -----
     Deux fenêtres de l'appli (onglet + appli installée, ou plusieurs onglets) partagent les mêmes données. Si l'une est restée sur une ancienne version,
     elle ne connaît pas les nouveautés et les effacerait en enregistrant. Chaque fenêtre inscrit donc sa version ; une fenêtre plus ancienne que la version
     inscrite n'écrit plus rien, n'envoie plus rien, et se recharge aussitôt pour passer à la nouvelle. */
  const VKEY = KEY + '.ver'; let perime = false;
  const vcmp = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; } return 0; };
  function verGarde() {
    if (perime) return true;
    try { const v = localStorage.getItem(VKEY); if (!v || !/^\d+\.\d+\.\d+$/.test(v) || vcmp(v, VERSION) < 0) { localStorage.setItem(VKEY, VERSION); return false; } if (vcmp(v, VERSION) === 0) return false; } catch (e) { return false; }
    perime = true; window.SL_PERIME = true; verRecharge(); return true;
  }
  /* Rechargement de la fenêtre périmée, sans boucle : un essai par minute au plus ; entre deux essais elle reste en lecture seule. */
  function verRecharge() {
    let dernier = 0; try { dernier = Number(sessionStorage.getItem('sl.perime')) || 0; } catch (e) {}
    const attente = 60000 - (Date.now() - dernier);
    if (attente > 0) { try { toast('Mise à jour en cours : cette fenêtre se recharge dans un instant.'); } catch (e) {} try { navigator.serviceWorker.getRegistration().then(r => r && r.update()).catch(() => {}); } catch (e) {} setTimeout(verRecharge, attente + 500); return; }
    try { sessionStorage.setItem('sl.perime', String(Date.now())); } catch (e) {}
    location.reload();
  }
  function saveLocal() {
    if (verGarde()) return false; /* fenêtre périmée : elle n'écrit plus */
    try {
      const dehors = Number(localStorage.getItem(KEY + '.rev')) || 0;
      if (dehors !== rev) fusion();
      if (!ecrit(JSON.stringify(S))) { if (Date.now() - memAlerte > 60000) { memAlerte = Date.now(); toast('Mémoire du téléphone pleine : cette saisie n\'est pas gardée. Fais de la place puis recommence.'); } return false; }
      rev = Math.max(rev, dehors) + 1; localStorage.setItem(KEY + '.rev', String(rev)); return true;
    } catch (e) { return false; }
  }
  /* Une autre fenêtre de l'appli a enregistré quelque chose : cette fenêtre-ci reprend aussitôt les mêmes données (sinon elle écraserait tout au prochain enregistrement). */
  function adopte() {
    if (verGarde()) return false;
    try {
      const dehors = Number(localStorage.getItem(KEY + '.rev')) || 0; if (dehors === rev) return false;
      const T = JSON.parse(localStorage.getItem(KEY)); if (!T || !T.set) return false;
      for (const k in S) delete S[k]; Object.assign(S, T);
      /* On complète seulement ce qui manquerait. Surtout ne PAS toucher à l'état de synchronisation (load.fix le remet à zéro : c'est fait pour une restauration de sauvegarde, pas pour ici). */
      const def = SL.defaults(SL.ymd(new Date())); for (const k in def) if (S[k] === undefined) S[k] = def[k]; for (const k in def.set) if (S.set[k] === undefined) S.set[k] = def.set[k];
      rev = dehors; return true;
    } catch (e) { return false; }
  }
  /* Journal des erreurs : rien ne doit échouer en silence. Chaque erreur est gardée sur le téléphone et signalée une fois dans la boîte à idées (qui se synchronise), 5 par jour au plus. */
  function journal(e, ou, discret) {
    try {
      const m = String((e && (e.message || (e.reason && (e.reason.message || e.reason)))) || e).slice(0, 200), j = SL.ymd(new Date());
      let l = []; try { l = JSON.parse(localStorage.getItem(KEY + '.err')) || []; } catch (x) {}
      l.push({ q: new Date().toISOString(), v: VERSION, ou: ou || '', m, s: String((e && e.stack) || '').split('\n').slice(0, 3).join(' | ').slice(0, 300) }); localStorage.setItem(KEY + '.err', JSON.stringify(l.slice(-30)));
      const cle = j + '|' + m;
      if (!discret && S && S.ideas && !S.ideas.some(i => i.auto === cle) && S.ideas.filter(i => i.auto && i.d === j).length < 5) { S.ideas.push({ id: SL.uid(), d: j, t: SL.hm(new Date()), type: 'bug', txt: 'Rapport automatique (v' + VERSION + (ou ? ', ' + ou : '') + ') : ' + m, de: S.profil, auto: cle }); saveLocal(); try { if (window.SLSync) window.SLSync.push(); } catch (x) {} }
    } catch (x) {}
  }
  function persist() { saveLocal(); try { haPush(); } catch (e) {} try { if (window.SLSync) { window.SLSync.push(); window.SLSync.presence(); } } catch (e) { journal(e, 'envoi'); } }
  function compute() {
    now = new Date(); today = SL.ymd(now); hm = SL.hm(now); D = SL.index(S);
    const fl = SL.flame(S, D, today), got = SL.badges(S, D, today, fl); for (const id in S.badges) got[id] = true; /* un badge gagné reste gagné */
    const pts = SL.points(S, D, today, fl, got);
    C = { fl, got, pts, lvl: SL.level(pts), x: SL.day(D, today), goal: SL.waterGoal(S), nuit: SL.isNight(S, now), alc: SL.alcActif(S, now) };
  }
  function settle() { compute(); for (const id in C.got) if (!S.badges[id]) S.badges[id] = today; S.seen.lvl = C.lvl.i; persist(); }
  /* Enregistre, recalcule, et fête ce qui vient d'être gagné. */
  function commit(msg) {
    saveLocal(); /* d'abord garder la saisie ; les calculs et l'affichage viennent après et ne peuvent plus la faire perdre */
    const before = C.pts || 0; compute();
    const news = []; for (const id in C.got) if (!S.badges[id]) { S.badges[id] = today; news.push(id); }
    let etape = false; if (SL.etapeReady(S, D, today) && S.etapeJour !== today && S.etape < 5) { S.etape++; S.etapeJour = today; etape = true; }
    if (news.length || etape) compute();
    const up = C.lvl.i > (S.seen.lvl || 0); S.seen.lvl = Math.max(S.seen.lvl || 0, C.lvl.i);
    persist(); render();
    const gain = C.pts - before;
    if (S.profil === 'papa') { if (msg) toast(msg); return; }
    if (up) fete('niveau'); else if (news.length) fete('badge', news); else if (etape) fete('etape');
    else if (msg) toast(msg + (gain > 0 ? '  +' + gain + ' biberons' : ''));
  }

  /* ---------- Petits outils d'affichage ---------- */
  const ICONS = {
    maison: '<path d="M4 11l8-7 8 7v9H4z"/>', cuillere: '<ellipse cx="12" cy="7" rx="4" ry="5"/><path d="M12 12v9"/>', bulle: '<path d="M4 5h16v11H9l-5 4z"/>', oeil: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', bras: '<circle cx="12" cy="5" r="2.5"/><path d="M12 8v6M7 10l5 2 5-2M9 21l3-7 3 7"/>', hochet: '<circle cx="9" cy="9" r="5"/><path d="M13 13l7 7"/>', verre: '<path d="M7 3h10l-1 6a4 4 0 0 1-8 0z"/><path d="M12 13v7M8 21h8"/>', biberon: '<path d="M10 2h4v3l2 1.5V8H8V6.5L10 5z"/><path d="M8 8h8l1 3v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9z"/><path d="M7 14h4M7 17.5h3"/>',
    goutte: '<path d="M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z"/>', bebe: '<circle cx="12" cy="13" r="8"/><path d="M9 13h.01M15 13h.01M10 16c1 1 3 1 4 0M11 5c.5-2 3-1.5 2.5 0"/>',
    medaille: '<circle cx="12" cy="9" r="5"/><path d="M9 13l-2 8 5-3 5 3-2-8"/>', livre: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 21V5M9 8h6"/>',
    ampoule: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z"/>', reglage: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',
    flamme: '<path d="M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-9z"/>', retour: '<path d="M15 5l-7 7 7 7"/>', plus: '<path d="M12 5v14M5 12h14"/>', check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    lune: '<path d="M19 14a8 8 0 0 1-10-10 8 8 0 1 0 10 10z"/>', soleil: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M19 5l-1.5 1.5M6.5 17.5L5 19"/>',
    etoile: '<path d="M12 3l2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 16.9 6.6 19.8l1.1-6.1L3.2 9.4l6.1-.8z"/>', courbe: '<path d="M4 17l5-5 4 3 7-8"/><path d="M15 7h5v5"/>',
    coeur: '<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/>', poubelle: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>', crayon: '<path d="M4 20l1-4L16 5l3 3L8 19z"/>',
    partage: '<path d="M12 15V4M8 8l4-4 4 4M5 13v6h14v-6"/>', photo: '<rect x="3" y="6" width="18" height="14" rx="3"/><circle cx="12" cy="13" r="3.5"/><path d="M8 6l1.5-2h5L16 6"/>', horloge: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'
  };
  const ic = (n, s) => '<svg width="' + (s || 24) + '" height="' + (s || 24) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[n] || '') + '</svg>';
  const fmtDate = (d, long) => { const x = SL.parse(d); if (d === today) return 'Aujourd\'hui'; if (d === SL.addDays(today, -1)) return 'Hier'; return x.toLocaleDateString('fr-FR', long ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'short', day: 'numeric', month: 'short' }); };
  const nb = n => String(r(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const dureeTxt = min => { const h = Math.floor(min / 60), m = r(min % 60); return h ? h + ' h' + (m ? ' ' + String(m).padStart(2, '0') : '') : m + ' min'; };
  function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 2800); }
  function confetti() { const cols = ['#F5B94A', '#6541B8', '#8CC4F0', '#F7A8A0', '#7BC79A']; for (let i = 0; i < 36; i++) { const c = document.createElement('i'); c.className = 'conf'; c.style.left = Math.random() * 100 + 'vw'; c.style.background = cols[i % 5]; c.style.animationDelay = Math.random() * .6 + 's'; document.body.appendChild(c); setTimeout(() => c.remove(), 3200); } }

  /* Bébé : photo de Léo si elle est réglée, sinon le petit dessin. */
  function mascot(mood, size) {
    size = size || 56; const key = mood === 'dodo' ? 'nuit' : mood === 'fete' ? 'fete' : 'jour';
    const src = PH['face:' + key] || (key === 'fete' ? PH['face:jour'] : null);
    if (src) return '<img class="baby ' + mood + '" src="' + src + '" alt="' + esc(S.set.bebe) + '" width="' + size + '" height="' + size + '" style="border-radius:999px;object-fit:cover;border:3px solid var(--card)">';
    const eyes = { content: '<circle cx="19" cy="27" r="2.2" fill="#2A1F3D"/><circle cx="33" cy="27" r="2.2" fill="#2A1F3D"/>', soif: '<circle cx="19" cy="27" r="2.2" fill="#2A1F3D"/><circle cx="33" cy="27" r="2.2" fill="#2A1F3D"/>',
      dodo: '<path d="M16 27c2 2 5 2 7 0M29 27c2 2 5 2 7 0" fill="none" stroke="#2A1F3D" stroke-width="2" stroke-linecap="round"/>', boit: '<path d="M16 27c2 2 5 2 7 0M29 27c2 2 5 2 7 0" fill="none" stroke="#2A1F3D" stroke-width="2" stroke-linecap="round"/>',
      fete: '<path d="M16 28c2-3 5-3 7 0M29 28c2-3 5-3 7 0" fill="none" stroke="#2A1F3D" stroke-width="2" stroke-linecap="round"/>' }[mood] || '';
    const mouth = { content: '<path d="M22 36c2 3 6 3 8 0" fill="none" stroke="#2A1F3D" stroke-width="2" stroke-linecap="round"/>', soif: '<ellipse cx="26" cy="38" rx="3" ry="3.5" fill="#2A1F3D"/><path d="M42 12c2 3 3 4.500 3 6a3 3 0 0 1-6 0c0-1.500 1-3 3-6z" fill="#8CC4F0"/>',
      dodo: '<path d="M23 37h6" stroke="#2A1F3D" stroke-width="2" stroke-linecap="round"/><text class="zz" x="40" y="14" font-size="10" font-weight="800" fill="currentColor">z</text>', boit: '<circle cx="26" cy="38" r="4.500" fill="#8CC4F0" stroke="#1F6FB2" stroke-width="1.500"/>',
      fete: '<path d="M20 35c2 6 10 6 12 0z" fill="#2A1F3D"/>' }[mood] || '';
    return '<svg class="baby ' + mood + '" width="' + size + '" height="' + size + '" viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="28" r="20" fill="#FFD8C4"/><path d="M22 9c2-5 9-4 8 1" fill="none" stroke="#8A5A3C" stroke-width="2.5" stroke-linecap="round"/>' + eyes + '<circle cx="14" cy="33" r="3.5" fill="#F7A8A0"/><circle cx="38" cy="33" r="3.5" fill="#F7A8A0"/>' + mouth + '</svg>';
  }
  /* Biberon du jour : se remplit, et prend feu quand la série atteint 7 jours. */
  function bib(pct, hot, w) {
    w = w || 64; const y = 30 + 82 * (1 - Math.min(100, pct) / 100), id = 'cb' + Math.random().toString(36).slice(2, 7);
    const fl = hot ? '<g class="flamme"><path d="M10 112c-10-14 2-26 4-40 6 8 4 16 8 20 2-14 8-22 18-32 0 14 10 20 14 30 4-6 2-12 2-16 12 12 16 28 4 38z" fill="#F5B94A"/><path d="M26 112c-6-8 2-14 4-22 4 6 4 10 8 12 2-6 4-10 8-14 2 8 8 14 4 24z" fill="#FFE9B8"/></g>' : '';
    return '<svg width="' + w + '" height="' + r(w * 1.5) + '" viewBox="0 0 80 120" role="img" aria-label="Biberon du jour rempli à ' + pct + ' %' + (hot ? ', en feu' : '') + '">' + fl +
      '<defs><clipPath id="' + id + '"><rect x="22" y="30" width="36" height="82" rx="10"/></clipPath></defs><path d="M33 4h14v9l7 6v7H26v-7l7-6z" fill="var(--acc)"/><rect x="22" y="30" width="36" height="82" rx="10" fill="var(--card)" stroke="var(--acc)" stroke-width="3"/>' +
      '<g clip-path="url(#' + id + ')"><rect x="22" y="' + y + '" width="36" height="90" fill="var(--eauFill)" style="transition:y .9s"/><rect x="22" y="' + y + '" width="36" height="90" fill="#FFFFFF" opacity=".55"/></g>' +
      '<rect x="22" y="30" width="36" height="82" rx="10" fill="none" stroke="var(--acc)" stroke-width="3"/><path d="M22 52h8M22 72h8M22 92h8" stroke="var(--acc)" stroke-width="2"/></svg>';
  }
  const ptsChip = n => '<span class="chip pts">' + ic('biberon', 18) + nb(n) + '</span>';

  /* ---------- Écrans ---------- */
  function slotsToday() {
    const out = S.set.creneaux.map(c => ({ c, ml: 0, n: 0 }));
    C.x.pumps.forEach(p => { const s = out[SL.slotOf(S, p.t)]; s.ml += p.ml || 0; s.n++; });
    return out;
  }
  function vAccueil() {
    const papa = S.profil === 'papa', who = S.set.prenom || 'Maman', B = S.set.bebe;
    const h = now.getHours(), salut = h < 5 ? 'Bonne nuit' : h < 12 ? 'Bonjour' : h < 18 ? 'Bon après-midi' : 'Bonsoir', fl = C.fl, x = C.x;
    const mood = SL.mood(S, D, today, hm, C.nuit), slots = slotsToday(), next = slots.find(s => !s.n), y = SL.day(D, SL.addDays(today, -1));
    const photo = S.photos.length ? PH['photo:' + S.photos[SL.diffDays('2026-01-01', today) % S.photos.length]] : null;
    const ins = papa ? [] : SL.insights(S, D, today, hm);
    /* Chez Gaétan, la bulle ne parle pas d'eau à boire : elle dit comment aider aujourd'hui. */
    let bulle = mood.t, nom = S.set.prenom || '';
    if (papa) {
      const u = window.SLSync && window.SLSync.status().user, exp0 = SL.waterExpected(S, hm), retardT = slots.find(z => !z.n && SL.min(z.c) + 45 < SL.min(hm));
      nom = S.set.papa || (u && u.nom ? u.nom.split(' ')[0] : 'Papa');
      bulle = 'Tout roule aujourd\'hui. Dis-lui qu\'elle assure : ça compte plus qu\'on ne croit.';
      if (retardT && !(x.excS && x.excS[S.set.creneaux.indexOf(retardT.c)])) bulle = 'Le tirage de ' + SL.fmtH(retardT.c) + ' n\'est pas encore noté. Prends ' + B + ' le temps qu\'elle tire, même dix minutes.';
      else if (x.water < exp0 - C.goal / 8 && hm >= '08:30') bulle = who + ' est en retard sur son eau. Apporte-lui un grand verre sans rien dire, c\'est le meilleur rappel.';
      else if (x.n >= S.set.tiragesReq) bulle = 'Tous les tirages du jour sont faits. Un mot gentil ce soir, et la série continue.';
    }
    const alc = C.alc, alcH = alc ? quandTxt(alc.finD, alc.finT) : '';
    if (alc) bulle = papa ? 'Pause alcool jusqu\'à ' + alcH + '. D\'ici là, ' + B + ' prend du lait tiré avant ou du lait infantile.' : 'Petite pause jusqu\'à ' + alcH + '. Je patiente sagement, et toi pense à ton grand verre d\'eau.';
    const pct = SL.jourPct(S, x), qs = SL.quests(S, D, today), todo = qs.filter(q => !q.done).slice(0, 3);
    let o = '<div class="row" style="justify-content:flex-end;gap:6px;margin-bottom:-6px"><span class="grow s sb">' + meteoTxt() + '</span><button class="ib" data-a="go" data-v="bible" aria-label="La Bible du lait">' + ic('livre', 20) + '</button><button class="ib" data-a="go" data-v="idees" aria-label="Boîte à idées">' + ic('ampoule', 20) + '</button><button class="ib" data-a="go" data-v="reglages" aria-label="Réglages">' + ic('reglage', 20) + '</button></div>';
    o += '<div class="row">' + mascot(papa ? (C.nuit ? 'dodo' : 'content') : mood.m, 56) + '<div class="grow"><h1>' + salut + (nom ? ' ' + esc(nom) : '') + '</h1><div class="s sb mut">' + (papa ? esc(B) + ', ' + ageTxt(today) : esc(C.lvl.nom) + ' · grade ' + C.lvl.i + ' sur ' + C.lvl.total) + '</div></div>' +
      '<button class="chip" data-a="go" data-v="trophees" aria-label="Série de ' + fl.cur + ' jours">' + ic('flamme', 18) + fl.cur + ' j</button></div>';
    if (S.set.theme === 'paysage') o += '<div class="vue" aria-hidden="true"></div>';
    o += '<div class="bubble">' + esc(bulle) + '</div>';
    if (window.SLSync && !window.SLSync.status().user && !S.seen.syncNon) o += '<div class="card"><div class="b">Relie vos deux téléphones</div><div class="s sb mut">Tout ce que vous notez apparaît chez l\'autre. Ça prend une minute.</div><div class="g2"><button class="btn pri" data-a="go" data-v="reglages">Relier</button><button class="btn" data-a="syncNon">Plus tard</button></div></div>';
    const ys = window.SLSync && window.SLSync.status();
    if (ys && ys.user && !S.sync.code && ((ys.attente && Date.now() - ys.depuis > 30000) || ys.etat === 'erreur' || ys.etat === 'refuse'))
      o += '<button class="card warm s sb" data-a="go" data-v="reglages" id="syncAlerte" style="padding:10px 14px;text-align:left">' + (ys.attente ? ys.attente + (ys.attente > 1 ? ' notes attendent' : ' note attend') + ' le réseau pour partir vers l\'autre téléphone.' : 'La synchronisation est en pause, un nouvel essai se fait tout seul.') + ' Rien n\'est perdu.</button>';
    /* Liaison : jamais de panne silencieuse. */
    if (ys && !ys.user && S.sync.lie && S.sync.cle) o += '<div class="card warm s sb" id="lienAlerte" style="padding:10px 14px">Ce téléphone n\'est plus relié à la base. Il se reconnecte tout seul. Tes notes restent ici et partiront dès que c\'est rétabli.</div>';
    else if (ys && ys.user && S.sync.code && S.sync.auto && ys.etat !== 'ok') o += '<div class="card warm s sb" id="lienAlerte" style="padding:10px 14px">Reconnexion à la base en cours. Elle se termine toute seule dès que l\'autre téléphone (ou l\'ordinateur) ouvre l\'appli. Tes notes restent ici en attendant.</div>';
    if (ys && ys.demandes && ys.demandes.length) ys.demandes.forEach(d => { o += '<div class="card" id="lienDemande"><div class="b">Un téléphone demande à être relié</div><div class="s sb mut">Profil annoncé : ' + esc(d.de === 'papa' ? (S.set.papa || 'Papa') : (S.set.prenom || 'Maman')) + ' · code ' + esc(d.code) + '. N\'accepte que si c\'est bien l\'un des vôtres.</div><div class="g2"><button class="btn pri" data-a="syncAccept" data-code="' + esc(d.code) + '">Accepter</button><button class="btn" data-a="syncRefuse" data-code="' + esc(d.code) + '">Refuser</button></div></div>'; });
    o += dernierRepasCard();
    o += recapAnnonce();
    o += santeRappel();
    o += reglesQuestion(true);
    const evMo = window.SLE ? SLE.moment(hm, S.set) : '', evHaut = evMo === 'soir' || evMo === 'nuit';
    if (evHaut) o += eveilCard();
    o += alcCard(papa);
    o += msgCard(photo, ins);
    if (!papa && hm >= '17:00' && !fl.ok && fl.base > 0) {
      const m = []; if (fl.manque.tirages) m.push(fl.manque.tirages + ' tirage' + (fl.manque.tirages > 1 ? 's' : '')); if (fl.manque.eau) m.push(fl.manque.eau + ' ml d\'eau');
      o += '<div class="card flame"><div class="b">Ta série de ' + fl.base + ' jour' + (fl.base > 1 ? 's' : '') + ' se joue ce soir</div><div class="s sb">Il te reste ' + m.join(' et ') + ' avant minuit pour la garder.' + (fl.ind ? ' Tu as ' + fl.ind + ' indulgence' + (fl.ind > 1 ? 's' : '') + ' en réserve, mais autant la garder pour un vrai coup dur.' : '') + '</div></div>';
    }
    const yTxt = y.n && hm >= S.set.creneaux[S.set.creneaux.length - 1] ? (x.ml >= y.ml ? ' · +' + r(x.ml - y.ml) + ' ml par rapport à hier' : '') : '', inset = ' style="padding:12px 14px;border-radius:18px"';
    /* Pendant une pause alcool : le prochain tirage concerné est le premier créneau « en pause » pas encore fait. */
    const pauseT = alc && x.excS ? slots.find((z, i) => !z.n && x.excS[i]) : null;
    let suite;
    if (S.chrono) suite = '<div class="card acc"' + inset + '><div class="row"><div class="grow"><div class="s sb">Tirage en cours</div><div class="mid" id="chronoMini">' + chronoTxt() + '</div></div>' + (papa ? '' : '<button class="btn inv" data-a="chrono">Reprendre</button>') + '</div></div>';
    else if (pauseT) suite = '<div class="card acc"' + inset + '><div class="row"><div class="grow"><div class="s sb">Prochain tirage</div><div class="mid">' + SL.fmtH(pauseT.c) + ', ou après ' + alcH + '</div><div class="xs sb">À l\'heure prévue : ce lait ne se donne pas. Après ' + SL.fmtH(alc.finT) + ' : il est de nouveau bon.</div></div>' + (papa ? '' : '<button class="btn inv" data-a="chronoStart">Démarrer</button>') + '</div></div>';
    else if (next) { const dm = SL.min(next.c) - SL.min(hm); suite = '<div class="card acc"' + inset + '><div class="row"><div class="grow"><div class="s sb">Prochain tirage</div><div class="mid">' + SL.fmtH(next.c) + (dm > 0 ? ' · dans ' + dureeTxt(dm) : papa ? ' · pas encore noté' : ' · quand tu peux') + '</div></div>' + (papa ? '' : '<button class="btn inv" data-a="chronoStart">Démarrer</button>') + '</div></div>'; }
    else suite = '<div class="card ok"' + inset + '><div class="row"><div class="grow"><div class="b">' + (papa ? 'Tous les tirages du jour sont faits' : 'Tous tes tirages du jour sont faits') + '</div>' + (papa ? '' : '<div class="s sb">Un tirage bonus rapporte 25 biberons de plus.</div>') + '</div>' + (papa ? '' : '<button class="btn inv" data-a="chronoStart">Bonus</button>') + '</div></div>';
    o += '<div class="card"><div><div class="s sb mut">' + (papa ? 'Lait tiré par ' + esc(who) + ' aujourd\'hui' : 'Lait tiré aujourd\'hui') + '</div><div class="big">' + r(x.ml) + ' ml</div><div class="s sb mut">' + x.n + ' tirage' + (x.n > 1 ? 's' : '') + ' sur ' + S.set.tiragesReq + (x.exc ? ' · ' + x.exc + ' en pause' : '') + yTxt + '</div></div><div class="g4">' +
      slots.map(s => s.n ? '<div class="slot"><div class="xs sb mut">' + SL.fmtH(s.c) + '</div><div class="v">' + r(s.ml) + '</div></div>' : '<div class="slot todo"><div class="xs sb mut">' + SL.fmtH(s.c) + '</div><div class="xs b mut">' + (x.excS && x.excS[S.set.creneaux.indexOf(s.c)] ? 'en pause' : s.c < hm ? 'à faire' : 'à venir') + '</div></div>').join('') + '</div>' + suite + '</div>';
    o += bibQuick();
    o += rythmeCard(false);
    o += repasCard(true);
    if (!evHaut) o += eveilCard();
    o += transCard();
    const wp = Math.min(100, r(x.water / C.goal * 100)), exp = SL.waterExpected(S, hm), retard = x.water < exp - C.goal / 8 && hm >= '08:30';
    if (!papa) o += '<div class="card"><div class="row"><div class="grow"><div class="s sb mut">Eau bue</div><div class="mid">' + SL.fmtL(x.water) + ' <span class="s sb mut">sur ' + SL.fmtL(C.goal) + '</span></div></div><button class="btn" data-a="go" data-v="eau">Détail</button></div><div class="bar eau"><i style="width:' + wp + '%"></i></div>' +
      (retard ? '<div class="s sb" style="color:var(--eauInk)">Tu devrais en être à ' + SL.fmtL(exp) + ' à cette heure-ci. Un grand verre et c\'est rattrapé.</div>' : '') +
      '<div class="g3"><button class="btn eau" data-a="eau" data-ml="' + S.set.verre + '">+ ' + S.set.verre + ' ml</button><button class="btn eau" data-a="eau" data-ml="' + S.set.gourde + '">+ Gourde</button><button class="btn" data-a="eauForm">Autre</button></div></div>';
    o += '<div class="card"><div class="row">' + bib(pct, fl.cur >= 7, 44) + '<div class="grow"><div class="s sb mut">' + (papa ? 'Les objectifs de ' + esc(who) : 'Biberon du jour') + ' · étape ' + S.etape + ' : ' + esc(SL.ETAPES[S.etape]) + '</div><div class="b">' + qs.filter(q => q.done).length + ' objectif' + (qs.filter(q => q.done).length > 1 ? 's' : '') + ' sur ' + qs.length + '</div></div>' + ptsChip(C.pts) + '</div>' +
      (papa ? todo.filter(z => z.q.id !== 'q_eau' && z.q.id !== 'q_verre') : todo).map(qRow).join('') + '<button class="btn" data-a="go" data-v="trophees">' + (papa ? 'Voir tous ses objectifs' : 'Voir tous mes objectifs') + '</button></div>';
    o += prodCard(papa);
    return o;
  }
  /* ----- Éveil de bébé : une idée selon son âge et l'heure ; le soir, la routine du coucher. ----- */
  function evTxt(t) { return esc(t).replace(/\{b\}/g, esc(S.set.bebe)); }
  function qui(by) { return by === 'papa' ? esc(S.set.papa || 'Papa') : esc(S.set.prenom || 'Maman'); }
  function eveilCard() {
    if (!window.SLE) return ''; const B = esc(S.set.bebe), m = SLE.age(S.set.naissance, today), mo = SLE.moment(hm, S.set);
    const jour = (S.eveil || []).filter(e => e.d === today), an = SLE.anniv(S.set.naissance, today);
    let o = '';
    if (an && !(S.seen.anniv === today)) { const rp = SLE.reperes(an); o += '<div class="card warm" id="evAnniv"><div class="row"><div class="grow"><div class="s sb mut">Joyeux mois-anniversaire</div><h2>' + B + ' a ' + an + ' mois aujourd\'hui</h2></div>' + ic('coeur', 26) + '</div>' + (rp ? '<div class="s sb">' + (rp.mois === an ? 'À ' + an + ' mois, la plupart des bébés :' : 'D\'ici ses ' + rp.mois + ' mois, la plupart des bébés :') + '</div><div class="s">' + rp.liste.map(x => '• ' + esc(x)).join('<br>') + '</div><div class="xs sb mut">Chaque bébé avance à son rythme. Ce sont des repères à regarder avec votre médecin, pas un examen.</div>' : '') + '<div class="g2"><button class="btn" data-a="fiche" data-id="eveil">Idées pour cet âge</button><button class="btn ghost" data-a="evAnnivOk">Merci !</button></div></div>'; }
    const nuitDepuis = (SL.min(hm) - SL.min(S.set.coucher || '20:30') + 1440) % 1440;
    if (mo === 'soir' || (mo === 'nuit' && nuitDepuis < 45)) {
      const r = SLE.routine(S.set, hm), fait = jour.some(e => e.act === 'routine');
      return o + '<div class="card" id="evCard"><div class="row"><div class="grow"><div class="s sb mut">Préparer le dodo de ' + B + '</div><h2>' + (fait ? 'Routine faite, bonne nuit' : r.reste > 0 ? 'Au lit vers ' + SL.fmtH(r.coucher) + ', dans ' + dureeTxt(r.reste) : 'C\'est l\'heure du dodo') + '</h2></div>' + ic('lune', 26) + '</div>' +
        (fait ? '' : '<div class="col" style="gap:6px">' + r.etapes.map(e => '<div class="row s" style="gap:10px;align-items:flex-start' + (e.etat === 'passe' ? ';opacity:.5' : '') + '"><span class="xs b mut" style="min-width:44px;padding-top:2px">' + SL.fmtH(e.h) + '</span><span class="grow"><span class="' + (e.etat === 'maintenant' ? 'b' : 'sb') + '">' + esc(e.t) + (e.etat === 'maintenant' ? ' · maintenant' : '') + '</span>' + (e.etat === 'maintenant' ? '<br><span class="xs sb">' + esc(e.x) + '</span>' : '') + '</span></div>').join('') + '</div>') +
        '<div class="g2">' + (fait ? '<button class="btn ghost" data-a="evDefait" data-act="routine">Annuler</button>' : '<button class="btn pri" data-a="evFait" data-act="routine">Routine faite</button>') + '<button class="btn" data-a="fiche" data-id="dodo">Pourquoi ces étapes</button></div></div>';
    }
    if (mo === 'nuit') return o + '<div class="card" id="evCard"><div class="row"><div class="grow"><div class="s sb mut">La nuit de ' + B + '</div><div class="s sb">' + esc(SLE.NUIT) + '</div></div>' + ic('lune', 26) + '</div></div>';
    const a = SLE.choix(S, today, hm, sel.evSaut || 0); if (!a) return o;
    const v = SLE.ventreJour(S, today), but = SLE.ventreBut(m), derniers = jour.filter(e => e.act !== 'routine').slice(-2).reverse();
    return o + '<div class="card" id="evCard"><div class="row"><div class="grow"><div class="s sb mut">Avec ' + B + ', maintenant · ' + esc(a.c) + ' · ' + a.d + ' min</div><h2>' + evTxt(a.t) + '</h2></div>' + ic(SLE.CAT_ICONE[a.c] || 'coeur', 26) + '</div>' +
      '<div class="s sb">' + evTxt(a.x) + '</div>' +
      (but ? '<div class="xs b mut">Sur le ventre aujourd\'hui : ' + v + ' min' + (v >= but ? ', bravo' : ' · repère : environ ' + but + ' min en plusieurs fois') + '</div>' : '') +
      (derniers.length ? '<div class="xs sb mut">' + derniers.map(e => { const z = SLE.ACT.find(x => x.id === e.act); return SL.fmtH(e.t) + ' : ' + (z ? evTxt(z.t) : 'activité') + (e.min ? ' (' + e.min + ' min)' : '') + ', par ' + qui(e.by); }).join('<br>') + '</div>' : '') +
      '<div class="g2"><button class="btn pri" data-a="evFait" data-act="' + a.id + '">C\'est fait</button><button class="btn" data-a="evAutre">Une autre idée</button></div></div>';
  }
  function evFaitForm(act) {
    const a = SLE.ACT.find(x => x.id === act); if (!a) return;
    sheet(head(evTxt(a.t)) + '<div class="s sb mut">Combien de temps à peu près ?</div><div class="g4">' + [3, 5, 10, 15].map(n => '<button class="chipb' + (n === a.d ? ' on' : '') + '" data-a="evMin" data-act="' + act + '" data-n="' + n + '">' + n + ' min</button>').join('') + '</div>', 'ev');
  }
  function evNote(act, n) { if (!S.eveil) S.eveil = []; S.eveil.push({ id: SL.uid(), d: today, t: hm, act, min: n || null, by: S.profil }); }
  /* Rappel dans l'appli : au début de la préparation au coucher, une fois par soir et par téléphone. */
  function dodoAsk() {
    if (!window.SLE || !S.set.rappelDodo || sheetKind || S.chrono) return;
    if (SLE.moment(hm, S.set) !== 'soir' || S.seen.dodoAsk === today || (S.eveil || []).some(e => e.d === today && e.act === 'routine')) return;
    S.seen.dodoAsk = today; saveSet0();
    const r = SLE.routine(S.set, hm);
    sheet('<div class="card" style="align-items:center;text-align:center">' + ic('lune', 56) + '<h1>Bientôt le dodo</h1><div class="sb">' + esc(S.set.bebe) + ' se couche vers ' + SL.fmtH(r.coucher) + '. C\'est le moment de ralentir : jeux calmes, lumière douce, et pas d\'écran allumé dans la pièce.</div></div><button class="btn pri big" data-a="close">D\'accord</button><button class="btn ghost" data-a="fiche" data-id="dodo">Voir la routine</button>', 'dodo');
  }
  function saveSet0() { try { saveLocal(); } catch (e) {} }
  /* ----- Pause alcool : aucune morale, juste l'heure à partir de laquelle le lait est de nouveau bon à donner. ----- */
  function quandTxt(d, t) { return SL.fmtH(t) + (d === today ? '' : d === SL.addDays(today, 1) ? ' (demain)' : d === SL.addDays(today, -1) ? ' (hier)' : ' le ' + d.slice(8) + '/' + d.slice(5, 7)); }
  function alcTxt(n) { return n >= 4 ? '4 verres ou plus' : n + ' verre' + (n > 1 ? 's' : ''); }
  function alcCard(papa) {
    const k = C.alc; if (!k) return '';
    return '<div class="card" id="alcCard"><div class="row"><div class="grow"><div class="s sb mut">Pause alcool</div><div class="b">Dernier verre à ' + quandTxt(k.a.d, k.a.t) + ' · ' + alcTxt(k.a.n) + '</div></div>' + ic('verre', 26) + '</div>' +
      '<div><div class="mid">Lait bon à donner à partir de ' + quandTxt(k.finD, k.finT) + '</div><div class="xs sb mut">dans ' + dureeTxt(k.reste) + '</div></div>' +
      '<div class="s sb">' + (papa ? 'D\'ici là, ' + esc(S.set.bebe) + ' prend du lait tiré avant ou du lait infantile. ' + esc(S.set.prenom || 'Elle') + ' peut tirer quand même pour entretenir sa production : ce lait-là ne se donne pas.' : 'D\'ici là, tu peux tirer à l\'heure prévue pour entretenir ta production : ce lait-là ne se donne pas à ' + esc(S.set.bebe) + '. Tu peux aussi décaler ou sauter ce tirage, ta série ne bouge pas.') + ' Tirer ne fait pas partir l\'alcool plus vite, seul le temps le fait.</div>' +
      '<div class="g2"><button class="btn" data-a="alcForm" data-id="' + k.a.id + '">Modifier</button><button class="btn" data-a="fiche" data-id="alcool">En savoir plus</button></div></div>';
  }
  function alcRes() {
    const e = $('#a_res'); if (!e) return; const d = val('a_date') || today, t = val('a_t') || hm, n = sel.alcN || 1, f = SL.alcFin({ d, t, n });
    e.innerHTML = '<div class="t">Lait de nouveau bon à donner</div><div class="mid">à partir de ' + quandTxt(SL.ymd(f), SL.hm(f)) + '</div><div class="xs sb">' + alcTxt(n) + ' : ' + (SL.alcDelai(n) / 60) + ' h après le dernier verre.</div>';
  }
  function alcForm(id) {
    const a = id ? (S.alcool || []).find(z => z.id === id) : null; sel.alcN = a ? a.n : 1;
    sheet(head(a ? 'Modifier la pause' : 'Verre d\'alcool') + '<input type="hidden" id="a_id" value="' + (a ? a.id : '') + '"><div class="s sb mut">Aucun jugement ici : c\'est juste pour savoir à partir de quand le lait est de nouveau bon à donner.</div>' +
      '<div class="g2">' + fld('Date du dernier verre', 'a_date', a ? a.d : today, 'date') + fld('Heure du dernier verre', 'a_t', a ? a.t : hm, 'time') + '</div>' +
      '<div class="s sb mut">Combien de verres en tout ? (1 verre = 10 cl de vin, 25 cl de bière ou 3 cl d\'alcool fort)</div><div class="g4">' + [1, 2, 3, 4].map(i => '<button class="chipb' + (i === sel.alcN ? ' on' : '') + '" data-a="alcN" data-n="' + i + '">' + (i === 4 ? '4 ou +' : i) + '</button>').join('') + '</div>' +
      '<div class="card warm" id="a_res"></div><button class="btn pri big" data-a="alcSave">Enregistrer</button>' + (a ? '<button class="btn ghost" data-a="alcDel" data-id="' + a.id + '">Supprimer cette pause</button>' : '') + '<button class="btn ghost" data-a="fiche" data-id="alcool">D\'où viennent ces délais ?</button>', 'alc');
    alcRes();
  }
  /* Courbe de production : cette semaine face à la précédente. Toujours rassurante : la baisse est expliquée, jamais reprochée. */
  function prodCard(papa) {
    const P = SL.prodWeek(S, today), J = P.jours, who = S.set.prenom || 'Maman';
    if (!P.sumCur && !P.sumPrev && !J[6].cur) return '';
    const W = 340, H = 150, L = 30, R = 10, T = 10, Bm = 22, pw = W - L - R, ph = H - T - Bm;
    const mx = Math.max(100, Math.ceil(Math.max.apply(null, J.map(j => Math.max(j.cur, j.prev))) / 100) * 100);
    const X = i => L + pw * i / 6, Y = v => T + ph * (1 - v / mx), pt = (i, v) => X(i).toFixed(1) + ',' + Y(v).toFixed(1);
    const avant = P.sumPrev > 0, k = sel.prod == null ? -1 : sel.prod;
    let g = '';
    [0, mx / 2, mx].forEach(v => { g += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(v) + '" y2="' + Y(v) + '" stroke="var(--line)" stroke-width="1"/><text x="' + (L - 6) + '" y="' + (Y(v) + 3) + '" text-anchor="end">' + r(v) + '</text>'; });
    J.forEach((j, i) => { g += '<text x="' + X(i) + '" y="' + (H - 6) + '" text-anchor="middle"' + (i === k ? ' style="fill:var(--ink);font-weight:800"' : '') + '>' + j.lab + '</text>'; });
    if (k >= 0) g += '<line x1="' + X(k) + '" x2="' + X(k) + '" y1="' + T + '" y2="' + (T + ph) + '" stroke="var(--mut)" stroke-width="1" stroke-dasharray="2 3"/>';
    if (avant) {
      g += '<polyline fill="none" stroke="var(--c2)" stroke-width="2" stroke-dasharray="5 4" stroke-linecap="round" stroke-linejoin="round" points="' + J.map((j, i) => pt(i, j.prev)).join(' ') + '"/>';
      J.forEach((j, i) => { g += '<circle cx="' + X(i) + '" cy="' + Y(j.prev) + '" r="3.5" fill="var(--c2)" stroke="var(--card)" stroke-width="2"/>'; });
    }
    g += '<polyline fill="none" stroke="var(--c1)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" points="' + J.slice(0, 6).map((j, i) => pt(i, j.cur)).join(' ') + '"/>';
    /* La journée en cours n'est pas reliée à la courbe : un point creux « en cours », pour qu'une journée pas finie ne ressemble pas à une chute. */
    { const yc = Y(J[6].cur), bas = J[6].prev > J[6].cur && yc + 16 < T + ph; g += '<text x="' + (X(6) + 6) + '" y="' + (bas ? yc + 16 : yc - 10) + '" text-anchor="end">en cours</text>'; }
    J.forEach((j, i) => { g += '<circle cx="' + X(i) + '" cy="' + Y(j.cur) + '" r="4.5" fill="' + (j.auj ? 'var(--card)' : 'var(--c1)') + '" stroke="' + (j.auj ? 'var(--c1)' : 'var(--card)') + '" stroke-width="2"/>'; });
    J.forEach((j, i) => { g += '<rect class="col" data-a="prodJour" data-i="' + i + '" x="' + (X(i) - pw / 12) + '" y="0" width="' + (pw / 6) + '" height="' + H + '"><title>' + j.nom + ' : ' + j.cur + ' ml' + (avant ? ' (semaine d\'avant : ' + j.prev + ' ml)' : '') + '</title></rect>'; });
    const diff = P.sumCur - P.sumPrev, tm = P.nPrev - P.nCur; let txt;
    if (k >= 0) { const j = J[k]; txt = '<b>' + j.nom + '</b> : ' + j.cur + ' ml en ' + j.nCur + ' tirage' + (j.nCur > 1 ? 's' : '') + (j.auj ? ' pour l\'instant' : '') + (avant ? ' · semaine d\'avant : ' + j.prev + ' ml en ' + j.nPrev + ' tirage' + (j.nPrev > 1 ? 's' : '') : ''); }
    else if (!avant) txt = papa ? 'Première semaine suivie : la comparaison arrive la semaine prochaine.' : 'Ta première semaine suivie : la comparaison arrive la semaine prochaine.';
    else if (Math.abs(diff) < P.sumPrev * 0.05) txt = papa ? 'Même niveau que la semaine d\'avant : ' + esc(who) + ' est régulière.' : 'Même niveau que la semaine d\'avant : tu es régulière, c\'est exactement ce qu\'il faut.';
    else if (diff > 0) txt = (papa ? esc(who) + ' a tiré ' : 'Tu as tiré ') + '<b>' + r(diff) + ' ml de plus</b> que la semaine d\'avant sur les 6 mêmes jours. Belle semaine.';
    else txt = r(-diff) + ' ml de moins que la semaine d\'avant sur les 6 mêmes jours. La production varie d\'une semaine à l\'autre, ' + (papa ? 'ce n\'est pas un échec.' : 'ce n\'est pas un échec.') + (tm > 0 ? (papa ? ' Elle a fait ' : ' Tu as fait ') + tm + ' tirage' + (tm > 1 ? 's' : '') + ' de moins : c\'est le premier levier.' : (papa ? ' Elle a fait autant de tirages : elle fait ce qu\'il faut.' : ' Tu as fait autant de tirages : tu fais ce qu\'il faut.') + ' Si ça dure, regarde les valves blanches du tire-lait : usées, elles aspirent moins.');
    const sw = (c, dash) => '<svg width="22" height="8" viewBox="0 0 22 8" style="width:22px;flex:none" aria-hidden="true"><line x1="1" y1="4" x2="21" y2="4" stroke="var(--' + c + ')" stroke-width="2.5" stroke-linecap="round"' + (dash ? ' stroke-dasharray="5 4"' : '') + '/></svg>';
    return '<div class="card prod"><div><div class="s sb mut">' + (papa ? 'La production de ' + esc(who) : 'Ma production') + ' · 7 derniers jours</div><div class="mid">' + P.moyCur + ' ml <span class="s sb mut">par jour' + (avant ? ' · semaine d\'avant : ' + P.moyPrev + ' ml' : '') + '</span></div></div>' +
      '<div class="lg xs sb"><span>' + sw('c1') + 'Cette semaine</span>' + (avant ? '<span>' + sw('c2', 1) + 'Semaine d\'avant</span>' : '') + '</div>' +
      '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Lait tiré par jour : ' + P.moyCur + ' ml par jour cette semaine' + (avant ? ', ' + P.moyPrev + ' ml la semaine d\'avant' : '') + '">' + g + '</svg>' +
      '<div class="s sb">' + txt + '</div>' + (k < 0 ? '<div class="xs sb mut">Touche un jour pour voir le détail.</div>' : '') + '</div>';
  }
  /* Où elle en est face aux autres mamans : uniquement sur la durée (chiffres Santé publique France), jamais sur les quantités. */
  function parcoursCard(papa) {
    const P = SL.parcours(S, today); if (!P.actif || P.jours < 7) return '';
    return '<div class="card ok"><div><div class="s sb">' + (papa ? esc(S.set.prenom || 'Maman') + ' face aux autres mamans' : 'Toi face aux autres mamans') + '</div><div class="mid">' + P.sem + ' semaines de lait maternel</div></div><div class="s sb">' + esc(papa ? P.txtP : P.txt) + '</div>' +
      (P.next ? '<div class="bar"><i style="width:' + r(P.pct * 100) + '%"></i></div><div class="xs sb">Prochain cap : ' + esc(P.next.nom) + ', dans ' + P.reste + ' jour' + (P.reste > 1 ? 's' : '') + '</div>' : '') +
      '<button class="btn inv" data-a="fiche" data-id="jusquou">Voir les chiffres</button></div>';
  }
  /* Pièces du tire-lait : date de mise en service et compteur de jours. */
  function consoCard() {
    const L = SL.conso(S, today);
    return '<div class="card"><h2>Mes pièces du tire-lait</h2><div class="s sb mut">Date de mise en service et jours restants avant le changement conseillé. Touche une pièce pour la régler.</div>' + L.map(c => {
      const etat = !c.suivi ? 'Pas encore suivie : touche pour indiquer la date' : c.reste > 0 ? 'En service depuis ' + c.age + ' jour' + (c.age > 1 ? 's' : '') + ' · à changer dans ' + c.reste + ' jour' + (c.reste > 1 ? 's' : '') : 'En service depuis ' + c.age + ' jours · à changer maintenant';
      return '<button class="li q" data-a="consoForm" data-id="' + c.id + '" style="flex-direction:column;align-items:stretch;gap:6px"><span class="row"><span class="grow b" style="text-align:left">' + esc(c.nom) + '</span>' + (c.suivi && c.reste <= 10 ? '<span class="chip"' + (c.reste <= 0 ? ' style="background:var(--flameBg);color:var(--flame)"' : '') + '>' + (c.reste <= 0 ? 'À changer' : 'Bientôt') + '</span>' : '') + '</span><span class="xs sb mut" style="text-align:left">' + etat + '</span>' + (c.suivi ? '<span class="bar"><i style="width:' + r(c.pct * 100) + '%' + (c.reste <= 0 ? ';background:var(--flame)' : '') + '"></i></span>' : '') + '</button>';
    }).join('') + '<button class="btn" data-a="fiche" data-id="pieces">Quand et pourquoi les changer</button></div>';
  }
  function consoForm(id) {
    const c = SL.conso(S, today).find(z => z.id === id); if (!c) return;
    sheet(head(esc(c.nom)) + '<input type="hidden" id="c_id" value="' + c.id + '">' + (c.suivi ? '<div class="card warm"><div class="b">En service depuis ' + c.age + ' jour' + (c.age > 1 ? 's' : '') + '</div><div class="s sb">' + (c.reste > 0 ? 'Changement conseillé dans ' + c.reste + ' jour' + (c.reste > 1 ? 's' : '') + '.' : 'Le changement conseillé est dépassé de ' + (-c.reste) + ' jour' + (c.reste < -1 ? 's' : '') + '.') + '</div></div>' : '') +
      '<div class="g2">' + fld('Mise en service le', 'c_d', c.d || today, 'date', 'max="' + today + '"') + fld('À changer tous les (jours)', 'c_j', c.j, 'number', 'inputmode="numeric" min="7" max="720"') + '</div>' +
      '<button class="btn pri big" data-a="consoNow">Je viens de les changer</button><button class="btn" data-a="consoSave">Enregistrer cette date</button>' + (c.suivi ? '<button class="btn ghost" data-a="consoStop">Ne plus suivre cette pièce</button>' : '') +
      '<div class="xs sb mut">La durée est un repère : la notice de ton tire-lait donne le rythme exact pour ton modèle.</div>', 'conso');
  }
  /* Thème « Paysage » : le décor plein écran derrière l'appli, redessiné quand la minute, la météo ou la taille de l'écran change. */
  let sceneKey = '', sceneHz = 186;
  function sceneDraw() {
    const pay = S.set.theme === 'paysage' && !!window.SLScene; document.body.classList.toggle('paysage', pay); if (!pay) return;
    const sun = SL.sun(now, S.set.lat, S.set.lon), m = now.getHours() * 60 + now.getMinutes(), met = SLScene.meteo(), E = SLScene.etat(m, sun.lever, sun.coucher, met);
    /* Le dessin garde la même échelle sur tous les écrans (360 unités = la largeur de l'appli) : l'horizon tombe toujours dans la « fenêtre » de l'accueil. */
    const ech = Math.min(window.innerWidth, 480) / 360, W = Math.max(360, Math.round(window.innerWidth / ech)), H = Math.max(400, Math.ceil(window.innerHeight / ech)), niv = C.x.n >= S.set.tiragesReq ? 2 : C.x.n > 0 ? 1 : 0;
    /* L'horizon se cale sur la « fenêtre » de l'accueil, où qu'elle tombe (l'en-tête n'a pas la même hauteur chez Mathilde et chez Gaétan). */
    const vue = document.querySelector('#view .vue'); if (vue) sceneHz = Math.round(vue.getBoundingClientRect().top + window.scrollY + vue.offsetHeight * 0.36);
    const hzU = Math.round(sceneHz / ech), key = [m, met ? met.t : 0, W, H, niv, hzU].join('|');
    if (key !== sceneKey) {
      sceneKey = key; $('#scene').innerHTML = SLScene.svg(E, W, H, Date.now() / 1000, { horizonY: hzU, ancre: 'xMidYMin', sansHerbe: true, fontaine: niv, maison: true }); $('#scene').firstChild.style.setProperty('--scW', W + 'px');
      document.body.style.setProperty('--sceneInk', E.encre); document.body.style.setProperty('--sceneHalo', E.sombre ? 'rgba(0,0,0,.7)' : 'rgba(255,255,255,.85)');
    }
    SLScene.meteoMaj(S.set.lat, S.set.lon, () => { sceneKey = ''; render(); });
  }
  const meteoTxt = () => { if (S.set.theme !== 'paysage' || !window.SLScene) return ''; const m = SLScene.meteo(); return m ? Math.round(m.temp) + ' °C · ' + SLScene.tempsNom[SLScene.temps(m.code)] : ''; };
  window.addEventListener('resize', () => { if (S && S.set.theme === 'paysage') { sceneKey = ''; sceneDraw(); } });
  /* Biberons : libellé d'une ligne (marque, note) et décompte du jour par lait. */
  const bibLab = b => esc(SL.bibNom(b)) + (b.note ? ' · ' + esc(b.note) : '');
  const bibSum = (liste, cls) => { const R = SL.bibResume(liste); return R.length && (R.length > 1 || !R[0].mat) ? '<div class="' + cls + '">' + R.map(x => x.n + ' ' + esc(x.nom)).join(' · ') + '</div>' : ''; };
  /* Marque proposée par défaut : pendant un changement de lait c'est encore l'ancien, puis le nouveau une fois la transition terminée. */
  const laitDefaut = () => { const t = S.set.transition, l = S.set.laits || []; return t && t.de && l.indexOf(t.de) >= 0 ? t.de : (l[0] || ''); };
  const laitsOrd = () => { const l = (S.set.laits || []).slice(0, 4), d = laitDefaut(); return d ? [d].concat(l.filter(x => x !== d)) : l; };
  /* Biberon en un appui (demande de Mathilde pour la nuit) : les quantités les plus données, par lait. */
  function bibQuick() {
    const row = (type, cls, marque) => '<div class="g3">' + SL.bibFreq(S, today, type, marque).map(ml => '<button class="btn ' + cls + '" data-a="bibQ" data-type="' + type + '" data-ml="' + ml + '"' + (marque ? ' data-marque="' + esc(marque) + '"' : '') + '>' + ml + ' ml</button>').join('') + '</div>';
    const l = sel.bib && Date.now() - sel.bib.at < 600000 ? S.bottles.find(b => b.id === sel.bib.id) : null, L = laitsOrd(), BD = SL.bottlesDay(S, today), BJ = SL.bibJour(S, today);
    return '<div class="card"><div class="row"><div class="grow"><h2>Biberon de ' + esc(S.set.bebe) + '</h2><div class="xs sb mut">Un appui et c\'est noté, à l\'heure qu\'il est</div></div><button class="btn ghost s" data-a="bibForm">Autre</button></div>' +
      (BD.liste.length ? '<button class="li q" data-a="go" data-v="leo" style="padding:8px 0"><span class="grow" style="text-align:left"><span class="b">Aujourd\'hui : ' + (BD.mat + BD.inf) + ' ml en ' + BJ.prises + ' biberon' + (BJ.prises > 1 ? 's' : '') + (BJ.comp ? ' + ' + BJ.comp + ' complément' + (BJ.comp > 1 ? 's' : '') : '') + '</span>' + bibSum(BD.liste, 'xs sb mut') + '</span></button>' : '') +
      '<div class="xs sb mut">Lait maternel</div>' + row('maternel', 'pri') + (L.length ? L.map(m => '<div class="xs sb mut">' + esc(m) + '</div>' + row('infantile', '', m)).join('') : '<div class="xs sb mut">Lait infantile</div>' + row('infantile', '')) +
      (l ? '<div class="row"><div class="grow s sb">Noté : ' + l.ml + ' ml, ' + esc(SL.bibNom(l)) + ', à ' + l.t + '</div><button class="btn ghost s" data-a="bibDel" data-id="' + l.id + '">Annuler</button></div>' : '') +
      (S.set.transition ? '' : '<button class="btn ghost s" data-a="transForm">' + (L.length ? 'Changer de lait infantile' : 'Indiquer la marque du lait infantile') + '</button>') + '</div>';
  }
  /* Changement de lait en cours : où on en est, et les conseils. */
  function transCard() {
    const T = SL.transition(S, today); if (!T) return '';
    const a = T.auj, parts = []; if (a.nv) parts.push(a.nv + ' ' + esc(T.vers)); if (a.an) parts.push(a.an + ' ' + esc(T.de)); if (a.autre) parts.push(a.autre + ' sans marque notée');
    return '<div class="card"><div><div class="s sb mut">Changement de lait · jour ' + T.jour + '</div><div class="b">' + esc(T.de) + ' → ' + esc(T.vers) + '</div></div><div class="s sb">Aujourd\'hui : ' + (parts.length ? parts.join(' · ') : 'aucun biberon de lait infantile noté') + '</div>' +
      '<div class="row" style="gap:6px;align-items:flex-end" role="img" aria-label="Part du nouveau lait sur les 7 derniers jours">' + T.jours.map(j => '<span style="flex:1;display:flex;flex-direction:column;align-items:center;gap:4px"><span style="width:100%;height:40px;border-radius:8px;background:var(--soft);position:relative;overflow:hidden"><i style="position:absolute;left:0;right:0;bottom:0;height:' + r(j.part * 100) + '%;background:var(--acc)"></i></span><span class="xs sb mut">' + j.lab + '</span></span>').join('') + '</div>' +
      '<div class="xs sb mut">Part de ' + esc(T.vers) + ' dans les biberons de lait infantile, 7 derniers jours</div>' +
      '<div class="g2"><button class="btn" data-a="fiche" data-id="translait">Conseils</button><button class="btn" data-a="transEnd">C\'est terminé</button></div></div>';
  }
  function transForm() {
    const L = S.set.laits || [];
    sheet(head('Lait infantile') + '<div class="s sb mut">Indique le lait donné aujourd\'hui. Si vous passez à un autre, remplis aussi le nouveau : l\'appli suivra la transition biberon par biberon.</div>' +
      fld('Lait actuel', 't_de', L[0] || '', 'text', 'maxlength="24" placeholder="ex. Modilac" autocapitalize="words"') + fld('Nouveau lait (laisser vide s\'il n\'y a pas de changement)', 't_vers', '', 'text', 'maxlength="24" placeholder="ex. Gallia" autocapitalize="words"') + fld('Début du changement', 't_d', today, 'date', 'max="' + today + '"') +
      '<label class="row" style="gap:10px"><input type="checkbox" id="t_old" checked style="width:22px;height:22px"><span class="s sb grow">Tous les biberons de lait infantile déjà notés étaient du lait actuel</span></label>' +
      '<button class="btn pri big" data-a="transSave">Enregistrer</button>', 'trans');
  }
  /* Bouton « + » : un menu qui se déploie au-dessus du bouton, toutes les saisies au même endroit. */
  let dialOpen = false;
  function setDial(on) {
    dialOpen = !!on;
    if (dialOpen) {
      const b = (a, icon, t, cls) => '<button role="menuitem" class="' + (cls || '') + '" data-a="' + a + '"><span class="lb">' + t + '</span><span class="ro">' + ic(icon, 24) + '</span></button>';
      $('#dial').innerHTML = S.profil === 'papa' ? b('bibForm', 'biberon', 'Biberon', 'pri') + b('pumpForm', 'crayon', 'Tirage déjà fait') + b('feedForm', 'coeur', 'Tétée') + b('repasForm', 'cuillere', 'Repas de ' + esc(S.set.bebe)) + b('growForm', 'courbe', 'Mesure de ' + esc(S.set.bebe)) + b('alcForm', 'verre', 'Verre d\'alcool') + b('ideeForm', 'ampoule', 'Idée ou bug') :
        (S.chrono ? b('chrono', 'horloge', 'Tirage en cours', 'pri') : b('chronoStart', 'horloge', 'Démarrer un tirage', 'pri')) + b('pumpForm', 'crayon', 'Tirage déjà fait') + b('feedForm', 'coeur', 'Tétée') + b('bibForm', 'biberon', 'Biberon') + b('repasForm', 'cuillere', 'Repas de ' + esc(S.set.bebe)) + b('eauForm', 'goutte', 'Eau bue') + b('growForm', 'courbe', 'Mesure de ' + esc(S.set.bebe)) + b('alcForm', 'verre', 'Verre d\'alcool') + b('ideeForm', 'ampoule', 'Idée ou bug');
    }
    document.body.classList.toggle('dial', dialOpen); $('#fab').setAttribute('aria-expanded', dialOpen ? 'true' : 'false'); histSync();
  }
  /* Un seul message à la fois sur l'accueil : le conseil du moment s'il est important, sinon le « Le savais-tu ? ». « Un autre » fait défiler les deux. */
  function msgCard(photo, ins) {
    const n = ins.length + BIENFAITS.length, k = sel.msg == null ? (ins.length && ins[0].prio >= 60 ? 0 : ins.length) : sel.msg % n;
    if (k >= ins.length) { sel.fact = k - ins.length; return factCard(photo); }
    const top = ins[k];
    return '<div class="card warm"><div class="row"><div class="t grow">' + esc(top.titre) + '</div><button class="btn ghost s" data-a="msgNext" data-k="' + k + '">Un autre</button></div><div class="s sb">' + esc(top.texte) + '</div>' + (top.fiche ? '<button class="btn inv" data-a="fiche" data-id="' + top.fiche + '">Lire la fiche</button>' : '') + '</div>';
  }
  function factCard(photo) {
    const n = BIENFAITS.length, f = BIENFAITS[((SL.diffDays('2026-01-01', today) + (sel.fact || 0)) % n + n) % n];
    const lien = f.u ? '<a class="btn inv" href="' + f.u + '" target="_blank" rel="noopener">Lire l\'étude</a>' : f.f ? '<button class="btn inv" data-a="fiche" data-id="' + f.f + '">En savoir plus</button>' : '';
    const suite = '<div class="row">' + lien + '<span class="grow"></span><button class="btn ghost s" data-a="factNext"' + (photo ? ' style="color:#fff"' : '') + '>Un autre</button></div>';
    return photo ? '<div class="hero" style="background-image:url(' + photo + ')"><div class="in" style="display:flex;flex-direction:column;gap:8px"><div><div class="xs b">Le savais-tu ?</div><div class="sb">' + esc(f.t) + '</div></div>' + suite + '</div></div>'
      : '<div class="card warm"><div class="t">Le savais-tu ?</div><div class="sb s">' + esc(f.t) + '</div>' + suite + '</div>';
  }
  /* Accueil du profil Papa : les biberons, et un coup d'œil sur la journée de la maman. */
  function qRow(z) {
    const q = z.q, man = q.manuel;
    return '<button class="q' + (z.done ? ' done' : '') + '" ' + (man ? 'data-a="check" data-id="' + q.id + '"' : 'data-a="qInfo" data-id="' + q.id + '"') + ' aria-pressed="' + (z.done ? 'true' : 'false') + '"><span class="box">' + ic('check', 18) + '</span><span class="grow"><span class="ti sb">' + esc(q.t(S)) + '</span>' +
      (z.prog && !z.done ? '<span class="xs mut sb"><br>' + z.prog + '</span>' : man && !z.done ? '<span class="xs mut sb"><br>À cocher quand c\'est fait</span>' : '') + '</span><span class="xs b mut">+' + q.pts + '</span></button>';
  }

  function vTirages() {
    const w = SL.avgDays(D, SL.addDays(today, -7), SL.addDays(today, -1)), sa = SL.slotAvg(S, D, today, 30); let bi = -1; sa.forEach((v, i) => { if (v !== null && (bi < 0 || v > sa[bi])) bi = i; });
    const st = SL.stats(S, D, today);
    let o = '<div class="row"><h1 class="grow">Mes tirages</h1><button class="btn pri" data-a="pumpForm">' + ic('plus', 20) + 'Ajouter</button></div>';
    o += '<div class="g3"><div class="card"><div class="xs sb mut">Moyenne 7 jours</div><div class="mid">' + (w.jours ? r(w.ml) + ' ml' : '—') + '</div></div><div class="card"><div class="xs sb mut">Tirages par jour</div><div class="mid">' + (w.jours ? w.n.toFixed(1).replace('.', ',') : '—') + '</div></div><div class="card"><div class="xs sb mut">Meilleur créneau</div><div class="mid">' + (bi >= 0 ? SL.fmtH(S.set.creneaux[bi]) : '—') + '</div></div></div>';
    o += reglesQuestion(false);
    o += humCard();
    o += '<div class="card"><h2>Les 30 derniers jours</h2>' + chartProd() + '<div class="xs sb mut">Barres : lait tiré chaque jour. Ligne : moyenne sur 7 jours.' + ((S.regles || []).length ? ' Trait rose : règles.' : '') + ' Touche une barre pour le détail.</div></div>';
    if (st.n) o += '<div class="card"><h2>Depuis la naissance de ' + esc(S.set.bebe) + '</h2><div class="g2">' +
      [[SL.fmtL(r(st.tot / 100) * 100), 'de lait tiré'], [nb(st.n), 'tirages'], [(st.estime ? 'environ ' : '') + r(st.minT / 60) + ' h', 'passées à tirer, soit ' + (st.minT / 1440).toFixed(1).replace('.', ',') + ' jours entiers'], [nb(st.biberons), 'biberons de 120 ml'],
        [nb(st.tetees), 'tétées au sein' + (st.minF ? ', soit ' + r(st.minF / 60) + ' h' : '')], [st.jours, 'jours avec ton lait'], [r(st.bestDayMl) + ' ml', 'ton record sur une journée' + (st.bestDay ? ' (' + fmtDate(st.bestDay) + ')' : '')], [st.bestPump ? r(st.bestPump.ml) + ' ml' : '—', 'ton plus gros tirage']]
        .map(a => '<div><div class="mid">' + a[0] + '</div><div class="xs sb mut">' + a[1] + '</div></div>').join('') + '</div><div class="s sb">Chaque goutte compte, et tu en as donné beaucoup.</div></div>';
    o += '<div class="card"><h2>Journal</h2>' + ordBtn();
    const n = sel.hist || 7; let shown = 0;
    for (let i = 0; i < 400 && shown < n; i++) {
      const d = SL.addDays(today, -i), x = D[d]; if (!x || !x.n) continue; shown++;
      o += '<div class="li" style="border-top:0;padding-bottom:0"><div class="grow b">' + fmtDate(d) + '</div><div class="b">' + r(x.ml) + ' ml</div></div>' +
        ord(x.pumps).map(p => '<button class="li q" data-a="pumpForm" data-id="' + p.id + '"><span class="s sb mut" style="width:48px">' + p.t + '</span><span class="grow sb">' + r(p.ml || 0) + ' ml' + (p.g != null && p.dr != null ? ' <span class="xs mut">(G ' + p.g + ' · D ' + p.dr + ')</span>' : '') + (p.nd ? ' <span class="xs mut">· non donné</span>' : '') + (p.hum && S.profil !== 'papa' ? ' ' + SL.HUMEURS[p.hum - 1][1] : '') + '</span><span class="xs mut sb">' + (p.min ? p.min + ' min' : '') + '</span>' + ic('crayon', 18) + '</button>').join('');
    }
    if (!shown) o += '<div class="mut sb">Aucun tirage pour l\'instant. Lance ton premier depuis l\'accueil, ou importe ton historique dans les réglages.</div>';
    else o += '<button class="btn" data-a="histMore">Voir plus de jours</button>';
    return o + '</div>' + reglesCard() + consoCard();
  }
  function humCard() {
    if (S.profil === 'papa') return ''; const h = SL.humeurBilan(S, today, 7), h14 = SL.humeurBilan(S, today, 14); if (!h) return '';
    const e = SL.HUMEURS[Math.max(0, Math.min(4, Math.round(h.moy) - 1))];
    let o = '<div class="card"><div class="row"><div class="grow"><div class="s sb mut">Ton ressenti, ces 7 derniers jours</div><div class="mid">' + e[1] + ' ' + e[2] + '</div><div class="xs sb mut">' + String(h.moy.toFixed(1)).replace('.', ',') + ' sur 5, sur ' + h.n + ' tirage' + (h.n > 1 ? 's' : '') + '</div></div></div>' + (h.ressentis.length ? '<div class="s sb">Le plus souvent : ' + h.ressentis.slice(0, 3).map(([x, n]) => esc(x) + ' (' + n + ')').join(', ') + '</div>' : '');
    if (h14 && h14.joursBas >= 8) o += '<div class="card warm s sb" style="padding:10px 12px;border-radius:16px">Ces deux dernières semaines ont souvent été difficiles. Si la tristesse, le stress ou l\'épuisement sont là presque tous les jours depuis plus de deux semaines, parles-en à ta sage-femme ou à ton médecin : ça arrive à beaucoup de mamans, et ça se soigne bien.</div><button class="btn" data-a="fiche" data-id="moral">Le moral après la naissance</button>';
    return o + '</div>';
  }
  function chartProd() {
    const N = 30, ser = SL.series(D, today, N + 6), W = 340, H = 170, L = 34, B = 22, T = 8, pw = (W - L - 4) / N;
    const vals = ser.slice(6), mx = Math.max(100, ...vals.map(v => v.ml)), top = Math.ceil(mx / 100) * 100, yy = v => T + (H - T - B) * (1 - v / top);
    let o = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="Lait tiré par jour sur 30 jours">';
    for (let g = 0; g <= top; g += top / 4) o += '<line x1="' + L + '" x2="' + W + '" y1="' + yy(g) + '" y2="' + yy(g) + '" stroke="var(--line)" stroke-width="1"/><text x="' + (L - 4) + '" y="' + (yy(g) + 4) + '" text-anchor="end" font-size="10" font-weight="700" fill="var(--mut)">' + r(g) + '</text>';
    const pts = [];
    vals.forEach((v, i) => {
      const x = L + i * pw, win = ser.slice(i, i + 7).filter(z => z.n), on = sel.bar === v.d;
      if (v.ml) o += '<rect x="' + (x + 1).toFixed(1) + '" y="' + yy(v.ml).toFixed(1) + '" width="' + (pw - 2).toFixed(1) + '" height="' + (H - B - yy(v.ml)).toFixed(1) + '" rx="3" fill="var(--bar)" ' + (on ? 'stroke="var(--ink)" stroke-width="2"' : '') + '/>';
      o += '<rect x="' + x.toFixed(1) + '" y="0" width="' + pw.toFixed(1) + '" height="' + (H - B) + '" fill="transparent" data-a="bar" data-d="' + v.d + '"/>';
      if (SL.reglesJour(S, v.d)) o += '<rect x="' + (x + 1).toFixed(1) + '" y="' + (H - B + 2) + '" width="' + (pw - 2).toFixed(1) + '" height="4" rx="2" fill="#D9779A"/>';
      if (win.length >= 3) pts.push((x + pw / 2).toFixed(1) + ',' + yy(SL.mean(win.map(z => z.ml))).toFixed(1));
      if (i % 7 === 1) o += '<text x="' + (x + pw / 2) + '" y="' + (H - 6) + '" text-anchor="middle" font-size="10" font-weight="700" fill="var(--mut)">' + SL.parse(v.d).getDate() + '/' + (SL.parse(v.d).getMonth() + 1) + '</text>';
    });
    if (pts.length > 1) o += '<polyline points="' + pts.join(' ') + '" fill="none" stroke="var(--card)" stroke-width="5" stroke-linejoin="round"/><polyline points="' + pts.join(' ') + '" fill="none" stroke="var(--acc)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>';
    o += '</svg>';
    const s = sel.bar && D[sel.bar] ? D[sel.bar] : null;
    return o + '<div class="s b" style="min-height:20px">' + (sel.bar ? fmtDate(sel.bar) + ' : ' + (s ? r(s.ml) + ' ml en ' + s.n + ' tirage' + (s.n > 1 ? 's' : '') : 'aucun tirage noté') : '') + '</div>';
  }

  function vEau() {
    const x = C.x, pct = Math.min(100, r(x.water / C.goal * 100)), reste = Math.max(0, C.goal - x.water), taken = Math.min(8, Math.floor(x.water / (C.goal / 8) + 0.001)), exp = SL.waterExpected(S, hm);
    let o = '<div class="row"><div class="grow"><h1>Ma gourde du jour</h1><div class="s sb mut">Objectif ' + SL.fmtL(C.goal) + ' : ton besoin + ' + S.set.marge + ' % de marge</div></div></div>';
    o += '<div class="card"><div class="row" style="gap:20px"><div class="bottle"><div class="cap"></div><div class="body"><div class="fill" style="height:' + pct + '%"></div><div class="mark" style="bottom:' + Math.min(100, r(exp / C.goal * 100)) + '%"></div></div></div><div class="grow" style="display:flex;flex-direction:column;gap:6px"><div class="s sb mut">Déjà bu</div><div class="big" style="color:var(--eauInk)">' + SL.fmtL(x.water) + '</div><div class="sb mut">' + (reste ? 'Encore ' + reste + ' ml' : 'Objectif atteint, bravo') + '</div><div class="b" style="color:var(--eau)">' + taken + ' prise' + (taken > 1 ? 's' : '') + ' sur 8</div>' +
      (x.water >= C.goal * S.set.eauPct / 100 ? '<div class="card ok s b" style="padding:8px 10px;border-radius:14px">Le chameau est repenti.</div>' : hm >= '08:30' && x.water < exp ? '<div class="s sb" style="color:var(--eauInk)">Le trait pointillé montre où tu devrais être à cette heure : ' + SL.fmtL(exp) + '.</div>' : '') + '</div></div></div>';
    o += '<div class="g3">' + [S.set.verre, 500, S.set.gourde, 1000, 1500].filter((v, i, a) => a.indexOf(v) === i).map(v => '<button class="btn eau big" data-a="eau" data-ml="' + v + '">+ ' + (v === S.set.gourde ? 'Gourde' : v >= 1000 ? SL.fmtL(v) : v + ' ml') + '</button>').join('') + '<button class="btn big" data-a="eauForm">Autre</button></div>';
    o += '<div class="card"><div class="row"><div class="grow"><h2>À la paille</h2><div class="s sb mut">Une gorgée ≈ ' + S.set.gorgee + ' ml (réglable)</div></div><div class="b" id="gg_ml" style="color:var(--eau)">≈ ' + (5 * S.set.gorgee) + ' ml</div></div><div class="step"><button data-a="gg" data-n="-1" aria-label="Une gorgée de moins">−</button><input id="gg_n" type="number" inputmode="numeric" value="5" aria-label="Nombre de gorgées"><button data-a="gg" data-n="1" aria-label="Une gorgée de plus">+</button><button data-a="gg" data-n="5" aria-label="Cinq gorgées de plus" style="width:64px">+5</button></div><button class="btn eau big" data-a="ggAdd">Ajouter ces gorgées</button></div>';
    o += '<div class="card"><div class="s b mut">Mes 8 prises du jour</div><div style="display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:6px">' + SL.PRISES.map((t, i) => '<div style="display:flex;flex-direction:column;align-items:center;gap:4px"><div style="width:100%;height:10px;border-radius:999px;background:' + (i < taken ? 'var(--eau)' : 'var(--eauSoft)') + '"></div><div class="xs sb mut">' + Number(t.slice(0, 2)) + ' h</div></div>').join('') + '</div></div>';
    o += '<div class="card"><div class="row"><h2 class="grow">Ce que j\'ai noté aujourd\'hui</h2>' + (x.wn.length ? '<button class="btn ghost s" data-a="eauUndo">Annuler le dernier</button>' : '') + '</div>' + (x.wn.length ? x.wn.slice().sort((a, b) => a.t < b.t ? 1 : -1).map(w => '<button class="li q" data-a="eauForm" data-id="' + w.id + '"><span class="s sb mut" style="width:48px">' + w.t + '</span><span class="grow b">' + w.ml + ' ml' + (w.gg ? ' <span class="xs sb mut">' + w.gg + ' gorgée' + (w.gg > 1 ? 's' : '') + '</span>' : '') + '</span>' + ic('crayon', 18) + '</button>').join('') : '<div class="mut sb">Rien encore. Touche un bouton à chaque fois que tu bois : un verre, une gourde, ou la quantité que tu veux.</div>') + '</div>';
    const days = []; for (let i = 6; i >= 0; i--) { const d = SL.addDays(today, -i); days.push({ d, w: SL.day(D, d).water }); }
    o += '<div class="card"><h2>Mes 7 derniers jours</h2><div style="display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px;align-items:end;height:110px">' + days.map(z => '<div style="display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:4px;height:100%"><div class="xs b">' + (z.w ? (z.w / 1000).toFixed(1).replace('.', ',') : '') + '</div><div style="width:100%;border-radius:6px 6px 2px 2px;background:' + (z.w >= C.goal * S.set.eauPct / 100 ? 'var(--eau)' : 'var(--eauFill)') + ';height:' + Math.max(2, Math.min(70, r(z.w / C.goal * 70))) + 'px"></div><div class="xs sb mut">' + SL.parse(z.d).toLocaleDateString('fr-FR', { weekday: 'narrow' }) + '</div></div>').join('') + '</div><div class="xs sb mut">En litres. Les jours où l\'objectif est atteint sont en couleur pleine.</div><button class="btn inv" data-a="fiche" data-id="eau">Pourquoi boire, vraiment ?</button></div>';
    return o;
  }

  function ageTxt(d) { const b = SL.parse(S.set.naissance), x = SL.parse(d); let m = (x.getFullYear() - b.getFullYear()) * 12 + x.getMonth() - b.getMonth(); if (x.getDate() < b.getDate()) m--; const ref = new Date(b.getFullYear(), b.getMonth() + m, b.getDate()), j = Math.round((x - ref) / 864e5); return (m ? m + ' mois' : '') + (m && j ? ' et ' : '') + (j || !m ? j + ' jour' + (j > 1 ? 's' : '') : ''); }
  function vLeo() {
    const G = S.growth, last = k => { for (let i = G.length - 1; i >= 0; i--) if (G[i][k]) return G[i]; return null; }, kind = sel.gk || 'kg';
    const lab = { kg: ['Poids', 'kg'], cm: ['Taille', 'cm'], pc: ['Tour de tête', 'cm'] };
    let o = '<div class="row">' + mascot(C.nuit ? 'dodo' : 'content', 56) + '<div class="grow"><h1>' + esc(S.set.bebe) + '</h1><div class="s sb mut">' + ageTxt(today) + '</div></div><button class="btn pri" data-a="growForm">' + ic('plus', 20) + 'Mesure</button></div>';
    o += '<div class="g2"><button class="btn big" data-a="go" data-v="sante">🩺 Sa santé</button><button class="btn big" data-a="go" data-v="repas">🥄 Ses repas</button></div>';
    o += recapAnnonce() + bibJournalCard() + santeCard() + rythmeCard(true) + recapsCard() + repasCard(false) + bibMomentsCard();
    o += '<div class="g3">' + ['kg', 'cm', 'pc'].map(k => { const l = last(k); return '<div class="card"><div class="xs sb mut">' + lab[k][0] + '</div><div class="mid">' + (l ? String(l[k]).replace('.', ',') + ' ' + lab[k][1] : '—') + '</div><div class="xs sb mut">' + (l ? fmtDate(l.d) : '') + '</div></div>'; }).join('') + '</div>';
    o += '<div class="card"><div class="tabs">' + ['kg', 'cm', 'pc'].map(k => '<button class="btn' + (k === kind ? ' on' : '') + '" data-a="gk" data-k="' + k + '">' + lab[k][0] + '</button>').join('') + '</div>' + chartGrow(kind, lab[kind]) + '<div class="xs sb mut">Zone colorée : repères de l\'OMS pour les garçons (du 3e au 97e percentile), pointillés : la médiane. C\'est le médecin qui interprète la courbe.</div></div>';
    const fs = S.feeds.slice().sort((a, b) => (a.d + a.t) < (b.d + b.t) ? 1 : -1).slice(0, 6);
    o += '<div class="card"><div class="row"><h2 class="grow">Tétées au sein</h2><button class="btn" data-a="feedForm">Noter</button></div>' + (fs.length ? fs.map(f => '<button class="li q" data-a="feedForm" data-id="' + f.id + '"><span class="grow"><span class="b">' + fmtDate(f.d) + ' à ' + f.t + '</span><br><span class="xs sb mut">' + (f.refus ? 'Il a refusé le sein' : (f.min ? f.min + ' min' : 'Tétée') + (f.cote ? ' · côté ' + f.cote : '')) + '</span></span>' + ic('crayon', 18) + '</button>').join('') : '<div class="mut sb">Aucune tétée notée.</div>') + '<button class="btn inv" data-a="fiche" data-id="refus">Il refuse le sein : que faire ?</button></div>';
    const bd = SL.bottlesDay(S, today);
    { const y = SL.day(D, SL.addDays(today, -1)), nuitF = C.x.feeds.filter(f => f.t < '08:00').concat(y.feeds.filter(f => f.t >= '21:00')), refus = nuitF.filter(f => f.refus).length;
      if (S.profil !== 'papa') o += '<div class="card"><div class="row"><div class="grow"><div class="s sb mut">Cette nuit</div><div class="b">' + (nuitF.length ? (nuitF.length - refus) + ' tétée' + (nuitF.length - refus > 1 ? 's' : '') + (refus ? ' · ' + refus + ' refus du sein' : '') : 'Rien de noté') + '</div></div><button class="btn" data-a="feedForm">Noter</button></div></div>'; }
    o += transCard();
    o += diversifCard();
    o += '<div class="card"><h2>Toutes les mesures</h2>' + (G.length ? G.slice().reverse().map(m => '<button class="li q" data-a="growForm" data-id="' + m.id + '"><span class="grow"><span class="b">' + fmtDate(m.d) + '</span> <span class="xs sb mut">' + ageTxt(m.d) + '</span><br><span class="s sb">' + [m.kg ? String(m.kg).replace('.', ',') + ' kg' : '', m.cm ? String(m.cm).replace('.', ',') + ' cm' : '', m.pc ? 'tête ' + String(m.pc).replace('.', ',') + ' cm' : ''].filter(Boolean).join(' · ') + '</span></span>' + ic('crayon', 18) + '</button>').join('') : '<div class="mut sb">Aucune mesure.</div>') + '</div>';
    return o;
  }
  /* ----- Ce que Léo a bu, jour par jour, comparé à la veille ----- */
  /* « aujourd'hui », « hier » ou « le lun. 7 déc. » : pour finir une phrase. */
  function leJour(d) { return d === today ? 'aujourd\'hui' : d === SL.addDays(today, -1) ? 'hier' : 'le ' + fmtDate(d); }
  function jourNom(d) { return d === today ? 'Aujourd\'hui' : d === SL.addDays(today, -1) ? 'Hier' : fmtDate(d); }
  function difChip(df, partiel) { if (df == null) return ''; const t = df > 0 ? '▲ +' + df + ' ml' : df < 0 ? '▼ ' + String(df).replace('-', '−') + ' ml' : '= pareil'; return '<span class="dif ' + (df > 0 ? 'up' : df < 0 ? 'down' : 'eq') + '" title="' + (partiel ? 'par rapport à hier à la même heure' : 'par rapport à la veille') + '">' + t + '</span>'; }
  function bibDetail(j) {
    const parts = []; if (j.matN) parts.push('Lait maternel ' + j.mat + ' ml (' + j.matN + ')'); for (const m in j.marques) parts.push(esc(m) + ' ' + j.marques[m].ml + ' ml (' + j.marques[m].n + ')'); if (j.tetees) parts.push(j.tetees + ' tétée' + (j.tetees > 1 ? 's' : ''));
    return parts.join(' · ');
  }
  /* Tout ce que Léo a bu et mangé, jour par jour : biberons, tétées et repas à la cuillère sur la même ligne de temps. Les saisies recopiées du cahier de la nounou sont repérées. */
  const nnChip = () => '<span class="chip nn" title="Recopié du cahier de la nounou">📒 cahier nounou</span>';
  function jnLigne(z) {
    const x = z.x, nn = (z.k === 'b' || z.k === 'r') && SL.estNounou(x), note = SL.noteSansNounou(x), st = nn ? ' style="border-left:3px dashed var(--line,#9AA5C4);padding-left:8px"' : '';
    if (z.k === 'b') return '<button class="li q" data-a="bibForm" data-id="' + x.id + '"' + st + '><span class="s sb mut" style="width:48px">' + esc(x.t) + '</span><span class="grow sb" style="text-align:left">🍼 ' + x.ml + ' ml · ' + (x.type === 'maternel' ? 'lait maternel' : esc(x.marque || 'lait infantile')) + (x.comp === 1 ? ' <span class="xs mut">· complément</span>' : '') + (nn ? ' ' + nnChip() : '') + (note ? '<br><span class="xs mut">' + esc(note) + '</span>' : '') + '</span>' + ic('crayon', 18) + '</button>';
    if (z.k === 'f') return '<button class="li q" data-a="feedForm" data-id="' + x.id + '"><span class="s sb mut" style="width:48px">' + esc(x.t) + '</span><span class="grow sb" style="text-align:left">🤱 ' + (x.refus ? 'A refusé le sein' : 'Tétée' + (x.min ? ' · ' + x.min + ' min' : '') + (x.cote ? ' · côté ' + esc(x.cote) : '')) + '</span>' + ic('crayon', 18) + '</button>';
    const q = SLR.qteTxt(x); return '<button class="li q" data-a="repasForm" data-id="' + x.id + '"' + st + '><span class="s sb mut" style="width:48px">' + esc(x.t || '') + '</span><span class="grow sb" style="text-align:left">🥄 ' + rpNoms(x) + (q ? ' <span class="xs mut">· ' + q + '</span>' : '') + (nn ? ' ' + nnChip() : '') + (note ? '<br><span class="xs mut">' + esc(note) + '</span>' : '') + '</span>' + ic('crayon', 18) + '</button>';
  }
  function bibJournalCard() {
    const J = SL.bibJournal(S, today, hm, sel.bjN || 7), B = esc(S.set.bebe);
    let o = '<div class="card" id="journalAlim"><div class="row"><div class="grow"><h2>Ce que ' + B + ' a bu et mangé</h2><div class="xs sb mut">Biberons, tétées et repas, jour par jour. En vert s\'il a bu plus que la veille, en rouge s\'il a bu moins. Touche un jour pour le détail.</div></div></div>' +
      '<div class="g2"><button class="btn" data-a="bibForm">🍼 Biberon</button><button class="btn" data-a="repasForm">🥄 Repas</button></div>' + ordBtn();
    if (!J.length) return o + '<div class="s sb mut">Aucun biberon noté pour l\'instant.</div></div>';
    o += J.map(j => { const ouvert = sel.bjOpen === j.d, jn = SL.journee(S, j.d), rp = jn.repas;
      return '<button class="li q" data-a="bjOpen" data-d="' + j.d + '" style="align-items:flex-start"><span class="grow" style="text-align:left"><span class="b">' + jourNom(j.d) + '</span>' + (jn.nounou ? ' <span class="chip nn">🏡 nounou</span>' : '') + '<br><span class="sb">🍼 ' + j.ml + ' ml en ' + j.prises + ' biberon' + (j.prises > 1 ? 's' : '') + (j.comp ? ' + ' + j.comp + ' complément' + (j.comp > 1 ? 's' : '') : '') + '</span>' +
        (rp.length ? '<br><span class="sb">🥄 ' + rp.length + ' repas : ' + rp.map(r => rpNoms(r) + (SLR.qteTxt(r) ? ' (' + SLR.qteTxt(r) + ')' : '')).join(', ') + '</span>' : '') +
        '<br><span class="xs sb mut">' + (bibDetail(j) || 'Rien de noté') + (j.partiel && j.ref != null ? '<br>Hier à la même heure : ' + j.ref + ' ml' : '') + '</span></span>' + difChip(j.diff, j.partiel) + '</button>' +
        (ouvert ? '<div style="padding:0 0 8px 8px">' + (jn.liste.length ? ord(jn.liste).map(jnLigne).join('') : '<div class="s sb mut">Rien de noté ce jour-là.</div>') +
          '<div class="row" style="gap:8px;align-items:center;margin-top:6px"><span class="xs sb mut grow">Chez la nounou ce jour-là ?</span><button class="chipb' + (jn.nounou ? ' on' : '') + '" data-a="garde" data-d="' + j.d + '" data-o="nounou">Oui</button><button class="chipb' + (!jn.nounou ? ' on' : '') + '" data-a="garde" data-d="' + j.d + '" data-o="maison">Non</button></div></div>' : ''); }).join('');
    return o + '<button class="btn" data-a="bjPlus">Voir plus de jours</button>' + nounouPlanning() + '</div>';
  }
  /* Les 7 prochains jours : chez la nounou ou à la maison, d'après le cycle 3-2-2-3 de Mathilde. Un toucher corrige un jour (congé, férié, vacances de la nounou). */
  function nounouPlanning() {
    if (!S.set.cycleNounou) return '';
    const J = []; for (let i = 0; i < 7; i++) J.push(SL.addDays(today, i));
    return '<div class="s b" style="margin-top:10px">📅 La semaine de ' + esc(S.set.bebe) + '</div><div class="row" style="gap:6px;flex-wrap:wrap">' + J.map(d => { const n = SL.nounouJour(S, d), g = SL.gardeJour(S, d);
      return '<button class="chipb' + (n ? ' on' : '') + '" data-a="garde" data-d="' + d + '" data-o="' + (n ? 'maison' : 'nounou') + '" style="font-size:12px;padding:6px 10px">' + SL.parse(d).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' }) + ' · ' + (n ? '🏡 nounou' : 'maison') + (g ? ' ✎' : '') + '</button>'; }).join('') +
      '</div><div class="xs sb mut">Calculé d\'après le cycle 3-2-2-3 de ' + esc(S.set.prenom || 'Mathilde') + ' et tes week-ends. Touche un jour pour le corriger (congé, férié, vacances de la nounou). <button class="btn ghost s" data-a="cycleDecale">Le cycle est décalé d\'une semaine</button></div>';
  }
  /* ----- À quel moment boit-il le plus ? (jours complets uniquement) ----- */
  function bibMomentsCard() {
    const nj = sel.bmN || 7, M = SL.bibMoments(S, today, nj), B = esc(S.set.bebe);
    let o = '<div class="card"><h2>À quel moment boit-il le plus ?</h2><div class="tabs">' + [7, 14, 30].map(n => '<button class="btn' + (n === nj ? ' on' : '') + '" data-a="bmN" data-n="' + n + '">' + n + ' derniers jours</button>').join('') + '</div>';
    if (M.jours < 2) return o + '<div class="s sb mut">Il faut au moins deux journées complètes de biberons notés pour calculer les moyennes.</div></div>';
    const mx = Math.max(...M.creneaux.map(c => c.parBib || 0));
    o += '<div class="s sb">Sur ' + M.jours + ' jours : <b>' + M.parJour + ' ml par jour</b> en moyenne, ' + M.parBib + ' ml par biberon, ' + String(M.bibParJour.toFixed(1)).replace('.', ',') + ' biberons par jour' + (M.ecart ? ', soit un biberon toutes les ' + dureeTxt(M.ecart) + ' environ' : '') + '.</div>';
    o += '<div class="col" style="gap:8px" role="table" aria-label="Quantité moyenne par biberon selon le moment">' + M.creneaux.map(c => '<div role="row"><div class="row" style="justify-content:space-between"><span class="s ' + (M.best === c ? 'b' : 'sb') + '" role="cell">' + c.nom + ' <span class="xs mut">(' + SL.fmtH(c.a) + '–' + SL.fmtH(c.z === '24:00' ? '00:00' : c.z) + ')</span></span><span class="s sb" role="cell">' + (c.parBib != null ? c.parBib + ' ml par biberon · ' + String(c.bibJour.toFixed(1)).replace('.', ',') + ' / jour' : '—') + '</span></div>' + (c.parBib ? '<div class="mbar' + (M.best === c ? '' : ' lo') + '" style="width:' + Math.max(3, Math.round(100 * c.parBib / mx)) + '%"></div>' : '') + '</div>').join('') + '</div>';
    if (M.best) o += '<div class="s sb">C\'est <b>' + M.best.nom.toLowerCase() + '</b> que ' + B + ' boit les plus gros biberons (' + M.best.parBib + ' ml en moyenne).</div>';
    return o + '<div class="xs sb mut">Calculé sur les jours complets, sans aujourd\'hui. Chaque biberon compte dans le moment où il a été donné.</div></div>';
  }
  /* ----- Dernier repas de bébé et rythme de la semaine ----- */
  function depuisTxt(m) { return m < 2 ? 'à l\'instant' : m < 60 ? 'il y a ' + m + ' min' : m < 24 * 60 ? 'il y a ' + dureeTxt(m) : 'il y a plus d\'un jour'; }
  function dernierRepasCard() {
    const R = SL.dernierRepas(S, today, hm), B = esc(S.set.bebe); if (!R) return '';
    const lt = [...new Set((R.laits || []).map(b => b.type === 'maternel' ? 'lait maternel' : 'lait infantile' + (b.marque ? ' ' + b.marque : '')))].join(' + '), quoi = R.k === 'b' ? 'biberon de ' + R.ml + ' ml' + (lt ? ' (' + esc(lt) + ')' : '') + (R.ml !== (R.x.ml || 0) ? ', avec le complément' : '') : R.k === 'f' ? 'tétée' : 'repas : ' + (window.SLR ? esc((R.x.al || []).map(SLR.nom).join(', ')) : 'à la cuillère');
    const quand = (R.d === today ? '' : R.d === SL.addDays(today, -1) ? 'hier ' : fmtDate(R.d) + ' ') + 'à ' + SL.fmtH(R.t);
    return '<button class="card" id="dernierRepas" data-a="go" data-v="leo" style="display:flex;flex-direction:row;align-items:center;justify-content:flex-start;padding:10px 14px;text-align:left;gap:12px;width:100%"><span style="font-size:22px" aria-hidden="true">' + (R.k === 'r' ? '🥄' : '🍼') + '</span><span class="grow"><span class="b">' + B + ' a mangé ' + depuisTxt(R.depuis) + '</span><br><span class="xs sb mut">' + quoi + ', fini ' + quand + '</span></span></button>';
  }
  const evolTxt = (a, b, unite, neutre) => { if (a == null || b == null) return ''; const d = a - b; if (Math.abs(d) < (unite === 'n' ? 0.3 : 10)) return '<span class="dif eq">≈</span>';
    const t = unite === 'min' ? dureeTxt(Math.abs(d)) : unite === 'ml' ? Math.abs(d) + ' ml' : String(Math.round(Math.abs(d) * 10) / 10).replace('.', ',');
    const pc = unite === 'ml' && b ? ' (' + (d > 0 ? '+' : '−') + Math.abs(Math.round(100 * d / b)) + ' %)' : '';
    return '<span class="dif ' + (neutre ? 'eq' : d > 0 ? 'up' : 'down') + '">' + (d > 0 ? '▲ +' : '▼ −') + t + pc + '</span>'; };
  const n1 = x => String(Math.round(x * 10) / 10).replace('.', ',');
  const posRep = (v, z) => v == null || !z ? null : v < z[0] ? 'moins' : v > z[1] ? 'plus' : 'dans';
  function rythmeCard(complet) {
    const Y = SL.rythme(S, today), a = Y.cette, b = Y.avant, Rp = SL.repereLait(S, today), B = esc(S.set.bebe);
    let o = '<div class="card" id="rythme"><div class="row"><div class="grow"><h2>Le rythme de ' + B + '</h2><div class="xs sb mut">7 derniers jours complets' + (b.nj >= 3 ? ', comparés aux 7 d\'avant' : '') + '</div></div></div>';
    if (a.nj < 3) return o + '<div class="s sb mut">Il faut au moins 3 journées de biberons notés pour calculer son rythme.</div></div>';
    const cmp = b.nj >= 3, lignes = [
      ['Biberons par jour', n1(a.prisesJour), cmp ? evolTxt(a.prisesJour, b.prisesJour, 'n', true) : ''],
      ['Un biberon toutes les', a.ecart ? dureeTxt(a.ecart) + ' <span class="xs mut">en journée</span>' : '—', cmp ? evolTxt(a.ecart, b.ecart, 'min', true) : ''],
      ['Lait par jour', a.mlJour + ' ml', cmp ? evolTxt(a.mlJour, b.mlJour, 'ml') : ''],
      ['Par biberon', a.mlPrise ? a.mlPrise + ' ml' : '—', cmp ? evolTxt(a.mlPrise, b.mlPrise, 'ml') : '']];
    if (complet) lignes.push(['Nuit sans biberon', a.nuit ? dureeTxt(a.nuit) : '—', cmp ? evolTxt(a.nuit, b.nuit, 'min', true) : '']);
    o += lignes.map(([t, v, d]) => '<div class="row" style="justify-content:space-between;padding:3px 0"><span class="s sb mut">' + t + '</span><span class="s b" style="text-align:right">' + v + ' ' + d + '</span></div>').join('');
    if (cmp) o += '<div class="s sb">' + (Math.abs(a.mlJour - b.mlJour) < 10 ? B + ' boit autant que la semaine d\'avant.' : B + ' boit <b>' + (a.mlJour > b.mlJour ? 'plus' : 'moins') + '</b> que la semaine d\'avant : ' + a.mlJour + ' ml par jour contre ' + b.mlJour + ' ml.') + '</div>';
    if (Rp) {
      const pP = posRep(a.prisesJour, Rp.prises), pJ = posRep(a.mlJour, Rp.jour), pB = posRep(a.mlPrise, Rp.parPrise), avis = [];
      if (pP === 'plus') avis.push(n1(a.prisesJour) + ' biberons par jour, c\'est un peu plus que le repère' + (pB === 'moins' ? ', avec des biberons plus petits (' + a.mlPrise + ' ml en moyenne)' : '') + '. Des biberons un peu plus gros espacent souvent les repas : c\'est bébé qui règle le rythme.');
      else if (pP === 'moins') avis.push('Un peu moins de biberons que le repère : sans souci si la courbe de poids suit.');
      else avis.push('Nombre de biberons : dans les repères.');
      if (pJ === 'plus') avis.push(a.mlJour + ' ml par jour, c\'est au-dessus du repère' + (Rp.appert && a.mlJour <= Rp.appert[1] ? ', mais dans ce qu\'on attend pour son poids (' + Rp.appert[0] + ' à ' + Rp.appert[1] + ' ml selon la règle d\'Appert)' : '') + '.');
      else if (pJ === 'moins') avis.push(a.mlJour + ' ml par jour, c\'est sous le repère : à signaler au médecin si sa courbe de poids ralentit.');
      else if (pJ === 'dans') avis.push('Lait par jour : dans les repères.');
      o += '<div class="card ' + (pP === 'dans' && pJ !== 'moins' && pJ !== 'plus' ? 'ok' : 'warm') + '" style="padding:10px 12px;margin-top:6px"><div class="xs b">Repère à ' + Rp.mois + ' mois</div><div class="s sb">' + Rp.prises[0] + ' à ' + Rp.prises[1] + ' biberons de ' + Rp.parPrise[0] + ' à ' + Rp.parPrise[1] + ' ml' + (Rp.jour ? ', environ ' + Rp.jour[0] + ' à ' + Rp.jour[1] + ' ml par jour' : '') + '.</div>' +
        (complet || pP !== 'dans' || (pJ && pJ !== 'dans') ? avis.map(t => '<div class="xs sb">• ' + esc(t) + '</div>').join('') : '') + '</div>';
    }
    if (complet) {
      const P = window.OMS ? SL.poidsOMS(S, window.OMS) : null;
      if (P) o += '<div class="s sb">Poids : <b>' + String(P.kg).replace('.', ',') + ' kg</b> le ' + fmtDate(P.d) + ', ' + ({ bas: 'sous les repères OMS : à vérifier avec le médecin', haut: 'au-dessus des repères OMS : à regarder avec le médecin', mediane: 'pile dans la moyenne OMS', sous: 'dans les repères OMS, un peu sous la moyenne', dessus: 'dans les repères OMS, un peu au-dessus de la moyenne' })[P.pos] + '.</div><div class="xs sb mut">La courbe de poids est le meilleur témoin qu\'il mange assez : les repères de biberons ne sont que des moyennes.</div>';
      else o += '<div class="xs sb mut">Ajoutez une pesée (bouton « Mesure ») pour voir où il se situe sur la courbe OMS.</div>';
      if (a.comp) o += '<div class="xs sb mut">' + a.biberons + ' biberons notés sur la semaine, dont ' + a.comp + ' complément' + (a.comp > 1 ? 's' : '') + ' (noté' + (a.comp > 1 ? 's' : '') + ' moins de ' + SL.COMP_MIN + ' min après un biberon) compté' + (a.comp > 1 ? 's' : '') + ' avec ce biberon.</div>';
      o += '<div class="xs sb mut">Sources : <a href="https://www.sante.fr/entre-0-et-4-mois-quels-sont-les-besoins-alimentaires-de-mon-bebe" target="_blank" rel="noopener">mpedia (pédiatres AFPA)</a>, guides PMI de Paris et d\'Alsace, courbes OMS.</div>';
    } else o += '<button class="btn" data-a="rythmeVoir">Détail et repères</button>';
    return o + '</div>';
  }
  /* ----- Récaps de Léo : chaque dimanche soir (la semaine) et à chaque mois-anniversaire (le mois) ----- */
  const dateCourte = d => SL.parse(d).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
  function recapPeriode(k, n) {
    if (k === 'm') { const [deb, fin] = SL.moisPeriode(S.set.naissance, n); return { k, n, deb, fin, titre: 'Le mois de ' + S.set.bebe + ' : ' + n + ' mois', sous: 'Du ' + dateCourte(deb) + ' au ' + dateCourte(fin) }; }
    const [deb, fin] = SL.semaineDe(n); return { k, n: deb, deb, fin, titre: 'La semaine de ' + S.set.bebe, sous: 'Du ' + dateCourte(deb) + ' au ' + dateCourte(fin) };
  }
  /* Le récap à proposer sur l'accueil : la semaine dès le dimanche 20 h (jusqu'au mardi), le mois le jour du mois-anniversaire (et 3 jours après). */
  function recapDispo() {
    const out = [], dow = SL.parse(today).getDay();
    if (window.SLE) for (let i = 0; i <= 3; i++) { const d = SL.addDays(today, -i), an = SLE.anniv(S.set.naissance, d); if (an && S.seen.recapM !== an) { out.push(recapPeriode('m', an)); break; } }
    const fin = dow === 0 ? (hm >= '20:00' ? today : null) : dow <= 2 ? SL.addDays(today, -dow) : null;
    if (fin) { const p = recapPeriode('s', fin); if (S.seen.recapS !== p.deb && SL.recap(S, p.deb, p.fin, window.OMS).lait.nj >= 2) out.push(p); }
    return out;
  }
  function recapAnnonce() {
    const L = recapDispo(); if (!L.length) return '';
    return L.map(p => '<div class="card acc" id="recapAnnonce_' + p.k + '"><div class="row"><div class="grow"><div class="s sb">' + (p.k === 'm' ? esc(S.set.bebe) + ' a ' + p.n + ' mois' : 'C\'est dimanche soir') + '</div><h2>' + (p.k === 'm' ? 'Le récap de son mois est prêt' : 'Le récap de la semaine de ' + esc(S.set.bebe) + ' est prêt') + '</h2></div><span style="font-size:26px" aria-hidden="true">' + (p.k === 'm' ? '🎂' : '📋') + '</span></div><button class="btn inv" data-a="recap" data-k="' + p.k + '" data-n="' + p.n + '">Voir le récap</button></div>').join('');
  }
  const pct = (a, b) => b ? Math.round(100 * a / b) : 0;
  function recapContenu(p) {
    const nom = id => window.SLR ? SLR.nom(id) : id, R = SL.recap(S, p.deb, p.fin, window.OMS, nom), B = esc(S.set.bebe), L = R.lait, Lp = R.laitAvant, cmp = Lp.nj >= Math.min(3, L.nj), mois = Math.floor(R.age);
    const per = p.k === 'm' ? 'le mois' : 'la semaine', perAv = p.k === 'm' ? 'le mois d\'avant' : 'la semaine d\'avant', txt = [];
    let o = '<div class="s sb mut">' + esc(p.sous) + '</div>';
    o += R.alertes.length ? '<div class="card warm" style="padding:10px 12px"><div class="b">À regarder</div>' + R.alertes.map(a => '<div class="s sb">• ' + esc(a) + '</div>').join('') + '<div class="xs sb mut">Ce sont des repères, pas un diagnostic. En cas de doute, le médecin ou la PMI.</div></div>' : '<div class="card ok" style="padding:10px 12px"><div class="b">Tout est dans les repères</div>' + R.bien.map(a => '<div class="xs sb">• ' + esc(a) + '</div>').join('') + '</div>';
    txt.push(p.titre + ' (' + p.sous.toLowerCase() + ')', R.alertes.length ? 'À regarder : ' + R.alertes.join(' ') : 'Tout est dans les repères.');
    const ligne = (t, v, d) => '<div class="row" style="justify-content:space-between;padding:3px 0"><span class="s sb mut">' + t + '</span><span class="s b" style="text-align:right">' + v + ' ' + (d || '') + '</span></div>';
    { /* L'évolution en bref : chaque chose notée, comparée à la période d'avant, en pourcentage. */
      const Bi = R.bilan, Ba = R.bilanAvant, gp0 = R.poids, ga = R.poidsAvant, ev = [], chip = (a, b) => { const v = SL.evolPct(a, b); return v == null ? '<span class="xs sb mut">nouveau</span>' : '<span class="dif ' + (Math.abs(v) < 3 ? 'eq">≈' : v > 0 ? 'up">▲ +' + v + ' %' : 'down">▼ −' + Math.abs(v) + ' %') + '</span>'; };
      if (L.nj) ev.push(['🍼 Lait bu par jour', L.mlJour + ' ml', cmp ? chip(L.mlJour, Lp.mlJour) : '']);
      if (gp0 && gp0.gJour != null) ev.push(['⚖️ Poids pris par jour', gp0.gJour + ' g', ga && ga.gJour != null ? chip(gp0.gJour, ga.gJour) : '']);
      if (Bi.repasN) ev.push(['🥄 Repas à la cuillère', (Bi.repasGJour ? '≈ ' + Bi.repasGJour + ' g par jour' : Bi.repasN + ' repas'), Ba.repasN ? chip(Bi.repasGJour || Bi.repasN, Ba.repasGJour || Ba.repasN) : '<span class="xs sb mut">nouveau</span>']);
      if (Bi.aliments) ev.push(['🥕 Aliments différents', String(Bi.aliments), Ba.aliments ? chip(Bi.aliments, Ba.aliments) : '']);
      if (Bi.tirMlJour != null) ev.push(['💧 Lait tiré par jour' + (S.set.prenom ? ' (' + esc(S.set.prenom) + ')' : ''), Bi.tirMlJour + ' ml', Ba.tirMlJour != null ? chip(Bi.tirMlJour, Ba.tirMlJour) : '']);
      if (Bi.teteesJour != null) ev.push(['🤱 Tétées par jour', n1(Bi.teteesJour), Ba.teteesJour != null ? chip(Bi.teteesJour, Ba.teteesJour) : '']);
      { const ef = SL.reglesEffet(S, D, p.deb, p.fin < today ? p.fin : SL.addDays(today, -1)); if (ef) ev.push(['🌸 Tirages pendant les règles', ef.pendant != null ? ef.pendant + ' ml par jour' : 'pas de tirage noté', ef.pct != null ? '<span class="dif ' + (ef.pct < 0 ? 'down">▼ −' + Math.abs(ef.pct) : 'up">▲ +' + ef.pct) + ' % vs autres jours</span>' : '']); }
      if (Bi.eauJour != null) ev.push(['🚰 Eau bue' + (S.set.prenom ? ' par ' + esc(S.set.prenom) : ''), SL.fmtL(Bi.eauJour) + ' par jour', Ba.eauJour != null ? chip(Bi.eauJour, Ba.eauJour) : '']);
      if (ev.length) { o += '<h2 style="margin-top:6px">📈 L\'évolution en bref</h2><div class="xs sb mut">Comparé ' + (p.k === 'm' ? 'au mois d\'avant' : 'à la semaine d\'avant') + '.</div>' + ev.map(e => ligne(e[0], e[1], e[2])).join('');
        txt.push('Évolution : ' + ev.map(e => e[0].replace(/^\S+ /, '') + ' ' + e[1].replace(/<[^>]+>/g, '') + (e[2] ? ' ' + e[2].replace(/<[^>]+>/g, '') : '')).join(' ; ') + '.'); }
    }
    o += '<h2 style="margin-top:6px">🍼 Le lait</h2>';
    if (L.nj) {
      o += ligne('Biberons par jour', n1(L.prisesJour), cmp ? evolTxt(L.prisesJour, Lp.prisesJour, 'n', true) : '') + ligne('Un biberon toutes les', L.ecart ? dureeTxt(L.ecart) + ' <span class="xs mut">en journée</span>' : '—', cmp ? evolTxt(L.ecart, Lp.ecart, 'min', true) : '') +
        ligne('Lait par jour', L.mlJour + ' ml', cmp ? evolTxt(L.mlJour, Lp.mlJour, 'ml') : '') + ligne('Par biberon', L.mlPrise ? L.mlPrise + ' ml' : '—', cmp ? evolTxt(L.mlPrise, Lp.mlPrise, 'ml') : '') + ligne('Nuit sans biberon', L.nuit ? dureeTxt(L.nuit) : '—', cmp ? evolTxt(L.nuit, Lp.nuit, 'min', true) : '') +
        ligne('Dont lait maternel', pct(L.mat, L.mlTot) + ' %');
      if (cmp) o += '<div class="s sb">' + (Math.abs(L.mlJour - Lp.mlJour) < 10 ? B + ' a bu autant que ' + perAv + '.' : B + ' a bu <b>' + (L.mlJour > Lp.mlJour ? 'plus' : 'moins') + '</b> que ' + perAv + ' : ' + L.mlJour + ' ml par jour contre ' + Lp.mlJour + ' ml.') + '</div>';
      if (R.repere) o += '<div class="xs sb mut">Repère à ' + R.repere.mois + ' mois : ' + R.repere.prises[0] + ' à ' + R.repere.prises[1] + ' biberons de ' + R.repere.parPrise[0] + ' à ' + R.repere.parPrise[1] + ' ml' + (R.repere.jour ? ', environ ' + R.repere.jour[0] + ' à ' + R.repere.jour[1] + ' ml par jour' : '') + '.</div>';
      txt.push('Lait : ' + n1(L.prisesJour) + ' biberons par jour, ' + L.mlJour + ' ml par jour' + (cmp ? ' (' + (L.mlJour >= Lp.mlJour ? '+' : '') + (L.mlJour - Lp.mlJour) + ' ml)' : '') + (L.ecart ? ', toutes les ' + dureeTxt(L.ecart) : '') + '.');
    } else o += '<div class="s sb mut">Aucun biberon noté sur ' + per + '.</div>';
    o += '<h2 style="margin-top:6px">⚖️ La croissance</h2>';
    const gp = R.poids;
    if (gp && gp.dernier) {
      o += '<div class="s sb">Dernier poids : <b>' + String(gp.dernier.kg).replace('.', ',') + ' kg</b> (' + dateCourte(gp.dernier.d) + ')' + (R.oms ? ', ' + ({ bas: 'sous les repères OMS', haut: 'au-dessus des repères OMS', mediane: 'pile dans la moyenne OMS', sous: 'dans les repères OMS, un peu sous la moyenne', dessus: 'dans les repères OMS, un peu au-dessus de la moyenne' })[R.oms.pos] : '') + '.</div>';
      if (gp.gJour != null) o += '<div class="s sb">Il a pris <b>' + Math.round((gp.dernier.kg - gp.avant.kg) * 1000) + ' g en ' + gp.jours + ' jours</b>, soit ' + gp.gJour + ' g par jour' + (gp.rep ? ' (repère à son âge : ' + (gp.rep[0] === gp.rep[1] ? 'environ ' + gp.rep[0] : gp.rep[0] + ' à ' + gp.rep[1]) + ' g par jour)' : '') + '.</div>';
      if (p.k === 'm') { const der = k => (S.growth || []).filter(g => g[k] && g.d <= p.fin).slice(-1)[0], t = der('cm'), pc = der('pc'); if (t || pc) o += '<div class="s sb">' + [t ? 'Taille : ' + String(t.cm).replace('.', ',') + ' cm' : '', pc ? 'tour de tête : ' + String(pc.pc).replace('.', ',') + ' cm' : ''].filter(Boolean).join(' · ') + '</div>'; }
      if (!R.mesures.length) o += '<div class="xs sb mut">Pas de pesée sur ' + per + '. Les premiers mois, une pesée par semaine suffit : pas tous les jours.</div>';
      txt.push('Poids : ' + String(gp.dernier.kg).replace('.', ',') + ' kg' + (gp.gJour != null ? ', +' + gp.gJour + ' g par jour' : '') + '.');
    } else o += '<div class="s sb mut">Aucune pesée notée. Ajoutez-en une (onglet ' + B + ', « Mesure ») pour suivre sa courbe.</div>';
    o += '<h2 style="margin-top:6px">🥄 Les repas</h2>';
    if (R.repas) { o += '<div class="s sb">' + R.repas + ' repas à la cuillère sur ' + R.joursRepas + ' jour' + (R.joursRepas > 1 ? 's' : '') + (R.bilan.repasG ? ', environ ' + R.bilan.repasG + ' g en tout' : '') + (R.bilanAvant.repasN ? ' (' + R.bilanAvant.repasN + ' repas ' + (p.k === 'm' ? 'le mois' : 'la semaine') + ' d\'avant)' : '') + '.' + (R.nouveaux.length ? ' Nouveautés : <b>' + esc(R.nouveaux.map(nom).join(', ')) + '</b>.' : '') + '</div>'; txt.push('Repas : ' + R.repas + (R.nouveaux.length ? ', nouveautés : ' + R.nouveaux.map(nom).join(', ') : '') + '.'); }
    else o += '<div class="s sb mut">' + (R.age >= 4 ? 'Pas de repas à la cuillère noté.' : 'Que du lait pour l\'instant : la diversification commence entre 4 et 6 mois.') + '</div>';
    if (R.bilan.vaccins.length || R.bilan.examens.length) { o += '<h2 style="margin-top:6px">🩺 La santé</h2>' + R.bilan.examens.map(x => '<div class="s sb">• ' + esc(x.type) + ' (' + dateCourte(x.d) + ')' + (x.note ? ' : ' + esc(x.note) : '') + '</div>').join('') + (R.bilan.vaccins.length ? '<div class="s sb">• Vaccins faits : ' + esc(R.bilan.vaccins.map(v => v.nom).join(', ')) + '.</div>' : ''); txt.push('Santé : ' + R.bilan.examens.map(x => x.type).concat(R.bilan.vaccins.map(v => 'vaccin ' + v.nom)).join(', ') + '.'); }
    if (R.eveil) { o += '<h2 style="margin-top:6px">🧸 L\'éveil</h2><div class="s sb">' + R.eveil + ' activité' + (R.eveil > 1 ? 's' : '') + ' notée' + (R.eveil > 1 ? 's' : '') + ' sur ' + R.eveilJours + ' jour' + (R.eveilJours > 1 ? 's' : '') + (R.routines ? ', routine du coucher ' + R.routines + ' soir' + (R.routines > 1 ? 's' : '') : '') + '.</div>'; }
    if (p.k === 'm') {
      const rp = window.SLE ? SLE.reperes(p.n) : null;
      if (rp) o += '<h2 style="margin-top:6px">🌱 Son développement</h2><div class="s sb">' + (rp.mois === p.n ? 'À ' + p.n + ' mois, la plupart des bébés :' : 'D\'ici ses ' + rp.mois + ' mois, la plupart des bébés :') + '</div>' + rp.liste.map(t => '<div class="s sb">• ' + esc(t) + '</div>').join('') + '<div class="xs sb mut">Repères des CDC américains. Si un repère manque à l\'âge indiqué, on en parle simplement au médecin.</div>';
      const suite = p.n < 4 ? ['Encore que du lait : la diversification commence entre 4 et 6 mois révolus.'] : p.n < 6 ? ['C\'est la fenêtre de la diversification (entre 4 et 6 mois révolus) : toutes les familles d\'aliments, allergènes compris (œuf, arachide, gluten…).', 'Le lait reste son aliment principal.'] : p.n < 8 ? ['À 6 mois révolus : lait 2e âge, au moins 500 ml par jour (sans dépasser 800 ml).', 'Viande, poisson ou œuf : 10 g par jour (2 cuillères à café).'] : p.n < 12 ? ['Avant 10 mois : passer aux petits morceaux fondants.', '4 repas par jour à heures régulières.'] : ['Entre 1 et 2 ans : 20 g de viande, poisson ou œuf par jour, lait de croissance.'];
      o += '<h2 style="margin-top:6px">➡️ Pour le mois qui vient</h2>' + suite.map(t => '<div class="s sb">• ' + esc(t) + '</div>').join('');
    }
    if (window.SLH) { const de = SL.addDays(p.fin, 1), a = p.k === 'm' ? SL.addDays(SL.moisAnniv(S.set.naissance, p.n + 1), 7) : SL.addDays(p.fin, 21), E = SLH.entre(S, today, SL.addDays(de, -45), a), R = SLH.prochains(S, today).retard;
      if (E.vaccins.length || E.examens.length || R.length) { o += '<h2 style="margin-top:6px">🩺 Les rendez-vous santé ' + (p.k === 'm' ? 'du mois qui vient' : 'des semaines qui viennent') + '</h2>' + R.map(v => '<div class="s b" style="color:var(--danger,#8C1D12)">• En retard : ' + esc(v.titre) + '</div>').join('') +
        E.examens.map(e => '<div class="s sb">• ' + esc(e.titre) + ', vers le ' + dMois(e.prevu) + '</div>').join('') + E.vaccins.map(v => '<div class="s sb">• Vaccin : ' + esc(v.titre) + ', vers le ' + dMois(v.prevu) + '</div>').join('') + '<div class="xs sb mut">Calendrier des vaccinations 2026. Pensez à prendre rendez-vous et, si le médecin l\'a prescrit, à passer chercher le vaccin à la pharmacie.</div>';
        txt.push('À venir : ' + E.examens.map(e => e.titre).concat(E.vaccins.map(v => 'vaccin ' + v.titre)).join(', ') + '.'); } }
    o += '<div class="xs sb mut">Repères : mpedia (pédiatres AFPA), Santé publique France, guides PMI, courbes et vitesses de croissance OMS.</div>';
    sel.recapTxt = txt.join('\n');
    return o;
  }
  function recapSheet(k, n) {
    const p = recapPeriode(k, k === 'm' ? Number(n) : n);
    if (k === 'm') S.seen.recapM = p.n; else S.seen.recapS = p.deb; saveLocal();
    sheet(head(esc(p.titre)) + recapContenu(p) + '<div class="g2"><button class="btn" data-a="recapPartage">Envoyer</button><button class="btn pri" data-a="close">Fermer</button></div>', 'recap');
  }
  function recapsCard() {
    const B = esc(S.set.bebe), sem = [], moisMax = window.SLE ? SLE.age(S.set.naissance, today) : 0; let [d] = SL.semaineDe(today);
    for (let i = 0; i < 6 && sem.length < 4; i++) { d = SL.addDays(d, -7); const p = recapPeriode('s', d); if (SL.recap(S, p.deb, p.fin, window.OMS).lait.nj) sem.push(p); }
    const mois = []; for (let n = moisMax; n >= 1 && mois.length < 6; n--) mois.push(n);
    if (!sem.length && !mois.length) return '';
    return '<div class="card" id="recaps"><h2>Les récaps de ' + B + '</h2><div class="xs sb mut">Chaque dimanche soir pour la semaine, et à chaque mois-anniversaire pour le mois.</div>' +
      (sem.length ? '<div class="s sb mut" style="margin-top:4px">Semaines</div><div class="row" style="flex-wrap:wrap;gap:6px">' + sem.map(p => '<button class="chipb" data-a="recap" data-k="s" data-n="' + p.deb + '">' + dateCourte(p.deb) + '</button>').join('') + '</div>' : '') +
      (mois.length ? '<div class="s sb mut" style="margin-top:4px">Mois</div><div class="row" style="flex-wrap:wrap;gap:6px">' + mois.map(n => '<button class="chipb" data-a="recap" data-k="m" data-n="' + n + '">' + n + ' mois</button>').join('') + '</div>' : '') + '</div>';
  }
  /* Ordre des saisies dans une journée : de la plus ancienne à la plus récente par défaut ; chaque téléphone peut choisir l'inverse (réglage propre à l'appareil). */
  const ord = l => S.set.ordreRecent ? l.slice().reverse() : l;
  const ordBtn = () => '<div class="row" style="gap:6px;align-items:center;flex-wrap:wrap;margin:4px 0"><span class="xs sb mut">Ordre dans la journée :</span><button class="chipb' + (S.set.ordreRecent ? '' : ' on') + '" data-a="ordre" data-o="0">Du matin au soir</button><button class="chipb' + (S.set.ordreRecent ? ' on' : '') + '" data-a="ordre" data-o="1">Le plus récent en haut</button></div>';
  /* ----- Règles : un suivi qui ne demande presque rien. L'appli pose la question quand le tirage baisse ou quand les règles sont attendues ; un toucher suffit. ----- */
  function reglesQuestion(accueil) {
    if (S.profil === 'papa' || !S.set.suiviRegles) return '';
    const en = SL.reglesJour(S, today);
    if (en) { if (accueil) return ''; const j = SL.diffDays(en.d, today) + 1;
      return '<div class="card" id="reglesEn" style="padding:12px 14px"><div class="row" style="gap:12px"><span style="font-size:22px" aria-hidden="true">🌸</span><div class="grow"><div class="b">Règles, jour ' + j + '</div><div class="xs sb mut">Le lait peut baisser quelques jours, c\'est fréquent et ça remonte ensuite. Continue tes tirages comme d\'habitude.</div></div>' +
        (en.f ? '' : '<button class="btn s" data-a="rgFin">Terminées</button>') + '</div></div>'; }
    if ((S.seen.reglesQ || '') >= SL.addDays(today, -3)) return '';
    const b = SL.baisseTirage(S, D, today), pr = SL.reglesProchaines(S), proche = pr && Math.abs(SL.diffDays(pr, today)) <= 3;
    if (!b && !proche) return '';
    return '<div class="card" id="reglesQ" style="padding:12px 14px"><div class="row" style="gap:12px;align-items:flex-start"><span style="font-size:22px" aria-hidden="true">🌸</span><div class="grow"><div class="b">' +
      (b ? 'Hier, ton lait a baissé (' + b.ml + ' ml, ' + b.pct + ' % par rapport à la semaine). Tu as tes règles ?' : 'Tes règles pourraient arriver ces jours-ci. Elles ont commencé ?') +
      '</div><div class="xs sb mut">Ça aide l\'appli à expliquer les baisses de lait.</div></div></div><div class="g3"><button class="btn" data-a="rgOui" data-j="0">Oui, aujourd\'hui</button><button class="btn" data-a="rgOui" data-j="1">Oui, hier</button><button class="btn ghost" data-a="rgNon">Non</button></div></div>';
  }
  function reglesCard() {
    if (!S.set.suiviRegles) return S.profil === 'papa' ? '' : '<div class="card"><div class="row"><div class="grow"><h2>Suivi des règles</h2><div class="xs sb mut">Les règles peuvent faire baisser le lait quelques jours. L\'appli te pose la question seulement si ton tirage baisse ou si elles sont attendues.</div></div><button class="btn" data-a="rgActive">Activer</button></div></div>';
    const L = SL.reglesListe(S).reverse(), pr = SL.reglesProchaines(S), cy = SL.reglesCycle(S), eff = L.length ? SL.reglesEffet(S, D, SL.addDays(L[Math.min(L.length - 1, 5)].d, -14), SL.addDays(today, -1)) : null;
    let o = '<div class="card" id="reglesCard"><div class="row"><h2 class="grow">Règles</h2>' + (S.profil === 'papa' ? '' : '<button class="btn" data-a="rgForm">' + ic('plus', 18) + 'Noter</button>') + '</div>';
    if (pr && !SL.reglesJour(S, today)) o += '<div class="s sb">Prochaines vers le <b>' + dMois(pr) + '</b> <span class="xs mut">(' + (cy.connu ? 'cycle moyen de ' + cy.jours + ' jours' : 'estimation sur 28 jours, à affiner') + ')</span></div>';
    if (eff && eff.pct != null) o += '<div class="s sb">Pendant les règles : ' + eff.pendant + ' ml par jour, contre ' + eff.autres + ' ml les autres jours (' + (eff.pct > 0 ? '+' : '') + eff.pct + ' %).</div>';
    const papa = S.profil === 'papa';
    o += L.slice(0, 6).map(p => (papa ? '<div class="li">' : '<button class="li q" data-a="rgForm" data-id="' + p.id + '">') + '<span class="grow sb" style="text-align:left">Du ' + dMois(p.d) + ' au ' + dMois(SL.reglesFin(p)) + (p.f ? '' : ' <span class="xs mut">(fin estimée)</span>') + '</span>' + (papa ? '</div>' : ic('crayon', 18) + '</button>')).join('');
    return o + '<div class="xs sb mut">Après une naissance, les premiers cycles sont souvent irréguliers : l\'estimation s\'affine à chaque fois.' + (S.profil === 'papa' ? '' : '</div><button class="btn ghost s" data-a="rgDesactive">Ne plus suivre les règles</button><div>') + '</div></div>';
  }
  function rgForm(id) {
    const p = id ? (S.regles || []).find(z => z.id === id) : null;
    sheet(head(p ? 'Modifier les règles' : 'Règles commencées') + '<input type="hidden" id="rg_id" value="' + (id || '') + '">' + fld('Premier jour', 'rg_d', p ? p.d : today, 'date') + fld('Dernier jour (laisse vide si elles durent encore)', 'rg_f', p && p.f ? p.f : '', 'date') +
      '<button class="btn pri big" data-a="rgSave">Enregistrer</button>' + (p ? '<button class="btn ghost" data-a="rgDel" data-id="' + p.id + '">Supprimer</button>' : ''), 'rg');
  }
  /* ----- Santé de Léo : vaccins, examens, rendez-vous à venir (calendrier des vaccinations 2026) ----- */
  const dLong = d => SL.parse(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  const dMois = d => SL.parse(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
  function rdvLignes(P, max) {
    const L = P.vaccins.map(v => ({ d: v.prevu, t: '💉 ' + v.titre })).concat(P.examens.map(e => ({ d: e.prevu, t: '🩺 ' + e.titre }))).sort((a, b) => a.d < b.d ? -1 : 1).slice(0, max || 99);
    return L.map(x => '<div class="li"><span class="s sb" style="width:104px;white-space:nowrap">' + (x.d < today ? '<b>à faire</b>' : 'vers le ' + SL.parse(x.d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })) + '</span><span class="grow s sb">' + esc(x.t) + '</span></div>').join('');
  }
  function santeCard() {
    if (!window.SLH) return ''; const P = SLH.prochains(S, today), B = esc(S.set.bebe), nv = (S.vaccins || []).length;
    return '<div class="card" id="santeCard"><div class="row"><div class="grow"><h2>La santé de ' + B + '</h2><div class="xs sb mut">' + nv + ' injection' + (nv > 1 ? 's' : '') + ' notée' + (nv > 1 ? 's' : '') + ' · ' + (S.examens || []).length + ' examens et consultations</div></div><span style="font-size:24px" aria-hidden="true">🩺</span></div>' +
      (P.retard.length ? '<div class="s b" style="color:var(--danger,#8C1D12)">En retard sur le calendrier : ' + esc(P.retard.map(v => v.titre).join(', ')) + '. À voir avec le médecin.</div>' : '') +
      '<div class="s sb mut">Prochains rendez-vous</div>' + rdvLignes(P, 3) + '<button class="btn" data-a="go" data-v="sante">Vaccins, examens et calendrier</button></div>';
  }
  /* Accueil : petit rappel dans les 3 semaines avant l'âge d'un vaccin ou d'un examen. L'appli ne connaît pas les rendez-vous : elle dit ce qui est prévu au prochain. */
  function santeRappel() {
    if (!window.SLH || !(S.vaccins || []).length || (S.seen.santeVu || '') === today) return ''; const P = SLH.entre(S, today, SL.addDays(today, -45), SL.addDays(today, 21)), R = SLH.prochains(S, today).retard; if (!P.vaccins.length && !P.examens.length && !R.length) return '';
    const vac = R.concat(P.vaccins).map(v => v.titre), ex = P.examens[0], quand = ex ? (ex.prevu <= today ? 'dès que possible' : 'vers le ' + dMois(ex.prevu)) : '';
    return '<div class="card" id="santeRappel" style="padding:12px 14px"><div class="row" style="align-items:flex-start;gap:12px"><span style="font-size:22px" aria-hidden="true">🩺</span><div class="grow"><div class="b">Au prochain rendez-vous chez le pédiatre</div><div class="s sb">' +
      (ex ? esc(ex.titre) + ' ' + quand + '. ' : '') + (vac.length ? 'Vaccin' + (vac.length > 1 ? 's' : '') + ' prévu' + (vac.length > 1 ? 's' : '') + ' à cet âge : ' + esc(vac.join(', ')) + '.' : 'Pas de vaccin prévu à cet âge.') + '</div><div class="xs sb mut">Pas sûrs ? Demandez au pédiatre si c\'est à faire maintenant. S\'il prescrit un vaccin, pensez à le prendre à la pharmacie avant.</div></div></div>' +
      '<div class="g2"><button class="btn" data-a="go" data-v="sante">Voir la santé</button><button class="btn ghost" data-a="santeVu">Masquer aujourd\'hui</button></div></div>';
  }
  function vSante() {
    const B = esc(S.set.bebe), P = SLH.prochains(S, today), V = (S.vaccins || []).slice().sort((a, b) => a.d < b.d ? 1 : -1), X = (S.examens || []).slice().sort((a, b) => a.d < b.d ? 1 : -1);
    let o = '<div class="row"><button class="ib" data-a="go" data-v="leo" aria-label="Retour">' + ic('retour') + '</button><div class="grow"><h1>Santé de ' + B + '</h1><div class="s sb mut">Le carnet de santé, toujours dans la poche</div></div></div>';
    o += '<div class="card"><h2>À venir</h2>' + (P.retard.length ? '<div class="s b" style="color:var(--danger,#8C1D12)">En retard : ' + esc(P.retard.map(v => v.titre).join(', ')) + '</div>' : '') + rdvLignes(P, 8) +
      '<div class="xs sb mut">Dates indicatives, à l\'âge prévu par le calendrier des vaccinations 2026. Le médecin peut les décaler : c\'est normal.</div></div>';
    { const G = S.growth, last = k => { for (let i = G.length - 1; i >= 0; i--) if (G[i][k]) return G[i]; return null; }, P2 = window.OMS ? SL.poidsOMS(S, window.OMS) : null, pos = P2 ? { bas: 'sous la zone habituelle : à voir avec le pédiatre', haut: 'au-dessus de la zone habituelle : à voir avec le pédiatre', mediane: 'pile dans la moyenne', sous: 'dans la norme, un peu sous la moyenne', dessus: 'dans la norme, un peu au-dessus de la moyenne' }[P2.pos] : '';
      o += '<div class="card"><div class="row"><h2 class="grow">Ses mesures</h2><button class="btn pri" data-a="growForm">' + ic('plus', 18) + 'Mesure</button></div><div class="g3">' + [['kg', 'Poids', 'kg'], ['cm', 'Taille', 'cm'], ['pc', 'Tour de tête', 'cm']].map(([k, l, u]) => { const m = last(k); return '<div><div class="xs sb mut">' + l + '</div><div class="b">' + (m ? String(m[k]).replace('.', ',') + ' ' + u : '—') + '</div><div class="xs sb mut">' + (m ? SL.parse(m.d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) : '') + '</div></div>'; }).join('') + '</div>' +
        (pos ? '<div class="s sb">Poids : ' + pos + ' (courbes OMS).</div>' : '') + '<button class="btn ghost s" data-a="go" data-v="leo">Voir les courbes</button></div>'; }
    o += '<div class="g2"><button class="btn pri" data-a="vacForm">Ajouter un vaccin</button><button class="btn" data-a="exForm">Ajouter un examen</button></div>';
    const parDate = {}; V.forEach(v => (parDate[v.d] = parDate[v.d] || []).push(v));
    o += '<div class="card"><h2>Vaccins et injections</h2>' + (V.length ? Object.keys(parDate).sort().reverse().map(d => '<div class="s b" style="margin-top:6px">' + dLong(d) + '</div>' + parDate[d].map(v => '<button class="li q" data-a="vacForm" data-id="' + v.id + '"><span class="grow" style="text-align:left"><span class="b">' + esc(v.nom) + '</span> <span class="xs sb mut">· ' + esc(SLH.groupe(v.nom) !== v.nom ? SLH.maladies(v.nom) : '') + '</span><br><span class="xs sb mut">' + [v.lot ? 'lot ' + esc(v.lot) : '', v.par ? esc(v.par) : ''].filter(Boolean).join(' · ') + '</span></span>' + ic('crayon', 18) + '</button>').join('')).join('') : '<div class="s sb mut">Aucun vaccin noté.</div>') + '</div>';
    o += '<div class="card"><h2>Examens et consultations</h2>' + (X.length ? X.map(x => { const ouv = sel.exOpen === x.id, m = [x.kg ? String(x.kg).replace('.', ',') + ' kg' : '', x.cm ? String(x.cm).replace('.', ',') + ' cm' : '', x.pc ? 'PC ' + String(x.pc).replace('.', ',') + ' cm' : ''].filter(Boolean).join(' · ');
      return '<button class="li q" data-a="exOpen" data-id="' + x.id + '" style="align-items:flex-start"><span class="s sb mut" style="width:62px">' + SL.parse(x.d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) + '</span><span class="grow" style="text-align:left"><span class="b">' + esc(x.type) + '</span>' + (m ? '<br><span class="xs sb mut">' + m + '</span>' : '') + (ouv && x.par ? '<br><span class="xs sb">' + esc(x.par) + '</span>' : '') + (ouv && x.note ? '<br><span class="s sb">' + esc(x.note) + '</span>' : '') + '</span><span class="xs sb mut">' + (x.note ? (ouv ? '▲' : '▼') : '') + '</span></button>' + (ouv ? '<button class="btn ghost s" data-a="exForm" data-id="' + x.id + '">Modifier</button>' : ''); }).join('') : '<div class="s sb mut">Aucun examen noté.</div>') + '</div>';
    return o + '<div class="xs sb mut">Calendrier : ministère de la Santé et Santé publique France (calendrier des vaccinations 2026), examens obligatoires de l\'agenda Mon espace santé. Ces repères ne remplacent pas l\'avis du médecin.</div>';
  }
  function vacForm(id) {
    const v = id ? (S.vaccins || []).find(z => z.id === id) : null, noms = ['Vaxelis', 'Vaxneuvance', 'Bexsero', 'Nimenrix', 'Rotarix', 'Beyfortus', 'M-M-RVaxpro', 'Priorix'];
    sheet(head(v ? 'Modifier le vaccin' : 'Ajouter un vaccin') + '<input type="hidden" id="v_id" value="' + (id || '') + '">' + fld('Date', 'v_d', v ? v.d : today, 'date') +
      '<div class="f">Vaccin<div class="row" style="flex-wrap:wrap;gap:6px">' + noms.map(n => '<button class="chipb' + (v && v.nom === n ? ' on' : '') + '" data-a="vacNom" data-n="' + n + '">' + n + '</button>').join('') + '</div></div>' + fld('Nom (si un autre)', 'v_nom', v ? v.nom : '', 'text') + fld('Lot (sur l\'étiquette)', 'v_lot', v ? v.lot || '' : '', 'text') + fld('Médecin', 'v_par', v ? v.par || '' : ((S.vaccins || []).slice(-1)[0] || {}).par || '', 'text') +
      '<button class="btn pri big" data-a="vacSave">Enregistrer</button>' + (v ? '<button class="btn ghost" data-a="vacDel" data-id="' + v.id + '">Supprimer</button>' : ''), 'vac');
  }
  function exForm(id) {
    const x = id ? (S.examens || []).find(z => z.id === id) : null, P = SLH.prochains(S, today), types = [...new Set((P.examens[0] ? [P.examens[0].titre] : []).concat(['Consultation', 'Urgences']))];
    sheet(head(x ? 'Modifier l\'examen' : 'Ajouter un examen') + '<input type="hidden" id="x_id" value="' + (id || '') + '">' + fld('Date', 'x_d', x ? x.d : today, 'date') +
      '<div class="f">Type<div class="row" style="flex-wrap:wrap;gap:6px">' + types.map(t => '<button class="chipb' + (x && x.type === t ? ' on' : '') + '" data-a="exType" data-t="' + esc(t) + '">' + esc(t) + '</button>').join('') + '</div></div>' + fld('Intitulé', 'x_type', x ? x.type : (P.examens[0] ? P.examens[0].titre : 'Consultation'), 'text') +
      '<div class="g3">' + fld('Poids (kg)', 'x_kg', x && x.kg ? x.kg : '', 'text', 'inputmode="decimal"') + fld('Taille (cm)', 'x_cm', x && x.cm ? x.cm : '', 'text', 'inputmode="decimal"') + fld('Tour de tête', 'x_pc', x && x.pc ? x.pc : '', 'text', 'inputmode="decimal"') + '</div>' +
      fld('Médecin', 'x_par', x ? x.par || '' : '', 'text') + fld('Ce qu\'a dit le médecin', 'x_note', x ? x.note || '' : '', 'text') +
      '<button class="btn pri big" data-a="exSave">Enregistrer</button>' + (x ? '<button class="btn ghost" data-a="exDel" data-id="' + x.id + '">Supprimer</button>' : ''), 'ex');
  }
  /* Import du carnet de santé (fait une seule fois) : n'ajoute que ce qui manque, ne remplace rien. */
  function importCarnet(c) {
    let n = 0; const cle = o => o.d + '|' + (o.nom || o.type || '');
    for (const [k, l] of [['vaccins', c.vaccins || []], ['examens', c.examens || []]]) { if (!S[k]) S[k] = []; const vus = new Set(S[k].map(cle)); for (const o of l) if (!vus.has(cle(o))) { S[k].push(Object.assign({ id: SL.uid(), by: S.profil }, o)); vus.add(cle(o)); n++; } }
    for (const g of c.growth || []) { const m = S.growth.find(z => z.d === g.d); if (m) { for (const k of ['kg', 'cm', 'pc']) if (g[k] != null && m[k] == null) { m[k] = g[k]; n++; } } else { S.growth.push(Object.assign({ id: SL.uid() }, g)); n++; } }
    S.growth.sort((a, b) => a.d < b.d ? -1 : 1); commit(); return n;
  }
  /* ----- Repas de Léo : la diversification (aliments goûtés, quantités, recettes, repères) ----- */
  const ACC = [[1, '😋', 'Il a aimé'], [2, '😐', 'Bof'], [3, '🙅', 'Il a refusé']];
  const REACT = ['Rougeurs autour de la bouche', 'Plaques ou boutons', 'Vomissement', 'Diarrhée', 'Constipation', 'Gonflement des lèvres ou du visage', 'Toux ou gêne pour respirer'];
  const GRAVE = ['Gonflement des lèvres ou du visage', 'Toux ou gêne pour respirer'];
  function rpNoms(r) { return (r.al || []).map(id => esc(SLR.nom(id))).join(', '); }
  function rpLigne(r, edit) {
    const nv = SLR.nouveaux(S, r), a = ACC.find(z => z[0] === r.acc), q = SLR.qteTxt(r), src = r.src === 'maison' ? 'fait maison' : r.src === 'pot' ? (r.marque ? esc(r.marque) : 'petit pot') : '';
    const det = [q, src, r.by ? 'noté par ' + qui(r.by) : ''].filter(Boolean).join(' · ');
    return '<' + (edit ? 'button class="li q" data-a="repasForm" data-id="' + r.id + '"' : 'div class="li"') + ' style="align-items:flex-start"><span class="s sb mut" style="width:48px">' + esc(r.t || '') + '</span><span class="grow" style="text-align:left"><span class="b">' + rpNoms(r) + '</span>' + (nv.length ? ' <span class="chip nouv">Nouveau</span>' : '') + (a ? ' <span title="' + a[2] + '">' + a[1] + '</span>' : '') +
      (det ? '<br><span class="xs sb mut">' + det + '</span>' : '') + ((r.react || []).length ? '<br><span class="xs b" style="color:var(--danger,#8C1D12)">Réaction : ' + r.react.map(esc).join(', ') + '</span>' : '') + (SL.estNounou(r) ? ' ' + nnChip() : '') + (SL.noteSansNounou(r) ? '<br><span class="xs sb mut">' + esc(SL.noteSansNounou(r)) + '</span>' : '') + '</span>' + (edit ? ic('crayon', 18) + '</button>' : '</div>');
  }
  /* Carte de l'onglet Léo (complète) ou de l'accueil (seulement une fois la diversification commencée). */
  function repasCard(accueil) {
    if (!window.SLR) return ''; const L = S.repas || [], B = esc(S.set.bebe);
    if (!L.length) return accueil ? '' : '<div class="card"><div class="row"><div class="grow"><h2>Repas de ' + B + '</h2><div class="s sb mut">Chaque cuillère compte : notez ce qu\'il goûte, la quantité, s\'il a aimé. L\'appli tient la liste de ce qui reste à découvrir.</div></div><button class="btn pri" data-a="repasForm">Noter</button></div><button class="btn" data-a="go" data-v="repas">Aliments, recettes et repères</button></div>';
    const jr = ord(SLR.jour(S, today)), g = SLR.gouts(S), nb = Object.keys(g).filter(id => (SLR.par(id) || {}).f !== 'mg').length;
    let o = '<div class="card"><div class="row"><div class="grow"><h2>Repas de ' + B + '</h2><div class="xs sb mut">' + nb + ' aliment' + (nb > 1 ? 's' : '') + ' goûté' + (nb > 1 ? 's' : '') + ' depuis ' + leJour(SLR.debut(S)) + '</div></div><button class="btn pri" data-a="repasForm">Noter</button></div>';
    o += '<div class="s sb mut">Aujourd\'hui</div>' + (jr.length ? jr.map(r => rpLigne(r, true)).join('') : '<div class="s sb mut">Rien de noté pour l\'instant.</div>');
    if (!accueil) { const jours = [...new Set(L.map(r => r.d).filter(d => d < today))].sort().reverse().slice(0, 3);
      for (const d of jours) o += '<div class="s sb mut" style="margin-top:6px">' + jourNom(d) + '</div>' + ord(SLR.jour(S, d)).map(r => rpLigne(r, true)).join(''); }
    const vite = SLR.stock(S, today).filter(c => c.etat !== 'ok');
    if (vite.length) o += '<div class="s sb" style="color:var(--danger,#8C1D12)">🧊 À utiliser en premier : ' + vite.map(c => esc(c.al.map(SLR.nom).join(' + ')) + ' (' + c.n + ', ' + (c.etat === 'perime' ? 'trop ancien' : 'avant le ' + fmtDate(c.lim)) + ')').join(', ') + '</div>';
    const id = SLR.idee(S, today);
    if (id && !accueil) o += '<div class="s sb">Idée pour la suite : <b>' + esc(id.nom) + '</b>' + (id.x ? ' (' + esc(id.x.replace(/\.$/, '').toLowerCase()) + ')' : '') + '.</div>';
    return o + '<button class="btn" data-a="go" data-v="repas">' + (accueil ? 'Journal, courses et recettes' : 'Tout voir : courses, aliments, recettes') + '</button></div>';
  }
  function vRepas() {
    const B = esc(S.set.bebe), tab = sel.rpTab || 'journal', mois = window.SLE ? SLE.age(S.set.naissance, today) : 4;
    let o = '<div class="row"><button class="ib" data-a="go" data-v="leo" aria-label="Retour">' + ic('retour') + '</button><div class="grow"><h1>Repas de ' + B + '</h1><div class="s sb mut">La diversification, cuillère après cuillère</div></div></div><button class="btn pri big" data-a="repasForm">' + ic('plus', 20) + 'Noter un repas</button>';
    o += '<div class="tabs" style="flex-wrap:wrap">' + [['journal', 'Journal'], ['courses', 'Courses'], ['aliments', 'Aliments'], ['allergenes', 'Allergènes'], ['recettes', 'Recettes'], ['reperes', 'Repères']].map(([k, t]) => '<button class="btn' + (k === tab ? ' on' : '') + '" data-a="rpTab" data-t="' + k + '">' + t + '</button>').join('') + '</div>';
    if (tab === 'journal') {
      const jours = [...new Set((S.repas || []).map(r => r.d))].sort().reverse(), n = sel.rpJ || 14;
      if (!jours.length) return o + '<div class="card"><div class="s sb mut">Aucun repas noté pour l\'instant. Le premier : appuyez sur « Noter un repas ».</div></div>';
      o += jours.slice(0, n).map(d => { const l = ord(SLR.jour(S, d)), nv = l.reduce((k, r) => k + SLR.nouveaux(S, r).length, 0);
        return '<div class="card"><div class="row"><h2 class="grow">' + jourNom(d) + '</h2><span class="xs sb mut">' + l.length + ' repas' + (nv ? ' · ' + nv + ' nouveauté' + (nv > 1 ? 's' : '') : '') + '</span></div>' + l.map(r => rpLigne(r, true)).join('') + '</div>'; }).join('');
      return o + (jours.length > n ? '<button class="btn" data-a="rpJ">Voir plus de jours</button>' : '');
    }
    if (tab === 'aliments') {
      const P = SLR.progres(S), id = SLR.idee(S, today);
      if (id) o += '<div class="card warm"><div class="s sb mut">Idée pour le prochain aliment</div><h2>' + esc(id.nom) + '</h2>' + (id.x ? '<div class="s sb">' + esc(id.x) + '</div>' : '') + '<div class="g2">' + (id.recette ? '<button class="btn" data-a="rcVoir" data-id="' + id.recette.id + '">La recette</button>' : '') + '<button class="btn inv" data-a="repasForm" data-al="' + id.id + '">Noter ce repas</button></div></div>';
      o += '<div class="xs sb mut">Touchez un aliment pour noter un repas avec. Un aliment refusé n\'est pas un échec : il faut parfois le proposer de nombreuses fois avant qu\'il l\'accepte.</div>';
      o += P.map(p => { const pc = Math.round(100 * p.faits / p.total);
        return '<div class="card"><div class="row"><h2 class="grow">' + p.ic + ' ' + esc(p.nom) + '</h2><span class="s b">' + p.faits + ' / ' + p.total + '</span></div><div class="bar"><i style="width:' + pc + '%"></i></div>' +
          '<div class="row" style="flex-wrap:wrap;gap:6px">' + p.liste.map(a => { const z = a.g, ac = z && ACC.find(k => k[0] === z.acc);
            return '<button class="chipb' + (z ? ' on' : '') + '" data-a="repasForm" data-al="' + esc(a.id) + '" title="' + (z ? 'Goûté ' + z.n + ' fois, la dernière ' + leJour(z.dernier) : 'Pas encore goûté') + '">' + (z ? '✓ ' : '') + esc(a.nom) + (z && z.n > 1 ? ' ×' + z.n : '') + (ac ? ' ' + ac[1] : '') + (z && z.react ? ' ⚠' : '') + '</button>'; }).join('') + '</div></div>'; }).join('');
      return o + '<div class="xs sb mut">✓ déjà goûté · ×3 nombre de fois · ⚠ une réaction a été notée.</div>';
    }
    if (tab === 'allergenes') {
      o += '<div class="card"><div class="s sb">Les aliments qui peuvent donner des allergies (œuf, arachide, gluten, poisson, fruits à coque…) se proposent dès le début de la diversification, entre 4 et 6 mois, comme les autres. Les introduire tôt aide à prévenir les allergies. Une fois introduits, on continue à en donner régulièrement.</div><div class="xs sb mut">Si votre bébé a un eczéma sévère ou a déjà fait une réaction allergique, demandez d\'abord l\'avis de votre médecin.</div></div>';
      o += '<div class="card">' + SLR.allergenes(S).map(a => '<div class="li"><span class="grow"><span class="b">' + esc(a.nom) + '</span><br><span class="xs sb mut">' + (a.n ? 'Goûté ' + a.n + ' fois, la dernière ' + leJour(a.dernier) + (a.dernier < SL.addDays(today, -7) ? ' · à reproposer' : '') : 'Pas encore goûté') + '</span></span>' + (a.react ? '<span class="dif down">réaction notée</span>' : a.n ? '<span class="dif up">✓</span>' : '<button class="btn ghost s" data-a="repasForm" data-al="' + a.al[0] + '">Noter</button>') + '</div>').join('') + '</div>';
      return o + '<div class="card warm"><div class="b">Une réaction ?</div><div class="s sb">Gonflement des lèvres ou du visage, gêne pour respirer, toux brutale, malaise, pâleur : <b>appelez le 15 (ou le 112) tout de suite</b>. Rougeurs légères autour de la bouche, boutons, vomissement ou diarrhée : arrêtez cet aliment et parlez-en à votre médecin avant de le redonner.</div><button class="btn inv" data-a="fiche" data-id="repas">Lire la fiche</button></div>';
    }
    if (tab === 'courses') return o + coursesVue();
    if (tab === 'recettes') {
      o += '<div class="card"><div class="s sb">Cuisson à la vapeur ou à l\'eau, sans sel ni sucre. Au début : mixé très finement. Au moment de servir, ajoutez <b>1 cuillère à café d\'huile crue</b> (colza, noix ou olive, en variant) ou une noisette de beurre.</div><div class="xs sb mut">Repère : 1 cuillère à soupe de légumes cuits ≈ 30 g. Au début, il ne mangera qu\'une partie d\'une portion : c\'est normal.</div></div>';
      o += SLR.RECETTES.filter(r => r.m <= Math.max(mois, 4) + 1).map(r => { const ouv = sel.rcOpen === r.id, nv = r.al.filter(id => !SLR.gouts(S)[id]).length;
        return '<div class="card" id="rc_' + r.id + '"><button class="li q" data-a="rcOpen" data-id="' + r.id + '"><span class="grow" style="text-align:left"><span class="b">' + esc(r.t) + '</span><br><span class="xs sb mut">' + r.al.map(id => esc(SLR.nom(id))).join(', ') + (nv ? ' · ' + nv + ' à découvrir' : ' · tout est déjà goûté') + (r.m > mois ? ' · plutôt vers ' + r.m + ' mois' : '') + '</span></span><span class="xs sb mut">' + (ouv ? '▲' : '▼') + '</span></button>' +
          (ouv ? '<div class="s sb"><b>Ingrédients</b><br>' + r.ing.map(i => '• ' + esc(i)).join('<br>') + '</div><div class="s sb"><b>Cuisson</b> : ' + esc(r.cuis) + '</div><div class="s sb"><b>Préparation</b> : ' + esc(r.x) + '</div><div class="s sb"><b>Ça fait</b> : ' + esc(r.port) + '</div><div class="xs sb mut">' + esc(SLR.CONSERVATION) + '</div><button class="btn inv" data-a="repasForm" data-al="' + r.al.join(',') + '" data-src="maison">Noter ce repas</button>' : '') + '</div>'; }).join('');
      return o;
    }
    o += '<div class="card"><h2>Les quantités à ' + mois + ' mois</h2>' + SLR.reperes(mois).map(t => '<div class="s sb">• ' + esc(t) + '</div>').join('') + '<div class="xs sb mut">Ce sont des repères, pas des objectifs : on suit son appétit et on ne force jamais. Il ouvre la bouche quand il a faim, il tourne la tête quand il n\'en veut plus.</div></div>';
    o += '<div class="card"><h2>À ne pas lui donner</h2>' + SLR.EVITER.map(([a, b]) => '<div class="s sb">• <b>' + esc(a) + '</b> : ' + esc(b) + '</div>').join('') + '</div>';
    o += '<div class="card"><h2>Conserver les purées maison</h2><div class="s sb">' + esc(SLR.CONSERVATION) + '</div></div>';
    return o + '<div class="g2"><button class="btn" data-a="fiche" data-id="diversif">La diversification</button><button class="btn" data-a="fiche" data-id="repas">Préparer ses repas</button></div><div class="xs sb mut">Sources : Santé publique France (recommandations 2021 pour les moins de 3 ans), HCSP 2020, Anses. Liens dans les fiches.</div>';
  }
  /* Formulaire d'un repas. Les choix se redessinent sur place, sans toucher aux champs déjà remplis. */
  function repasForm(id, al, src) {
    const r = id ? (S.repas || []).find(z => z.id === id) : null, g = SLR.gouts(S);
    sel.rp = { al: r ? (r.al || []).slice() : (al || []).slice(), u: r ? r.u || 'cc' : 'cc', src: r ? r.src || null : src || null, acc: r ? r.acc || null : null, react: r ? (r.react || []).slice() : [], f: Object.keys(g).length ? 'deja' : 'leg', cube: !r };
    const der = (S.repas || []).slice().sort((a, b) => (a.d + a.t) < (b.d + b.t) ? 1 : -1).find(z => z.src === 'pot' && z.marque);
    sheet(head(r ? 'Modifier le repas' : 'Repas de ' + esc(S.set.bebe)) + '<input type="hidden" id="rp_id" value="' + (r ? r.id : '') + '">' +
      '<div class="g2">' + fld('Date', 'rp_d', r ? r.d : today, 'date') + fld('Heure', 'rp_t', r ? r.t : hm, 'time') + '</div>' +
      '<div class="f">Ce qu\'il a mangé<div id="rp_sel" class="row" style="flex-wrap:wrap;gap:6px"></div></div><div id="rp_fam" class="row" style="flex-wrap:wrap;gap:6px"></div><div id="rp_cat" class="row" style="flex-wrap:wrap;gap:6px"></div>' +
      '<div class="row" style="gap:8px;align-items:flex-end"><div class="grow">' + fld('Autre aliment', 'rp_autre', '', 'text', 'placeholder="Ex. : purée de panais et carotte"') + '</div><button class="btn" data-a="rpAutre">Ajouter</button></div>' +
      '<div class="f">Quantité mangée<div class="row" style="gap:8px">' + '<input id="rp_q" type="text" inputmode="decimal" style="width:90px" value="' + (r && r.q != null ? String(r.q).replace('.', ',') : '') + '" placeholder="1"><div id="rp_u" class="row grow" style="flex-wrap:wrap;gap:6px"></div></div></div>' +
      '<div class="f">Préparation<div id="rp_src" class="row" style="flex-wrap:wrap;gap:6px"></div></div><div id="rp_cube"></div>' + fld('Marque du petit pot', 'rp_m', r ? r.marque || '' : der ? der.marque : '', 'text', 'placeholder="Facultatif"') +
      '<div class="f">Il a aimé ?<div id="rp_acc" class="row" style="flex-wrap:wrap;gap:6px"></div></div>' +
      '<div class="f">Une réaction après le repas ?<div id="rp_re" class="row" style="flex-wrap:wrap;gap:6px"></div></div><div id="rp_warn"></div>' +
      '<input type="hidden" id="rp_nn" value="' + (nnDef(r, r ? r.d : today) ? '1' : '0') + '"><button class="chipb' + (nnDef(r, r ? r.d : today) ? ' on' : '') + '" data-a="nnTog" data-f="rp_nn" style="width:100%;text-align:left;margin:6px 0">' + (nnDef(r, r ? r.d : today) ? '☑' : '☐') + ' Recopié du cahier de la nounou</button>' + fld('Note', 'rp_n', r ? SL.noteSansNounou(r) : '', 'text', 'placeholder="Ex. : a fait la grimace puis en a redemandé"') +
      '<button class="btn pri big" data-a="repasSave">Enregistrer</button>' + (r ? '<button class="btn ghost" data-a="repasDel" data-id="' + r.id + '">Supprimer ce repas</button>' : '') + '<button class="btn ghost" data-a="rpVers">Recettes et repères</button>', 'repas');
    rpDraw();
  }
  function rpDraw() {
    const p = sel.rp; if (!p || !$('#rp_sel')) return; const g = SLR.gouts(S), chip = (a, on, attrs, t) => '<button class="chipb' + (on ? ' on' : '') + '" data-a="' + a + '" ' + attrs + '>' + t + '</button>';
    $('#rp_sel').innerHTML = p.al.length ? p.al.map(id => chip('rpAl', true, 'data-id="' + esc(id) + '"', esc(SLR.nom(id)) + (g[id] ? '' : ' · nouveau') + ' ✕')).join('') : '<span class="s sb mut">Choisissez ci-dessous (un ou plusieurs aliments).</span>';
    const fams = (Object.keys(g).length ? [['deja', 'Déjà goûtés', '✓']] : []).concat(SLR.FAM);
    $('#rp_fam').innerHTML = fams.map(([f, n, i]) => chip('rpF', f === p.f, 'data-f="' + f + '" style="padding:6px 10px;font-size:13px"', i + ' ' + esc(n))).join('');
    const l = p.f === 'deja' ? Object.keys(g).sort((a, b) => g[b].dernier < g[a].dernier ? -1 : 1).map(id => ({ id, nom: SLR.nom(id) })) : SLR.AL.filter(a => a.f === p.f);
    $('#rp_cat').innerHTML = l.map(a => chip('rpAl', p.al.includes(a.id), 'data-id="' + esc(a.id) + '"', esc(a.nom) + (p.f !== 'deja' && g[a.id] ? ' ✓' : ''))).join('');
    $('#rp_u').innerHTML = [['cc', 'c. à café'], ['g', 'grammes'], ['pot', 'petit pot']].map(([u, t]) => chip('rpU', p.u === u, 'data-u="' + u + '"', t)).join('');
    $('#rp_src').innerHTML = [['maison', 'Fait maison'], ['pot', 'Petit pot']].map(([s, t]) => chip('rpSrc', p.src === s, 'data-s="' + s + '"', t)).join('');
    const dispo = p.src === 'maison' && !val('rp_id') ? cgDispo(p.al) : [];
    $('#rp_cube').innerHTML = dispo.length ? chip('rpCube', p.cube, '', '🧊 Pris au congélateur : ' + esc(dispo.map(SLR.nom).join(', ')) + ' (−1 cube)') : '';
    $('#rp_acc').innerHTML = ACC.map(([n, e, t]) => chip('rpAcc', p.acc === n, 'data-n="' + n + '"', e + ' ' + t)).join('');
    $('#rp_re').innerHTML = REACT.map(t => chip('rpRe', p.react.includes(t), 'data-t="' + esc(t) + '" style="padding:6px 10px;font-size:13px"', esc(t))).join('');
    const grave = p.react.some(t => GRAVE.includes(t)), info = p.al.map(id => SLR.par(id)).filter(a => a && a.x && !g[a.id]);
    $('#rp_warn').innerHTML = (grave ? '<div class="card warm b">Gonflement ou gêne pour respirer : appelez le 15 (ou le 112) tout de suite.</div>' : p.react.length ? '<div class="s sb">Arrêtez cet aliment pour l\'instant et parlez-en à votre médecin avant de le redonner.</div>' : '') +
      (info.length ? '<div class="xs sb mut">' + info.map(a => esc(a.nom) + ' : ' + esc(a.x)).join('<br>') + '</div>' : '');
  }
  /* ----- Courses de la diversification + congélateur (préparer en petites portions, sans gâchis) ----- */
  function rpCoursesEtat() { const sem = SLR.semaine(today), c = S.set.rpCourses; return c && c.sem === sem ? c : { sem, tour: 0, c: [] }; }
  function coursesListe() { const e = rpCoursesEtat(), mois = window.SLE ? SLE.age(S.set.naissance, today) : 4; return { e, L: SLR.courses(S, today, mois, e.tour) }; }
  function coursesVue() {
    const { e, L } = coursesListe(), coche = k => e.c.includes(k);
    const ligne = (k, t, x) => '<button class="li q" data-a="crCoche" data-k="' + esc(k) + '" style="align-items:flex-start"><span class="b" style="width:26px">' + (coche(k) ? '☑' : '☐') + '</span><span class="grow" style="text-align:left' + (coche(k) ? ';opacity:.5;text-decoration:line-through' : '') + '"><span class="b">' + esc(t) + '</span>' + (x ? '<br><span class="xs sb mut">' + x + '</span>' : '') + '</span></button>';
    const al = a => ligne(a.id, a.achat, esc(a.nom) + (a.cubes ? ' · ≈ ' + a.cubes + ' cubes' : ' · à préparer au moment'));
    let o = '<div class="card"><div class="row"><div class="grow"><h2>Courses de la semaine</h2><div class="xs sb mut">Semaine du ' + SL.parse(e.sem).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) + ' · une nouveauté tous les 2 à 3 jours</div></div></div>';
    o += '<div class="s sb mut">À faire découvrir</div>' + L.nouveaux.map(al).join('');
    if (L.aimes.length) o += '<div class="s sb mut" style="margin-top:6px">Il a aimé : à refaire</div>' + L.aimes.map(al).join('');
    if (L.base.length) o += '<div class="s sb mut" style="margin-top:6px">Indispensable</div>' + L.base.map(a => ligne(a.id, a.achat, 'Une cuillère à café crue dans chaque purée')).join('');
    if (L.materiel.length) o += '<div class="s sb mut" style="margin-top:6px">Petit matériel (une seule fois)</div>' + L.materiel.map(([k, t]) => ligne('m_' + k, t, '')).join('');
    o += '<div class="g2"><button class="btn" data-a="crAutre">Autre sélection</button><button class="btn" data-a="crCopie">Envoyer la liste</button></div>';
    o += '<div class="xs sb mut">Les quantités sont petites exprès : une fournée de cubes couvre environ deux semaines de découverte. Les surgelés nature sont parfaits et ne se perdent pas.</div></div>';
    const st = SLR.stock(S, today);
    o += '<div class="card"><div class="row"><div class="grow"><h2>🧊 Au congélateur</h2><div class="xs sb mut">' + (st.length ? st.reduce((n, c) => n + c.n, 0) + ' cubes · le plus ancien en premier' : 'Rien pour l\'instant') + '</div></div><button class="btn pri" data-a="cgForm">Ajouter</button></div>';
    o += st.map(c => '<div class="li"><span class="grow"><span class="b">' + c.al.map(id => esc(SLR.nom(id))).join(' + ') + '</span> · ' + c.n + ' cube' + (c.n > 1 ? 's' : '') + '<br><span class="xs sb' + (c.etat === 'ok' ? ' mut' : '') + '"' + (c.etat === 'ok' ? '' : ' style="color:var(--danger,#8C1D12);font-weight:700"') + '>' + (c.etat === 'perime' ? 'Plus de 2 mois : à jeter' : 'Préparé ' + leJour(c.d) + ', à utiliser avant le ' + fmtDate(c.lim)) + '</span></span><button class="btn ghost s" data-a="cgMoins" data-id="' + c.id + '" aria-label="Retirer un cube">−1</button></div>').join('');
    o += '</div><div class="card"><h2>Préparer sans gâchis</h2>' + SLR.SANS_GACHIS.map((t, i) => '<div class="s sb"><b>' + (i + 1) + '.</b> ' + esc(t) + '</div>').join('') + '<button class="btn" data-a="rpTab" data-t="recettes">Les recettes et leurs quantités</button></div>';
    return o;
  }
  function cgForm(al) {
    const g = SLR.gouts(S), { L } = coursesListe(), L0 = SLR.courses(S, today, window.SLE ? SLE.age(S.set.naissance, today) : 4, 0), ids = [...new Set(L.nouveaux.concat(L0.nouveaux).map(a => a.id).concat(Object.keys(g).filter(id => (SLR.ACHAT[id] || [0, 0])[1] > 0 || id.indexOf('perso:') === 0)).concat(al ? [al] : []))];
    sel.cg = { al: al ? [al] : [], n: 8 };
    sheet(head('Une fournée au congélateur') + '<div class="s sb mut">Un aliment seul par fournée, c\'est le plus simple.</div><div class="f">Quoi ?<div id="cg_al" class="row" style="flex-wrap:wrap;gap:6px">' + ids.map(id => '<button class="chipb" data-a="cgAl" data-id="' + esc(id) + '">' + esc(SLR.nom(id)) + '</button>').join('') + '</div></div>' +
      '<div class="row" style="gap:8px;align-items:flex-end"><div class="grow">' + fld('Autre aliment', 'cg_autre', '', 'text', 'placeholder="Ex. : panais"') + '</div></div>' +
      '<div class="f">Combien de cubes ?<div class="row" style="gap:10px;align-items:center"><button class="btn" data-a="cgN" data-d="-1">−</button><span id="cg_n" class="b" style="font-size:22px;min-width:40px;text-align:center">8</span><button class="btn" data-a="cgN" data-d="1">+</button></div></div>' +
      fld('Préparé le', 'cg_d', today, 'date') + '<button class="btn pri big" data-a="cgSave">Enregistrer</button>', 'congel');
    cgDraw();
  }
  function cgDraw() { const p = sel.cg; if (!p || !$('#cg_al')) return; document.querySelectorAll('#cg_al .chipb').forEach(c => c.classList.toggle('on', p.al.includes(c.dataset.id))); $('#cg_n').textContent = p.n; }
  /* Repas fait maison : retire un cube de chaque aliment concerné, en prenant la fournée la plus ancienne. */
  function cgPrend(al) { const pris = []; for (const id of al) { const c = (S.congel || []).filter(z => z.n > 0 && z.al.length === 1 && z.al[0] === id).sort((a, b) => a.d < b.d ? -1 : 1)[0]; if (c) { c.n--; pris.push(id); } } return pris; }
  function cgDispo(al) { return al.filter(id => (S.congel || []).some(z => z.n > 0 && z.al.length === 1 && z.al[0] === id)); }
  /* ----- Diversification : la fenêtre s'ouvre entre 4 et 6 mois ----- */
  function diversifCard() {
    if (!window.SLE || S.seen.divOk || (S.repas || []).length) return ''; const m = SLE.age(S.set.naissance, today); if (m < 3 || m >= 8) return '';
    const B = esc(S.set.bebe);
    return '<div class="card warm"><div class="s sb mut">Bientôt les premières cuillères</div><h2>' + (m < 4 ? 'La diversification commence à partir de 4 mois' : m < 6 ? 'C\'est la période de la diversification' : 'La diversification, c\'est maintenant') + '</h2><div class="s sb">Les recommandations françaises : commencer entre 4 et 6 mois révolus, jamais avant 4 mois et pas après 6, après en avoir parlé à votre médecin. Le lait reste son aliment principal : au début, ce sont juste quelques cuillères pour découvrir. Tous les aliments peuvent être proposés dès le début, y compris l\'œuf, l\'arachide et le gluten.</div><div class="g2"><button class="btn" data-a="fiche" data-id="diversif">En savoir plus</button><button class="btn ghost" data-a="divOk">Compris</button></div></div>';
  }
  function chartGrow(k, lab) {
    const ref = OMS[k], am = d => SL.diffDays(S.set.naissance, d) / 30.4375, data = S.growth.filter(m => m[k]).map(m => ({ x: am(m.d), y: m[k], d: m.d })).filter(p => p.x >= 0 && p.x <= 24);
    const xm = Math.min(24, Math.max(6, Math.ceil(am(today)) + 1)), W = 340, H = 200, L = 34, B = 24, T = 10, R = 26;
    const lo = Math.min(ref[0][0], ...data.map(p => p.y)), hi = Math.max(ref[xm][2], ...data.map(p => p.y)), pad = (hi - lo) * 0.06, y0 = lo - pad, y1 = hi + pad;
    const X = v => L + (W - L - R) * v / xm, Y = v => T + (H - T - B) * (1 - (v - y0) / (y1 - y0));
    let up = '', dn = '', med = ''; for (let m = 0; m <= xm; m++) { up += X(m).toFixed(1) + ',' + Y(ref[m][2]).toFixed(1) + ' '; dn = X(m).toFixed(1) + ',' + Y(ref[m][0]).toFixed(1) + ' ' + dn; med += X(m).toFixed(1) + ',' + Y(ref[m][1]).toFixed(1) + ' '; }
    let o = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="Courbe : ' + lab[0] + '">';
    const stepY = (y1 - y0) > 20 ? 5 : (y1 - y0) > 8 ? 2 : 1;
    for (let g = Math.ceil(y0 / stepY) * stepY; g <= y1; g += stepY) o += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(g) + '" y2="' + Y(g) + '" stroke="var(--line)"/><text x="' + (L - 4) + '" y="' + (Y(g) + 4) + '" text-anchor="end" font-size="10" font-weight="700" fill="var(--mut)">' + g + '</text>';
    for (let m = 0; m <= xm; m += xm > 12 ? 3 : 1) o += '<text x="' + X(m) + '" y="' + (H - 6) + '" text-anchor="middle" font-size="10" font-weight="700" fill="var(--mut)">' + m + '</text>';
    o += '<polygon points="' + up + dn + '" fill="var(--soft)"/><polyline points="' + med + '" fill="none" stroke="var(--mut)" stroke-width="1.5" stroke-dasharray="4 4"/>';
    o += '<text x="' + (W - R + 3) + '" y="' + (Y(ref[xm][2]) + 4) + '" font-size="9" font-weight="700" fill="var(--mut)">97e</text><text x="' + (W - R + 3) + '" y="' + (Y(ref[xm][1]) + 4) + '" font-size="9" font-weight="700" fill="var(--mut)">50e</text><text x="' + (W - R + 3) + '" y="' + (Y(ref[xm][0]) + 4) + '" font-size="9" font-weight="700" fill="var(--mut)">3e</text>';
    if (data.length > 1) o += '<polyline points="' + data.map(p => X(p.x).toFixed(1) + ',' + Y(p.y).toFixed(1)).join(' ') + '" fill="none" stroke="var(--acc)" stroke-width="2.5" stroke-linejoin="round"/>';
    data.forEach(p => { o += '<circle cx="' + X(p.x).toFixed(1) + '" cy="' + Y(p.y).toFixed(1) + '" r="' + (sel.gp === p.d ? 6 : 4.5) + '" fill="var(--acc)" stroke="var(--card)" stroke-width="2"/><circle cx="' + X(p.x).toFixed(1) + '" cy="' + Y(p.y).toFixed(1) + '" r="14" fill="transparent" data-a="gp" data-d="' + p.d + '"/>'; });
    o += '</svg>'; const s = data.find(p => p.d === sel.gp);
    return o + '<div class="s b" style="min-height:20px">' + (s ? fmtDate(s.d) + ' (' + ageTxt(s.d) + ') : ' + String(s.y).replace('.', ',') + ' ' + lab[1] : data.length ? 'Âge en mois en bas. Touche un point pour le détail.' : 'Ajoute une mesure pour voir la courbe.') + '</div>';
  }

  function vTrophees() {
    const fl = C.fl, lvl = C.lvl, qs = SL.quests(S, D, today), pct = SL.jourPct(S, C.x), ep = SL.etapeProg(S, D, today), hot = fl.cur >= 7;
    let o = '<div class="row"><div class="grow"><h1>Mes trophées</h1><div class="s sb mut">Tout ce que tu gagnes est à toi</div></div>' + ptsChip(C.pts) + '</div>';
    o += parcoursCard(S.profil === 'papa');
    o += '<div class="card"><div class="row" style="gap:16px">' + bib(pct, hot, 72) + '<div class="grow"><div class="s sb mut">Biberon du jour</div><div class="mid">' + pct + ' %</div><div class="s sb">' + (hot ? 'Biberon en feu : ' + fl.cur + ' jours de suite !' : fl.cur ? fl.cur + ' jour' + (fl.cur > 1 ? 's' : '') + ' de suite. À 7, il prend feu.' : 'Remplis-le aujourd\'hui pour lancer ta série.') + '</div><div class="xs sb mut">Ton record : ' + fl.rec + ' jour' + (fl.rec > 1 ? 's' : '') + '</div></div></div>' +
      '<div style="display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px">' + fl.week.map((w, i) => '<div class="day ' + w.etat + '">' + 'LMMJVSD'[i] + '</div>').join('') + '</div>' +
      '<div class="card warm s sb" style="padding:10px 12px;border-radius:16px">' + (fl.ind ? fl.ind + ' indulgence' + (fl.ind > 1 ? 's' : '') + ' en réserve : un jour raté ne casse pas ta série.' : 'Tous les 7 jours de suite, tu gagnes une indulgence qui protège ta série d\'un jour raté.') + ' Un jour compte avec ' + S.set.tiragesReq + ' tirages et ' + S.set.eauPct + ' % de ton eau.</div></div>';
    o += '<div class="card"><div class="row"><div class="grow"><h2>' + esc(lvl.nom) + '</h2></div><div class="s sb mut">grade ' + lvl.i + ' sur ' + lvl.total + '</div></div><div class="bar"><i style="width:' + lvl.pct + '%"></i></div><div class="s sb mut">' + nb(C.pts) + ' biberons' + (lvl.suivant ? ' · encore ' + nb(lvl.reste) + ' pour devenir ' + esc(lvl.suivant) : ' · tu es au sommet') + '</div><button class="btn ghost s" data-a="grades">Voir tous les grades</button></div>';
    o += '<div class="card"><div class="row"><div class="grow"><h2>Objectifs du jour</h2><div class="s sb mut">Étape ' + S.etape + ' sur 5 : ' + esc(SL.ETAPES[S.etape]) + '</div></div></div>' + qs.map(qRow).join('') +
      (ep ? '<div class="card warm s sb" style="padding:10px 12px;border-radius:16px"><div class="t">Prochaine étape : ' + esc(SL.ETAPES[S.etape + 1]) + '</div>Réussis « ' + esc(ep.titre) + ' » 4 jours sur 7 pour débloquer un nouvel objectif. Tu en es à ' + ep.n + ' sur 4.</div>' : '<div class="card ok s b" style="padding:10px 12px;border-radius:16px">Tu as débloqué tous les objectifs. Respect.</div>') + '</div>';
    const n = Object.keys(C.got).length;
    o += '<div class="card"><h2>Badges : ' + n + ' sur ' + SL.BADGES.length + '</h2><div class="g3" style="gap:14px 8px">' + SL.BADGES.map(b => '<button class="badge' + (C.got[b.id] ? '' : ' off') + '" data-a="badge" data-id="' + b.id + '"><span class="c">' + ic(C.got[b.id] ? b.i : 'horloge', 26) + '</span>' + esc(b.n) + '</button>').join('') + '</div></div>';
    return o;
  }

  function vBible() {
    let o = '<div class="row"><button class="ib" data-a="go" data-v="accueil" aria-label="Retour">' + ic('retour') + '</button><div class="grow"><h1>La Bible du lait</h1><div class="s sb mut">' + BIBLE.length + ' fiches, lisibles sans connexion</div></div></div>';
    for (const c in CATS) o += '<div class="card"><h2>' + CATS[c] + '</h2>' + BIBLE.filter(f => f.cat === c).map(f => '<button class="li q" data-a="fiche" data-id="' + f.id + '"><span class="grow"><span class="b">' + esc(f.t) + '</span><br><span class="xs sb mut">' + esc(f.r) + '</span></span></button>').join('') + '</div>';
    return o;
  }
  function vFiche() {
    const f = BIBLE.find(z => z.id === arg) || BIBLE[0];
    return '<div class="row"><button class="ib" data-a="back" aria-label="Retour">' + ic('retour') + '</button><div class="grow"><div class="s sb mut">' + CATS[f.cat] + '</div><h1>' + esc(f.t) + '</h1></div></div><div class="card warm"><div class="b">' + esc(f.r) + '</div></div><div class="card fiche">' + f.p.map(p => '<p>' + esc(p) + '</p>').join('') + '</div>' + (f.l ? f.l.map(x => '<a class="btn inv" href="' + x[1] + '" target="_blank" rel="noopener">' + esc(x[0]) + '</a>').join('') : '') + (f.id !== 'aide' ? '<button class="btn" data-a="fiche" data-id="aide">Quand demander de l\'aide</button>' : '');
  }
  const TYPES = { idee: 'Idée', bug: 'Bug', question: 'Question' };
  function vIdees() {
    let o = '<div class="row"><button class="ib" data-a="go" data-v="accueil" aria-label="Retour">' + ic('retour') + '</button><div class="grow"><h1>Boîte à idées</h1><div class="s sb mut">Une idée, un bug, une question : note-le ici</div></div></div><button class="btn pri big" data-a="ideeForm">' + ic('plus', 20) + 'Nouveau message</button>';
    o += S.ideas.length ? S.ideas.slice().reverse().map(i => '<div class="card"><div class="row"><span class="chip pts">' + TYPES[i.type] + '</span><span class="grow xs sb mut">' + (i.de ? esc(i.de === 'papa' ? (S.set.papa || 'Papa') : (S.set.prenom || 'Maman')) + ' · ' : '') + fmtDate(i.d) + ' à ' + i.t + '</span></div><div class="sb" style="white-space:pre-wrap">' + esc(i.txt) + '</div>' + (PH['idee:' + i.id] ? '<img src="' + PH['idee:' + i.id] + '" alt="Capture jointe" style="max-width:100%;border-radius:14px">' : '') + '<div class="g2"><button class="btn pri" data-a="ideeSend" data-id="' + i.id + '">' + ic('partage', 18) + 'Envoyer</button><button class="btn" data-a="ideeDel" data-id="' + i.id + '">' + ic('poubelle', 18) + 'Supprimer</button></div></div>').join('') : '<div class="card mut sb">Rien pour l\'instant. Dès que quelque chose te gêne ou te manque dans l\'appli, écris-le ici avec une capture d\'écran : il sera corrigé.</div>';
    return o;
  }
  function vReglages() {
    const s = S.set, f = (l, id, v, t, x) => '<label class="f">' + l + '<input id="' + id + '" type="' + (t || 'text') + '" value="' + esc(v) + '" ' + (x || '') + '></label>';
    let o = '<div class="row"><button class="ib" data-a="go" data-v="accueil" aria-label="Retour">' + ic('retour') + '</button><h1 class="grow">Réglages</h1></div>';
    o += '<div class="card"><h2>Nous</h2><div class="g2">' + f('Prénom de la maman', 's_prenom', s.prenom) + f('Prénom du papa', 's_papa', s.papa || '') + f('Prénom du bébé', 's_bebe', s.bebe) + f('Date de naissance', 's_naissance', s.naissance, 'date') + f('Ton poids (kg)', 's_poids', s.poids, 'number', 'inputmode="numeric"') + f('Coucher de ' + esc(s.bebe), 's_coucher', s.coucher || '20:30', 'time') + f('Lever de ' + esc(s.bebe), 's_lever', s.lever || '07:00', 'time') + '</div><label class="row sb"><input type="checkbox" id="s_rdodo" style="width:24px;min-height:24px"' + (s.rappelDodo !== false ? ' checked' : '') + '><span class="grow">Rappel de la routine du coucher<br><span class="xs mut">Un message 1 h 30 avant son coucher, quand l\'appli est ouverte.</span></span></label><label class="row sb"><input type="checkbox" id="s_reduc" style="width:24px;min-height:24px"' + (s.reduction ? ' checked' : '') + '><span class="grow">J\'ai eu une réduction ou une chirurgie mammaire<br><span class="xs mut">Les conseils et les messages en tiennent compte.</span></span></label></div>';
    o += '<div class="card"><h2>Eau</h2><div class="g3">' + f('Marge (%)', 's_marge', s.marge, 'number', 'inputmode="numeric" min="0" max="30"') + f('Verre (ml)', 's_verre', s.verre, 'number', 'inputmode="numeric"') + f('Gourde (ml)', 's_gourde', s.gourde, 'number', 'inputmode="numeric"') + '</div><div class="g2">' + f('Une gorgée (ml)', 's_gorgee', s.gorgee, 'number', 'inputmode="numeric"') + f('Ou : gorgées pour vider la gourde', 's_ggcal', '', 'number', 'inputmode="numeric" placeholder="pour calibrer"') + '</div><div class="s sb mut">Objectif actuel : ' + SL.fmtL(C.goal) + ' par jour (besoin ' + SL.fmtL(SL.waterBase(S)) + ' + marge).</div></div>';
    o += '<div class="card"><h2>Tirages</h2>' + f('Mes horaires de tirage (séparés par des virgules)', 's_creneaux', s.creneaux.join(', ')) + '<div class="g3">' + f('Tirages pour valider un jour', 's_req', s.tiragesReq, 'number', 'inputmode="numeric" min="1" max="10"') + f('Durée visée (min)', 's_duree', s.dureeCible, 'number', 'inputmode="numeric"') + f('Premier tirage avant', 's_premier', s.premierAvant, 'time') + '</div><button class="btn" data-a="go" data-v="tirages">Mes pièces du tire-lait (dates et compteurs)</button></div>';
    o += '<div class="card"><h2>Apparence</h2><label class="f">Thème<select id="s_theme">' + [['soleil', 'Automatique : Nuit bleue du coucher au lever du soleil'], ['horaires', 'Automatique : Nuit bleue de 20 h à 7 h'], ['douceur', 'Toujours Douceur'], ['nuit', 'Toujours Nuit bleue'], ['paysage', 'Paysage vivant : le ciel suit l\'heure et la météo']].map(a => '<option value="' + a[0] + '"' + (s.theme === a[0] ? ' selected' : '') + '>' + a[1] + '</option>').join('') + '</select></label>' +
      '<div class="s b mut">Photos de fond (accueil) : ' + S.photos.length + ' sur 6</div><div class="g3">' + S.photos.map(id => '<button data-a="photoDel" data-id="' + id + '" aria-label="Retirer cette photo" style="position:relative"><img src="' + (PH['photo:' + id] || '') + '" alt="" style="width:100%;aspect-ratio:1;object-fit:cover;border-radius:14px"></button>').join('') + '</div><label class="btn">' + ic('photo', 20) + 'Ajouter une photo de fond<input type="file" accept="image/*" id="f_photo" hidden></label>' +
      '<div class="s b mut">Le visage de ' + esc(s.bebe) + ' à la place du petit dessin</div><div class="g3">' + [['jour', 'Réveillé'], ['nuit', 'Endormi'], ['fete', 'Grand sourire']].map(a => '<label class="btn" style="flex-direction:column;padding:10px;border-radius:18px;min-height:96px">' + (PH['face:' + a[0]] ? '<img src="' + PH['face:' + a[0]] + '" alt="" width="48" height="48" style="border-radius:999px;object-fit:cover">' : ic('photo', 28)) + '<span class="xs">' + a[1] + '</span><input type="file" accept="image/*" data-face="' + a[0] + '" hidden></label>').join('') + '</div>' + (Object.keys(S.faces).length ? '<button class="btn ghost s" data-a="faceDel">Revenir au petit dessin</button>' : '') + '<div class="xs sb mut">Les photos restent uniquement sur ce téléphone.</div></div>';
    o += '<div class="card"><h2>Mes données</h2><label class="btn pri">Importer un fichier (historique Baby Tracker ou sauvegarde)<input type="file" accept=".json,application/json" id="f_import" hidden></label><button class="btn" data-a="export">Exporter une sauvegarde</button><div class="xs sb mut">' + S.pumps.length + ' tirages, ' + S.feeds.length + ' tétées, ' + S.growth.length + ' mesures, ' + S.water.length + ' prises d\'eau. ' + (window.SLSync && window.SLSync.status().user ? 'Tout est enregistré sur ce téléphone, et recopié dans votre base privée pour être partagé entre vos appareils.' : 'Tout est enregistré sur ce téléphone. Rien ne part sur Internet tant que la synchronisation n\'est pas activée.') + '</div></div>';
    o += syncCard();
    o += '<div class="card"><h2>Home Assistant</h2><div class="card warm s sb" style="padding:10px 12px;border-radius:16px">Pas encore en service : les rappels sur le téléphone et les enceintes arrivent dans une prochaine version. Tu peux laisser ces champs vides.</div><div class="s sb mut">Pour les rappels sur le téléphone et les enceintes de la maison. À activer une fois la partie maison installée.</div>' + f('Adresse', 's_haurl', s.ha.url, 'url', 'placeholder="https://..."') + f('Jeton d\'accès', 's_hatoken', s.ha.token, 'password') + '<label class="row sb"><input type="checkbox" id="s_haon" style="width:24px;min-height:24px"' + (s.ha.on ? ' checked' : '') + '> Liaison activée</label><button class="btn" data-a="haTest">Tester la liaison</button></div>';
    o += '<button class="btn pri big" data-a="saveSet">Enregistrer les réglages</button><div class="xs sb mut" style="text-align:center">Le Saint Lait, version ' + VERSION + '</div>';
    return o;
  }

  function syncCard() {
    const y = window.SLSync, st = y ? y.status() : null;
    if (!window.FB_CONFIG) return '';
    let o = '<div class="card"><h2>Nos appareils</h2>';
    if (!y) return o + '<div class="s sb mut">La synchronisation se charge à la première ouverture avec Internet. Reviens ici dans un instant.</div></div>';
    if (!st.user && S.sync.lie && S.sync.cle) return o + '<div class="card warm s sb" style="padding:10px 12px;border-radius:16px">Ce téléphone était relié et sa connexion a sauté. Il se reconnecte tout seul : il n\'y a rien à faire. Tes notes restent ici et partiront dès que c\'est rétabli.</div><button class="btn" data-a="syncPair">Ou relier à la main avec un code</button></div>';
    if (!st.user) return o + '<div class="s sb mut">Relie ce téléphone pour que tout ce que vous notez apparaisse chez l\'autre. Sur un téléphone, le code est le plus simple.</div><button class="btn pri big" data-a="syncPair">Relier ce téléphone avec un code</button><button class="btn" data-a="syncIn">Ou se connecter avec Google (ordinateur)</button>' + (st.err ? '<div class="s b">Connexion impossible (' + esc(st.err) + ').</div>' : '') + '</div>';
    const etat = st.etat === 'ok' ? 'Relié et synchronisé' : (S.sync.code && S.sync.auto) ? 'Reconnexion automatique en cours' : (st.etat !== 'ok' && S.sync.code) ? 'En attente de validation' : st.etat === 'refuse' ? 'Cet appareil n\'est pas encore autorisé' : st.etat === 'erreur' ? 'Problème de synchronisation (' + esc(st.err || '') + ')' : 'Connexion en cours…';
    o += '<div class="row"><div class="grow"><div class="b" id="syncEtat">' + etat + '</div><div class="s sb mut">' + (st.user.email ? esc(st.user.email) : 'Relié par code') + '</div></div><button class="btn ghost s" data-a="syncOut">Se déconnecter</button></div>';
    if (st.etat !== 'ok' && S.sync.code) o += '<div class="card warm" style="align-items:center;text-align:center"><div class="t">Ton code de liaison</div><div class="big" style="letter-spacing:6px">' + esc(S.sync.code) + '</div><div class="s sb">Sur un appareil déjà relié : Réglages → « Nos appareils », tape ce code. Cet écran se met à jour tout seul.</div><button class="btn inv" data-a="syncRetry">J\'ai tapé le code</button></div>';
    else if (st.etat === 'refuse') o += st.user.email ? '<div class="card warm s sb" style="padding:10px 12px;border-radius:16px">Cette adresse Google n\'est pas autorisée. Le plus simple : relier ce téléphone avec un code.</div><button class="btn pri" data-a="syncPair">Relier avec un code</button>'
      : '<div class="card warm s sb" style="padding:10px 12px;border-radius:16px">La base ne répond pas à ce téléphone pour l\'instant. Rien n\'est perdu : tes notes restent ici et repartiront toutes seules. Un nouvel essai se fait automatiquement.</div><div class="g2"><button class="btn pri" data-a="syncRetry">Réessayer maintenant</button><button class="btn" data-a="syncPair">Relier de nouveau</button></div>';
    else if (st.etat === 'erreur') o += '<div class="card warm s sb" style="padding:10px 12px;border-radius:16px">Rien n\'est perdu : tes notes restent sur ce téléphone et repartiront toutes seules. Un nouvel essai se fait automatiquement.</div><button class="btn pri" data-a="syncRetry">Réessayer maintenant</button>';
    if (st.attente) o += '<div class="card warm s sb" style="padding:10px 12px;border-radius:16px">' + st.attente + (st.attente > 1 ? ' notes ne sont pas encore parties' : ' note n\'est pas encore partie') + ' vers l\'autre téléphone. Elles partent dès qu\'il y a du réseau, appli ouverte.</div>';
    if (st.etat === 'ok') o += '<div class="card ok s sb" style="padding:10px 12px;border-radius:16px">Ce téléphone est bien relié : il n\'y a rien d\'autre à faire ici.' + (st.quand ? ' Dernier échange à ' + SL.fmtH(SL.hm(new Date(st.quand))) + '.' : '') + '</div><button class="btn ghost s" data-a="syncFull">Il manque quelque chose ? Tout revérifier</button><label class="f">Pour ajouter un autre téléphone (facultatif) : tape ici le code affiché sur son écran<input id="s_code" type="text" autocapitalize="characters" autocomplete="off" maxlength="6" placeholder="6 caractères" style="letter-spacing:4px;font-weight:800;text-transform:uppercase"></label><button class="btn" data-a="syncApprove">Valider le code de l\'autre téléphone</button>';
    if (st.etat === 'ok') {
      const L = sel.appareils;
      o += '<div class="b" style="margin-top:6px">Appareils reliés</div>';
      if (!L) { o += '<div class="s sb mut">Chargement…</div>'; setTimeout(chargeAppareils, 0); }
      else o += L.map(a => { if (a.moi) { a.profil = S.profil; a.type = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) ? 'Téléphone' : 'Ordinateur'; a.connu = true; } const nom = a.connu ? esc(a.type || 'Appareil') + ' de ' + esc(a.profil === 'papa' ? (S.set.papa || 'Papa') : (S.set.prenom || 'Maman')) : 'Ancien accès, sans nom';
        const vu = a.moi ? (a.type === 'Ordinateur' ? 'cet ordinateur' : 'ce téléphone') : a.vu ? 'vu ' + quandVu(a.vu) : 'jamais vu depuis la mise à jour';
        return '<div class="row" style="gap:10px;padding:6px 0;border-top:1px solid var(--line,rgba(0,0,0,.08))"><div class="grow"><div class="sb">' + nom + '</div><div class="xs sb mut">' + vu + (a.v ? ' · version ' + esc(a.v) : '') + '</div></div>' + (a.moi || a.proprio ? '' : '<button class="btn ghost s" data-a="appRetirer" data-uid="' + esc(a.uid) + '">Retirer</button>') + '</div>'; }).join('');
    }
    o += '<label class="f">Ce téléphone est celui de<select id="s_profil" data-chg="profil"><option value="maman"' + (S.profil === 'maman' ? ' selected' : '') + '>' + esc(S.set.prenom || 'Maman') + ' (tirages, eau, récompenses)</option><option value="papa"' + (S.profil === 'papa' ? ' selected' : '') + '>' + esc(S.set.papa || 'Papa') + ' (biberons, mesures)</option></select></label>';
    if (st.etat === 'ok' && st.user.email) o += '<label class="f">Ou autoriser une adresse Gmail (connexion Google sur ordinateur)<input id="s_allow" type="email" placeholder="prenom.nom@gmail.com"></label><button class="btn" data-a="syncAllow">Autoriser cette adresse</button>';
    return o + '</div>';
  }
  function quandVu(t) { const m = Math.round((Date.now() - t) / 60000); return m < 2 ? 'à l\'instant' : m < 60 ? 'il y a ' + m + ' min' : m < 1440 ? 'il y a ' + Math.round(m / 60) + ' h' : 'il y a ' + Math.round(m / 1440) + ' j'; }
  async function chargeAppareils() { if (sel.appChargement) return; sel.appChargement = true; try { sel.appareils = await window.SLSync.appareils(); } catch (e) { sel.appareils = []; } sel.appChargement = false; if (view === 'reglages' && !sheetKind) render(); }
  const VIEWS = { accueil: vAccueil, tirages: vTirages, eau: vEau, leo: vLeo, repas: vRepas, sante: vSante, trophees: vTrophees, bible: vBible, fiche: vFiche, idees: vIdees, reglages: vReglages };
  const TABS_ALL = [['accueil', 'maison', 'Accueil'], ['tirages', 'biberon', 'Tirages'], ['eau', 'goutte', 'Eau'], ['leo', 'bebe', ''], ['trophees', 'medaille', 'Trophées']];
  function render() {
    document.body.classList.toggle('nuit', C.nuit); document.body.classList.toggle('paysage', S.set.theme === 'paysage' && !!window.SLScene);
    document.documentElement.style.setProperty('--bar', C.nuit ? '#6C8BC9' : '#9F86DC');
    const mt = document.querySelector('meta[name=theme-color]'); if (mt) mt.content = C.nuit ? '#0F1B33' : '#F5F0FB';
    $('#view').innerHTML = (VIEWS[view] || vAccueil)();
    const TABS = S.profil === 'papa' ? TABS_ALL.filter(t => t[0] !== 'eau') : TABS_ALL; $('#nav').style.gridTemplateColumns = 'repeat(' + TABS.length + ',minmax(0,1fr))';
    $('#nav').innerHTML = TABS.map(t => '<button class="' + (view === t[0] ? 'on' : '') + '" data-a="go" data-v="' + t[0] + '"' + (view === t[0] ? ' aria-current="page"' : '') + '>' + ic(t[1]) + esc(t[2] || S.set.bebe) + '</button>').join('');
    sceneDraw();
    const fb = $('#fab'); if (fb) { if (!fb.firstChild) fb.innerHTML = ic('plus', 30); const cache = view === 'reglages' || view === 'idees' || view === 'fiche'; fb.style.display = cache ? 'none' : ''; if (cache && dialOpen) { dialOpen = false; document.body.classList.remove('dial'); } }
    histSync();
  }
  function go(v, a) { if (view !== 'fiche') go.prev = view; view = v; arg = a || null; compute(); render(); window.scrollTo(0, 0); }

  /* ---------- Fenêtres du bas ---------- */
  function sheet(html, kind) { sheetKind = kind || null; $('#sheetIn').innerHTML = html; $('#sheet').classList.add('on'); histSync(); const f = $('#sheetIn').querySelector('input:not([type=hidden]),button'); if (f && kind !== 'chrono') try { f.focus({ preventScroll: true }); } catch (e) {} }
  function closeSheet() { $('#sheet').classList.remove('on'); $('#sheetIn').innerHTML = ''; sheetKind = null; histSync(); }
  /* Bouton retour du téléphone : il ferme la fenêtre ouverte, puis revient à l'accueil, et ne quitte l'appli que depuis l'accueil.
     On garde dans l'historique du navigateur autant d'entrées que de « niveaux » ouverts (une fenêtre, une page, une fiche dans la Bible). */
  let hSkip = 0, hSkipT = 0, hQueued = false;
  const hReal = () => (history.state && history.state.sl) || 0;
  function histWant() { return (dialOpen ? 1 : 0) + (sheetKind && sheetKind !== 'eauask' ? 1 : 0) + (view !== 'accueil' ? 1 : 0) + (view === 'fiche' && go.prev && go.prev !== 'accueil' && go.prev !== 'fiche' ? 1 : 0); }
  /* Regroupé en fin de geste : fermer une fenêtre puis en ouvrir une autre dans la foulée ne touche pas à l'historique. */
  function histSync() { if (hQueued) return; hQueued = true; Promise.resolve().then(() => { hQueued = false; histNow(); }); }
  function histNow() {
    try {
      if (hSkip > 0) { if (Date.now() - hSkipT < 1500) return; hSkip = 0; }   /* un retour programmé est en route : on resynchronise à son arrivée */
      const w = histWant(); let d = hReal();
      while (d < w) { d++; history.pushState({ sl: d }, ''); }
      if (d > w) { hSkip = 1; hSkipT = Date.now(); history.go(w - d); }
    } catch (e) {}
  }
  window.addEventListener('popstate', () => {
    if (hSkip > 0) { hSkip = 0; histNow(); return; }
    if (dialOpen) setDial(false);
    else if (sheetKind && sheetKind !== 'eauask') A.close();
    else if (view === 'fiche') A.back();
    else if (view !== 'accueil') go('accueil');
    histSync();
  });
  const head = t => '<div class="row"><h2 class="grow">' + t + '</h2><button class="btn ghost" data-a="close">Fermer</button></div>';
  const fld = (l, id, v, t, x) => '<label class="f">' + l + '<input id="' + id + '" type="' + (t || 'text') + '" value="' + esc(v == null ? '' : v) + '" ' + (x || '') + '></label>';
  const val = id => { const e = document.getElementById(id); return e ? e.value : ''; };
  const num = id => { const v = parseFloat(String(val(id)).replace(',', '.')); return isNaN(v) ? null : v; };
  const stepper = (l, id, v) => '<div class="card" style="align-items:center"><div class="s b mut">' + l + '</div><div class="step"><button data-a="stp" data-id="' + id + '" data-n="-5" aria-label="Retirer 5 millilitres">−</button><input id="' + id + '" type="number" inputmode="numeric" value="' + (v == null ? '' : v) + '" aria-label="' + l + ' en millilitres"><button data-a="stp" data-id="' + id + '" data-n="5" aria-label="Ajouter 5 millilitres">+</button></div></div>';

  function chronoSec() { const c = S.chrono; if (!c) return 0; return Math.floor((c.acc + (c.pause ? 0 : Date.now() - c.start)) / 1000); }
  function chronoTxt() { const s = chronoSec(); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); }
  function chronoSheet() {
    const c = S.chrono, cible = S.set.dureeCible, pct = Math.min(1, chronoSec() / 60 / cible), tips = ['Masse et comprime doucement tes seins : plus de lait sort.', 'Regarde une photo de ' + S.set.bebe + ' : ça aide le lait à couler.', 'Détends tes épaules, respire lentement.', 'Ta gourde est là ? Un grand verre pendant que ça tire.', 'Quand le lait ne coule plus, continue encore 2 minutes.'];
    sheet(head('Tirage en cours') + '<div class="card" style="align-items:center"><svg width="150" height="150" viewBox="0 0 132 132" aria-hidden="true"><circle cx="66" cy="66" r="58" fill="none" stroke="var(--soft)" stroke-width="10"/><circle id="chronoArc" cx="66" cy="66" r="58" fill="none" stroke="var(--acc)" stroke-width="10" stroke-linecap="round" stroke-dasharray="' + r(364 * pct) + ' 364" transform="rotate(-90 66 66)"/></svg><div style="margin-top:-112px;height:102px">' + mascot('boit', 74) + '</div><div class="big" id="chronoBig" aria-live="off">' + chronoTxt() + '</div><div class="s sb mut">Objectif ' + cible + ' min, puis 2 min après les dernières gouttes</div><div class="xs sb mut">Commencé à ' + SL.fmtH(SL.hm(new Date(c.t0))) + (c.pause ? ' · en pause : ce temps ne sera pas compté' : '') + '</div></div><div class="card warm"><div class="t">Pendant que tu tires</div><div class="sb s">' + esc(tips[Math.floor(Date.now() / 60000) % tips.length]) + '</div></div><div class="g2"><button class="btn big" data-a="chronoPause">' + (c.pause ? 'Reprendre' : 'Pause') + '</button><button class="btn pri big" data-a="chronoStop">Terminer</button></div><button class="btn eau" data-a="eau" data-ml="' + S.set.verre + '" data-stay="1">+ ' + S.set.verre + ' ml d\'eau pendant le tirage</button><button class="btn ghost s" data-a="chronoCancel">Annuler ce tirage</button>', 'chrono');
  }
  /* Après chaque tirage : comment ça s'est passé, en un appui (facultatif). */
  function humBloc(id) {
    if (S.profil === 'papa') return ''; const p = S.pumps.find(z => z.id === id); if (!p) return '';
    return '<div class="card"><div class="b">Comment ça s\'est passé ?</div><div class="row" style="gap:6px">' + SL.HUMEURS.map(([n, e, t]) => '<button class="hum' + (p.hum === n ? ' on' : '') + '" data-a="hum" data-id="' + id + '" data-n="' + n + '" aria-label="' + t + '" title="' + t + '">' + e + '</button>').join('') + '</div><div class="row" style="gap:6px;flex-wrap:wrap">' + SL.RESSENTIS.map(x => '<button class="chipb' + ((p.res || []).includes(x) ? ' on' : '') + '" data-a="humRes" data-id="' + id + '" data-r="' + x + '">' + x + '</button>').join('') + '</div><div class="xs sb mut" id="humMot">Facultatif. Ça n\'apparaît que sur ton profil, pas sur celui de ' + esc(S.set.papa || 'Papa') + '.</div></div>';
  }
  function humAsk(id) { if (!S.pumps.some(p => p.id === id)) return; sheet(head('Ton tirage') + humBloc(id) + '<button class="btn pri big" data-a="close">Terminé</button>', 'hum'); }
  function pumpForm(id, fromChrono) {
    const p = id ? S.pumps.find(z => z.id === id) : null, min = fromChrono != null ? fromChrono : p ? p.min : S.set.dureeCible, seul = p && p.g == null && p.dr == null;
    sheet(head(p ? 'Modifier le tirage' : fromChrono != null ? 'Bravo ! Combien de lait ?' : 'Ajouter un tirage') + '<input type="hidden" id="p_id" value="' + (id || '') + '"><div class="g2">' + stepper('Sein gauche', 'p_g', p ? p.g : '') + stepper('Sein droit', 'p_d', p ? p.dr : '') + '</div>' + fld('Ou seulement le total (ml)', 'p_tot', seul ? p.ml : '', 'number', 'inputmode="numeric"') + '<div class="g3">' + fld('Date', 'p_date', p ? p.d : (fromChrono != null && S.chrono ? SL.ymd(new Date(S.chrono.t0)) : today), 'date') + fld('Heure', 'p_t', p ? p.t : (fromChrono != null && S.chrono ? SL.hm(new Date(S.chrono.t0)) : hm), 'time') + fld('Durée (min)', 'p_min', min || '', 'number', 'inputmode="numeric"') + '</div>' + ((p && p.nd) || (S.alcool || []).some(a => Date.now() - SL.alcFin(a).getTime() < 24 * 3600000) ? '<label class="row s sb" style="gap:10px;padding:6px 2px"><input type="checkbox" id="p_nd" style="width:22px;height:22px"' + ((p ? p.nd : SL.alcDans(S, fromChrono != null && S.chrono ? SL.ymd(new Date(S.chrono.t0)) : today, fromChrono != null && S.chrono ? SL.hm(new Date(S.chrono.t0)) : hm)) ? ' checked' : '') + '><span>Lait à ne pas donner (tiré pendant une pause alcool)</span></label>' : '') + (p ? humBloc(p.id) : '') + '<button class="btn pri big" data-a="pumpSave">Enregistrer</button>' + (p ? '<button class="btn ghost" data-a="pumpDel" data-id="' + p.id + '">Supprimer ce tirage</button>' : ''), 'pump');
  }
  function feedForm(id) {
    const f = id ? S.feeds.find(z => z.id === id) : null;
    sheet(head(f ? 'Modifier la tétée' : 'Noter une tétée') + '<input type="hidden" id="f_id" value="' + (id || '') + '"><div class="g3">' + fld('Date', 'f_date', f ? f.d : today, 'date') + fld('Heure', 'f_t', f ? f.t : hm, 'time') + fld('Durée (min)', 'f_min', f ? f.min : '', 'number', 'inputmode="numeric"') + '</div><label class="f">Côté<select id="f_cote">' + ['', 'G', 'D', 'les deux'].map(c => '<option value="' + c + '"' + (f && f.cote === c ? ' selected' : '') + '>' + (c ? (c === 'G' ? 'Gauche' : c === 'D' ? 'Droit' : 'Les deux') : 'Non précisé') + '</option>').join('') + '</select></label><label class="row sb card"><input type="checkbox" id="f_refus" style="width:24px;min-height:24px"' + (f && f.refus ? ' checked' : '') + '><span class="grow">Il a refusé le sein<br><span class="xs mut">Ça compte quand même : tu as proposé, c\'est l\'essentiel.</span></span></label><button class="btn pri big" data-a="feedSave">Enregistrer</button>' + (f ? '<button class="btn ghost" data-a="feedDel" data-id="' + f.id + '">Supprimer</button>' : ''), 'feed');
  }
  function eauForm(id) {
    const w = id ? S.water.find(z => z.id === id) : null;
    sheet(head(w ? 'Corriger cette prise' : 'Quelle quantité ?') + '<input type="hidden" id="w_id" value="' + (id || '') + '">' + fld('Quantité (ml)', 'w_ml', w ? w.ml : '', 'number', 'inputmode="numeric" placeholder="par exemple 330"') + '<div class="g4">' + [150, 200, 330, 500, 750, 1000, 1500, 2000].map(v => '<button class="btn" data-a="wset" data-ml="' + v + '">' + (v >= 1000 ? SL.fmtL(v) : v) + '</button>').join('') + '</div><div class="g2">' + fld('Date', 'w_date', w ? w.d : today, 'date') + fld('Heure', 'w_t', w ? w.t : hm, 'time') + '</div><button class="btn pri big" data-a="eauSave">Enregistrer</button>' + (w ? '<button class="btn ghost" data-a="eauDel" data-id="' + w.id + '">Supprimer cette prise</button>' : ''), 'eau');
  }
  function growForm(id) {
    const m = id ? S.growth.find(z => z.id === id) : null;
    sheet(head(m ? 'Modifier la mesure' : 'Nouvelle mesure') + '<input type="hidden" id="g_id" value="' + (id || '') + '">' + fld('Date', 'g_date', m ? m.d : today, 'date') + '<div class="g3">' + fld('Poids (kg)', 'g_kg', m ? m.kg : '', 'text', 'inputmode="decimal"') + fld('Taille (cm)', 'g_cm', m ? m.cm : '', 'text', 'inputmode="decimal"') + fld('Tour de tête (cm)', 'g_pc', m ? m.pc : '', 'text', 'inputmode="decimal"') + '</div><button class="btn pri big" data-a="growSave">Enregistrer</button>' + (m ? '<button class="btn ghost" data-a="growDel" data-id="' + m.id + '">Supprimer</button>' : ''), 'grow');
  }
  /* Case « cahier de la nounou » : reprise de la saisie si on la modifie, sinon cochée d'office les jours où Léo est chez la nounou. */
  function nnDef(x, d) { return x ? SL.estNounou(x) : SL.nounouJour(S, d); }
  function bibForm(id) {
    const b = id ? S.bottles.find(z => z.id === id) : null, L = laitsOrd(), m0 = b ? (b.marque || '') : laitDefaut();
    if (m0 && L.indexOf(m0) < 0) L.push(m0);
    const ty = !b || b.type === 'maternel' ? 'maternel' : 'infantile';
    sheet(head(b ? 'Modifier le biberon' : 'Noter un biberon') + '<input type="hidden" id="b_id" value="' + (id || '') + '"><input type="hidden" id="b_type" value="' + ty + '"><div class="f">Quel lait ?<div class="g2">' + [['maternel', 'Lait maternel'], ['infantile', 'Lait infantile']].map(([k, t]) => '<button class="chipb' + (k === ty ? ' on' : '') + '" data-a="btype" data-t="' + k + '">' + t + '</button>').join('') + '</div></div>' +
      '<input type="hidden" id="b_marque" value="' + esc(m0) + '">' + (L.length ? '<div class="f" id="b_marques"' + (ty === 'maternel' ? ' style="display:none"' : '') + '>Quelle marque ?<div class="row" style="flex-wrap:wrap;gap:8px">' + L.map(m => '<button class="chipb' + (m === m0 ? ' on' : '') + '" data-a="bmarque" data-m="' + esc(m) + '">' + esc(m) + '</button>').join('') + '</div></div>' : '') +
      fld('Quantité bue (ml)', 'b_ml', b ? b.ml : '', 'number', 'inputmode="numeric"') + '<div class="g4">' + [30, 60, 90, 120, 150, 180, 210, 240].map(v => '<button class="btn" data-a="bset" data-ml="' + v + '">' + v + '</button>').join('') + '</div><div class="g2">' + fld('Date', 'b_date', b ? b.d : today, 'date') + fld('Heure', 'b_t', b ? b.t : hm, 'time') + '</div>' +
      '<div id="b_comp"></div>' + '<input type="hidden" id="b_nn" value="' + (nnDef(b, b ? b.d : today) ? '1' : '0') + '"><button class="chipb' + (nnDef(b, b ? b.d : today) ? ' on' : '') + '" data-a="nnTog" data-f="b_nn" style="width:100%;text-align:left;margin:6px 0">' + (nnDef(b, b ? b.d : today) ? '☑' : '☐') + ' Recopié du cahier de la nounou</button>' + fld('Note (facultatif)', 'b_note', b ? SL.noteSansNounou(b) : '', 'text', 'maxlength="80" placeholder="ex. a tout bu, a régurgité"') +
      '<button class="btn pri big" data-a="bibSave">Enregistrer</button>' + (b ? '<button class="btn ghost" data-a="bibDel" data-id="' + b.id + '">Supprimer</button>' : ''), 'bib');
    sel.bc = b && b.comp != null ? b.comp : null; bcDraw();
  }
  /* « Complément du biberon de 14 h 10 » : coché d'office si le précédent a moins de 45 min ; on peut décocher (vrai nouveau repas) ou cocher (complément tardif). */
  function bcAuto() { return SL.compDe(S, val('b_date') || today, val('b_t') || hm, val('b_id') || null); }
  function bcPrec() { const id = val('b_id') || null, d = val('b_date') || today, t = val('b_t') || hm, P = SL.prises({ bottles: S.bottles.filter(z => z.id !== id), feeds: S.feeds }, SL.addDays(d, -1), d).filter(g => g.dFin < d || (g.dFin === d && g.tFin <= t)), g = P[P.length - 1]; return g && (SL.diffDays(g.dFin, d) * 1440 + SL.min(t) - SL.min(g.tFin)) <= 180 ? g : null; }
  function bcDraw() {
    const z = $('#b_comp'); if (!z) return; const g = bcPrec(); if (!g) { z.innerHTML = ''; return; }
    const auto = !!bcAuto(), on = sel.bc == null ? auto : sel.bc === 1;
    z.innerHTML = '<button class="chipb' + (on ? ' on' : '') + '" data-a="bcTog" style="width:100%;text-align:left">' + (on ? '☑' : '☐') + ' Complément du biberon de ' + SL.fmtH(g.t) + ' (' + g.ml + ' ml)</button><div class="xs sb mut" style="margin-top:4px">' + (on ? 'Compté avec lui : un seul repas de ' + (g.ml + (num('b_ml') || 0)) + ' ml.' : 'Compté comme un nouveau repas.') + '</div>';
  }


  function ideeForm() {
    sheet(head('Nouveau message') + '<label class="f">C\'est...<select id="i_type">' + Object.keys(TYPES).map(k => '<option value="' + k + '">' + (k === 'idee' ? 'Une idée ou une envie' : k === 'bug' ? 'Un bug, un truc qui ne marche pas' : 'Une question') + '</option>').join('') + '</select></label><label class="f">Ton message<textarea id="i_txt" placeholder="Raconte ce que tu voulais faire et ce qui s\'est passé."></textarea></label><label class="btn">' + ic('photo', 20) + '<span id="i_lab">Joindre une capture d\'écran</span><input type="file" accept="image/*" id="i_img" hidden></label><button class="btn pri big" data-a="ideeSave">Enregistrer</button>', 'idee');
  }
  /* L'eau ne se laisse pas oublier : si elle est en retard, l'appli pose la question (toutes les 30 min au plus). */
  function eauAsk(force) {
    if (sheetKind || S.chrono || S.profil === 'papa') return; compute();
    const x = C.x, exp = SL.waterExpected(S, hm), late = x.water < exp - C.goal / 8;
    if (!force && (!late || hm < '08:30' || hm >= '22:30' || Date.now() - (S.seen.eauAsk || 0) < 30 * 60000)) return;
    S.seen.eauAsk = Date.now(); persist();
    const last = x.wn.length ? x.wn.slice().sort((a, b) => a.t < b.t ? 1 : -1)[0].t : null;
    sheet('<div class="card" style="align-items:center;text-align:center">' + mascot('soif', 96) + '<h1>Et ton eau ?</h1><div class="sb">' + (last ? 'Ta dernière prise notée date de ' + SL.fmtH(last) + '.' : 'Tu n\'as encore rien noté aujourd\'hui.') + ' Tu en es à ' + SL.fmtL(x.water) + ', et à cette heure-ci tu devrais approcher ' + SL.fmtL(exp) + '.</div><div class="b">Combien as-tu bu depuis ?</div></div><div class="g2"><button class="btn eau big" data-a="eau" data-ml="' + S.set.verre + '">Un verre (' + S.set.verre + ' ml)</button><button class="btn eau big" data-a="eau" data-ml="500">500 ml</button><button class="btn eau big" data-a="eau" data-ml="' + S.set.gourde + '">Une gourde</button><button class="btn big" data-a="eauForm">Autre quantité</button></div><div class="card" style="align-items:center"><div class="s b mut">Ou en gorgées à la paille <span id="gg_ml">≈ ' + (5 * S.set.gorgee) + ' ml</span></div><div class="step"><button data-a="gg" data-n="-1" aria-label="Une gorgée de moins">−</button><input id="gg_n" type="number" inputmode="numeric" value="5" aria-label="Nombre de gorgées"><button data-a="gg" data-n="1" aria-label="Une gorgée de plus">+</button><button data-a="gg" data-n="5" style="width:64px" aria-label="Cinq gorgées de plus">+5</button></div><button class="btn eau" data-a="ggAdd">Ajouter ces gorgées</button></div><button class="btn pri big" data-a="eauLater">Rien encore : je bois maintenant</button>' + (C.fl.base > 0 ? '<div class="xs sb mut" style="text-align:center">Ta série de ' + C.fl.base + ' jour' + (C.fl.base > 1 ? 's' : '') + ' compte sur toi.</div>' : ''), 'eauask');
  }
  function fete(kind, list) {
    confetti(); let h = '';
    if (kind === 'niveau') h = '<div class="card pop" style="align-items:center;text-align:center">' + mascot('fete', 96) + '<div class="s b mut">Nouveau grade</div><h1>' + esc(C.lvl.nom) + '</h1><div class="sb">Grade ' + C.lvl.i + ' sur ' + C.lvl.total + '. ' + (C.lvl.suivant ? 'Prochain : ' + esc(C.lvl.suivant) + '.' : 'Le sommet !') + '</div>' + ptsChip(C.pts) + '</div>';
    else if (kind === 'badge') h = list.map(id => { const b = SL.BADGES.find(z => z.id === id); return '<div class="card pop" style="align-items:center;text-align:center"><div class="badge"><span class="c" style="width:84px;height:84px">' + ic(b.i, 44) + '</span></div><div class="s b mut">Nouveau badge · +50 biberons</div><h1>' + esc(b.n) + '</h1><div class="sb">' + esc(b.d) + '</div></div>'; }).join('');
    else if (kind === 'etape') { const q = SL.QUESTS.filter(z => z.e === S.etape); h = '<div class="card pop" style="align-items:center;text-align:center">' + mascot('fete', 96) + '<div class="s b mut">Étape ' + S.etape + ' débloquée</div><h1>' + esc(SL.ETAPES[S.etape]) + '</h1><div class="sb">Tu as pris l\'habitude, alors voici un petit plus :</div></div>' + q.map(z => '<div class="card warm"><div class="t">' + esc(z.t(S)) + ' · +' + z.pts + ' biberons</div><div class="s sb">' + esc(z.w) + '</div></div>').join(''); }
    else h = list;
    sheet(h + '<button class="btn pri big" data-a="close">Super !</button>', 'fete');
  }

  /* ---------- Fichiers et photos ---------- */
  function readImg(file, max, cb) { const fr = new FileReader(); fr.onload = () => { const im = new Image(); im.onload = () => { const k = Math.min(1, max / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = r(im.width * k); c.height = r(im.height * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); cb(c.toDataURL('image/jpeg', 0.82)); }; im.onerror = () => toast('Image illisible.'); im.src = fr.result; }; fr.readAsDataURL(file); }
  let ideeImg = null;
  document.addEventListener('input', e => { if (e.target && /^b_(ml|t|date)$/.test(e.target.id)) bcDraw(); if (e.target && (e.target.id === 'a_t' || e.target.id === 'a_date')) alcRes(); if (e.target && (e.target.id === 'p_t' || e.target.id === 'p_date') && $('#p_nd') && !$('#p_nd').dataset.touche) $('#p_nd').checked = SL.alcDans(S, val('p_date') || today, val('p_t') || hm); });
  document.addEventListener('change', e => { if (e.target && e.target.id === 'p_nd') e.target.dataset.touche = 1;
    const t = e.target; if (t.dataset && t.dataset.chg === 'profil') { S.profil = t.value; saveLocal(); view = 'accueil'; compute(); render(); toast('Profil de ' + (S.profil === 'papa' ? (S.set.papa || 'Papa') : (S.set.prenom || 'Maman')) + ' activé'); return; }
    const f = t.files && t.files[0]; if (!f) return;
    if (t.id === 'f_photo') { if (S.photos.length >= 6) return toast('6 photos maximum : retire-en une d\'abord.'); readImg(f, 1100, u => { const id = SL.uid(); PH['photo:' + id] = u; idb.set('photo:' + id, u); S.photos.push(id); persist(); render(); toast('Photo ajoutée'); }); }
    else if (t.dataset.face && /gif|webp/.test(f.type) && f.size < 3e6) { const fr = new FileReader(); fr.onload = () => { PH['face:' + t.dataset.face] = fr.result; idb.set('face:' + t.dataset.face, fr.result); S.faces[t.dataset.face] = 1; persist(); render(); toast('Visage animé enregistré'); }; fr.readAsDataURL(f); }
    else if (t.dataset.face) readImg(f, 320, u => { PH['face:' + t.dataset.face] = u; idb.set('face:' + t.dataset.face, u); S.faces[t.dataset.face] = 1; persist(); render(); toast('Visage enregistré'); });
    else if (t.id === 'i_img') readImg(f, 1280, u => { ideeImg = u; const l = $('#i_lab'); if (l) l.textContent = 'Capture jointe'; });
    else if (t.id === 'f_import') { const fr = new FileReader(); fr.onload = () => { try { const d = JSON.parse(fr.result); if (d.format === 'saint-lait-import') { const res = SL.importData(S, d); settle(); render(); toast(res.pumps + ' tirages, ' + res.feeds + ' tétées et ' + res.growth + ' mesures importés'); } else if (d.v && d.set && d.pumps) { S = d; load.fix(); settle(); render(); toast('Sauvegarde restaurée'); } else toast('Ce fichier n\'est pas reconnu.'); } catch (err) { toast('Fichier illisible.'); } }; fr.readAsText(f); }
  });
  load.fix = () => { const def = SL.defaults(today); for (const k in def) if (S[k] === undefined) S[k] = def[k]; for (const k in def.set) if (S.set[k] === undefined) S.set[k] = def.set[k]; S.photos = S.photos || []; S.faces = S.faces || {}; S.sync = { last: 0, h: {}, init: false, mh: null }; S.profil = S.profil || 'maman'; SL.migrateIds(S); SL.consoFix(S); };
  function download(name, text) { try { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); toast('Sauvegarde téléchargée'); } catch (e) { toast('Le téléchargement est bloqué ici.'); } }
  async function ideeSend(i) {
    const txt = 'Le Saint Lait v' + VERSION + ' · ' + TYPES[i.type] + ' du ' + i.d + ' à ' + i.t + '\n\n' + i.txt, img = PH['idee:' + i.id];
    try {
      const data = { title: 'Le Saint Lait : ' + TYPES[i.type], text: txt };
      if (img && navigator.canShare) { const b = await (await fetch(img)).blob(), file = new File([b], 'capture.jpg', { type: 'image/jpeg' }); if (navigator.canShare({ files: [file] })) data.files = [file]; }
      if (navigator.share) { await navigator.share(data); i.envoye = 1; persist(); render(); return; }
      await navigator.clipboard.writeText(txt); toast('Message copié : colle-le dans WhatsApp ou par SMS.');
    } catch (e) { if (e && e.name !== 'AbortError') toast('Envoi impossible ici. Fais une capture de cet écran.'); }
  }

  /* ---------- Home Assistant (désactivé tant que la partie maison n'est pas installée) ---------- */
  async function ha(path, body) { const h = S.set.ha, res = await fetch(h.url.replace(/\/+$/, '') + path, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + h.token, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); if (!res.ok) throw new Error('HTTP ' + res.status); return res.json(); }
  let haT = null;
  function haPush() { const h = S.set.ha; if (!h || !h.on || !h.url || !h.token) return; clearTimeout(haT); haT = setTimeout(async () => { try { const x = SL.day(SL.index(S), SL.ymd(new Date())), setv = (e, v) => ha('/api/services/input_number/set_value', { entity_id: 'input_number.saint_lait_' + e, value: v }); await setv('eau_bue', x.water); await setv('eau_objectif', SL.waterGoal(S)); await setv('tirages_jour', x.n); } catch (e) {} }, 1500); }
  async function haPull() { const h = S.set.ha; if (!h || !h.on || !h.url || !h.token) return; try { const st = await ha('/api/states/input_number.saint_lait_eau_attente'), v = r(parseFloat(st.state) || 0); if (v > 0) { await ha('/api/services/input_number/set_value', { entity_id: 'input_number.saint_lait_eau_attente', value: 0 }); S.water.push({ id: SL.uid(), d: SL.ymd(new Date()), t: SL.hm(new Date()), ml: v, src: 'maison' }); commit(v + ' ml ajoutés depuis une notification'); } } catch (e) {} }

  /* ---------- Actions ---------- */
  const A = {
    go: d => { if (d.v === 'reglages') sel.appareils = null; go(d.v); }, back: () => go(go.prev && go.prev !== 'fiche' ? go.prev : 'bible'), fiche: d => { closeSheet(); go('fiche', d.id); }, close: () => { closeSheet(); compute(); render(); if (sel.humApres && S.profil !== 'papa') { const id = sel.humApres; sel.humApres = null; setTimeout(() => humAsk(id), 250); } },
    syncNon: () => { S.seen.syncNon = 1; saveLocal(); render(); },
    prodJour: d => { const i = +d.i; sel.prod = sel.prod === i ? null : i; render(); },
    factNext: () => { sel.fact = (sel.fact || 0) + 1; if (S.profil !== 'papa' && view === 'accueil') { const n = SL.insights(S, D, today, hm).length; sel.msg = (n + sel.fact) % (n + BIENFAITS.length); } render(); },
    syncIn: async () => { try { await window.SLSync.signIn(); } catch (e) { toast(e && e.code === 'auth/popup-blocked' ? 'La fenêtre Google a été bloquée : autorise les fenêtres pour cette page.' : 'Connexion annulée ou impossible.'); } },
    syncPair: async () => { try { await window.SLSync.pair(); render(); } catch (e) { toast('Liaison impossible pour l\'instant (' + ((e && e.code) || 'réseau') + ').'); } },
    syncRetry: () => { window.SLSync.retry(); toast('Vérification…'); },
    appRetirer: d => { const a = (sel.appareils || []).find(x => x.uid === d.uid); const nom = a && a.connu ? (a.type || 'Appareil') + ' de ' + (a.profil === 'papa' ? (S.set.papa || 'Papa') : (S.set.prenom || 'Maman')) : 'cet ancien accès';
      sheet(head('Retirer ' + esc(nom) + ' ?') + '<div class="s sb">Cet appareil ne recevra plus rien et ne pourra plus envoyer de notes. Ce qu\'il a déjà envoyé reste dans la base. Pour le relier de nouveau plus tard, il faudra un code.</div>' + (a && a.vu && Date.now() - a.vu < 3 * 864e5 ? '<div class="card warm s sb" style="padding:10px 12px;border-radius:16px">Attention : il a été utilisé ' + quandVu(a.vu) + '. Vérifie que ce n\'est pas un téléphone encore utilisé.</div>' : '') + '<button class="btn pri big" data-a="appRetirerOk" data-uid="' + esc(d.uid) + '">Oui, retirer</button>', 'retirer'); },
    appRetirerOk: async d => { try { await window.SLSync.retirer(d.uid); sel.appareils = null; closeSheet(); toast('Appareil retiré'); render(); } catch (e) { toast('Impossible pour l\'instant (' + ((e && e.code) || 'réseau') + ').'); } },
    syncAccept: async d => { try { await window.SLSync.approve(d.code); toast('Téléphone relié. Il se met à jour dans quelques secondes.'); } catch (e) { toast('Impossible pour l\'instant (' + ((e && e.code) || 'réseau') + ').'); } },
    syncRefuse: async d => { try { await window.SLSync.refuse(d.code); toast('Demande refusée'); } catch (e) {} },
    syncFull: () => { window.SLSync.full(); toast('Je relis toute la base et je renvoie ce qui manque…'); },
    syncApprove: async () => { const c = val('s_code'); if (c.trim().length < 6) return toast('Le code fait 6 caractères.'); try { await window.SLSync.approve(c); $('#s_code').value = ''; toast('Appareil relié. Il se met à jour dans quelques secondes.'); } catch (e) { toast(e && e.message === 'inconnu' ? 'Code inconnu : vérifie les caractères sur l\'autre écran.' : 'Liaison impossible (' + ((e && e.code) || 'réseau') + ').'); } },
    syncOut: async () => { await window.SLSync.signOut(); S.sync = { last: 0, h: {}, init: false, mh: null }; saveLocal(); render(); toast('Déconnecté. Tes données restent sur ce téléphone.'); },
    syncAllow: async () => { const e = val('s_allow').trim().toLowerCase(); if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(e)) return toast('Écris une adresse e-mail complète.'); try { await window.SLSync.allow(e); toast(e + ' peut maintenant se connecter.'); $('#s_allow').value = ''; } catch (err) { toast('Seul le propriétaire de la base peut autoriser une adresse.'); } },
    gg: d => { const root = sheetKind ? $('#sheetIn') : document, e = root.querySelector('#gg_n'); e.value = Math.max(1, (parseInt(e.value, 10) || 0) + Number(d.n)); const l = root.querySelector('#gg_ml'); if (l) l.textContent = '≈ ' + (e.value * S.set.gorgee) + ' ml'; },
    ggAdd: () => { const n = Math.max(1, parseInt((sheetKind ? $('#sheetIn') : document).querySelector('#gg_n').value, 10) || 0), ml = r(n * S.set.gorgee); if (sheetKind === 'eauask') closeSheet(); S.water.push({ id: SL.uid(), d: today, t: hm, ml, gg: n }); commit('+' + n + ' gorgée' + (n > 1 ? 's' : '') + ' (' + ml + ' ml)'); },
    insNext: () => { sel.ins = ((sel.ins || 0) + 1) % Math.max(1, SL.insights(S, D, today, hm).length); render(); },
    bar: d => { sel.bar = d.d; render(); }, gp: d => { sel.gp = d.d; render(); }, gk: d => { sel.gk = d.k; sel.gp = null; render(); }, histMore: () => { sel.hist = (sel.hist || 7) + 14; render(); },
    stp: d => { const e = document.getElementById(d.id); e.value = Math.max(0, (parseFloat(e.value) || 0) + Number(d.n)); }, wset: d => { $('#w_ml').value = d.ml; },
    eau: d => { if (sheetKind === 'eauask') closeSheet(); S.water.push({ id: SL.uid(), d: today, t: hm, ml: Number(d.ml) }); if (d.stay) { persist(); compute(); toast('+' + d.ml + ' ml, bien joué'); } else commit('+' + d.ml + ' ml'); },
    eauForm: d => eauForm(d.id), eauLater: () => { S.seen.eauAsk = Date.now() - 15 * 60000; persist(); closeSheet(); toast('Promis ? Je te repose la question dans un quart d\'heure.'); }, eauUndo: () => { const l = C.x.wn.slice().sort((a, b) => a.t < b.t ? 1 : -1)[0]; if (l) { S.water = S.water.filter(w => w.id !== l.id); commit('Dernière prise annulée'); } },
    eauSave: () => { const ml = num('w_ml'), id = val('w_id'); if (!ml || ml <= 0 || ml > 5000) return toast('Indique une quantité entre 1 et 5 000 ml.'); if (id) { const w = S.water.find(z => z.id === id); w.ml = r(ml); w.d = val('w_date') || today; w.t = val('w_t') || hm; } else S.water.push({ id: SL.uid(), d: val('w_date') || today, t: val('w_t') || hm, ml: r(ml) }); closeSheet(); commit(id ? 'Prise corrigée' : '+' + r(ml) + ' ml'); },
    eauDel: d => { S.water = S.water.filter(w => w.id !== d.id); closeSheet(); commit('Prise supprimée'); },
    chronoStart: () => { S.chrono = { start: Date.now(), t0: Date.now(), acc: 0, pause: false }; persist(); compute(); render(); chronoSheet(); }, chrono: () => chronoSheet(),
    chronoPause: () => { const c = S.chrono; if (c.pause) { c.pause = false; c.start = Date.now(); } else { c.acc += Date.now() - c.start; c.pause = true; } persist(); chronoSheet(); },
    chronoStop: () => { pumpForm(null, Math.max(1, r(chronoSec() / 60))); }, chronoCancel: () => { S.chrono = null; persist(); closeSheet(); compute(); render(); },
    pumpForm: d => pumpForm(d.id),
    alcForm: d => alcForm(d.id),
    repasForm: d => repasForm(d.id, d.al ? d.al.split(',') : null, d.src),
    rpF: d => { sel.rp.f = d.f; rpDraw(); },
    rpAl: d => { const l = sel.rp.al, i = l.indexOf(d.id); if (i >= 0) l.splice(i, 1); else l.push(d.id); rpDraw(); },
    rpAutre: () => { const id = SLR.perso(val('rp_autre')); if (!id) return toast('Écris le nom de l\'aliment'); if (!sel.rp.al.includes(id)) sel.rp.al.push(id); $('#rp_autre').value = ''; rpDraw(); },
    rpU: d => { sel.rp.u = d.u; rpDraw(); },
    rpSrc: d => { sel.rp.src = sel.rp.src === d.s ? null : d.s; rpDraw(); },
    rpAcc: d => { const n = +d.n; sel.rp.acc = sel.rp.acc === n ? null : n; rpDraw(); },
    rpRe: d => { const l = sel.rp.react, i = l.indexOf(d.t); if (i >= 0) l.splice(i, 1); else l.push(d.t); rpDraw(); },
    repasSave: () => {
      const p = sel.rp; if (!p) return; const autre = SLR.perso(val('rp_autre')); if (autre && !p.al.includes(autre)) p.al.push(autre);
      if (!p.al.length) return toast('Choisis au moins un aliment');
      if (!S.repas) S.repas = []; const id = val('rp_id'), q = num('rp_q');
      const rec = { d: val('rp_d') || today, t: val('rp_t') || hm, al: p.al.slice(), q: q == null ? null : q, u: p.u, src: p.src, marque: p.src === 'pot' ? (val('rp_m').trim() || null) : null, acc: p.acc, react: p.react.slice(), note: val('rp_n').trim() || null, nn: val('rp_nn') === '1' ? 1 : 0 };
      const anc = id ? S.repas.find(z => z.id === id) : null; if (anc) Object.assign(anc, rec); else { rec.id = SL.uid(); rec.by = S.profil; S.repas.push(rec); }
      const pris = !anc && p.src === 'maison' && p.cube ? cgPrend(p.al) : [];
      const nv = SLR.nouveaux(S, anc || rec); closeSheet(); commit(); sel.rp = null;
      toast((nv.length ? 'Noté. Première fois : ' + nv.map(SLR.nom).join(', ') + ' !' : 'Repas noté') + (pris.length ? ' 1 cube retiré du congélateur.' : '')); },
    repasDel: d => { S.repas = (S.repas || []).filter(z => z.id !== d.id); closeSheet(); commit(); toast('Repas supprimé'); },
    rpCube: () => { sel.rp.cube = !sel.rp.cube; rpDraw(); },
    crCoche: d => { const e = rpCoursesEtat(), i = e.c.indexOf(d.k); if (i >= 0) e.c.splice(i, 1); else e.c.push(d.k); S.set.rpCourses = { sem: e.sem, tour: e.tour, c: e.c.slice() }; commit(); },
    crAutre: () => { const e = rpCoursesEtat(); S.set.rpCourses = { sem: e.sem, tour: (e.tour || 0) + 1, c: [] }; commit(); },
    crCopie: async () => {
      const { L } = coursesListe(), t = 'Courses pour ' + S.set.bebe + '\n' + L.nouveaux.concat(L.aimes, L.base).map(a => '• ' + a.achat).concat(L.materiel.map(m => '• ' + m[1])).join('\n');
      try { if (navigator.share) { await navigator.share({ title: 'Courses pour ' + S.set.bebe, text: t }); return; } await navigator.clipboard.writeText(t); toast('Liste copiée : colle-la où tu veux.'); } catch (e) { if (e && e.name !== 'AbortError') toast('Copie impossible ici.'); } },
    cgForm: d => cgForm(d.al),
    cgAl: d => { sel.cg.al = sel.cg.al[0] === d.id ? [] : [d.id]; cgDraw(); },
    cgN: d => { sel.cg.n = Math.max(1, Math.min(30, sel.cg.n + Number(d.d))); cgDraw(); },
    cgSave: () => { const p = sel.cg; if (!p) return; const autre = SLR.perso(val('cg_autre')); if (autre) p.al = [autre]; if (!p.al.length) return toast('Choisis l\'aliment'); if (!S.congel) S.congel = []; S.congel.push({ id: SL.uid(), al: p.al.slice(), n: p.n, d: val('cg_d') || today, by: S.profil }); sel.cg = null; closeSheet(); commit(); toast(p.n + ' cubes au congélateur'); },
    cgMoins: d => { const c = (S.congel || []).find(z => z.id === d.id); if (!c) return; c.n = Math.max(0, c.n - 1); if (!c.n) S.congel = S.congel.filter(z => z !== c); commit(); },
    rpTab: d => { sel.rpTab = d.t; render(); },
    rpVers: () => { closeSheet(); go('repas'); },
    rpJ: () => { sel.rpJ = (sel.rpJ || 14) + 14; render(); },
    rcOpen: d => { sel.rcOpen = sel.rcOpen === d.id ? null : d.id; render(); },
    rcVoir: d => { sel.rpTab = 'recettes'; sel.rcOpen = d.id; render(); const e = document.getElementById('rc_' + d.id); if (e) e.scrollIntoView({ block: 'start' }); },
    bjOpen: d => { sel.bjOpen = sel.bjOpen === d.d ? null : d.d; render(); },
    bjPlus: () => { sel.bjN = (sel.bjN || 7) + 14; render(); },
    bmN: d => { sel.bmN = Number(d.n) || 7; render(); },
    divOk: () => { S.seen.divOk = true; saveLocal(); render(); },
    hum: d => { const p = S.pumps.find(z => z.id === d.id); if (!p) return; p.hum = Number(d.n); document.querySelectorAll('#sheet .hum').forEach(b => b.classList.toggle('on', b.dataset.n === d.n)); const m = $('#humMot'); if (m) m.textContent = p.hum <= 2 ? 'Merci de l\'avoir noté. Les tirages difficiles arrivent, ils ne disent rien de toi.' : p.hum >= 4 ? 'Tant mieux, garde ce moment en tête.' : 'Noté.'; persist(); },
    humRes: d => { const p = S.pumps.find(z => z.id === d.id); if (!p) return; const l = new Set(p.res || []); if (l.has(d.r)) l.delete(d.r); else l.add(d.r); p.res = [...l]; document.querySelectorAll('#sheet [data-a=humRes]').forEach(b => b.classList.toggle('on', l.has(b.dataset.r))); persist(); },
    evAutre: () => { sel.evSaut = (sel.evSaut || 0) + 1; render(); },
    evFait: d => { const a = SLE.ACT.find(x => x.id === d.act); if (a && a.v) return evFaitForm(d.act); evNote(d.act, a ? null : null); sel.evSaut = 0; commit(d.act === 'routine' ? 'Bonne nuit ' + S.set.bebe + ' !' : 'Noté, bravo !'); },
    evMin: d => { evNote(d.act, Number(d.n) || 5); sel.evSaut = 0; closeSheet(); commit('Noté : ' + d.n + ' min sur le ventre'); },
    evDefait: d => { const l = (S.eveil || []).filter(e => e.d === today && e.act === d.act); if (!l.length) return; const x = l[l.length - 1]; S.eveil = S.eveil.filter(e => e.id !== x.id); commit('Annulé'); },
    evAnnivOk: () => { S.seen.anniv = today; saveSet0(); render(); },
    alcN: d => { sel.alcN = Number(d.n) || 1; document.querySelectorAll('[data-a=alcN]').forEach(b => b.classList.toggle('on', Number(b.dataset.n) === sel.alcN)); alcRes(); },
    alcSave: () => { const id = val('a_id'), rec = { d: val('a_date') || today, t: val('a_t') || hm, n: sel.alcN || 1 }; if (!S.alcool) S.alcool = []; const anc = id ? S.alcool.find(z => z.id === id) : null; if (anc) Object.assign(anc, rec); else { rec.id = SL.uid(); S.alcool.push(rec); } closeSheet(); commit(); const f = SL.alcFin(rec); toast('Noté. Lait de nouveau bon à donner à partir de ' + quandTxt(SL.ymd(f), SL.hm(f)) + '.'); },
    alcDel: d => { S.alcool = (S.alcool || []).filter(z => z.id !== d.id); closeSheet(); commit(); toast('Pause supprimée'); },
    pumpSave: () => {
      const id = val('p_id'), g = num('p_g'), dr = num('p_d'), tot = num('p_tot'), ml = (g != null || dr != null) ? (g || 0) + (dr || 0) : tot;
      if (ml == null || ml < 0 || ml > 1000) return toast('Indique la quantité de lait (gauche et droit, ou le total).');
      const d = val('p_date') || today, t = val('p_t') || hm, min = num('p_min'), wasChrono = !id && !!S.chrono && sheetKind === 'pump';
      const rec = { d, t, ml: r(ml), g: g != null || dr != null ? r(g || 0) : null, dr: g != null || dr != null ? r(dr || 0) : null, min: min ? r(min) : null };
      const anc = id ? S.pumps.find(z => z.id === id) : null, nd = !!($('#p_nd') && $('#p_nd').checked);
      if (nd) rec.nd = true; else if (anc) delete anc.nd;
      if (anc) Object.assign(anc, rec); else { rec.id = SL.uid(); S.pumps.push(rec); }
      if (wasChrono) S.chrono = null;
      saveLocal(); /* le tirage est sur le téléphone avant tout le reste */
      const moi = anc ? anc.id : rec.id, slot = SL.slotOf(S, t), avg = SL.slotAvg(S, D, today, 30)[slot], best = S.pumps.reduce((a, p) => p.id === moi ? a : Math.max(a, p.ml || 0), 0);
      closeSheet(); const lvl0 = C.lvl.i, bad0 = Object.keys(S.badges).length; commit();
      if (id) return toast('Tirage modifié');
      if (C.lvl.i > lvl0 || Object.keys(S.badges).length > bad0) { sel.humApres = moi; return; } /* la question d'humeur viendra juste après le badge */
      const record = best > 0 && ml > best, dlt = avg != null ? r(ml - avg) : null;
      if (record) confetti();
      sheet('<div class="card pop" style="align-items:center;text-align:center">' + mascot(record || (dlt != null && dlt >= 0) ? 'fete' : 'content', 96) + '<div class="big">' + r(ml) + ' ml</div><div class="b">' + (record ? 'Record battu ! Ton plus gros tirage.' : dlt == null ? 'Tirage enregistré, bravo.' : dlt >= 0 ? '+' + dlt + ' ml par rapport à ton ' + SL.fmtH(S.set.creneaux[slot]) + ' habituel' : 'Un peu sous ton ' + SL.fmtH(S.set.creneaux[slot]) + ' habituel. Ça arrive, et ce tirage a quand même passé commande pour demain.') + '</div>' + ptsChip('+' + SL.pumpPoints(ml)) + '</div>' + humBloc(moi) + '<div class="card warm"><div class="t">Et maintenant</div><div class="s sb">Un grand verre d\'eau, et tu peux être fière de toi.</div></div><div class="g2"><button class="btn eau big" data-a="eau" data-ml="' + S.set.verre + '">+ ' + S.set.verre + ' ml d\'eau</button><button class="btn pri big" data-a="close">Super !</button></div>', 'fete');
    },
    pumpDel: d => { S.pumps = S.pumps.filter(p => p.id !== d.id); closeSheet(); commit('Tirage supprimé'); },
    feedForm: d => feedForm(d.id),
    feedSave: () => { const id = val('f_id'), rec = { d: val('f_date') || today, t: val('f_t') || hm, min: num('f_min') ? r(num('f_min')) : null, cote: val('f_cote') || null, refus: $('#f_refus').checked }; if (id) Object.assign(S.feeds.find(z => z.id === id), rec); else { rec.id = SL.uid(); S.feeds.push(rec); } closeSheet(); commit(rec.refus ? 'Noté. Tu as proposé, c\'est ce qui compte.' : 'Tétée notée'); if (rec.refus && !id) fete('texte', '<div class="card" style="align-items:center;text-align:center">' + mascot('content', 84) + '<h2>Ce n\'est pas toi qu\'il refuse</h2><div class="sb">Il s\'impatiente parce que le biberon coule plus vite. Un tirage dans l\'heure garde ta production intacte, et te rapporte un bonus.</div></div><button class="btn" data-a="fiche" data-id="refus">Lire la fiche complète</button>'); },
    feedDel: d => { S.feeds = S.feeds.filter(f => f.id !== d.id); closeSheet(); commit('Tétée supprimée'); },
    vacForm: d => vacForm(d.id),
    vacNom: d => { $('#v_nom').value = d.n; document.querySelectorAll('#sheetIn [data-a=vacNom]').forEach(c => c.classList.toggle('on', c.dataset.n === d.n)); },
    vacSave: () => { const nom = val('v_nom').trim(); if (!nom) return toast('Choisis le vaccin'); if (!S.vaccins) S.vaccins = []; const id = val('v_id'), rec = { d: val('v_d') || today, nom, lot: val('v_lot').trim() || null, par: val('v_par').trim() || null };
      const o = id ? S.vaccins.find(z => z.id === id) : null; if (o) Object.assign(o, rec); else S.vaccins.push(Object.assign({ id: SL.uid(), by: S.profil }, rec)); closeSheet(); commit('Vaccin noté'); },
    vacDel: d => { S.vaccins = (S.vaccins || []).filter(z => z.id !== d.id); closeSheet(); commit('Vaccin supprimé'); },
    ordre: d => { const v = d.o === '1'; if (!!S.set.ordreRecent === v) return; S.set.ordreRecent = v; commit(v ? 'Le plus récent en haut' : 'Du matin au soir'); },
    garde: d => { if (!S.garde) S.garde = []; const g = SL.gardeJour(S, d.d); if (g) g.ou = d.o; else S.garde.push({ id: SL.uid(), by: S.profil, d: d.d, ou: d.o }); commit(d.o === 'nounou' ? 'Noté : chez la nounou' : 'Noté : pas chez la nounou'); },
    cycleDecale: () => { S.set.cycleNounou = SL.addDays(S.set.cycleNounou || today, 7); commit('Cycle décalé d\'une semaine'); },
    nnTog: d => { const i = $('#' + d.f), on = i.value !== '1'; i.value = on ? '1' : '0'; const c = document.querySelector('#sheetIn [data-a=nnTog]'); c.classList.toggle('on', on); c.innerHTML = (on ? '☑' : '☐') + ' Recopié du cahier de la nounou'; },
    rgActive: () => { S.set.suiviRegles = true; commit('Suivi des règles activé'); },
    rgDesactive: () => { S.set.suiviRegles = false; commit('Suivi des règles désactivé'); },
    rgOui: d => { if (!S.regles) S.regles = []; S.regles.push({ id: SL.uid(), by: S.profil, d: SL.addDays(today, -Number(d.j || 0)), f: null }); S.seen.reglesQ = today; commit('Noté. Prends soin de toi.'); },
    rgNon: () => { S.seen.reglesQ = today; commit(); },
    rgFin: () => { const p = SL.reglesJour(S, today); if (p) p.f = today; commit('Règles terminées, noté'); },
    rgForm: d => rgForm(d.id),
    rgSave: () => { if (!S.regles) S.regles = []; const id = val('rg_id'), d0 = val('rg_d') || today, f = val('rg_f') || null; if (f && f < d0) return toast('Le dernier jour est avant le premier');
      const o = id ? S.regles.find(z => z.id === id) : null; if (o) Object.assign(o, { d: d0, f }); else S.regles.push({ id: SL.uid(), by: S.profil, d: d0, f }); S.seen.reglesQ = today; closeSheet(); commit('Noté'); },
    rgDel: d => { S.regles = (S.regles || []).filter(z => z.id !== d.id); closeSheet(); commit('Supprimé'); },
    santeVu: () => { S.seen.santeVu = today; commit(); },
    exForm: d => exForm(d.id),
    exType: d => { $('#x_type').value = d.t; document.querySelectorAll('#sheetIn [data-a=exType]').forEach(c => c.classList.toggle('on', c.dataset.t === d.t)); },
    exOpen: d => { sel.exOpen = sel.exOpen === d.id ? null : d.id; render(); },
    exSave: () => { const type = val('x_type').trim() || 'Consultation'; if (!S.examens) S.examens = []; const id = val('x_id'), n = k => { const v = num(k); return v == null ? null : v; },
      rec = { d: val('x_d') || today, type, kg: n('x_kg'), cm: n('x_cm'), pc: n('x_pc'), par: val('x_par').trim() || null, note: val('x_note').trim() || null };
      const o = id ? S.examens.find(z => z.id === id) : null; if (o) Object.assign(o, rec); else S.examens.push(Object.assign({ id: SL.uid(), by: S.profil }, rec));
      /* Les mesures de l'examen rejoignent la courbe de croissance. */
      if (rec.kg || rec.cm || rec.pc) { let g = S.growth.find(z => z.d === rec.d); if (!g) { g = { id: SL.uid(), d: rec.d }; S.growth.push(g); S.growth.sort((a, b) => a.d < b.d ? -1 : 1); } for (const k of ['kg', 'cm', 'pc']) if (rec[k]) g[k] = rec[k]; }
      closeSheet(); commit('Examen noté'); },
    exDel: d => { S.examens = (S.examens || []).filter(z => z.id !== d.id); closeSheet(); commit('Examen supprimé'); },
    recap: d => recapSheet(d.k, d.n),
    recapPartage: async () => { const t = sel.recapTxt || ''; try { if (navigator.share) { await navigator.share({ title: 'Récap de ' + S.set.bebe, text: t }); return; } await navigator.clipboard.writeText(t); toast('Récap copié : colle-le où tu veux.'); } catch (e) { if (e && e.name !== 'AbortError') toast('Copie impossible ici.'); } },
    rythmeVoir: () => { go('leo'); setTimeout(() => { const e = document.getElementById('rythme'); if (e) e.scrollIntoView({ block: 'start' }); }, 50); },
    bcTog: () => { const auto = !!bcAuto(), on = sel.bc == null ? auto : sel.bc === 1; sel.bc = on ? 0 : 1; bcDraw(); },
    bibQ: d => { const b = { id: SL.uid(), d: today, t: hm, type: d.type === 'maternel' ? 'maternel' : 'infantile', ml: Number(d.ml) }; if (b.type === 'infantile' && d.marque) b.marque = d.marque; const g = SL.compDe(S, b.d, b.t); S.bottles.push(b); sel.bib = { id: b.id, at: Date.now() }; commit(g ? 'Complément noté : ' + (g.ml + b.ml) + ' ml au total avec le biberon de ' + SL.fmtH(g.t) : 'Biberon noté : ' + b.ml + ' ml à ' + b.t); },
    add: () => setDial(!dialOpen),
    bibForm: d => bibForm(d.id), bset: d => { $('#b_ml').value = d.ml; },
    bibSave: () => { const id = val('b_id'), ml = num('b_ml'); if (!ml || ml <= 0 || ml > 500) return toast('Indique la quantité bue, en ml.'); const type = val('b_type'), marque = type === 'maternel' ? '' : val('b_marque').trim(), note = val('b_note').trim(), rec = { d: val('b_date') || today, t: val('b_t') || hm, type, ml: r(ml), nn: val('b_nn') === '1' ? 1 : 0 }; let o; if (id) { o = S.bottles.find(z => z.id === id); Object.assign(o, rec); } else { rec.id = SL.uid(); S.bottles.push(rec); o = rec; } if (marque) o.marque = marque; else delete o.marque; if (note) o.note = note; else delete o.note;
      { const auto = !!SL.compDe(S, o.d, o.t, o.id); if (sel.bc == null || (sel.bc === 1) === auto) delete o.comp; else o.comp = sel.bc; }
      const g = (o.comp === 1 || (o.comp == null && SL.compDe(S, o.d, o.t, o.id))) ? SL.prises(S, SL.addDays(o.d, -1), o.d).find(p => p.items.some(i => i.x === o)) : null; sel.bc = null; closeSheet(); commit(g && g.comp ? 'Complément noté : ' + g.ml + ' ml au total avec le biberon de ' + SL.fmtH(g.t) : 'Biberon noté'); },
    bmarque: d => { $('#b_marque').value = d.m; document.querySelectorAll('#b_marques .chipb').forEach(c => c.classList.toggle('on', c.dataset.m === d.m)); if ($('#b_type').value === 'maternel') A.btype({ t: 'infantile' }); },
    /* Lait maternel : pas de marque à choisir, le bloc disparaît. */
    btype: d => { $('#b_type').value = d.t; document.querySelectorAll('#sheetIn [data-a=btype]').forEach(c => c.classList.toggle('on', c.dataset.t === d.t)); const m = $('#b_marques'); if (m) m.style.display = d.t === 'maternel' ? 'none' : ''; },
    transForm: () => transForm(),
    transSave: () => { const cap = v => v.trim().replace(/\s+/g, ' ').slice(0, 24), de = cap(val('t_de')), vers = cap(val('t_vers')), dd = val('t_d') || today; if (!de) return toast('Indique au moins le lait actuel.'); if (vers && vers.toLowerCase() === de.toLowerCase()) return toast('Le nouveau lait est le même que l\'actuel.'); S.set.laits = vers ? [de, vers] : [de]; S.set.transition = vers ? { de, vers, debut: dd > today ? today : dd } : null; if ($('#t_old').checked) for (const b of S.bottles) if (b.type !== 'maternel' && !b.marque) b.marque = de; closeSheet(); commit(vers ? 'Changement de lait noté : ' + de + ' vers ' + vers : 'Lait noté : ' + de); },
    transEnd: () => { const t = S.set.transition; if (!t) return; S.set.laits = [t.vers].concat((S.set.laits || []).filter(x => x !== t.vers && x !== t.de)); S.set.transition = null; commit('Transition terminée : ' + t.vers + ' devient le lait par défaut.'); },
    msgNext: d => { const n = SL.insights(S, D, today, hm).length + BIENFAITS.length; sel.msg = ((d && d.k != null ? Number(d.k) : (sel.msg || 0)) + 1) % n; render(); },
    dialClose: () => setDial(false),
    bibDel: d => { S.bottles = S.bottles.filter(b => b.id !== d.id); closeSheet(); commit('Biberon supprimé'); },
    growForm: d => growForm(d.id),
    growSave: () => { const id = val('g_id'), rec = { d: val('g_date') || today, kg: num('g_kg'), cm: num('g_cm'), pc: num('g_pc') }; if (!rec.kg && !rec.cm && !rec.pc) return toast('Indique au moins une mesure.'); if (id) Object.assign(S.growth.find(z => z.id === id), rec); else { rec.id = SL.uid(); S.growth.push(rec); } S.growth.sort((a, b) => a.d < b.d ? -1 : 1); closeSheet(); commit('Mesure enregistrée'); },
    growDel: d => { S.growth = S.growth.filter(m => m.id !== d.id); closeSheet(); commit('Mesure supprimée'); },
    check: d => { const c = S.checks[today] = S.checks[today] || {}; if (c[d.id]) delete c[d.id]; else c[d.id] = 1; commit(c[d.id] ? 'Objectif validé' : 'Objectif décoché'); },
    qInfo: d => { const q = SL.QUESTS.find(z => z.id === d.id); sheet(head(esc(q.t(S))) + '<div class="card warm"><div class="t">Pourquoi cet objectif · +' + q.pts + ' biberons</div><div class="sb">' + esc(q.w) + '</div></div><div class="s sb mut">Cet objectif se valide tout seul avec ce que tu notes dans l\'appli.</div>' + (q.fiche ? '<button class="btn" data-a="fiche" data-id="' + q.fiche + '">Lire la fiche</button>' : '')); },
    badge: d => { const b = SL.BADGES.find(z => z.id === d.id), ok = C.got[b.id]; sheet(head(esc(b.n)) + '<div class="card" style="align-items:center;text-align:center"><div class="badge' + (ok ? '' : ' off') + '"><span class="c" style="width:84px;height:84px">' + ic(b.i, 44) + '</span></div><div class="b">' + esc(b.d) + '</div><div class="s sb mut">' + (ok ? 'Gagné' + (S.badges[b.id] ? ' le ' + fmtDate(S.badges[b.id], true) : '') : 'Pas encore gagné. Il rapporte 50 biberons.') + '</div></div>'); },
    grades: () => sheet(head('Les grades du Saint Lait') + '<div class="card">' + SL.LEVELS.map((l, i) => '<div class="li"><span class="b" style="width:28px">' + (i + 1) + '</span><span class="grow ' + (i + 1 === C.lvl.i ? 'b' : 'sb') + '">' + esc(l.n) + (i + 1 === C.lvl.i ? ' · tu es ici' : '') + '</span><span class="xs sb mut">' + nb(l.p) + '</span></div>').join('') + '</div><div class="s sb mut">Tu gagnes des biberons à chaque tirage, chaque tétée, chaque verre d\'eau et chaque objectif.</div>'),
    ideeForm: () => { ideeImg = null; ideeForm(); },
    ideeSave: () => { const txt = val('i_txt').trim(); if (!txt) return toast('Écris ton message d\'abord.'); const i = { id: SL.uid(), d: today, t: hm, type: val('i_type'), txt, de: S.profil }; if (ideeImg) { PH['idee:' + i.id] = ideeImg; idb.set('idee:' + i.id, ideeImg); } S.ideas.push(i); ideeImg = null; closeSheet(); persist(); render(); toast('Message enregistré. Touche « Envoyer » pour le transmettre.'); },
    ideeSend: d => ideeSend(S.ideas.find(i => i.id === d.id)), ideeDel: d => { S.ideas = S.ideas.filter(i => i.id !== d.id); idb.del('idee:' + d.id); delete PH['idee:' + d.id]; persist(); render(); },
    photoDel: d => { S.photos = S.photos.filter(i => i !== d.id); idb.del('photo:' + d.id); delete PH['photo:' + d.id]; persist(); render(); toast('Photo retirée'); },
    faceDel: () => { ['jour', 'nuit', 'fete'].forEach(k => { idb.del('face:' + k); delete PH['face:' + k]; }); S.faces = {}; persist(); render(); },
    pieces: () => { S.conso.valves = { d: today, j: (S.conso.valves && S.conso.valves.j) || 45 }; S.pieces = today; commit('C\'est noté. Je compte les jours pour toi.'); },
    consoForm: d => consoForm(d.id),
    consoSave: () => { const id = val('c_id'), j = Math.max(7, Math.min(720, r(num('c_j') || 45))), dd = val('c_d') || today; S.conso[id] = { d: dd > today ? today : dd, j }; if (id === 'valves') S.pieces = S.conso[id].d; closeSheet(); commit('C\'est noté. Je compte les jours pour toi.'); },
    consoNow: () => { const id = val('c_id'), j = Math.max(7, Math.min(720, r(num('c_j') || 45))); S.conso[id] = { d: today, j }; if (id === 'valves') S.pieces = today; closeSheet(); commit('Pièces neuves notées aujourd\'hui. Je te préviens dix jours avant le prochain changement.'); },
    consoStop: () => { const id = val('c_id'); delete S.conso[id]; if (id === 'valves') S.pieces = null; closeSheet(); commit('Cette pièce n\'est plus suivie.'); },
    export: () => download('saint-lait-sauvegarde-' + today + '.json', JSON.stringify(S)),
    saveSet: () => {
      const s = S.set, cr = val('s_creneaux').split(/[,;]/).map(x => x.trim().replace('h', ':').replace(/^(\d):/, '0$1:').replace(/:$/, ':00')).filter(x => /^\d{2}:\d{2}$/.test(x)).sort();
      if (!cr.length) return toast('Indique au moins un horaire de tirage, par exemple 10:00.');
      s.prenom = val('s_prenom').trim() || s.prenom; s.papa = val('s_papa').trim() || s.papa || ''; s.bebe = val('s_bebe').trim() || s.bebe; s.naissance = val('s_naissance') || s.naissance; s.poids = num('s_poids') || s.poids; s.marge = Math.max(0, Math.min(30, num('s_marge') == null ? s.marge : num('s_marge')));
      s.verre = num('s_verre') || s.verre; s.gourde = num('s_gourde') || s.gourde; s.gorgee = Math.max(5, Math.min(80, r(num('s_ggcal') ? s.gourde / num('s_ggcal') : (num('s_gorgee') || s.gorgee)))); s.creneaux = cr; s.tiragesReq = Math.max(1, r(num('s_req') || cr.length)); s.dureeCible = num('s_duree') || s.dureeCible; s.premierAvant = val('s_premier') || s.premierAvant; s.theme = val('s_theme'); s.reduction = $('#s_reduc').checked; s.coucher = val('s_coucher') || s.coucher || '20:30'; s.lever = val('s_lever') || s.lever || '07:00'; s.rappelDodo = !!($('#s_rdodo') && $('#s_rdodo').checked);
      s.ha = { url: val('s_haurl').trim(), token: val('s_hatoken').trim(), on: $('#s_haon').checked }; commit('Réglages enregistrés');
    },
    haTest: async () => { A.saveSet(); try { await ha('/api/'); toast('Liaison réussie avec Home Assistant'); } catch (e) { toast('Pas de réponse de Home Assistant (' + e.message + ').'); } }
  };
  document.addEventListener('click', e => { const t = e.target.closest('[data-a]'); if (!t) { if (e.target.id === 'sheet' && sheetKind !== 'chrono' && sheetKind !== 'eauask') A.close(); return; } const f = A[t.dataset.a]; if (f) { e.preventDefault(); if (dialOpen && t.dataset.a !== 'add') setDial(false);
      try { f(t.dataset); }
      catch (err) { journal(err, 'action ' + t.dataset.a); saveLocal(); try { if (window.SLSync) window.SLSync.push(); } catch (x) {} try { closeSheet(); } catch (x) {} try { compute(); render(); } catch (x) {} toast('Un souci est survenu. Vérifie que ta saisie apparaît bien ; je suis prévenu automatiquement.'); }
    } });
  window.addEventListener('error', e => journal(e.error || e.message, 'page'));
  window.addEventListener('unhandledrejection', e => journal(e, 'tâche de fond', true));
  window.addEventListener('storage', e => { if (e.key === VKEY) { verGarde(); return; } if (e.key === KEY + '.rev' && adopte()) { try { compute(); if (!sheetKind && !(document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))) render(); } catch (x) {} } });

  /* ---------- Démarrage ---------- */
  async function start() {
    load(); compute();
    if (!S.seen.init) { S.seen.init = 1; settle(); }
    render();
    await idb.open(); PH = await idb.all(); render();
    timer = setInterval(() => {
      if (S.chrono) { const b = $('#chronoBig'), m = $('#chronoMini'), a = $('#chronoArc'); if (b) b.textContent = chronoTxt(); if (m) m.textContent = chronoTxt(); if (a) a.setAttribute('stroke-dasharray', r(364 * Math.min(1, chronoSec() / 60 / S.set.dureeCible)) + ' 364'); }
      if (S.sync.code && window.SLSync && window.SLSync.status().etat === 'refuse' && Date.now() % 5000 < 1000) window.SLSync.retry();
      const n = new Date(); if (SL.hm(n) !== hm && !sheetKind && !(document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))) { compute(); render(); eauAsk(); dodoAsk(); }
    }, 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { adopte(); haPull(); if (!sheetKind) { compute(); render(); eauAsk(); dodoAsk(); } } });
    haPull(); setTimeout(eauAsk, 1500);
    if (S.chrono && S.profil !== 'papa') setTimeout(() => { try { if (!sheetKind) chronoSheet(); } catch (e) {} }, 300); /* un tirage chronométré en cours reprend tout de suite à l'écran */
    if (window.FB_CONFIG) import('./sync.js').then(m => m.start({
      getS: () => S, save: saveLocal, onPaired: () => { saveLocal(); toast('Téléphone relié !'); },
      onStatus: () => { if (sheetKind || (document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName))) return; if (view === 'reglages' || view === 'accueil') render(); },
      onRemote: n => { if (!n) return; compute(); for (const id in C.got) if (!S.badges[id]) S.badges[id] = today; S.seen.lvl = Math.max(S.seen.lvl || 0, C.lvl.i); saveLocal(); if (!sheetKind && !(document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))) render(); }
    })).catch(() => {});
    /* Mise à jour automatique, même si l'appli n'est jamais vraiment fermée (seulement réduite) :
       on redemande au serveur s'il y a une nouvelle version à chaque retour au premier plan, au retour du réseau et toutes les 30 minutes ;
       dès qu'elle est prête, l'appli se recharge toute seule, au premier moment où on n'est pas en train de saisir quelque chose. */
    try { if ('serviceWorker' in navigator && location.protocol === 'https:') {
      const avait = !!navigator.serviceWorker.controller; let aRecharger = false;
      const recharge = () => { if (!aRecharger || sheetKind || (document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))) return; aRecharger = false; location.reload(); };
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (avait) { aRecharger = true; recharge(); } });
      setInterval(recharge, 2000);
      /* Une seule version à la fois : le service worker demande sa version à chaque fenêtre et recharge celles qui sont restées en arrière (voir sw.js). */
      navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.type === 'quelleVersion') { try { (e.source || navigator.serviceWorker.controller).postMessage({ type: 'maVersion', v: VERSION }); } catch (x) {} } });
      navigator.serviceWorker.ready.then(reg => { try { const sw = navigator.serviceWorker.controller || reg.active; if (sw) sw.postMessage({ type: 'version', v: VERSION }); } catch (x) {} }).catch(() => {});
      navigator.serviceWorker.register('sw.js').then(reg => {
        const verif = () => { try { reg.update().catch(() => {}); } catch (e) {} try { const sw = navigator.serviceWorker.controller || reg.active; if (sw && navigator.onLine) sw.postMessage({ type: 'verifCache' }); } catch (e) {} };
        verif();
        document.addEventListener('visibilitychange', () => { if (!document.hidden) verif(); });
        window.addEventListener('online', verif); setInterval(verif, 30 * 60000);
      }).catch(() => {});
    } } catch (e) {}
  }
  window.SaintLait = { importCarnet, hist: () => [histWant(), hSkip, hReal()], get state() { return S; }, eauAsk, refresh: () => { compute(); render(); } };
  start();
})();
