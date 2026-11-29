/* Le Saint Lait : éveil de bébé.
   Activités selon l'âge et le moment de la journée, routine du coucher, repères de développement.
   Sources (liens repris dans les fiches) : CDC « Learn the Signs. Act Early » (repères 2 à 12 mois et activités conseillées),
   Académie américaine de pédiatrie et NIH (temps sur le ventre, couchage sur le dos), Santé publique France « 1000 premiers jours »
   (rituel du coucher, sommeil), AFPA (rituel court), Haut Conseil de la santé publique (pas d'écran avant 3 ans). */
(function () {
  const E = {};
  const min = t => { const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0); };
  const hhmm = m => { m = ((m % 1440) + 1440) % 1440; return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
  const parse = d => { const [y, mo, j] = d.split('-').map(Number); return new Date(y, mo - 1, j); };

  /* ---------- Activités ----------
     a : âge en mois révolus [de, jusqu'à], m : moments où elle convient, v : ventre (temps sur le ventre), c : catégorie, d : minutes conseillées */
  E.ACT = [
    { id: 'v_poitrine', a: [0, 3], m: ['matin', 'jour'], v: 1, c: 'Motricité', d: 5, t: 'Sur le ventre, contre toi', x: 'Allonge-toi en arrière, {b} à plat ventre sur ta poitrine. Il lève la tête pour voir ton visage : c\'est déjà du temps sur le ventre, en douceur.' },
    { id: 'v_tapis', a: [1, 8], m: ['matin', 'jour', 'fin'], v: 1, c: 'Motricité', d: 10, t: 'Le tapis, à plat ventre', x: 'Pose {b} sur le ventre sur un tapis au sol, et mets-toi à sa hauteur, ton visage ou un jouet coloré à 30 ou 40 cm devant lui. Plusieurs petites séances valent mieux qu\'une longue. Toujours sous tes yeux, et pas juste après le biberon.' },
    { id: 'v_miroir', a: [3, 9], m: ['matin', 'jour'], v: 1, c: 'Motricité', d: 5, t: 'Le miroir, à plat ventre', x: 'Un miroir incassable posé devant {b} quand il est sur le ventre : il se regarde, se redresse sur les avant-bras pour mieux voir, et se fait des sourires.' },
    { id: 'v_serviette', a: [2, 6], m: ['matin', 'jour'], v: 1, c: 'Motricité', d: 5, t: 'La petite serviette roulée', x: 'Si le ventre l\'agace, glisse une petite serviette roulée sous sa poitrine, au niveau des aisselles : il s\'appuie plus facilement sur ses avant-bras. Reste juste à côté de lui tout le temps.' },
    { id: 'v_atteindre', a: [4, 9], m: ['matin', 'jour'], v: 1, c: 'Motricité', d: 10, t: 'Le jouet presque à portée', x: 'Sur le ventre, pose un jouet juste un peu trop loin, devant ou sur le côté : {b} tend le bras, pivote, pousse sur ses jambes. Laisse-le essayer un peu, puis aide-le à l\'attraper pour qu\'il réussisse.' },
    { id: 'hochet', a: [2, 7], m: ['matin', 'jour', 'fin'], c: 'Motricité', d: 5, t: 'Attrape le hochet', x: 'Tends un hochet léger devant {b}, à portée de bras : il le regarde, le frappe, essaie de l\'attraper. Mets-le aussi directement dans sa main pour qu\'il le serre et le secoue.' },
    { id: 'arche', a: [2, 7], m: ['matin', 'jour'], c: 'Motricité', d: 10, t: 'Le tapis d\'éveil', x: 'Sur le dos sous l\'arche du tapis d\'éveil : il tape dans les objets suspendus avec les mains et donne des coups de pied dedans. Change les jouets de place de temps en temps pour garder la surprise.' },
    { id: 'velo', a: [0, 6], m: ['matin', 'jour', 'fin'], c: 'Motricité', d: 3, t: 'Le petit vélo', x: 'Sur le dos, fais pédaler doucement ses jambes en chantant, puis rapproche ses genoux de son ventre. Il découvre ses jambes, et ça aide parfois à faire passer les gaz.' },
    { id: 'rouler', a: [4, 8], m: ['matin', 'jour'], c: 'Motricité', d: 5, t: 'On roule sur le côté', x: 'Sur le dos, montre-lui un jouet sur le côté puis éloigne-le doucement : il se tourne pour le suivre. Accompagne sa hanche s\'il a besoin d\'un petit coup de pouce. Ne le laisse plus seul en hauteur sur la table à langer.' },
    { id: 'pieds', a: [3, 8], m: ['matin', 'jour', 'fin'], c: 'Motricité', d: 5, t: 'À la découverte des pieds', x: 'Allongé sur le dos, aide {b} à attraper ses pieds, ou mets-lui des chaussettes à grelot : il les regarde, les attrape, parfois les porte à la bouche.' },
    { id: 'assis', a: [5, 9], m: ['matin', 'jour'], c: 'Motricité', d: 5, t: 'Assis, bien calé', x: 'Assieds {b} entre tes jambes ou dans un coussin en U, un jouet devant lui. Il s\'entraîne à tenir assis en s\'appuyant sur ses mains. Toujours avec toi, jamais seul.' },
    { id: 'balle', a: [7, 13], m: ['matin', 'jour'], c: 'Motricité', d: 10, t: 'La balle qui roule', x: 'Assis face à face, fais rouler doucement une balle souple vers lui, puis encourage-le à la renvoyer ou à la poursuivre à quatre pattes.' },
    { id: 'parler', a: [0, 13], m: ['matin', 'jour', 'fin'], c: 'Langage', d: 5, t: 'La conversation', x: 'Face à face, ton visage à 30 cm du sien. Parle-lui, puis attends : il te répond avec ses « aah » et ses « ooh ». Répète ses sons, et laisse-lui son tour. C\'est le début de la conversation.' },
    { id: 'imite', a: [0, 6], m: ['matin', 'jour', 'fin'], c: 'Langage', d: 3, t: 'Le jeu des grimaces', x: 'Bien en face de lui, ouvre grand la bouche, tire doucement la langue, souris, puis attends quelques secondes. Il essaie souvent de t\'imiter. Imite aussi ses expressions à lui.' },
    { id: 'comptine', a: [2, 13], m: ['matin', 'jour', 'fin'], c: 'Langage', d: 5, t: 'Une comptine à gestes', x: '« Ainsi font font font », « La petite bête qui monte » ou « Bateau sur l\'eau » : chante en faisant les gestes. Les mêmes chansons souvent, c\'est parfait : il apprend à les reconnaître et à anticiper la fin.' },
    { id: 'imagier', a: [2, 13], m: ['matin', 'jour', 'fin'], c: 'Langage', d: 5, t: 'Un imagier', x: 'Un livre cartonné aux images simples et contrastées. Montre une image, nomme-la, attends qu\'il regarde. Il peut aussi le tenir et le mettre à la bouche : c\'est fait pour ça.' },
    { id: 'rire', a: [3, 10], m: ['matin', 'jour'], c: 'Lien', d: 3, t: 'Le fou rire', x: 'Petits bruits rigolos, bisous qui font « prout » sur le ventre, « je vais t\'attraper ! » tout doucement : vers 4 mois, beaucoup de bébés commencent à glousser quand on essaie de les faire rire. Arrête dès qu\'il détourne la tête : c\'est qu\'il en a assez.' },
    { id: 'coucou', a: [4, 13], m: ['matin', 'jour', 'fin'], c: 'Lien', d: 3, t: 'Coucou, caché !', x: 'Cache ton visage derrière tes mains ou un foulard léger, puis réapparais : « Coucou ! ». Un peu plus tard, il tirera lui-même le foulard.' },
    { id: 'visite', a: [1, 10], m: ['matin', 'jour', 'fin'], c: 'Langage', d: 5, t: 'La visite de la maison', x: 'Dans tes bras, fais le tour de la maison et nomme ce qu\'il regarde : la fenêtre, la lumière, une plante, son reflet. Laisse-le toucher ce qui est sans danger.' },
    { id: 'dehors', a: [0, 13], m: ['matin', 'jour'], c: 'Sens', d: 20, t: 'Prendre l\'air', x: 'Une promenade dehors, en poussette ou en porte-bébé. La lumière du jour aide son horloge interne à distinguer le jour de la nuit. Raconte-lui ce que vous voyez et entendez.' },
    { id: 'son', a: [1, 7], m: ['matin', 'jour', 'fin'], c: 'Sens', d: 3, t: 'D\'où vient le bruit ?', x: 'Secoue doucement un hochet d\'un côté de sa tête, puis de l\'autre, hors de sa vue : il tourne la tête pour chercher le son. Fais pareil en l\'appelant par son prénom.' },
    { id: 'suivi', a: [0, 4], m: ['matin', 'jour'], c: 'Sens', d: 3, t: 'Suivre des yeux', x: 'Déplace lentement un objet contrasté (noir et blanc, ou très coloré) devant ses yeux, de gauche à droite, à 25 ou 30 cm. Il apprend à le suivre du regard.' },
    { id: 'textures', a: [4, 12], m: ['matin', 'jour', 'fin'], c: 'Sens', d: 5, t: 'Doux, rugueux, froissé', x: 'Présente-lui des tissus différents (polaire, coton, papier froissé, éponge propre) à toucher et à porter à la bouche. Rien de petit, de pointu ou de chaud : à cet âge tout finit dans la bouche.' },
    { id: 'danse', a: [1, 13], m: ['jour', 'fin'], c: 'Lien', d: 5, t: 'Un petit slow', x: 'Mets une musique douce et danse lentement avec {b} dans les bras, en le berçant au rythme. Parfait aussi quand il est grognon en fin de journée.' },
    { id: 'massage', a: [0, 13], m: ['jour', 'fin'], c: 'Lien', d: 10, t: 'Le massage', x: 'Dans une pièce bien chaude, mains tièdes et une goutte d\'huile végétale neutre : jambes, ventre dans le sens des aiguilles d\'une montre, bras, dos. Arrête s\'il pleure ou se tortille.' },
    { id: 'bain', a: [1, 13], m: ['jour', 'fin'], c: 'Sens', d: 10, t: 'Jouer dans le bain', x: 'Verse doucement de l\'eau sur son ventre avec un gobelet, laisse-le taper dans l\'eau. Une main toujours sur lui, et tout est prêt à portée avant de commencer.' },
    { id: 'portage', a: [0, 13], m: ['jour', 'fin'], c: 'Lien', d: 20, t: 'En porte-bébé', x: 'Porte {b} contre toi pendant que tu fais quelque chose de calme, en lui parlant de ce que tu fais. Son visage doit toujours rester visible et dégagé.' },
    { id: 'cuisine', a: [6, 13], m: ['matin', 'jour'], c: 'Sens', d: 10, t: 'L\'orchestre de cuisine', x: 'Une cuillère en bois et un bol en plastique : il tape, écoute la différence, recommence. Montre-lui une fois, puis laisse-le faire.' },
    { id: 'cache', a: [8, 13], m: ['matin', 'jour'], c: 'Réflexion', d: 5, t: 'Où est le jouet ?', x: 'Sous ses yeux, cache un jouet sous un tissu : il soulève le tissu pour le retrouver. Il comprend que les choses existent même quand il ne les voit plus.' }
  ];
  E.CAT_ICONE = { 'Motricité': 'bras', 'Langage': 'bulle', 'Lien': 'coeur', 'Sens': 'oeil', 'Réflexion': 'ampoule' };

  /* ---------- Âge ---------- */
  E.age = (naissance, d) => { const b = parse(naissance), x = parse(d); let m = (x.getFullYear() - b.getFullYear()) * 12 + x.getMonth() - b.getMonth(); if (x.getDate() < b.getDate()) m--; return Math.max(0, m); };
  /* Jour de « mois-anniversaire » (le 30 pour un bébé né le 30 ; dernier jour du mois quand ce jour n'existe pas). */
  E.anniv = (naissance, d) => {
    const b = parse(naissance), x = parse(d), fin = new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate(), jour = Math.min(b.getDate(), fin);
    if (x.getDate() !== jour || d <= naissance) return null;
    const m = (x.getFullYear() - b.getFullYear()) * 12 + x.getMonth() - b.getMonth(); return m > 0 && m <= 24 ? m : null;
  };

  /* ---------- Moment de la journée (selon l'heure du coucher et du lever de bébé) ---------- */
  E.FENETRE = 90; /* la préparation au coucher commence 1 h 30 avant */
  E.moment = (hm, set) => {
    const t = min(hm), c = min(set.coucher || '20:30'), l = min(set.lever || '07:00');
    const avantCoucher = (c - t + 1440) % 1440, depuisLever = (t - l + 1440) % 1440, nuitDuree = (l - c + 1440) % 1440;
    if ((t - c + 1440) % 1440 < nuitDuree) return 'nuit';
    if (avantCoucher <= E.FENETRE) return 'soir';
    if (t < 12 * 60 && depuisLever < 12 * 60) return 'matin';
    if (t < 16 * 60) return 'jour';
    return 'fin';
  };

  /* ---------- Temps sur le ventre ---------- */
  E.ventreJour = (S, d) => (S.eveil || []).filter(e => e.d === d && E.ACT.some(a => a.id === e.act && a.v)).reduce((s, e) => s + (e.min || 0), 0);
  /* Repère indicatif : 15 à 30 min par jour vers 2 mois (NIH), puis davantage en grandissant, en plusieurs séances, jusqu'à ce que bébé rampe. */
  E.ventreBut = m => m < 2 ? 10 : m < 3 ? 20 : m < 9 ? 30 : 0;

  /* ---------- Choix de l'activité du moment ---------- */
  E.choix = (S, d, hm, saut) => {
    const m = E.age(S.set.naissance, d), mo = E.moment(hm, S.set);
    if (mo === 'nuit' || mo === 'soir') return null;
    let l = E.ACT.filter(a => m >= a.a[0] && m < a.a[1] && a.m.includes(mo));
    if (!l.length) return null;
    const faits = new Set((S.eveil || []).filter(e => e.d === d).map(e => e.act));
    const pasFaits = l.filter(a => !faits.has(a.id)); if (pasFaits.length) l = pasFaits;
    /* Le ventre passe en premier tant que le repère du jour n'est pas atteint, sauf en fin de journée (après 18 h). */
    const but = E.ventreBut(m), ventreOk = E.ventreJour(S, d) >= but, tard = min(hm) >= 18 * 60;
    const v = l.filter(a => a.v), autres = l.filter(a => !a.v);
    const ordre = (!ventreOk && !tard && v.length) ? v.concat(autres) : autres.concat(v);
    /* Rotation stable dans la journée, différente d'un jour à l'autre ; « Une autre idée » avance d'un cran. */
    const graine = d.split('-').reduce((s, x) => s * 31 + Number(x), 7) + Math.floor(min(hm) / 90);
    const debut = (!ventreOk && !tard && v.length) ? 0 : graine;
    const k = ((debut + (saut || 0)) % ordre.length + ordre.length) % ordre.length;
    return Object.assign({ age: m, moment: mo, ventreFait: E.ventreJour(S, d), ventreBut: but }, ordre[k]);
  };

  /* ---------- Routine du coucher ----------
     Les mêmes gestes chaque soir, dans le même ordre, pas trop longtemps : bébé comprend que la nuit arrive. */
  E.ROUTINE = [
    { o: 90, t: 'On ralentit', x: 'Plus de jeux qui excitent ni d\'écran allumé dans la pièce, même en fond. Lumière plus douce, voix plus calme.' },
    { o: 60, t: 'Le bain, si c\'est le soir du bain', x: 'Un bain tiède et court. Pas besoin de le faire tous les soirs : sinon, une toilette rapide au gant suffit.' },
    { o: 45, t: 'Massage et pyjama', x: 'Un massage doux dans une pièce bien chaude, puis pyjama et gigoteuse.' },
    { o: 30, t: 'Le dernier repas, au calme', x: 'Biberon ou tétée dans la pénombre, en parlant peu. Un petit rot avant de continuer.' },
    { o: 15, t: 'Câlin, berceuse ou histoire', x: 'Toujours la même chanson ou le même petit livre : c\'est le signal du dodo. Dis-lui « bonne nuit ».' },
    { o: 5, t: 'Au lit, sur le dos', x: 'Dans son lit, sur le dos, en gigoteuse, sans oreiller, couverture ni peluche. Si possible encore un peu éveillé : il apprend à s\'endormir dans son lit.' }
  ];
  E.routine = (set, hm) => {
    const c = min(set.coucher || '20:30'), t = min(hm), r0 = (c - t + 1440) % 1440, reste = r0 > 12 * 60 ? 0 : r0; /* après l'heure du coucher : dernière étape */
    let cur = -1; E.ROUTINE.forEach((s, i) => { if (reste <= s.o) cur = i; });
    return { reste, coucher: hhmm(c), etapes: E.ROUTINE.map((s, i) => Object.assign({ h: hhmm(c - s.o), etat: i < cur ? 'passe' : i === cur ? 'maintenant' : 'avenir' }, s)) };
  };
  E.NUIT = 'Réveil de nuit : lumière douce, voix basse, pas de jeu ni d\'écran. Après le repas et le change, on le recouche sur le dos, dans son lit.';

  /* ---------- Repères de développement (CDC 2022 : ce que font la plupart des bébés, 75 % ou plus, à cet âge) ---------- */
  E.REPERES = {
    2: ['Se calme quand on lui parle ou qu\'on le prend', 'Te regarde au visage et sourit quand tu lui parles', 'Fait d\'autres sons que les pleurs', 'Lève la tête quand il est sur le ventre'],
    4: ['Sourit de lui-même pour attirer ton attention', 'Glousse quand tu essaies de le faire rire', 'Gazouille et te répond quand tu lui parles', 'Tourne la tête vers ta voix', 'Tient sa tête bien droite quand on le porte', 'Serre un jouet qu\'on lui met dans la main et tape dans les jouets', 'Porte ses mains à la bouche', 'Se redresse sur les coudes ou les avant-bras sur le ventre'],
    6: ['Reconnaît les visages familiers', 'Aime se regarder dans un miroir', 'Rit', 'Fait des sons chacun son tour avec toi', 'Tend la main pour attraper un jouet', 'Se retourne du ventre sur le dos', 'Pousse sur ses bras tendus quand il est sur le ventre'],
    9: ['Est timide ou inquiet avec les inconnus', 'Fait des expressions variées (joie, tristesse, colère, surprise)', 'Babille « mamama », « babababa »', 'Cherche un objet qu\'il a vu disparaître', 'Tient assis sans aide', 'Passe un objet d\'une main à l\'autre'],
    12: ['Joue à des jeux comme « coucou caché » ou « bravo »', 'Fait « au revoir » de la main', 'Dit « papa » ou « maman » à quelqu\'un', 'Met un objet dans un récipient', 'Se met debout en se tenant', 'Marche en se tenant aux meubles']
  };
  E.reperes = m => { const k = [2, 4, 6, 9, 12].find(x => x >= m); return k ? { mois: k, liste: E.REPERES[k] } : null; };

  if (typeof module !== 'undefined') module.exports = E; else window.SLE = E;
})();
