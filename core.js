/* Le Saint Lait — moteur (calculs purs, sans affichage). Fonctionne dans le navigateur et dans Node (tests). */
(function (g) {
  'use strict';
  const SL = {};
  const pad = n => String(n).padStart(2, '0');
  SL.ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  SL.hm = d => pad(d.getHours()) + ':' + pad(d.getMinutes());
  SL.parse = s => { const a = s.split('-').map(Number); return new Date(a[0], a[1] - 1, a[2]); };
  SL.addDays = (s, n) => { const d = SL.parse(s); d.setDate(d.getDate() + n); return SL.ymd(d); };
  SL.diffDays = (a, b) => Math.round((SL.parse(b) - SL.parse(a)) / 864e5);
  SL.min = t => { const a = t.split(':').map(Number); return a[0] * 60 + a[1]; };
  SL.mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
  SL.sd = a => { if (a.length < 2) return 0; const m = SL.mean(a); return Math.sqrt(SL.mean(a.map(x => (x - m) * (x - m)))); };
  SL.uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  SL.fmtL = ml => (ml / 1000).toFixed(2).replace('.', ',').replace(/0$/, '') + ' L';
  SL.fmtH = t => { const a = t.split(':'); return Number(a[0]) + ' h' + (a[1] === '00' ? '' : ' ' + a[1]); };

  SL.PRISES = ['08:00', '10:00', '12:00', '13:30', '15:30', '17:00', '19:00', '21:00'];
  SL.LEVELS = [
    { n: 'Novice du lait', p: 0 }, { n: 'Enfant de chœur', p: 1000 }, { n: 'Apprentie laitière', p: 2500 }, { n: 'Sœur de lait', p: 5000 },
    { n: 'Diaconesse du biberon', p: 9000 }, { n: 'Gardienne de la source', p: 14000 }, { n: 'Mère supérieure', p: 20000 },
    { n: 'Abbesse de la Voie lactée', p: 27000 }, { n: 'Bienheureuse', p: 35000 }, { n: 'Sainte', p: 45000 },
    { n: 'Archange du lait', p: 58000 }, { n: 'Papesse du Lait', p: 75000 }
  ];

  SL.defaults = today => ({
    v: 1, start: today, etape: 1, pumps: [], feeds: [], water: [], growth: [], bottles: [], alcool: [], eveil: [], repas: [], congel: [], vaccins: [], examens: [], regles: [], garde: [], daySplit: {},
    checks: {}, badges: {}, ideas: [], pieces: null, chrono: null, seen: {}, profil: 'maman', sync: { last: 0, h: {}, init: false, mh: null },
    set: {
      prenom: '', papa: '', laits: [], transition: null, bebe: 'Bébé', naissance: today, coucher: '20:30', lever: '07:00', rappelDodo: true, poids: 70, reduction: false, marge: 15, gourde: 750, verre: 250, gorgee: 20,
      creneaux: ['10:00', '13:30', '17:00', '21:00'], tiragesReq: 4, eauPct: 90, theme: 'soleil', lat: 48.95, lon: 3.13,
      dureeCible: 20, premierAvant: '09:00', ha: { on: false, url: '', token: '' }, cycleNounou: '2026-12-14'
    }
  });

  /* Eau : repère boissons pour une femme qui allaite (environ 2,3 L) + marge de sécurité, arrondi aux 100 ml. */
  SL.waterBase = S => 2300 + Math.max(0, (S.set.poids || 70) - 80) * 10;
  SL.waterGoal = S => Math.ceil(SL.waterBase(S) * (1 + (S.set.marge || 0) / 100) / 100) * 100;
  SL.waterExpected = (S, hm) => { const k = SL.PRISES.filter(t => t <= hm).length; return Math.round(SL.waterGoal(S) * k / SL.PRISES.length / 50) * 50; };

  SL.index = S => {
    const D = {}; const get = d => D[d] || (D[d] = { pumps: [], feeds: [], wn: [], water: 0, ml: 0, n: 0 });
    for (const p of S.pumps) { const x = get(p.d); x.pumps.push(p); x.ml += p.ml || 0; x.n++; }
    for (const f of S.feeds) get(f.d).feeds.push(f);
    for (const w of S.water) { const x = get(w.d); x.water += w.ml; x.wn.push(w); }
    /* Pause alcool : un créneau de tirage qui tombe pendant la pause (de 2 h avant le dernier verre jusqu'à la fin du délai) est « excusé » : il ne casse pas la série. */
    for (const a of S.alcool || []) { const t0 = SL.alcDebut(a).getTime() - 120 * 60000, t1 = SL.alcFin(a).getTime();
      for (const d of [SL.addDays(a.d, -1), a.d, SL.addDays(a.d, 1)]) S.set.creneaux.forEach((c, i) => { const t = SL.parse(d).getTime() + SL.min(c) * 60000; if (t >= t0 && t < t1) { const x = get(d); (x.excS = x.excS || {})[i] = 1; } }); }
    for (const d in D) { D[d].pumps.sort((a, b) => a.t < b.t ? -1 : 1); D[d].exc = D[d].excS ? Object.keys(D[d].excS).length : 0; }
    return D;
  };
  const EMPTY = { pumps: [], feeds: [], wn: [], water: 0, ml: 0, n: 0, exc: 0 };
  /* Nombre de tirages demandés ce jour-là (les créneaux excusés par une pause alcool ne comptent pas). */
  SL.req = (S, x) => Math.max(0, S.set.tiragesReq - ((x && x.exc) || 0));
  /* ---------- Pause alcool ----------
     Délai après le dernier verre avant que le lait soit de nouveau bon à donner, selon le nombre de verres :
     1 verre 3 h, 2 verres 5 h, 3 verres 8 h (haut des fourchettes du CDC : 2-3 h, 4-5 h, 6-8 h), 4 verres ou plus 12 h (repère d'Alcool Info Service pour une soirée). */
  SL.ALC = [0, 180, 300, 480, 720];
  SL.alcDelai = n => SL.ALC[Math.max(1, Math.min(4, Math.round(n) || 1))];
  SL.alcDebut = a => new Date(SL.parse(a.d).getTime() + SL.min(a.t) * 60000);
  SL.alcFin = a => new Date(SL.alcDebut(a).getTime() + SL.alcDelai(a.n) * 60000);
  SL.alcActif = (S, now) => { let best = null; for (const a of S.alcool || []) { const f = SL.alcFin(a); if (SL.alcDebut(a) <= now && f > now && (!best || f > best.fin)) best = { a, fin: f }; } if (!best) return null; best.finD = SL.ymd(best.fin); best.finT = SL.hm(best.fin); best.reste = Math.ceil((best.fin - now) / 60000); return best; };
  SL.alcDans = (S, d, t) => { const x = SL.parse(d).getTime() + SL.min(t) * 60000; return (S.alcool || []).some(a => x >= SL.alcDebut(a).getTime() && x < SL.alcFin(a).getTime()); };
  SL.day = (D, d) => D[d] || EMPTY;
  /* Production : les 7 derniers jours (aujourd'hui compris, encore en cours) face aux mêmes jours une semaine plus tôt.
     Les totaux ne comparent que les 6 journées terminées, pour ne pas pénaliser la journée en cours. */
  SL.prodWeek = (S, today) => {
    const ml = {}, n = {}, NOMS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'], LONG = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
    for (const p of S.pumps) { ml[p.d] = (ml[p.d] || 0) + (p.ml || 0); n[p.d] = (n[p.d] || 0) + 1; }
    const jours = [];
    for (let i = 6; i >= 0; i--) {
      const d = SL.addDays(today, -i), dp = SL.addDays(d, -7), w = SL.parse(d).getDay();
      jours.push({ d, lab: i ? NOMS[w] : 'auj.', nom: i ? LONG[w] : 'Aujourd\'hui', auj: !i, cur: Math.round(ml[d] || 0), prev: Math.round(ml[dp] || 0), nCur: n[d] || 0, nPrev: n[dp] || 0 });
    }
    const finis = jours.filter(j => !j.auj), sum = k => finis.reduce((a, j) => a + j[k], 0);
    return { jours, sumCur: sum('cur'), sumPrev: sum('prev'), nCur: sum('nCur'), nPrev: sum('nPrev'), moyCur: Math.round(sum('cur') / 6), moyPrev: Math.round(sum('prev') / 6) };
  };

  /* ---------- Flamme ---------- */
  SL.dayValid = (S, x) => !!x && x.n >= SL.req(S, x) && x.water >= SL.waterGoal(S) * S.set.eauPct / 100;
  SL.flame = (S, D, today) => {
    let cur = 0, rec = 0, ind = 0; const saved = [];
    for (let d = S.start; d < today; d = SL.addDays(d, 1)) {
      if (SL.dayValid(S, D[d])) { cur++; if (cur % 7 === 0) ind = Math.min(2, ind + 1); }
      else if (ind > 0 && cur > 0) { ind--; saved.push(d); }
      else cur = 0;
      rec = Math.max(rec, cur);
    }
    const x = SL.day(D, today), ok = SL.dayValid(S, x), goal = SL.waterGoal(S) * S.set.eauPct / 100;
    const week = [];
    for (let i = 6; i >= 0; i--) {
      const d = SL.addDays(today, -i + (6 - ((SL.parse(today).getDay() + 6) % 7)) - 6 + ((SL.parse(today).getDay() + 6) % 7));
      week.push(d);
    }
    const monday = SL.addDays(today, -((SL.parse(today).getDay() + 6) % 7));
    const wk = [0, 1, 2, 3, 4, 5, 6].map(i => { const d = SL.addDays(monday, i); return { d, etat: d > today ? 'futur' : d === today ? (ok ? 'ok' : 'encours') : d < S.start ? 'avant' : SL.dayValid(S, D[d]) ? 'ok' : saved.includes(d) ? 'sauve' : 'non' }; });
    return { cur: cur + (ok ? 1 : 0), base: cur, ok, ind, rec: Math.max(rec, cur + (ok ? 1 : 0)), week: wk,
      manque: { tirages: Math.max(0, SL.req(S, x) - x.n), eau: Math.max(0, Math.ceil((goal - x.water) / 50) * 50) } };
  };

  /* ---------- Objectifs du jour ---------- */
  SL.QUESTS = [
    { id: 'q_tirages', e: 1, pts: 15, t: S => S.set.tiragesReq + ' tirages dans la journée', w: 'C\'est la fréquence qui commande la production : chaque tirage est une commande passée pour demain.', fiche: 'frequence' },
    { id: 'q_eau', e: 1, pts: 15, t: S => 'Boire ' + SL.fmtL(SL.waterGoal(S)), w: 'Bien hydratée, tu as plus d\'énergie et moins de maux de tête pendant tes gardes.', fiche: 'eau' },
    { id: 'q_verre', e: 1, pts: 10, t: () => 'Un verre d\'eau à chaque tirage', w: 'L\'astuce la plus simple pour ne jamais oublier de boire.', fiche: 'eau' },
    { id: 'q_massage', e: 2, pts: 15, manuel: true, t: () => 'Masser et comprimer mes seins pendant un tirage', w: 'Le geste qui fait sortir le plus de lait en plus, et le lait le plus riche.', fiche: 'massage' },
    { id: 'q_matin', e: 3, pts: 20, t: S => 'Premier tirage avant ' + SL.fmtH(S.set.premierAvant), w: 'Le matin, les seins sont pleins et l\'hormone du lait est haute.', fiche: 'matin' },
    { id: 'q_leo', e: 4, pts: 10, manuel: true, t: S => 'Photo, vidéo ou odeur de ' + S.set.bebe + ' pendant un tirage', w: 'Penser à son bébé déclenche l\'ocytocine, l\'hormone qui fait couler le lait.', fiche: 'ejection' },
    { id: 'q_duree', e: 4, pts: 10, t: S => 'Tirer au moins ' + (S.set.dureeCible - 2) + ' min à chaque fois', w: 'Les dernières minutes disent à ton corps d\'en fabriquer plus.', fiche: 'duree' },
    { id: 'q_nuit', e: 5, pts: 15, t: S => 'Proposer le sein à ' + S.set.bebe + ' cette nuit', w: 'Qu\'il tète ou qu\'il refuse, proposer compte : la nuit est le meilleur moment pour la production.', fiche: 'nuit' },
    { id: 'q_bonus', e: 5, pts: 25, t: () => 'Bonus : un tirage en plus, ou juste après un refus du sein', w: 'Chez toi, chaque tirage en plus se voit sur le total de la journée.', fiche: 'frequence' }
  ];
  SL.KEY = { 1: 'q_eau', 2: 'q_massage', 3: 'q_matin', 4: 'q_leo' };
  SL.ETAPES = ['', 'Les bases', 'Les mains d\'or', 'La matinale', 'Le rituel', 'La totale'];
  SL.questDone = (S, D, q, date) => {
    const x = SL.day(D, date), ck = (S.checks[date] || {})[q.id];
    switch (q.id) {
      case 'q_tirages': return x.n >= SL.req(S, x);
      case 'q_eau': return x.water >= SL.waterGoal(S) * S.set.eauPct / 100;
      case 'q_verre': return x.n > 0 && x.pumps.every(p => x.wn.some(w => Math.abs(SL.min(w.t) - SL.min(p.t)) <= 45));
      case 'q_matin': { const f = x.pumps.find(p => p.t >= '04:00'); return !!f && f.t < S.set.premierAvant; }
      case 'q_duree': { const m = x.pumps.filter(p => p.min); return m.length > 0 && m.every(p => p.min >= S.set.dureeCible - 2); }
      case 'q_nuit': return x.feeds.some(f => f.t < '08:00') || SL.day(D, SL.addDays(date, -1)).feeds.some(f => f.t >= '21:00');
      case 'q_bonus': return x.n > S.set.tiragesReq || x.feeds.some(f => f.refus && x.pumps.some(p => { const dt = SL.min(p.t) - SL.min(f.t); return dt >= 0 && dt <= 90; }));
      default: return !!ck;
    }
  };
  SL.questProg = (S, D, q, date) => {
    const x = SL.day(D, date);
    if (q.id === 'q_tirages') return Math.min(x.n, SL.req(S, x)) + ' sur ' + SL.req(S, x);
    if (q.id === 'q_eau') return SL.fmtL(x.water) + ' sur ' + SL.fmtL(SL.waterGoal(S));
    if (q.id === 'q_verre' && x.n) return x.pumps.filter(p => x.wn.some(w => Math.abs(SL.min(w.t) - SL.min(p.t)) <= 45)).length + ' sur ' + x.n;
    return '';
  };
  SL.quests = (S, D, date) => SL.QUESTS.filter(q => q.e <= S.etape).map(q => ({ q, done: SL.questDone(S, D, q, date), prog: SL.questProg(S, D, q, date), neuf: q.e === S.etape && S.etape > 1 }));
  /* Passage à l'étape suivante : l'objectif clé de l'étape est réussi au moins 4 jours sur les 7 derniers. */
  SL.etapeReady = (S, D, today) => {
    const k = SL.KEY[S.etape]; if (!k) return false;
    const q = SL.QUESTS.find(z => z.id === k); let n = 0;
    for (let i = 0; i < 7; i++) { const d = SL.addDays(today, -i); if (d >= S.start && SL.questDone(S, D, q, d)) n++; }
    return n >= 4;
  };
  SL.etapeProg = (S, D, today) => {
    const k = SL.KEY[S.etape]; if (!k) return null;
    const q = SL.QUESTS.find(z => z.id === k); let n = 0;
    for (let i = 0; i < 7; i++) { const d = SL.addDays(today, -i); if (d >= S.start && SL.questDone(S, D, q, d)) n++; }
    return { n: Math.min(n, 4), sur: 4, titre: q.t(S) };
  };

  /* ---------- Badges ---------- */
  SL.BADGES = [
    { id: 'premier', n: 'Première goutte', d: 'Ton premier tirage', i: 'biberon' },
    { id: 'l1', n: 'Premier litre', d: '1 litre tiré au total', i: 'biberon', L: 1 },
    { id: 'l10', n: 'Dix litres', d: '10 litres tirés', i: 'biberon', L: 10 },
    { id: 'l25', n: 'Laitière en chef', d: '25 litres tirés', i: 'biberon', L: 25 },
    { id: 'l50', n: 'Fontaine de jouvence', d: '50 litres tirés', i: 'biberon', L: 50 },
    { id: 'l100', n: 'Voie lactée', d: '100 litres tirés', i: 'etoile', L: 100 },
    { id: 't100', n: 'Cent tirages', d: '100 tirages', i: 'medaille', T: 100 },
    { id: 't500', n: 'Cinq cents tirages', d: '500 tirages', i: 'medaille', T: 500 },
    { id: 't1000', n: 'Mille tirages', d: '1 000 tirages', i: 'etoile', T: 1000 },
    { id: 'record', n: 'Record battu', d: 'Ton meilleur tirage depuis l\'appli', i: 'courbe' },
    { id: 'nuit', n: 'Guerrière de la nuit', d: '10 tétées entre minuit et 5 h', i: 'lune' },
    { id: 'chameau', n: 'Chameau repenti', d: 'Objectif d\'eau atteint une première fois', i: 'goutte' },
    { id: 'oasis', n: 'Oasis', d: 'Objectif d\'eau 7 jours de suite', i: 'goutte' },
    { id: 'f7', n: 'Flamme de 7 jours', d: '7 jours de suite', i: 'flamme', F: 7 },
    { id: 'f30', n: 'Flamme de 30 jours', d: '30 jours de suite', i: 'flamme', F: 30 },
    { id: 'f100', n: 'Flamme éternelle', d: '100 jours de suite', i: 'flamme', F: 100 },
    { id: 'matinale', n: 'La matinale', d: '5 premiers tirages faits tôt', i: 'soleil' },
    { id: 'plus', n: 'Un de plus', d: 'Une journée avec un tirage en plus', i: 'plus' },
    { id: 'mains', n: 'Mains d\'or', d: '10 tirages avec massage', i: 'coeur' },
    { id: 'tenace', n: 'Tenace', d: 'Un tirage juste après un refus du sein', i: 'coeur' },
    { id: 'm4', n: '4 mois de lait', d: 'Ton lait pour ses 4 mois', i: 'bebe', M: 4 },
    { id: 'm6', n: '6 mois de lait', d: 'Ton lait pour ses 6 mois', i: 'bebe', M: 6 },
    { id: 'm9', n: '9 mois de lait', d: 'Ton lait pour ses 9 mois', i: 'bebe', M: 9 },
    { id: 'm12', n: 'Un an de lait', d: 'Ton lait pour son premier anniversaire', i: 'etoile', M: 12 }
  ];
  SL.badges = (S, D, today, fl) => {
    const tot = S.pumps.reduce((a, p) => a + (p.ml || 0), 0), n = S.pumps.length, goal = SL.waterGoal(S) * S.set.eauPct / 100;
    const days = Object.keys(D).filter(d => d >= S.start).sort();
    const old = S.pumps.filter(p => p.d < S.start), mx = old.reduce((a, p) => Math.max(a, p.ml || 0), 0);
    let run = 0, oasis = false; for (let d = S.start; d <= today; d = SL.addDays(d, 1)) { if (SL.day(D, d).water >= goal) { run++; if (run >= 7) oasis = true; } else if (d < today) run = 0; }
    const qd = id => { const q = SL.QUESTS.find(z => z.id === id); return days.filter(d => SL.questDone(S, D, q, d)).length; };
    const lastPump = S.pumps.reduce((a, p) => p.d > a ? p.d : a, ''), ageM = d => { const b = SL.parse(S.set.naissance), x = SL.parse(d); return (x.getFullYear() - b.getFullYear()) * 12 + x.getMonth() - b.getMonth() - (x.getDate() < b.getDate() ? 1 : 0); };
    const got = {};
    for (const b of SL.BADGES) {
      let ok = false;
      if (b.L) ok = tot >= b.L * 1000; else if (b.T) ok = n >= b.T; else if (b.F) ok = fl.rec >= b.F; else if (b.M) ok = !!lastPump && ageM(lastPump) >= b.M;
      else if (b.id === 'premier') ok = n > 0;
      else if (b.id === 'record') ok = mx > 0 ? S.pumps.some(p => p.d >= S.start && (p.ml || 0) > mx) : false;
      else if (b.id === 'nuit') ok = S.feeds.filter(f => !f.refus && f.t < '05:00').length >= 10;
      else if (b.id === 'chameau') ok = days.some(d => D[d].water >= goal);
      else if (b.id === 'oasis') ok = oasis;
      else if (b.id === 'matinale') ok = qd('q_matin') >= 5;
      else if (b.id === 'plus') ok = days.some(d => D[d].n > S.set.tiragesReq);
      else if (b.id === 'mains') ok = Object.keys(S.checks).filter(d => S.checks[d].q_massage).length >= 10;
      else if (b.id === 'tenace') ok = days.some(d => D[d].feeds.some(f => f.refus && D[d].pumps.some(p => { const dt = SL.min(p.t) - SL.min(f.t); return dt >= 0 && dt <= 90; })));
      if (ok) got[b.id] = true;
    }
    return got;
  };

  /* ---------- Points (biberons) : calculés à partir du journal, ils ne dépendent que de ce qu'elle a fait. ---------- */
  SL.points = (S, D, today, fl, got) => {
    let p = 0; const goal = SL.waterGoal(S);
    for (const pu of S.pumps) p += 10 + Math.floor((pu.ml || 0) / 10);
    for (const f of S.feeds) p += f.refus ? 10 : 15;
    for (const d in D) {
      const x = D[d];
      if (x.water) { p += Math.floor(Math.min(x.water, goal) / 100); }
      if (d >= S.start) { if (SL.dayValid(S, x)) p += 20; for (const q of SL.QUESTS) if (SL.questDone(S, D, q, d)) p += q.pts; }
    }
    p += Object.keys(got).length * 50;
    if (fl.rec >= 7) p += 100; if (fl.rec >= 30) p += 500; if (fl.rec >= 100) p += 2000;
    return p;
  };
  SL.level = pts => {
    let i = 0; while (i + 1 < SL.LEVELS.length && pts >= SL.LEVELS[i + 1].p) i++;
    const a = SL.LEVELS[i], b = SL.LEVELS[i + 1];
    return { i: i + 1, nom: a.n, suivant: b ? b.n : null, reste: b ? b.p - pts : 0, pct: b ? Math.round((pts - a.p) / (b.p - a.p) * 100) : 100, total: SL.LEVELS.length };
  };
  SL.pumpPoints = ml => 10 + Math.floor((ml || 0) / 10);

  /* ---------- Statistiques ---------- */
  SL.slotOf = (S, t) => { let best = 0, bd = 1e9; S.set.creneaux.forEach((c, i) => { const d = Math.abs(SL.min(c) - SL.min(t)); if (d < bd) { bd = d; best = i; } }); return best; };
  SL.slotAvg = (S, D, today, days) => {
    const from = SL.addDays(today, -(days || 30)), acc = S.set.creneaux.map(() => []);
    for (const p of S.pumps) if (p.d >= from && p.d < today && p.ml) acc[SL.slotOf(S, p.t)].push(p.ml);
    return acc.map(a => a.length >= 3 ? Math.round(SL.mean(a)) : null);
  };
  SL.series = (D, today, n) => { const out = []; for (let i = n - 1; i >= 0; i--) { const d = SL.addDays(today, -i), x = SL.day(D, d); out.push({ d, ml: x.ml, n: x.n }); } return out; };
  SL.avgDays = (D, from, to) => { const a = []; for (let d = from; d <= to; d = SL.addDays(d, 1)) if (D[d] && D[d].n) a.push(D[d]); return { ml: SL.mean(a.map(x => x.ml)), n: SL.mean(a.map(x => x.n)), jours: a.length, liste: a }; };

  /* Biberon du jour : se remplit avec les tirages et l'eau de la journée (0 à 100). */
  SL.jourPct = (S, x) => Math.round((Math.min(1, SL.req(S, x) ? x.n / SL.req(S, x) : 1) + Math.min(1, x.water / (SL.waterGoal(S) * S.set.eauPct / 100))) * 50);

  /* Biberons : nom affiché (lait maternel, marque, ou « lait infantile » si la marque n'est pas notée) et décompte par lait. */
  SL.bibNom = b => b.type === 'maternel' ? 'lait maternel' : (b.marque || 'lait infantile');
  SL.bibResume = liste => { const m = {}, ord = []; for (const b of liste) { const n = SL.bibNom(b); if (!m[n]) { m[n] = { nom: n, n: 0, ml: 0, mat: b.type === 'maternel' ? 1 : 0 }; ord.push(m[n]); } m[n].n++; m[n].ml += b.ml || 0; } return ord.sort((a, c) => (c.mat - a.mat) || (c.n - a.n)); };
  /* Les 3 quantités de biberon les plus données ces 30 derniers jours (par type de lait, et par marque quand elle a assez d'historique). */
  SL.bibFreq = (S, today, type, marque) => {
    const mat = type === 'maternel', tot = n => Object.keys(n).reduce((a, k) => a + n[k], 0), compte = (jours, f) => { const lim = SL.addDays(today, -jours), n = {}; for (const b of S.bottles) if (b.d >= lim && (b.type === 'maternel') === mat && b.ml > 0 && f(b)) n[b.ml] = (n[b.ml] || 0) + 1; return n; };
    let n = marque ? compte(10, b => b.marque === marque) : {};
    if (tot(n) < 5) n = compte(10, () => true);
    if (tot(n) < 5) n = compte(30, () => true);
    const top = Object.keys(n).map(Number).sort((a, c) => n[c] - n[a] || a - c).slice(0, 3);
    for (const d of [90, 120, 60, 150]) if (top.length < 3 && top.indexOf(d) < 0) top.push(d);
    return top.sort((a, c) => a - c);
  };
  /* Changement de lait infantile en cours : jour de la transition et part du nouveau lait sur 7 jours. */
  SL.transition = (S, today) => {
    const t = S.set.transition; if (!t || !t.vers) return null;
    const jours = [], L = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];
    for (let i = 6; i >= 0; i--) { const d = SL.addDays(today, -i), inf = S.bottles.filter(b => b.d === d && b.type !== 'maternel'), nv = inf.filter(b => b.marque === t.vers).length, an = inf.filter(b => b.marque === t.de).length; jours.push({ d, lab: L[SL.parse(d).getDay()], nv, an, autre: inf.length - nv - an, tot: inf.length, part: inf.length ? nv / inf.length : 0 }); }
    return { de: t.de, vers: t.vers, debut: t.debut, jour: Math.max(1, SL.diffDays(t.debut, today) + 1), jours, auj: jours[6] };
  };
  /* ---------- Biberons : journal jour par jour et moments où bébé boit le plus ---------- */
  SL.bibJour = (S, d, jusqua) => {
    const l = S.bottles.filter(x => x.d === d && (!jusqua || x.t <= jusqua)).sort((a, b) => a.t < b.t ? -1 : 1), o = { d, liste: l, ml: 0, n: l.length, mat: 0, matN: 0, inf: 0, infN: 0, marques: {} };
    for (const b of l) { const ml = b.ml || 0; o.ml += ml; if (b.type === 'maternel') { o.mat += ml; o.matN++; } else { o.inf += ml; o.infN++; const m = b.marque || 'Lait infantile'; o.marques[m] = o.marques[m] || { ml: 0, n: 0 }; o.marques[m].ml += ml; o.marques[m].n++; } }
    o.tetees = (S.feeds || []).filter(f => f.d === d && !f.refus).length;
    const P = SL.prises({ bottles: S.bottles.filter(x => !jusqua || x.d !== d || x.t <= jusqua), feeds: [] }, SL.addDays(d, -1), d).filter(g => g.d === d); o.prises = P.length; o.comp = P.reduce((s, g) => s + g.comp, 0); return o;
  };
  /* Les jours récents, du plus récent au plus ancien, chacun comparé à la veille (aujourd'hui : comparé à hier à la même heure). */
  SL.bibJournal = (S, today, hm, nb) => {
    const out = [], premier = S.bottles.reduce((m, b) => !m || b.d < m ? b.d : m, null); if (!premier) return out;
    for (let i = 0; i < 400 && out.length < nb; i++) {
      const d = SL.addDays(today, -i); if (d < premier) break; const j = SL.bibJour(S, d); if (!j.n && d !== today) continue;
      const veille = SL.addDays(d, -1), ref = d === today ? SL.bibJour(S, veille, hm) : SL.bibJour(S, veille);
      j.ref = ref.n ? ref.ml : null; j.diff = ref.n ? j.ml - ref.ml : null; j.partiel = d === today; out.push(j);
    }
    return out;
  };
  SL.CRENEAUX_BIB = [['00:00', '06:00', 'La nuit'], ['06:00', '10:00', 'Le matin'], ['10:00', '14:00', 'Le midi'], ['14:00', '18:00', 'L\'après-midi'], ['18:00', '21:00', 'Le soir'], ['21:00', '24:00', 'Avant minuit']];
  /* Sur les jours complets (hier et avant) : quantité moyenne par biberon et par jour, pour chaque moment de la journée. */
  SL.bibMoments = (S, today, nbJours) => {
    const jours = []; for (let i = 1; i <= nbJours; i++) { const d = SL.addDays(today, -i); if (S.bottles.some(b => b.d === d)) jours.push(d); }
    /* Un biberon et son complément comptent pour un seul biberon (voir SL.prises). */
    const set = new Set(jours), l = SL.prises({ bottles: S.bottles, feeds: [] }, SL.addDays(today, -nbJours - 1), today).filter(g => set.has(g.d)).map(g => ({ d: g.d, t: g.t, ml: g.ml })), nj = jours.length || 1;
    const cr = SL.CRENEAUX_BIB.map(([a, z, nom]) => { const x = l.filter(b => b.t >= a && b.t < z), ml = x.reduce((s, b) => s + (b.ml || 0), 0); return { a, z, nom, n: x.length, ml, parBib: x.length ? Math.round(ml / x.length) : null, parJour: Math.round(ml / nj), bibJour: x.length / nj }; });
    let best = null; cr.forEach(c => { if (c.parBib != null && c.n >= 2 && (!best || c.parBib > best.parBib)) best = c; });
    const tot = l.reduce((s, b) => s + (b.ml || 0), 0), tri = l.slice().sort((a, b) => (a.d + a.t) < (b.d + b.t) ? -1 : 1);
    let ecarts = []; for (let i = 1; i < tri.length; i++) { const m = (SL.parse(tri[i].d) - SL.parse(tri[i - 1].d)) / 60000 + SL.min(tri[i].t) - SL.min(tri[i - 1].t); if (m > 0 && m < 12 * 60) ecarts.push(m); }
    return { jours: jours.length, creneaux: cr, best, parJour: jours.length ? Math.round(tot / jours.length) : null, parBib: l.length ? Math.round(tot / l.length) : null, bibParJour: jours.length ? l.length / jours.length : null, ecart: ecarts.length ? Math.round(ecarts.reduce((s, m) => s + m, 0) / ecarts.length) : null };
  };
  /* ---------- Prises de lait : un biberon + son complément = un seul repas ----------
     L'heure notée est celle de la fin du biberon. Un biberon (ou une tétée) noté moins de SL.COMP_MIN minutes après le précédent est son complément :
     il s'ajoute au même repas. Le choix peut être forcé à la main : comp = 1 (complément) ou comp = 0 (vrai nouveau repas). */
  SL.COMP_MIN = 45;
  const absMin = (d, t) => SL.diffDays('2026-01-01', d) * 1440 + SL.min(t);
  SL.prises = (S, de, a) => {
    const l = S.bottles.filter(b => b.d >= de && b.d <= a).map(b => ({ k: 'b', x: b, m: absMin(b.d, b.t), ml: b.ml || 0, comp: b.comp }))
      .concat((S.feeds || []).filter(f => !f.refus && f.d >= de && f.d <= a).map(f => ({ k: 'f', x: f, m: absMin(f.d, f.t), ml: 0, comp: f.comp }))).sort((p, q) => p.m - q.m);
    const out = []; for (const e of l) { const g = out[out.length - 1], colle = g && e.comp !== 0 && (e.comp === 1 || e.m - g.fin <= SL.COMP_MIN);
      if (colle) { g.fin = e.m; g.ml += e.ml; g.items.push(e); g.comp++; } else out.push({ d: e.x.d, t: e.x.t, debut: e.m, fin: e.m, ml: e.ml, items: [e], comp: 0 }); }
    out.forEach(g => { const z = g.items[g.items.length - 1].x; g.dFin = z.d; g.tFin = z.t; g.lait = g.items.some(e => e.k === 'b'); g.tetee = g.items.some(e => e.k === 'f'); });
    return out;
  };
  /* Complément automatique au moment de noter un biberon : renvoie la prise précédente à laquelle il s'ajoute, ou null. */
  SL.compDe = (S, d, t, sauf) => { const m = absMin(d, t), P = SL.prises({ bottles: S.bottles.filter(b => b.id !== sauf && absMin(b.d, b.t) <= m), feeds: (S.feeds || []).filter(f => absMin(f.d, f.t) <= m) }, SL.addDays(d, -1), d);
    const g = P[P.length - 1]; return g && m - g.fin >= 0 && m - g.fin <= SL.COMP_MIN ? g : null; };
  /* Dernier repas de bébé : biberon, tétée ou repas à la cuillère, le plus récent (heure de fin notée). */
  SL.dernierRepas = (S, today, hm) => {
    const now = absMin(today, hm), c = [];
    S.bottles.forEach(b => c.push({ k: 'b', d: b.d, t: b.t, x: b })); (S.feeds || []).filter(f => !f.refus).forEach(f => c.push({ k: 'f', d: f.d, t: f.t, x: f })); (S.repas || []).forEach(r => c.push({ k: 'r', d: r.d, t: r.t, x: r }));
    const l = c.map(e => Object.assign(e, { m: absMin(e.d, e.t) })).filter(e => e.m <= now + 5).sort((p, q) => q.m - p.m); if (!l.length) return null;
    const e = l[0]; let ml = e.k === 'b' ? e.x.ml || 0 : 0, laits = e.k === 'b' ? [e.x] : [];
    if (e.k === 'b') { const P = SL.prises({ bottles: S.bottles, feeds: S.feeds }, SL.addDays(e.d, -1), e.d), g = P.find(p => p.items.some(i => i.x === e.x)); if (g) { ml = g.ml; laits = g.items.filter(i => i.k === 'b').map(i => i.x); } }
    return { k: e.k, d: e.d, t: e.t, x: e.x, ml, laits, depuis: Math.max(0, now - e.m) };
  };
  /* Rythme sur 7 jours complets (hier et les 6 jours d'avant), comparé aux 7 jours précédents. */
  SL.rythmeSemaine = (S, fin, set, debut) => {
    const deb = debut || SL.addDays(fin, -6), P = SL.prises(S, SL.addDays(deb, -1), fin), jours = new Set(S.bottles.filter(b => b.d >= deb && b.d <= fin).map(b => b.d).concat((S.feeds || []).filter(f => f.d >= deb && f.d <= fin).map(f => f.d)));
    const nj = jours.size; if (!nj) return { nj: 0 };
    const mine = P.filter(g => g.d >= deb && g.d <= fin && jours.has(g.d)), ml = S.bottles.filter(b => b.d >= deb && b.d <= fin).reduce((s, b) => s + (b.ml || 0), 0);
    const lev = SL.min((set && set.lever) || '07:00'), cou = SL.min((set && set.coucher) || '20:30'), jourM = g => { const m = SL.min(g.t); return m >= lev - 60 && m <= cou + 60; };
    const ecarts = [], nuits = {};
    for (let i = 1; i < P.length; i++) { const a = P[i - 1], b = P[i]; if (b.d < deb || b.d > fin || !jours.has(b.d)) continue; const e = b.debut - a.fin; if (e <= 0) continue;
      if (a.d === b.d && jourM(a) && jourM(b) && e <= 6 * 60) ecarts.push(e); else if (e >= 3 * 60 && e <= 16 * 60 && SL.min(b.t) < lev + 4 * 60) nuits[b.d] = Math.max(nuits[b.d] || 0, e); }
    const avg = l => l.length ? Math.round(l.reduce((s, x) => s + x, 0) / l.length) : null, laits = mine.filter(g => g.lait && g.ml > 0);
    return { nj, deb, fin, prisesJour: mine.length / nj, mlJour: Math.round(ml / nj), mlPrise: laits.length ? Math.round(laits.reduce((s, g) => s + g.ml, 0) / laits.length) : null,
      ecart: avg(ecarts), nuit: avg(Object.values(nuits)), comp: mine.reduce((s, g) => s + g.comp, 0), biberons: S.bottles.filter(b => b.d >= deb && b.d <= fin).length, mat: S.bottles.filter(b => b.d >= deb && b.d <= fin && b.type === 'maternel').reduce((x, b) => x + (b.ml || 0), 0), mlTot: ml };
  };
  SL.rythme = (S, today) => { const a = SL.rythmeSemaine(S, SL.addDays(today, -1), S.set), b = SL.rythmeSemaine(S, SL.addDays(today, -8), S.set); return { cette: a, avant: b }; };
  /* Repères de lait selon l'âge (en mois révolus). Sources : mpedia/AFPA (sante.fr), guides PMI départementaux (Paris, Alsace). Indicatifs : chaque bébé régule son appétit. */
  SL.REPERES_LAIT = [
    [0, 1, 6, 8, 60, 120, null, null], [1, 2, 5, 6, 120, 150, null, null], [2, 3, 5, 5, 150, 180, null, null], [3, 4, 4, 5, 180, 210, null, null],
    [4, 6, 4, 5, 180, 210, 600, 800], [6, 12, 3, 4, 180, 240, 500, 800]];
  SL.repereLait = (S, today) => {
    const mois = SL.diffDays(S.set.naissance, today) / 30.4375, r = SL.REPERES_LAIT.find(x => mois >= x[0] && mois < x[1]); if (!r) return null;
    const poids = (S.growth || []).filter(g => g.kg).slice(-1)[0], appert = poids ? [Math.round(poids.kg * 100 + 200), Math.round(poids.kg * 100 + 250)] : null;
    const jour = r[6] ? [r[6], r[7]] : appert; return { mois: Math.floor(mois), prises: [r[2], r[3]], parPrise: [r[4], r[5]], jour, appert, poids };
  };
  /* Où se situe le dernier poids sur les repères OMS (3e percentile, médiane, 97e). */
  SL.poidsOMS = (S, OMS) => {
    const p = (S.growth || []).filter(g => g.kg).slice(-1)[0]; if (!p || !OMS || !S.set.naissance) return null;
    const am = SL.diffDays(S.set.naissance, p.d) / 30.4375, i = Math.min(23, Math.floor(am)), f = am - i, ref = [0, 1, 2].map(k => OMS.kg[i][k] + (OMS.kg[i + 1][k] - OMS.kg[i][k]) * f);
    const pos = p.kg < ref[0] ? 'bas' : p.kg > ref[2] ? 'haut' : Math.abs(p.kg - ref[1]) <= (ref[2] - ref[0]) * 0.1 ? 'mediane' : p.kg < ref[1] ? 'sous' : 'dessus';
    return { kg: p.kg, d: p.d, ref, pos };
  };
  /* ---------- Prise de poids : repères (g par jour) ----------
     mpedia/AFPA : 25 à 30 g par jour les 2 premiers mois, puis 20 g par jour jusqu'à 4 mois. Ensuite : vitesses de croissance OMS 2006 (médianes, environ 13 à 20 g/j de 3 à 6 mois, 7 à 13 g/j de 6 à 12 mois).
     Ce sont des moyennes : certains jours il ne prend rien, d'autres beaucoup. On juge sur au moins une semaine. */
  SL.gainRepere = mois => mois < 2 ? [25, 30] : mois < 4 ? [20, 20] : mois < 6 ? [13, 20] : mois < 12 ? [7, 13] : null;
  /* Gain de poids entre la mesure la plus proche avant (ou au début de) la période et la dernière mesure de la période. */
  SL.gainPoids = (S, deb, fin) => {
    const G = (S.growth || []).filter(g => g.kg).sort((a, b) => a.d < b.d ? -1 : 1), b = G.filter(g => g.d <= fin).slice(-1)[0]; if (!b) return null;
    const a = G.filter(g => g.d <= deb).slice(-1)[0] || G.filter(g => g.d < b.d)[0]; if (!a || a === b) return { dernier: b };
    const j = SL.diffDays(a.d, b.d); if (j < 7) return { dernier: b };
    const mois = SL.diffDays(S.set.naissance, b.d) / 30.4375; return { dernier: b, avant: a, jours: j, gJour: Math.round((b.kg - a.kg) * 1000 / j), rep: SL.gainRepere(mois) };
  };
  /* ---------- Récap d'une période (semaine ou mois) ----------
     Tout ce qui a été noté sur Léo, comparé à la période précédente de même durée et aux repères de son âge. Les « points à surveiller » sont des règles simples tirées des recommandations ;
     ils invitent à en parler au médecin, ils ne posent aucun diagnostic. */
  SL.recap = (S, deb, fin, OMS, nom) => {
    nom = nom || (x => x);
    const nj = SL.diffDays(deb, fin) + 1, prevFin = SL.addDays(deb, -1), prevDeb = SL.addDays(deb, -nj);
    const L = SL.rythmeSemaine(S, fin, S.set, deb), Lp = SL.rythmeSemaine(S, prevFin, S.set, prevDeb), age = SL.diffDays(S.set.naissance, fin) / 30.4375;
    const rep = SL.repereLait(S, fin), R = (S.repas || []).filter(r => r.d >= deb && r.d <= fin), avant = new Set();
    (S.repas || []).filter(r => r.d < deb).forEach(r => (r.al || []).forEach(id => avant.add(id)));
    const nouveaux = []; R.slice().sort((a, b) => (a.d + a.t) < (b.d + b.t) ? -1 : 1).forEach(r => (r.al || []).forEach(id => { if (!avant.has(id)) { avant.add(id); nouveaux.push(id); } }));
    const reactions = R.filter(r => (r.react || []).length).map(r => ({ d: r.d, al: r.al, react: r.react }));
    const gp = SL.gainPoids(S, deb, fin), P = OMS ? SL.poidsOMS({ growth: (S.growth || []).filter(g => g.d <= fin), set: S.set }, OMS) : null;
    const mesures = (S.growth || []).filter(g => g.d >= deb && g.d <= fin), ev = (S.eveil || []).filter(e => e.d >= deb && e.d <= fin);
    const alertes = [], bien = [];
    if (P && P.pos === 'bas') alertes.push('Le poids est sous les repères OMS : à montrer au médecin.');
    else if (P && P.pos === 'haut') alertes.push('Le poids est au-dessus des repères OMS : à regarder avec le médecin.');
    else if (P) bien.push('Poids dans les repères OMS.');
    if (gp && gp.gJour != null && gp.rep) { if (gp.gJour < gp.rep[0] * 0.6) alertes.push('Prise de poids plus lente que le repère (' + gp.gJour + ' g par jour, repère ' + (gp.rep[0] === gp.rep[1] ? 'environ ' + gp.rep[0] : gp.rep[0] + ' à ' + gp.rep[1]) + ' g) : à signaler au médecin, surtout s\'il boit moins.'); else bien.push('Prise de poids régulière.'); }
    if (rep && rep.jour && L.nj >= 3 && L.mlJour < rep.jour[0] * 0.85 && !(gp && gp.gJour != null && gp.rep && gp.gJour >= gp.rep[0])) alertes.push('Il a bu moins de lait que le repère (' + L.mlJour + ' ml par jour) : à surveiller avec sa courbe de poids.');
    else if (rep && rep.jour && L.nj >= 3) bien.push('Quantité de lait cohérente pour son âge.');
    if (reactions.length) alertes.push('Réaction notée après un repas (' + reactions.map(r => r.al.map(nom).join(', ')).join(' ; ') + ') : à signaler au médecin avant de redonner cet aliment.');
    if (age >= 6 && !(S.repas || []).length) alertes.push('La diversification est recommandée avant 6 mois révolus : à démarrer, avec l\'avis du médecin.');
    if (age >= 6 && L.nj >= 3 && L.mlJour < 500) alertes.push('Après 6 mois, il faut au moins 500 ml de lait (ou équivalents laitiers) par jour.');
    return { deb, fin, nj, age, lait: L, laitAvant: Lp, repere: rep, repas: R.length, joursRepas: new Set(R.map(r => r.d)).size, nouveaux, reactions, poids: gp, oms: P, mesures, eveil: ev.length, eveilJours: new Set(ev.map(e => e.d)).size, routines: ev.filter(e => e.act === 'routine').length, alertes, bien, bilan: SL.bilanPeriode(S, deb, fin), bilanAvant: SL.bilanPeriode(S, prevDeb, prevFin), poidsAvant: SL.gainPoids(S, prevDeb, prevFin) };
  };
  /* Tout ce qui est noté, résumé sur une période et comparé à la période d'avant (même durée). Les jours sans aucune saisie ne comptent pas dans les moyennes. */
  SL.REPAS_G = r => r.q == null ? 0 : r.u === 'g' ? r.q : r.u === 'pot' ? r.q * 130 : r.q * 5;
  SL.bilanPeriode = (S, deb, fin) => {
    const dans = l => (l || []).filter(x => x.d >= deb && x.d <= fin), jours = l => new Set(l.map(x => x.d)).size, somme = (l, f) => l.reduce((a, x) => a + (f(x) || 0), 0);
    const P = dans(S.pumps), F = dans(S.feeds).filter(f => !f.refus), W = dans(S.water), R = dans(S.repas), V = dans(S.vaccins), X = dans(S.examens), E = dans(S.eveil);
    const jP = jours(P), jW = jours(W), jR = jours(R), jF = jours(F);
    return { tirMlJour: jP ? Math.round(somme(P, p => p.ml) / jP) : null, tirJour: jP ? P.length / jP : null, joursTir: jP,
      teteesJour: jF ? F.length / jF : null, eauJour: jW ? Math.round(somme(W, w => w.ml) / jW) : null,
      repasN: R.length, repasJours: jR, repasG: R.length ? Math.round(somme(R, SL.REPAS_G)) : 0, repasGJour: jR ? Math.round(somme(R, SL.REPAS_G) / jR) : null, aliments: new Set([].concat(...R.map(r => r.al || []))).size,
      vaccins: V, examens: X, eveil: E.length };
  };
  /* Nounou : une saisie recopiée du cahier de la nounou porte nn = 1 ; les anciennes saisies avec « nounou » dans la note comptent aussi. Un jour est « chez la nounou » si on l'a dit (garde) ou si une saisie du jour vient du cahier. */
  SL.NOTE_NOUNOU = /^\s*\(?\s*nounou\s*\)?\s*$/i;
  SL.estNounou = x => x.nn === 1 || (x.nn !== 0 && /nounou/i.test(x.note || ''));
  SL.noteSansNounou = x => (x.note && !SL.NOTE_NOUNOU.test(x.note)) ? x.note : '';
  SL.gardeJour = (S, d) => (S.garde || []).find(g => g.d === d) || null;
  /* Planning prévu : Mathilde travaille en 3-2-2-3 (cycle de 14 jours), Gaétan est en repos tous les week-ends. Léo va chez la nounou les jours de semaine où Mathilde travaille.
     Semaine A (celle du lundi de référence) : lundi, mardi, vendredi ; semaine B : mercredi, jeudi. Les congés ne sont pas connus : on corrige un jour avec Oui / Non. */
  SL.nounouPrevu = (S, d) => { const ref = S.set && S.set.cycleNounou; if (!ref) return false; const j = SL.parse(d).getDay(); if (j === 0 || j === 6) return false;
    const sem = Math.floor(SL.diffDays(ref, d) / 7), A = ((sem % 2) + 2) % 2 === 0; return A ? [1, 2, 5].includes(j) : [3, 4].includes(j); };
  SL.nounouJour = (S, d) => { const g = SL.gardeJour(S, d); if (g) return g.ou === 'nounou'; return (S.bottles || []).concat(S.repas || []).some(x => x.d === d && SL.estNounou(x)) || SL.nounouPrevu(S, d); };
  /* Toute l'alimentation d'une journée, dans l'ordre des heures : biberons, tétées, repas à la cuillère. */
  SL.journee = (S, d) => {
    const L = [];
    for (const b of S.bottles || []) if (b.d === d) L.push({ k: 'b', t: b.t, x: b });
    for (const f of S.feeds || []) if (f.d === d) L.push({ k: 'f', t: f.t, x: f });
    for (const r of S.repas || []) if (r.d === d) L.push({ k: 'r', t: r.t || '', x: r });
    L.sort((a, b) => a.t < b.t ? -1 : a.t > b.t ? 1 : 0);
    const R = L.filter(z => z.k === 'r').map(z => z.x);
    return { d, liste: L, repas: R, repasG: Math.round(R.reduce((a, r) => a + SL.REPAS_G(r), 0)), nounou: SL.nounouJour(S, d) };
  };
  /* Règles : début noté (d), fin notée (f) ou 5 jours par défaut. Le cycle s'estime sur les débuts notés (28 jours tant qu'on n'en sait pas plus ; après une grossesse, les premiers cycles sont souvent irréguliers). */
  SL.REGLES_JOURS = 5;
  SL.reglesFin = p => p.f || SL.addDays(p.d, SL.REGLES_JOURS - 1);
  SL.reglesListe = S => (S.regles || []).slice().sort((a, b) => a.d < b.d ? -1 : 1);
  SL.reglesJour = (S, d) => (S.regles || []).find(p => d >= p.d && d <= SL.reglesFin(p)) || null;
  SL.reglesCycle = S => { const L = SL.reglesListe(S), g = []; for (let i = 1; i < L.length; i++) { const n = SL.diffDays(L[i - 1].d, L[i].d); if (n >= 18 && n <= 60) g.push(n); } return { jours: g.length ? Math.round(SL.mean(g.slice(-3))) : 28, connu: g.length > 0 }; };
  SL.reglesProchaines = S => { const L = SL.reglesListe(S); return L.length ? SL.addDays(L[L.length - 1].d, SL.reglesCycle(S).jours) : null; };
  /* Baisse de production : hier (journée complète) comparé à la moyenne des 7 jours d'avant ; baisse si −15 % ou plus. */
  SL.baisseTirage = (S, D, today) => { const h = D[SL.addDays(today, -1)]; if (!h || !h.n) return null; const w = SL.avgDays(D, SL.addDays(today, -8), SL.addDays(today, -2)); if (w.jours < 4 || !w.ml) return null;
    const pct = Math.round(100 * (h.ml - w.ml) / w.ml); return pct <= -15 ? { pct, ml: Math.round(h.ml), moy: Math.round(w.ml) } : null; };
  /* Effet des règles sur les tirages d'une période : moyenne par jour pendant les règles contre les autres jours. */
  SL.reglesEffet = (S, D, de, a) => { const P = [], H = [], per = []; for (let d = de; d <= a; d = SL.addDays(d, 1)) { const x = D[d], p = SL.reglesJour(S, d); if (p && !per.includes(p)) per.push(p); if (!x || !x.n) continue; (p ? P : H).push(x.ml); }
    if (!per.length) return null; return { periodes: per, pendant: P.length ? Math.round(SL.mean(P)) : null, autres: H.length ? Math.round(SL.mean(H)) : null, pct: P.length >= 2 && H.length >= 2 ? SL.evolPct(SL.mean(P), SL.mean(H)) : null }; };
  /* Évolution en pourcentage, arrondie ; null si pas de point de comparaison. */
  SL.evolPct = (a, b) => (a == null || b == null || !b) ? null : Math.round(100 * (a - b) / b);
  /* Semaine du lundi au dimanche ; mois de mois-anniversaire à mois-anniversaire. */
  SL.semaineDe = d => { const x = SL.parse(d), k = (x.getDay() + 6) % 7, deb = SL.addDays(d, -k); return [deb, SL.addDays(deb, 6)]; };
  SL.moisAnniv = (naissance, n) => { const b = SL.parse(naissance), y = b.getFullYear(), m = b.getMonth() + n, fin = new Date(y, m + 1, 0).getDate(), x = new Date(y, m, Math.min(b.getDate(), fin)); return SL.ymd(x); };
  SL.moisPeriode = (naissance, n) => [SL.moisAnniv(naissance, n - 1), SL.addDays(SL.moisAnniv(naissance, n), -1)];
  /* ---------- Humeur après les tirages ---------- */
  SL.HUMEURS = [[1, '😣', 'Très dur'], [2, '😕', 'Pas facile'], [3, '😐', 'Bof'], [4, '🙂', 'Bien'], [5, '😄', 'Super']];
  SL.RESSENTIS = ['Sereine', 'Fière', 'Fatiguée', 'Stressée', 'Découragée', 'Douleur', 'Pressée', 'Émue'];
  SL.humeurBilan = (S, today, nbJours) => {
    const debut = SL.addDays(today, -(nbJours - 1)), l = S.pumps.filter(p => p.hum && p.d >= debut && p.d <= today); if (!l.length) return null;
    const res = {}; l.forEach(p => (p.res || []).forEach(x => { res[x] = (res[x] || 0) + 1; }));
    const jours = new Set(l.map(p => p.d)), joursBas = new Set(l.filter(p => p.hum <= 2).map(p => p.d));
    return { n: l.length, moy: l.reduce((s, p) => s + p.hum, 0) / l.length, ressentis: Object.entries(res).sort((a, b) => b[1] - a[1]), jours: jours.size, joursBas: joursBas.size };
  };
  SL.bottlesDay = (S, d) => { const b = S.bottles.filter(x => x.d === d).sort((a, c) => a.t < c.t ? -1 : 1); return { liste: b, mat: b.filter(x => x.type === 'maternel').reduce((a, x) => a + x.ml, 0), inf: b.filter(x => x.type !== 'maternel').reduce((a, x) => a + x.ml, 0) }; };

  /* Statistiques depuis la naissance. Les tirages importés sans durée sont comptés avec sa durée habituelle. */
  SL.stats = (S, D, today) => {
    const P = S.pumps, tot = P.reduce((a, p) => a + (p.ml || 0), 0), avecMin = P.filter(p => p.min), dureeHab = avecMin.length ? Math.round(SL.mean(avecMin.map(p => p.min))) : S.set.dureeCible;
    const minT = P.reduce((a, p) => a + (p.min || dureeHab), 0), F = S.feeds.filter(f => !f.refus), minF = F.reduce((a, f) => a + (f.min || 0), 0);
    let bestDay = null; for (const d in D) if (D[d].n && (!bestDay || D[d].ml > D[bestDay].ml)) bestDay = d;
    const bestPump = P.reduce((a, p) => (!a || (p.ml || 0) > a.ml) ? p : a, null), jours = Object.keys(D).filter(d => D[d].n).length;
    const eau = S.water.reduce((a, w) => a + w.ml, 0);
    return { tot, n: P.length, minT, estime: avecMin.length < P.length, dureeHab, tetees: F.length, minF, refus: S.feeds.length - F.length, bestDay, bestDayMl: bestDay ? D[bestDay].ml : 0, bestPump, jours,
      bibMat: S.bottles.filter(b => b.type === 'maternel').reduce((a, b) => a + b.ml, 0), bibN: S.bottles.filter(b => b.type === 'maternel').length,
      moyTirage: P.length ? Math.round(tot / P.length) : 0, biberons: Math.round(tot / 120), eau, age: SL.diffDays(S.set.naissance, today) };
  };

  /* ---------- Conseils personnalisés : uniquement à partir de SES chiffres. ---------- */
  SL.insights = (S, D, today, hm) => {
    const out = [], r = Math.round, y = SL.addDays(today, -1), B = S.set.bebe;
    const add = (id, ton, prio, titre, texte, fiche) => out.push({ id, ton, prio, titre, texte, fiche });
    const w1 = SL.avgDays(D, SL.addDays(today, -7), y), w2 = SL.avgDays(D, SL.addDays(today, -14), SL.addDays(today, -8));
    const m60 = SL.avgDays(D, SL.addDays(today, -60), y), d30 = SL.avgDays(D, SL.addDays(today, -30), y);
    const tot = S.pumps.reduce((a, p) => a + (p.nd ? 0 : (p.ml || 0)), 0); /* le lait tiré pendant une pause alcool n'est pas donné */
    // Par nombre de tirages (60 jours)
    const byN = {}; m60.liste.forEach(x => (byN[x.n] = byN[x.n] || []).push(x.ml));
    const req = S.set.tiragesReq; let gain = null;
    if ((byN[req] || []).length >= 5 && (byN[req + 1] || []).length >= 5) gain = r(SL.mean(byN[req + 1]) - SL.mean(byN[req]));
    let perte = null;
    if ((byN[req] || []).length >= 5 && (byN[req - 1] || []).length >= 5) perte = r(SL.mean(byN[req]) - SL.mean(byN[req - 1]));

    // 1. Journée basse : rassurer d'abord
    const yx = SL.day(D, y), ecart = r(SL.sd(d30.liste.map(x => x.ml)));
    if (yx.n && d30.jours >= 10 && yx.ml < d30.ml * 0.8)
      add('bas', 'rassure', 95, 'Hier était un jour sans, et c\'est normal',
        'Hier : ' + r(yx.ml) + ' ml, ta moyenne est à ' + r(d30.ml) + ' ml. Chez toi, une journée varie d\'environ ' + ecart + ' ml en plus ou en moins : c\'est une vague, pas une baisse.' + (yx.n < SL.req(S, yx) ? ' Tu avais fait ' + yx.n + ' tirage' + (yx.n > 1 ? 's' : '') + ' au lieu de ' + SL.req(S, yx) + ' : la différence vient surtout de là.' : '') + (S.set.reduction ? ' Et après une réduction mammaire, chaque biberon de ton lait est une victoire.' : ''), S.set.reduction ? 'reduction' : 'variations');
    // 2. Tendance sur 7 jours
    if (w1.jours >= 5 && w2.jours >= 5) {
      const ch = (w1.ml - w2.ml) / w2.ml;
      if (ch >= 0.05) add('hausse', 'bravo', 80, 'Ta production remonte', 'Ces 7 derniers jours : ' + r(w1.ml) + ' ml par jour, contre ' + r(w2.ml) + ' la semaine d\'avant. Ce que tu fais marche, continue comme ça.', 'frequence');
      else if (ch <= -0.1) add('baisse', 'rassure', 85, 'Une semaine plus basse, et on sait pourquoi',
        'Ces 7 derniers jours : ' + r(w1.ml) + ' ml par jour, contre ' + r(w2.ml) + ' avant.' + (w1.n < w2.n - 0.2 ? ' Tu es passée de ' + w2.n.toFixed(1).replace('.', ',') + ' à ' + w1.n.toFixed(1).replace('.', ',') + ' tirages par jour : c\'est la fréquence qui a bougé, pas ton corps.' : '') + ' La production suit la demande : elle remonte en quelques jours quand les tirages reviennent.', 'frequence');
      else add('stable', 'bravo', 40, 'Ta production tient bon', r(w1.ml) + ' ml par jour en moyenne cette semaine, stable par rapport à la précédente. La régularité, c\'est toi.', 'variations');
    }
    // 3. Effet d'un tirage en plus, d'après ses propres journées
    if (gain !== null && gain > 15) add('gain', 'astuce', 70, 'Chez toi, un tirage en plus se voit',
      'Sur tes 60 derniers jours, tes journées à ' + (req + 1) + ' tirages font en moyenne ' + gain + ' ml de plus que tes journées à ' + req + '. Un petit tirage en plus quand tu peux, et ' + B + ' a un biberon de ton lait en plus dans la semaine.', 'frequence');
    if (perte !== null && perte > 15) add('perte', 'astuce', 60, 'Le ' + req + 'e tirage compte vraiment',
      'Tes journées à ' + req + ' tirages font en moyenne ' + perte + ' ml de plus que tes journées à ' + (req - 1) + '. Quand la journée est chargée, même un tirage court vaut mieux que pas de tirage.', 'frequence');
    // 4. Premier tirage tôt
    const tot_ = [], tard = [];
    m60.liste.forEach(x => { const f = x.pumps.find(p => p.t >= '04:00'); if (f) (f.t < S.set.premierAvant ? tot_ : tard).push(x.ml); });
    if (tot_.length >= 5 && tard.length >= 5) {
      const dlt = r(SL.mean(tot_) - SL.mean(tard));
      if (dlt > 15) add('matin', 'astuce', 75, 'Tes matins valent de l\'or',
        'Quand ton premier tirage est avant ' + SL.fmtH(S.set.premierAvant) + ', ta journée fait en moyenne ' + dlt + ' ml de plus (' + r(SL.mean(tot_)) + ' ml contre ' + r(SL.mean(tard)) + '). Si tu peux tirer peu après ton réveil, c\'est le créneau le plus rentable.', 'matin');
    }
    // 5. Longue pause de nuit
    const gaps = [];
    for (let i = 1; i <= 14; i++) { const d = SL.addDays(today, -i), a = SL.day(D, SL.addDays(d, -1)), b = SL.day(D, d); if (a.n && b.n) gaps.push((1440 - SL.min(a.pumps[a.n - 1].t) + SL.min(b.pumps[0].t)) / 60); }
    if (gaps.length >= 5 && SL.mean(gaps) >= 11) add('pause', 'astuce', 65, 'Ta plus longue pause : ' + r(SL.mean(gaps)) + ' h',
      'Entre ton dernier tirage du soir et le premier du lendemain, il se passe en moyenne ' + r(SL.mean(gaps)) + ' h. Les tétées de nuit de ' + B + ' aident beaucoup. Les nuits où il ne tète pas, avancer le premier tirage raccourcit cette pause.', 'nuit');
    // 6. Sein champion
    let g = 0, dr = 0; const from30 = SL.addDays(today, -30);
    for (const d in S.daySplit) if (d >= from30) { g += S.daySplit[d].g || 0; dr += S.daySplit[d].d || 0; }
    for (const p of S.pumps) if (p.d >= from30 && p.g != null && p.dr != null) { g += p.g; dr += p.dr; }
    if (g + dr > 1000) { const pg = r(g / (g + dr) * 100); if (pg >= 62 || pg <= 38) { const fort = pg >= 62 ? 'gauche' : 'droit', faible = pg >= 62 ? 'droit' : 'gauche';
      add('asym', 'rassure', 50, 'Ton sein ' + fort + ' est ton champion', 'Il donne ' + Math.max(pg, 100 - pg) + ' % de ton lait ce mois-ci. ' + (S.set.reduction ? 'Après une réduction mammaire c\'est très fréquent : un côté a souvent gardé plus de canaux que l\'autre.' : 'Presque toutes les mamans ont un sein plus généreux, ça n\'a rien d\'inquiétant.') + ' Pour encourager le ' + faible + ' : masse-le davantage et laisse-le tirer 2 à 3 minutes de plus.', S.set.reduction ? 'reduction' : 'asymetrie'); } }
    // 7. Meilleur créneau
    const sa = SL.slotAvg(S, D, today, 30); let bi = -1; sa.forEach((v, i) => { if (v !== null && (bi < 0 || v > sa[bi])) bi = i; });
    if (bi >= 0 && sa.filter(v => v !== null).length >= 2) add('creneau', 'bravo', 35, 'Ton meilleur créneau : ' + SL.fmtH(S.set.creneaux[bi]), 'En moyenne ' + sa[bi] + ' ml sur ce tirage ces 30 derniers jours. C\'est celui à protéger en priorité quand la journée déborde.', 'frequence');
    // 8. Durée
    const rec = S.pumps.filter(p => p.d >= SL.addDays(today, -7) && p.min);
    if (rec.length >= 4 && rec.filter(p => p.min < 15).length >= 3) add('duree', 'astuce', 55, 'Quelques minutes de plus', 'Plusieurs tirages de la semaine ont duré moins de 15 min. Continuer 2 minutes après les dernières gouttes dit à ton corps d\'en fabriquer davantage.', 'duree');
    // 9. Refus du sein
    const refus = S.feeds.filter(f => f.refus && f.d >= SL.addDays(today, -3)).length;
    if (refus) add('refus', 'rassure', 90, B + ' a refusé le sein : ce n\'est pas toi', 'Un bébé qui s\'impatiente au sein ne rejette pas sa maman : il a pris goût au débit rapide du biberon. Proposer quand il est à moitié endormi marche souvent mieux. Et un tirage juste après un refus garde ta production intacte.', 'refus');
    // 10. Eau
    const eau7 = []; for (let i = 1; i <= 7; i++) { const d = SL.addDays(today, -i); if (d >= S.start) eau7.push(SL.day(D, d).water); }
    if (eau7.length >= 3 && SL.mean(eau7) < SL.waterGoal(S) * 0.75) add('eau', 'astuce', 58, 'Le chameau peut mieux faire', 'En moyenne ' + SL.fmtL(r(SL.mean(eau7) / 50) * 50) + ' par jour cette semaine, pour un objectif de ' + SL.fmtL(SL.waterGoal(S)) + '. L\'astuce qui marche : la gourde à côté du tire-lait, et un verre à chaque tirage.', 'eau');
    // 11. Pièces du tire-lait
    const CO = SL.conso(S, today), VA = CO[0], PW = SL.prodWeek(S, today);
    /* Chaque tirage donne moins qu'une semaine plus tôt (au moins 8 % de moins) : avant de chercher ailleurs, on regarde le matériel. */
    const rendC = PW.nCur >= 8 ? PW.sumCur / PW.nCur : 0, rendP = PW.nPrev >= 8 ? PW.sumPrev / PW.nPrev : 0, baisse = rendC && rendP && rendC < rendP * 0.92;
    if (baisse) add('valves', 'astuce', 80, 'Et si c\'était les valves ?', 'Ces 6 derniers jours, chaque tirage donne en moyenne ' + r(rendC) + ' ml, contre ' + r(rendP) + ' ml la semaine d\'avant. Avant de chercher plus loin, regarde les petites valves blanches : une valve qui tombe toute seule ou qui ne ferme plus bien à plat laisse passer l\'air, et le tire-lait aspire moins.' + (VA.suivi ? ' Les tiennes sont en service depuis ' + VA.age + ' jours.' : '') + ' C\'est le matériel qui fatigue, pas toi.', 'pieces');
    CO.filter(c => c.suivi && c.reste <= 0).forEach(c => { if (!(baisse && c.id === 'valves')) add('conso_' + c.id, 'astuce', 72, c.nom + ' : c\'est le moment de les changer', 'En service depuis ' + c.age + ' jours, pour un changement prévu tous les ' + c.j + ' jours. Des pièces souples fatiguées aspirent moins : les changer redonne souvent du débit. Une fois fait, note-le dans la page Tirages.', 'pieces'); });
    CO.filter(c => c.suivi && c.reste > 0 && c.reste <= 10).forEach(c => add('conso_' + c.id, 'astuce', 46, c.nom + ' : à changer dans ' + c.reste + ' jour' + (c.reste > 1 ? 's' : ''), 'En service depuis ' + c.age + ' jours. Commande-les maintenant pour les avoir sous la main le jour venu.', 'pieces'));
    if (!VA.suivi && !baisse) add('pieces', 'astuce', 62, 'Depuis quand tes valves sont-elles en service ?', 'Indique la date dans la page Tirages, « Mes pièces du tire-lait ». L\'appli comptera les jours et te préviendra avant qu\'elles ne fatiguent : avec ' + req + ' tirages par jour, elles se détendent en quelques semaines et l\'aspiration baisse sans prévenir.', 'pieces');
    if (S.set.reduction && tot >= 1000) add('reduc', 'rassure', 48, 'Ce que tu fais est remarquable', 'Après une réduction mammaire, une partie des canaux ne sont plus reliés : ta production a peut-être un plafond qui n\'a rien à voir avec tes efforts. Et pourtant tu as déjà tiré ' + SL.fmtL(r(tot / 100) * 100) + '. Compléter avec un autre lait n\'enlève rien à ça.', 'reduction');
    // 12. Le chemin parcouru
    if (tot >= 1000) { const j = SL.diffDays(S.set.naissance, today); add('cumul', 'bravo', 30, SL.fmtL(r(tot / 100) * 100) + ' de lait pour ' + B, 'En ' + S.pumps.length + ' tirages, depuis ' + j + ' jours. Chaque biberon de ton lait compte, quelle que soit sa taille.', 'mixte'); }
    return out.sort((a, b) => b.prio - a.prio);
  };

  /* Petits mots du bébé (rassurants, jamais culpabilisants). */
  SL.MOTS = [
    'Chaque goutte de ton lait est un cadeau pour moi.', 'Tu fais un travail énorme, maman. Je le sais.', 'Un jour plus bas, ça arrive. Demain est un autre jour.',
    'Ton lait change chaque jour pour me protéger.', 'Je grandis bien grâce à toi.', 'Pas besoin d\'être parfaite : sois là, c\'est déjà tout.',
    'Tirer ton lait au travail, c\'est héroïque. Vraiment.', 'Même un petit biberon de ton lait, c\'est un trésor.', 'Respire, détends tes épaules : le lait coule mieux quand tu es bien.',
    'Tu es ma maman préférée. Et de loin.', 'Bois un coup à ma santé !', 'Ce que tu fais pour moi, peu de gens le mesurent. Moi si.', 'Ton corps fait de son mieux, et son mieux me va très bien.', 'Peu importe la quantité : c\'est ton lait, et c\'est le meilleur.'
  ];
  SL.mood = (S, D, today, hm, nuit) => {
    const x = SL.day(D, today), late = x.water < SL.waterExpected(S, hm) - SL.waterGoal(S) / 8;
    if (S.chrono) return { m: 'boit', t: 'Miam. Pense à masser, et à ton verre d\'eau.' };
    if (late && hm >= '08:30' && hm < '22:00') return { m: 'soif', t: 'J\'ai soif pour toi, maman ! Un grand verre et on est quittes.' };
    if (x.n >= SL.req(S, x) && x.water >= SL.waterGoal(S) * S.set.eauPct / 100) return { m: 'fete', t: 'Journée parfaite ! Tu es la meilleure.' };
    if (nuit) return { m: 'dodo', t: 'Chut... on se repose. Tu as bien travaillé aujourd\'hui.' };
    const i = (SL.diffDays('2026-01-01', today) + x.n) % SL.MOTS.length;
    return { m: 'content', t: SL.MOTS[(i + SL.MOTS.length) % SL.MOTS.length] };
  };

  /* ---------- Soleil (thème Nuit du coucher au lever) ---------- */
  SL.sun = (date, lat, lon) => {
    const n = Math.floor((date - new Date(date.getFullYear(), 0, 0)) / 864e5), rad = Math.PI / 180;
    const B = 360 / 365 * (n - 81) * rad, eot = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
    const decl = 23.44 * Math.sin(B) * rad, c = (Math.sin(-0.833 * rad) - Math.sin(lat * rad) * Math.sin(decl)) / (Math.cos(lat * rad) * Math.cos(decl));
    const H = Math.acos(Math.max(-1, Math.min(1, c))) / rad, noon = 720 - 4 * lon - eot - date.getTimezoneOffset();
    return { lever: noon - 4 * H, coucher: noon + 4 * H };
  };
  SL.isNight = (S, now) => {
    const t = S.set.theme, m = now.getHours() * 60 + now.getMinutes();
    if (t === 'douceur') return false; if (t === 'nuit') return true;
    if (t === 'horaires') return m >= 20 * 60 || m < 7 * 60;
    const s = SL.sun(now, S.set.lat, S.set.lon); if (t === 'paysage') return m < s.lever - 25 || m >= s.coucher + 25; return m < s.lever || m >= s.coucher;
  };

  /* ---------- Import (fichier préparé depuis l'export Baby Tracker, ou sauvegarde) ---------- */
  /* Identifiant stable d'un enregistrement importé : le même sur tous les téléphones, pour éviter les doublons. */
  SL.impId = (k, r, n) => 'i' + k + r.d.replace(/-/g, '') + (r.t ? r.t.replace(':', '') : '') + (k === 'b' ? (r.type || 'x')[0] : '') + (n ? '-' + n : '');
  SL.migrateIds = S => {
    let n = 0;
    for (const k of ['p', 'f', 'b', 'g']) { const seen = {}; for (const r of S[SL.KINDS[k]]) { if (k !== 'g' && !r.imp && r.id) continue; const base = SL.impId(k, r, 0), c = seen[base] = (seen[base] || 0) + 1, id = SL.impId(k, r, c - 1); if (r.id !== id) { r.id = id; n++; } } }
    return n;
  };
  SL.importData = (S, data) => {
    const res = { pumps: 0, feeds: 0, growth: 0 };
    const add = (k, list, make, key) => { const ids = new Set(S[SL.KINDS[k]].map(r => r.id)), seen = {}; let n = 0; for (const r of list || []) { const base = SL.impId(k, r, 0), c = seen[base] = (seen[base] || 0) + 1, id = SL.impId(k, r, c - 1); if (ids.has(id)) continue; const rec = make(r); rec.id = id; rec.imp = 1; S[SL.KINDS[k]].push(rec); n++; } return n; };
    res.pumps = add('p', data.pumps, p => ({ d: p.d, t: p.t, ml: p.ml, g: p.g == null ? null : p.g, dr: p.dr == null ? null : p.dr, min: p.min || null }));
    res.feeds = add('f', data.feeds, f => ({ d: f.d, t: f.t, min: f.min || null, cote: f.cote || null, refus: !!f.refus }));
    add('b', data.bottles, b => ({ d: b.d, t: b.t, type: b.type, ml: b.ml }));
    const gd = new Set(S.growth.map(x => x.d));
    for (const x of data.growth || []) if (!gd.has(x.d)) { gd.add(x.d); S.growth.push({ id: SL.impId('g', x, 0), imp: 1, d: x.d, kg: x.kg || null, cm: x.cm || null, pc: x.pc || null }); res.growth++; }
    Object.assign(S.daySplit, data.daySplit || {});
    if (data.set) for (const k in data.set) S.set[k] = data.set[k];
    S.growth.sort((a, b) => a.d < b.d ? -1 : 1);
    return res;
  };

  /* ---------- Synchronisation entre téléphones (calculs purs, testables sans réseau) ---------- */
  SL.KINDS = { p: 'pumps', f: 'feeds', w: 'water', g: 'growth', b: 'bottles', i: 'ideas', a: 'alcool', e: 'eveil', r: 'repas', c: 'congel', v: 'vaccins', x: 'examens', m: 'regles', k: 'garde' };
  SL.SHARED = ['prenom', 'papa', 'laits', 'transition', 'bebe', 'naissance', 'poids', 'reduction', 'marge', 'gourde', 'verre', 'gorgee', 'creneaux', 'tiragesReq', 'eauPct', 'dureeCible', 'premierAvant', 'coucher', 'lever', 'rappelDodo', 'rpCourses', 'suiviRegles', 'cycleNounou'];
  SL.hash = o => { const s = typeof o === 'string' ? o : JSON.stringify(o, Object.keys(o).sort()); let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
  const clean = r => { const o = JSON.parse(JSON.stringify(r)); delete o.id; return o; };
  /* Ce qui a changé sur ce téléphone depuis le dernier envoi. */
  SL.syncDiff = S => {
    const sets = [], here = new Set();
    for (const k in SL.KINDS) for (const r of S[SL.KINDS[k]]) { if (!r.id) r.id = SL.uid(); here.add(r.id); const d = clean(r), h = SL.hash(d); if (S.sync.h[r.id] !== h) sets.push({ id: r.id, k, d, h }); }
    return { sets, dels: Object.keys(S.sync.h).filter(id => !here.has(id)) };
  };
  /* « q » = ce qui est parti mais dont la base n'a pas encore accusé réception (pas de réseau, appli fermée trop vite…). */
  SL.syncMark = (S, sets, dels, now) => { const q = S.sync.q = S.sync.q || {}; if ((sets.length || dels.length) && !S.sync.qt) S.sync.qt = now || Date.now(); for (const r of sets) { S.sync.h[r.id] = r.h; q[r.id] = r.h; } for (const id of dels) { delete S.sync.h[id]; q[id] = 'x'; } };
  /* La base a confirmé : ces notes sont arrivées. */
  SL.syncAck = (S, sets, dels) => { const q = S.sync.q || {}; for (const r of sets) if (q[r.id] === r.h) delete q[r.id]; for (const id of dels) if (q[id] === 'x') delete q[id]; if (!Object.keys(q).length) delete S.sync.qt; };
  /* Envoi refusé ou jamais confirmé : on oublie qu'on l'a envoyé, pour qu'il reparte au prochain essai. Sans ids : tout ce qui attend. */
  /* « ? » = note de ce téléphone à renvoyer ; « - » = suppression à renvoyer. Tant qu'un de ces repères est là, la version de la base ne peut pas écraser celle du téléphone. */
  SL.syncRequeue = (S, ids) => { const q = S.sync.q || {}; let n = 0; for (const id of ids || Object.keys(q)) { if (!(id in q)) continue; S.sync.h[id] = q[id] === 'x' ? '-' : '?'; delete q[id]; n++; } if (!Object.keys(q).length) delete S.sync.qt; return n; };
  /* Vérification complète : « vus » = tout ce que contient la base. Ce que ce téléphone croyait envoyé et qui n'y est pas repart. */
  SL.syncHeal = (S, vus) => { const ici = new Set(); for (const k in SL.KINDS) for (const r of S[SL.KINDS[k]]) ici.add(r.id); let n = 0; for (const id of Object.keys(S.sync.h)) if (!vus.has(id)) { if (ici.has(id)) { S.sync.h[id] = '?'; n++; } else delete S.sync.h[id]; } return n; };
  SL.syncAttente = S => Object.keys((S.sync && S.sync.q) || {}).length;
  /* Applique ce qui vient de l'autre téléphone. Renvoie le nombre de changements réels. */
  SL.syncApply = (S, docs, vuJusqua) => {
    let n = 0; const q = S.sync.q || {};
    /* « vuJusqua » = date du dernier changement de la base que ce téléphone avait déjà reçu. Si la base ressert une version plus ancienne que ça (relecture complète)
       et qu'elle diffère de la note d'ici, c'est que la correction faite ici n'est jamais arrivée : on garde celle d'ici et on la renvoie. */
    const dejaVu = doc => vuJusqua > 0 && doc.s > 0 && doc.s <= vuJusqua - 5000;
    /* Une note modifiée ICI et pas encore arrivée dans la base (envoi en cours, perdu ou à renvoyer) : la base ne doit jamais l'écraser ni la supprimer. Elle repartira et c'est elle qui fera foi. */
    const aMoi = (id, r) => (id in q) || (S.sync.h[id] !== undefined && S.sync.h[id] !== SL.hash(clean(r)));
    for (const doc of docs) {
      if (doc.x) {
        let garde = false;
        for (const k in SL.KINDS) { const a = S[SL.KINDS[k]], i = a.findIndex(r => r.id === doc.id); if (i >= 0) { if (aMoi(doc.id, a[i])) garde = true; else { a.splice(i, 1); n++; } } }
        if (!garde) delete S.sync.h[doc.id]; continue;
      }
      const name = SL.KINDS[doc.k]; if (!name || !doc.d) continue;
      const a = S[name], h = SL.hash(doc.d), i = a.findIndex(r => r.id === doc.id), rec = Object.assign({ id: doc.id }, doc.d);
      if (i < 0) { /* note connue de ce téléphone (repère présent) mais absente ici = */ if ((doc.id in q) || S.sync.h[doc.id] !== undefined) continue; /* supprimée ici et la suppression n'est pas encore arrivée dans la base (envoi en cours, perdu, ou synchro bloquée à ce moment-là) : on ne la fait pas réapparaître */ a.push(rec); n++; }
      else if (SL.hash(clean(a[i])) !== h) { if (aMoi(doc.id, a[i])) continue; if (dejaVu(doc)) { S.sync.h[doc.id] = '?'; continue; } a[i] = rec; n++; }
      S.sync.h[doc.id] = h;
    }
    if (n) S.growth.sort((a, b) => a.d < b.d ? -1 : 1);
    return n;
  };
  /* Pièces « consommables » du tire-lait : date de mise en service, âge en jours, jours restants avant le changement conseillé.
     Les durées sont des repères réglables : la notice du modèle fait foi. */
  SL.CONSO = [
    { id: 'valves', nom: 'Valves blanches', j: 45 },
    { id: 'membranes', nom: 'Membranes ou diaphragmes', j: 90 },
    { id: 'teterelles', nom: 'Téterelles', j: 180 },
    { id: 'tuyaux', nom: 'Tuyaux', j: 180 }
  ];
  SL.consoFix = S => { if (!S.conso) S.conso = {}; if (S.pieces && !S.conso.valves) S.conso.valves = { d: S.pieces, j: 45 }; return S; };
  SL.conso = (S, today) => SL.CONSO.map(c => {
    const v = (S.conso || {})[c.id];
    if (!v || !v.d) return { id: c.id, nom: c.nom, j: (v && v.j) || c.j, suivi: false };
    const j = v.j || c.j, age = Math.max(0, SL.diffDays(v.d, today));
    return { id: c.id, nom: c.nom, j, d: v.d, age, reste: j - age, pct: Math.min(1, age / j), suivi: true };
  });
  /* Repères de durée d'allaitement (Santé publique France, étude Epifane 2021 ; OMS). s = semaines depuis la naissance. */
  SL.SRC_SPF = 'https://www.santepubliquefrance.fr/presse/2024/alimentation-des-tout-petits-quelles-evolutions-depuis-10-ans-resultats-de-la-2e-edition-de-l-enquete-epifane';
  SL.SRC_OMS = 'https://www.who.int/fr/health-topics/breastfeeding';
  SL.REPERES = [{ s: 17, nom: '17 semaines, l\'objectif national' }, { s: 20, nom: '20 semaines, la durée médiane en France' }, { s: 26, nom: '6 mois' }, { s: 52, nom: '1 an' }, { s: 104, nom: '2 ans' }];
  SL.parcours = (S, today) => {
    const lim = SL.addDays(today, -7), actif = S.pumps.some(p => p.d >= lim) || S.feeds.some(f => f.d >= lim && !f.refus) || S.bottles.some(b => b.d >= lim && b.type === 'maternel');
    const jours = Math.max(0, SL.diffDays(S.set.naissance, today)), sem = Math.floor(jours / 7), next = SL.REPERES.find(z => z.s > sem) || null, prev = SL.REPERES.filter(z => z.s <= sem).pop() || null;
    const base = prev ? prev.s * 7 : 0, pct = next ? Math.min(1, (jours - base) / (next.s * 7 - base)) : 1, reste = next ? next.s * 7 - jours : 0;
    let txt, txtP;
    if (sem < 17) { txt = 'Chaque semaine de ton lait compte. Prochain cap : 17 semaines, l\'objectif que la France s\'était fixé.'; txtP = txt; }
    else if (sem < 20) { txt = 'Tu as dépassé l\'objectif national de 17 semaines. Encore ' + reste + ' jour' + (reste > 1 ? 's' : '') + ' et tu auras tenu plus longtemps que la moitié des mamans qui ont allaité en France.'; txtP = 'Elle a dépassé l\'objectif national de 17 semaines. Encore ' + reste + ' jour' + (reste > 1 ? 's' : '') + ' et elle aura tenu plus longtemps que la moitié des mamans qui ont allaité en France.'; }
    else if (sem < 26) { txt = 'Tu as tenu plus longtemps que la moitié des mamans qui ont allaité en France (durée médiane : 20 semaines). Prochain cap : 6 mois, où il ne reste qu\'un bébé sur trois environ au lait maternel.'; txtP = 'Elle a tenu plus longtemps que la moitié des mamans qui ont allaité en France (durée médiane : 20 semaines). Prochain cap : 6 mois.'; }
    else if (sem < 52) { txt = 'À 6 mois passés, ' + S.set.bebe + ' fait partie du tiers des bébés qui reçoivent encore du lait maternel en France. Tu fais mieux que deux mamans sur trois.'; txtP = 'À 6 mois passés, ' + S.set.bebe + ' fait partie du tiers des bébés qui reçoivent encore du lait maternel en France.'; }
    else { txt = 'Plus d\'un an de ton lait. L\'OMS recommande de continuer jusqu\'à 2 ans ou plus, tant que vous en avez envie toutes les deux.'; txtP = 'Plus d\'un an de lait maternel. L\'OMS recommande de continuer jusqu\'à 2 ans ou plus, tant que la maman et le bébé en ont envie.'; }
    return { actif, jours, sem, next, prev, pct, reste, txt, txtP };
  };
  /* Réglages et progression partagés entre les deux téléphones (le thème, le profil et les photos restent propres à chacun). */
  SL.metaOf = S => { const set = {}; for (const k of SL.SHARED) set[k] = S.set[k]; return JSON.stringify({ set, start: S.start, etape: S.etape, etapeJour: S.etapeJour || null, pieces: (S.conso && S.conso.valves && S.conso.valves.d) || S.pieces || null, conso: S.conso || null, checks: S.checks, daySplit: S.daySplit }); };
  SL.metaApply = (S, json, fusion) => {
    const m = JSON.parse(json);
    if (fusion) { for (const d in S.checks) { m.checks[d] = Object.assign({}, S.checks[d], m.checks[d] || {}); } m.etape = Math.max(m.etape || 1, S.etape || 1); if (S.start < m.start && S.pumps.some(p => !p.imp)) m.start = S.start; }
    for (const k of SL.SHARED) if (m.set && m.set[k] !== undefined) S.set[k] = m.set[k];
    S.start = m.start || S.start; S.etape = m.etape || S.etape; S.etapeJour = m.etapeJour || S.etapeJour; S.pieces = m.pieces || S.pieces; if (m.conso) S.conso = m.conso; SL.consoFix(S); S.checks = m.checks || S.checks; S.daySplit = Object.assign({}, S.daySplit, m.daySplit || {});
  };

  /* Réglages partagés, version solide : chaque réglage est synchronisé séparément, avec la date de sa dernière modification.
     Le plus récent gagne, réglage par réglage ; une valeur jamais touchée sur un téléphone (date 0) ne peut pas en écraser une autre. */
  SL.META_KEYS = () => SL.SHARED.map(k => 'set.' + k).concat(['start', 'etape', 'etapeJour', 'conso', 'checks', 'daySplit']);
  SL.metaGet = (S, key) => key.indexOf('set.') === 0 ? S.set[key.slice(4)] : S[key];
  SL.metaFields = S => { const o = {}; for (const k of SL.META_KEYS()) { const v = SL.metaGet(S, k); o[k] = JSON.stringify(v === undefined ? null : v); } return o; };
  SL.metaPut = (S, key, json) => {
    let v; try { v = JSON.parse(json); } catch (e) { return; }
    if (key.indexOf('set.') === 0) { const k = key.slice(4); if (SL.SHARED.indexOf(k) >= 0) S.set[k] = v; }
    else if (key === 'conso') { S.conso = v || {}; if (S.conso.valves && S.conso.valves.d) S.pieces = S.conso.valves.d; }
    else if (key === 'checks' || key === 'daySplit') S[key] = v || {};
    else if (key === 'start' || key === 'etape' || key === 'etapeJour') { if (v != null) S[key] = v; }
  };
  /* Prépare le suivi sur un téléphone qui ne l'avait pas : ses valeurs actuelles servent de point de départ, sans date (elles ne gagnent contre rien). */
  SL.metaInit = S => { if (!S.sync.mb) { S.sync.mb = SL.metaFields(S); S.sync.mt = {}; S.sync.mp = {}; } if (!S.sync.mt) S.sync.mt = {}; if (!S.sync.mp) S.sync.mp = {}; };
  /* Repère ce qui a changé ici depuis la dernière synchronisation et le date. Renvoie la liste des réglages à envoyer. */
  SL.metaStamp = (S, now) => { SL.metaInit(S); const cur = SL.metaFields(S); for (const k in cur) if (!(k in S.sync.mb)) { /* réglage apparu avec une mise à jour : valeur par défaut, jamais prioritaire sur la base */ S.sync.mb[k] = cur[k]; S.sync.mt[k] = 0; } else if (cur[k] !== S.sync.mb[k]) { S.sync.mt[k] = now; S.sync.mb[k] = cur[k]; S.sync.mp[k] = 1; } return Object.keys(S.sync.mp); };
  /* Applique ce qui vient de la base quand c'est plus récent que ce qu'on a ici. Renvoie le nombre de réglages mis à jour. */
  SL.metaMerge = (S, m, now) => {
    SL.metaStamp(S, now); let n = 0;
    for (const k of SL.META_KEYS()) { const r = m && m[k]; if (!r || typeof r.v !== 'string') continue; if ((r.t || 0) > (S.sync.mt[k] || 0)) { if (r.v !== S.sync.mb[k]) { SL.metaPut(S, k, r.v); n++; } S.sync.mb[k] = SL.metaFields(S)[k]; S.sync.mt[k] = r.t || 0; delete S.sync.mp[k]; } }
    return n;
  };
  /* Ce qu'il faut écrire dans la base pour une liste de réglages. */
  SL.metaOut = (S, keys) => { const o = {}; for (const k of keys) o[k] = { v: S.sync.mb[k], t: S.sync.mt[k] || 0 }; return o; };

  g.SL = SL;
  if (typeof module !== 'undefined' && module.exports) module.exports = SL;
})(typeof globalThis !== 'undefined' ? globalThis : this);
