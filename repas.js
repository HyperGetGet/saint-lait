/* Le Saint Lait : diversification alimentaire.
   Catalogue d'aliments, allergènes, repères de quantités, recettes maison.
   Sources (reprises dans la fiche « diversif ») : Santé publique France / PNNS 2021 (« Pas à pas, votre enfant mange comme un grand »,
   mangerbouger.fr, sante.fr), avis Anses 2019 et HCSP 2020, fiches PMI de conseils départementaux pour la conservation des purées. */
(function () {
  const R = {};
  /* Familles d'aliments. Toutes peuvent être proposées dès le début de la diversification, entre 4 et 6 mois, sans ordre particulier. */
  R.FAM = [
    ['leg', 'Légumes', '🥕'], ['fru', 'Fruits', '🍐'], ['fec', 'Féculents et céréales', '🥔'], ['pro', 'Viande, poisson, œuf', '🍗'],
    ['lai', 'Laitages', '🥛'], ['mg', 'Matières grasses', '🫒'], ['all', 'Autres allergènes', '🥜']
  ];
  /* a : allergène majeur à proposer tôt et régulièrement ; x : conseil de préparation. */
  R.AL = [
    ['carotte', 'Carotte', 'leg'], ['courgette', 'Courgette', 'leg', 'Sans les pépins si elle est grosse.'], ['haricot_vert', 'Haricots verts', 'leg'], ['petits_pois', 'Petits pois', 'leg'],
    ['potiron', 'Potiron, butternut', 'leg'], ['patate_douce', 'Patate douce', 'leg'], ['brocoli', 'Brocoli', 'leg'], ['chou_fleur', 'Chou-fleur', 'leg'],
    ['poireau', 'Poireau (le blanc)', 'leg'], ['panais', 'Panais', 'leg'], ['epinard', 'Épinards', 'leg'], ['betterave', 'Betterave', 'leg'],
    ['fenouil', 'Fenouil', 'leg'], ['aubergine', 'Aubergine', 'leg'], ['tomate', 'Tomate', 'leg', 'Pelée et épépinée.'], ['navet', 'Navet', 'leg'],
    ['celeri', 'Céleri', 'leg', 'Le céleri fait partie des allergènes à déclarer.'], ['artichaut', 'Artichaut', 'leg'],
    ['pomme', 'Pomme', 'fru'], ['poire', 'Poire', 'fru'], ['banane', 'Banane', 'fru', 'Bien mûre, écrasée crue.'], ['peche', 'Pêche', 'fru'],
    ['abricot', 'Abricot', 'fru'], ['prune', 'Prune', 'fru'], ['mangue', 'Mangue', 'fru'], ['fraise', 'Fraise', 'fru'], ['framboise', 'Framboise', 'fru'],
    ['myrtille', 'Myrtille', 'fru'], ['melon', 'Melon', 'fru'], ['kiwi', 'Kiwi', 'fru'], ['orange', 'Orange, clémentine', 'fru'], ['coing', 'Coing', 'fru'],
    ['pomme_de_terre', 'Pomme de terre', 'fec'], ['riz', 'Riz', 'fec'], ['cereales', 'Céréales infantiles', 'fec'], ['semoule', 'Semoule de blé', 'fec', 'Contient du gluten.', 1],
    ['pates', 'Petites pâtes', 'fec', 'Contient du gluten.', 1], ['pain', 'Pain', 'fec', 'Contient du gluten.', 1], ['quinoa', 'Quinoa', 'fec'], ['polenta', 'Polenta (maïs)', 'fec'],
    ['lentilles', 'Lentilles corail', 'fec', 'Bien cuites et mixées.'], ['pois_chiches', 'Pois chiches', 'fec', 'Bien cuits et mixés (houmous sans sel ni ail cru).'],
    ['poulet', 'Poulet, dinde', 'pro', 'Bien cuit, mixé, mélangé aux légumes.'], ['boeuf', 'Bœuf', 'pro', 'Bien cuit, mixé.'], ['veau', 'Veau', 'pro'], ['porc', 'Porc (filet), jambon blanc découenné', 'pro'],
    ['agneau', 'Agneau', 'pro'], ['poisson_maigre', 'Poisson maigre (cabillaud, colin, merlan)', 'pro', 'Frais ou surgelé, non pané, sans arêtes.', 1], ['poisson_gras', 'Poisson gras (saumon, maquereau, sardine)', 'pro', 'Frais ou surgelé, non fumé, sans arêtes.', 1],
    ['oeuf', 'Œuf', 'pro', 'Toujours cuit dur, jaune et blanc.', 1],
    ['yaourt', 'Yaourt nature', 'lai', 'Au lait entier, sans sucre.', 1], ['fromage_blanc', 'Fromage blanc, petit-suisse', 'lai', 'Nature, au lait entier, sans sucre.', 1], ['fromage', 'Fromage (comté, emmental râpé)', 'lai', 'Pasteurisé ou à pâte pressée cuite, un peu fondu dans la purée.', 1],
    ['huile_colza', 'Huile de colza', 'mg', 'Crue, ajoutée au moment de servir.'], ['huile_noix', 'Huile de noix', 'mg', 'Crue.'], ['huile_olive', 'Huile d\'olive', 'mg', 'Crue.'], ['beurre', 'Beurre', 'mg', 'Cru, une noisette de temps en temps.', 1],
    ['arachide', 'Arachide (cacahuète)', 'all', 'En poudre ou en purée lisse, sans sel, mélangée à une purée. Jamais entière.', 1], ['fruits_coque', 'Amande, noisette', 'all', 'En poudre ou en purée lisse. Jamais entières.', 1],
    ['sesame', 'Sésame (purée de sésame)', 'all', 'Purée de sésame (tahin) mélangée à une purée.', 1]
  ].map(([id, nom, f, x, a]) => ({ id, nom, f, x: x || '', a: !!a }));
  R.par = id => R.AL.find(a => a.id === id);
  /* Aliment ajouté à la main : identifiant « perso:Nom ». */
  R.nom = id => { if (String(id).indexOf('perso:') === 0) return String(id).slice(6); const a = R.par(id); return a ? a.nom : String(id); };
  R.perso = txt => { const t = String(txt || '').trim().replace(/\s+/g, ' ').slice(0, 40); if (!t) return null; const ex = R.AL.find(a => a.nom.toLowerCase() === t.toLowerCase()); return ex ? ex.id : 'perso:' + t.charAt(0).toUpperCase() + t.slice(1); };
  R.ALLERGENES = [['oeuf', 'Œuf'], ['arachide', 'Arachide'], ['lait', 'Lait de vache (laitages)', ['yaourt', 'fromage_blanc', 'fromage', 'beurre']], ['gluten', 'Gluten (blé)', ['semoule', 'pates', 'pain']], ['poisson', 'Poisson', ['poisson_maigre', 'poisson_gras']], ['fruits_coque', 'Fruits à coque'], ['sesame', 'Sésame']]
    .map(([id, nom, al]) => ({ id, nom, al: al || [id] }));

  /* Ce qu'il ne faut pas donner (Santé publique France, PNNS 2021). */
  R.EVITER = [
    ['Miel', 'pas avant 1 an (risque infectieux).'],
    ['Lait cru et fromages au lait cru', 'pas avant 5 ans (sauf pâtes pressées cuites comme le comté).'],
    ['Viande, poisson, coquillages crus ou peu cuits, œuf cru ou peu cuit', 'pas avant 3 ans (mayonnaise et mousse au chocolat maison comprises).'],
    ['Soja et produits à base de soja', 'déconseillés avant 3 ans.'],
    ['Lait de vache et boissons végétales à la place du lait', 'pas avant 1 an : le lait maternel ou infantile reste son lait.'],
    ['Sel et sucre ajoutés', 'à ne pas ajouter ; jus de fruits, sirops et biscuits sont à éviter.'],
    ['Fruits à coque et cacahuètes entiers', 'risque d\'étouffement : uniquement en poudre ou en purée lisse.'],
    ['Poissons prédateurs sauvages (thon, espadon, brochet, bar, lotte…)', 'à limiter.']
  ];

  /* Repères de quantités selon l'âge (indicatifs : on suit l'appétit de bébé, on ne force jamais). */
  R.reperes = mois => mois < 6 ? [
    'Au début : une, puis quelques cuillères à café, en augmentant petit à petit selon son appétit.',
    'Légumes : jusqu\'à un petit pot de 130 g environ, le plus souvent le midi. Fruits : jusqu\'à 100 g environ.',
    'Une cuillère à café d\'huile crue (colza, noix, olive) ou une noisette de beurre dans les purées maison, dès qu\'il mange environ un demi-petit pot.',
    'Viande, poisson, œuf : possibles dès maintenant mais pas indispensables avant 6 mois ; au début 1 cuillère à café (5 g).',
    'Le lait reste son aliment principal : biberons et tétées continuent, on ajuste selon ce qu\'il mange.'
  ] : mois < 12 ? [
    'Viande, poisson ou œuf : 10 g par jour, soit 2 cuillères à café mixées ou un quart d\'œuf dur.',
    'Poisson deux fois par semaine, dont une fois un poisson gras (saumon, maquereau, sardine).',
    'Une cuillère à café d\'huile crue ou une noisette de beurre dans chaque purée.',
    'Les textures évoluent : lisse, puis écrasé, puis petits morceaux fondants, avant 10 mois.',
    'Le lait reste important : environ 500 ml par jour de lait 2e âge, ou l\'allaitement.'
  ] : ['Viande, poisson ou œuf : 20 g par jour entre 1 et 2 ans (4 cuillères à café ou un tiers d\'œuf dur).'];

  /* Recettes maison : quantités pour une préparation, à mixer finement au début. */
  R.RECETTES = [
    { id: 'r_carotte', t: 'Purée de carotte', al: ['carotte'], m: 4, ing: ['2 carottes moyennes (environ 150 g)'], cuis: 'Épluchées, coupées en rondelles, 20 min à la vapeur.', x: 'Mixer en ajoutant un peu d\'eau de cuisson jusqu\'à une texture bien lisse.', port: 'Environ 5 portions de 30 g (une cuillère à soupe).' },
    { id: 'r_courgette', t: 'Purée de courgette', al: ['courgette'], m: 4, ing: ['1 courgette (environ 200 g)'], cuis: 'Lavée, épluchée une bande sur deux, épépinée si elle est grosse, en dés, 10 min à la vapeur.', x: 'Mixer sans eau : la courgette en rend beaucoup.', port: 'Environ 6 portions de 30 g.' },
    { id: 'r_pois', t: 'Purée de petits pois', al: ['petits_pois'], m: 4, ing: ['150 g de petits pois (surgelés, c\'est très bien)'], cuis: '12 min à la vapeur ou à l\'eau sans sel.', x: 'Mixer longuement avec un peu d\'eau de cuisson, puis passer au tamis si la peau gêne.', port: 'Environ 5 portions de 30 g.' },
    { id: 'r_potiron', t: 'Purée de potiron ou butternut', al: ['potiron'], m: 4, ing: ['250 g de chair de potiron ou de butternut'], cuis: 'En cubes, 15 min à la vapeur.', x: 'Mixer : texture douce et sucrée, souvent très appréciée.', port: 'Environ 8 portions de 30 g.' },
    { id: 'r_hv', t: 'Purée de haricots verts', al: ['haricot_vert'], m: 4, ing: ['150 g de haricots verts extra-fins'], cuis: 'Équeutés, 20 min à la vapeur pour qu\'ils soient bien tendres.', x: 'Mixer longuement avec un peu d\'eau de cuisson, puis passer au tamis pour enlever les fibres.', port: 'Environ 5 portions de 30 g.' },
    { id: 'r_pdouce', t: 'Purée de patate douce', al: ['patate_douce'], m: 4, ing: ['1 patate douce (environ 200 g)'], cuis: 'Épluchée, en cubes, 15 min à la vapeur.', x: 'Mixer avec un peu d\'eau de cuisson.', port: 'Environ 6 portions de 30 g.' },
    { id: 'r_brocoli', t: 'Purée de brocoli', al: ['brocoli'], m: 4, ing: ['150 g de fleurettes de brocoli'], cuis: '10 min à la vapeur.', x: 'Mixer avec un peu d\'eau de cuisson. Goût plus marqué : à reproposer plusieurs fois s\'il fait la grimace.', port: 'Environ 5 portions de 30 g.' },
    { id: 'r_carotte_pdt', t: 'Carotte et pomme de terre', al: ['carotte', 'pomme_de_terre'], m: 4, ing: ['1 carotte (75 g)', '1 petite pomme de terre (75 g)'], cuis: 'Épluchées, en morceaux, 20 min à la vapeur.', x: 'Mixer avec un peu d\'eau de cuisson. Moitié légume, moitié féculent : un bon début vers le vrai repas.', port: 'Environ 5 portions de 30 g.' },
    { id: 'r_pomme', t: 'Compote de pomme', al: ['pomme'], m: 4, ing: ['2 pommes douces (environ 250 g)'], cuis: 'Épluchées, en morceaux, 10 min à la vapeur ou à la casserole avec un fond d\'eau.', x: 'Mixer, sans sucre ajouté.', port: 'Environ 8 portions de 30 g.' },
    { id: 'r_poire', t: 'Compote de poire', al: ['poire'], m: 4, ing: ['2 poires bien mûres (environ 250 g)'], cuis: 'Épluchées, en morceaux, 8 min à la vapeur.', x: 'Mixer, sans sucre ajouté.', port: 'Environ 8 portions de 30 g.' },
    { id: 'r_banane', t: 'Banane écrasée', al: ['banane'], m: 4, ing: ['Un tiers de banane bien mûre'], cuis: 'Pas de cuisson.', x: 'Écraser finement à la fourchette juste avant de servir (elle noircit vite).', port: '1 portion.' },
    { id: 'r_poulet_carotte', t: 'Carotte, pomme de terre et poulet', al: ['carotte', 'pomme_de_terre', 'poulet'], m: 5, ing: ['1 portion de purée carotte et pomme de terre', '10 g de blanc de poulet cuit (2 cuillères à café une fois mixé)'], cuis: 'Poulet cuit à cœur, 10 min à la vapeur ou à l\'eau.', x: 'Mixer le poulet finement avec un peu de purée, puis mélanger au reste. Au début, 1 cuillère à café (5 g) suffit.', port: '1 portion.' },
    { id: 'r_saumon_brocoli', t: 'Brocoli et saumon', al: ['brocoli', 'poisson_gras'], m: 5, ing: ['1 portion de purée de brocoli', '10 g de saumon frais ou surgelé, sans arêtes'], cuis: 'Saumon cuit à cœur, 8 min à la vapeur.', x: 'Émietter en vérifiant les arêtes, mixer avec la purée.', port: '1 portion.' },
    { id: 'r_oeuf', t: 'Courgette et œuf dur', al: ['courgette', 'oeuf'], m: 4, ing: ['1 portion de purée de courgette', 'Au début une pointe, puis jusqu\'à un quart d\'œuf dur (jaune et blanc)'], cuis: 'Œuf cuit dur : 10 min dans l\'eau bouillante.', x: 'Écraser finement l\'œuf et le mélanger à la purée.', port: '1 portion.' },
    { id: 'r_arachide', t: 'Purée de pomme à la cacahuète', al: ['pomme', 'arachide'], m: 4, ing: ['1 portion de compote de pomme', 'Une demi-cuillère à café de purée de cacahuète 100 % sans sel ni sucre'], cuis: 'Pas de cuisson.', x: 'Bien mélanger pour qu\'il ne reste aucun grumeau collant. À proposer un jour où vous êtes à la maison pour l\'observer.', port: '1 portion.' }
  ];
  R.CONSERVATION = 'Au réfrigérateur : 48 h maximum dans une boîte fermée, comme un petit pot ouvert. Au congélateur : en bac à glaçons, environ 2 mois ; on ajoute l\'huile ou le beurre seulement après décongélation, et on ne recongèle jamais une purée décongelée.';

  /* ---------- Calculs ---------- */
  /* Aliments goûtés : nombre de fois, premier et dernier jour, dernier accueil, réactions. */
  R.gouts = S => {
    const g = {}; for (const r of (S.repas || []).slice().sort((a, b) => (a.d + a.t) < (b.d + b.t) ? -1 : 1)) for (const id of r.al || []) {
      const x = g[id] = g[id] || { n: 0, premier: r.d, dernier: r.d, acc: null, react: 0 };
      x.n++; x.dernier = r.d; if (r.acc) x.acc = r.acc; if ((r.react || []).length) x.react++;
    }
    return g;
  };
  R.progres = S => { const g = R.gouts(S), out = R.FAM.map(([f, nom, ic]) => { const l = R.AL.filter(a => a.f === f); return { f, nom, ic, total: l.length, faits: l.filter(a => g[a.id]).length, liste: l.map(a => Object.assign({ g: g[a.id] || null }, a)) }; });
    const perso = Object.keys(g).filter(id => id.indexOf('perso:') === 0).sort();
    if (perso.length) out.push({ f: 'aut', nom: 'Ajoutés par vous', ic: '✏️', total: perso.length, faits: perso.length, liste: perso.map(id => ({ id, nom: R.nom(id), f: 'aut', x: '', a: false, g: g[id] })) });
    return out; };
  /* Idée du prochain aliment : un aliment jamais goûté, dans la famille la moins explorée (hors matières grasses), en tournant chaque jour. */
  R.idee = (S, d) => { const P = R.progres(S).filter(p => p.f !== 'mg' && p.f !== 'aut' && p.faits < p.total); if (!P.length) return null;
    P.sort((a, b) => a.faits / a.total - b.faits / b.total); const l = P[0].liste.filter(a => !a.g), k = d ? Number(String(d).replace(/-/g, '')) % l.length : 0, a = l[k];
    return Object.assign({ recette: R.RECETTES.find(r => r.al.length === 1 && r.al[0] === a.id) || null }, a); };
  R.debut = S => (S.repas || []).reduce((m, r) => !m || r.d < m ? r.d : m, null);
  R.allergenes = S => { const g = R.gouts(S); return R.ALLERGENES.map(a => { const vus = a.al.map(id => g[id]).filter(Boolean); return Object.assign({}, a, { n: vus.reduce((s, x) => s + x.n, 0), dernier: vus.reduce((m, x) => !m || x.dernier > m ? x.dernier : m, null), react: vus.some(x => x.react) }); }); };
  R.jour = (S, d) => (S.repas || []).filter(r => r.d === d).sort((a, b) => a.t < b.t ? -1 : 1);
  /* Nouveauté : un aliment de ce repas jamais goûté avant ce repas. */
  R.nouveaux = (S, rep) => (rep.al || []).filter(id => !(S.repas || []).some(r => r.id !== rep.id && (r.d + r.t) < (rep.d + rep.t) && (r.al || []).includes(id)));
  R.qteTxt = r => r.q == null ? '' : r.u === 'g' ? r.q + ' g' : r.u === 'pot' ? (r.q === 1 ? '1 pot' : r.q === 0.5 ? '½ pot' : r.q + ' pots') : r.q + ' c. à café';

  if (typeof module !== 'undefined') module.exports = R; else window.SLR = R;
})();
