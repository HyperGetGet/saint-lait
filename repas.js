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

  /* ---------- Courses et préparation sans gâchis ----------
     Quantité à acheter pour un aliment : de quoi faire une petite fournée de cubes (1 cube de bac à glaçons ≈ 1 cuillère à soupe ≈ 15 g).
     Au début bébé mange quelques cuillères à café : un cube par repas suffit, et une petite fournée couvre 2 semaines de découverte. */
  R.ACHAT = {
    carotte: ['2 carottes', 8], courgette: ['1 petite courgette', 10], haricot_vert: ['150 g de haricots verts extra-fins (surgelés, c\'est parfait)', 8], petits_pois: ['1 petit sachet de petits pois surgelés', 8],
    potiron: ['1 tranche de potiron ou ½ butternut', 12], patate_douce: ['1 patate douce', 10], brocoli: ['1 petit brocoli (ou fleurettes surgelées)', 8], chou_fleur: ['¼ de chou-fleur (ou fleurettes surgelées)', 8],
    poireau: ['1 poireau (le blanc)', 6], panais: ['1 panais', 6], epinard: ['150 g d\'épinards surgelés en branches, sans crème', 8], betterave: ['1 betterave cuite sous vide', 6],
    fenouil: ['1 petit fenouil', 8], aubergine: ['½ aubergine', 6], tomate: ['2 tomates', 6], navet: ['1 navet', 6], celeri: ['1 petit morceau de céleri-rave', 6], artichaut: ['fonds d\'artichaut surgelés', 6],
    pomme: ['2 pommes douces', 10], poire: ['2 poires bien mûres', 10], banane: ['1 banane (crue, écrasée au moment)', 0], peche: ['2 pêches (ou surgelées, ou compote sans sucre ajouté)', 8], abricot: ['4 abricots (ou surgelés)', 8],
    prune: ['4 prunes', 6], mangue: ['1 petite mangue (ou surgelée en dés)', 8], fraise: ['1 barquette de fraises (ou surgelées)', 8], framboise: ['1 sachet de framboises surgelées', 6], myrtille: ['1 sachet de myrtilles surgelées', 6],
    melon: ['¼ de melon (cru, écrasé au moment)', 0], kiwi: ['1 kiwi (cru, écrasé au moment)', 0], orange: ['1 orange (quelques quartiers pelés à vif)', 0], coing: ['1 coing', 8],
    pomme_de_terre: ['2 pommes de terre', 8], riz: ['Riz (déjà au placard)', 6], cereales: ['1 boîte de céréales infantiles', 0], semoule: ['Semoule fine (déjà au placard)', 0], pates: ['Petites pâtes (vermicelles)', 0], pain: ['Du pain', 0],
    quinoa: ['Un peu de quinoa', 6], polenta: ['Polenta précuite', 0], lentilles: ['Lentilles corail', 8], pois_chiches: ['1 petite boîte de pois chiches', 8],
    poulet: ['1 escalope de poulet ou de dinde', 10], boeuf: ['1 petit steak (haché pur bœuf 5 %)', 10], veau: ['1 petite escalope de veau', 10], porc: ['1 tranche de jambon blanc découenné', 0], agneau: ['1 petite tranche de gigot', 8],
    poisson_maigre: ['1 pavé de cabillaud surgelé, nature', 10], poisson_gras: ['1 pavé de saumon surgelé, nature', 10], oeuf: ['Des œufs (déjà au frigo)', 0],
    yaourt: ['Yaourts nature au lait entier', 0], fromage_blanc: ['Fromage blanc nature au lait entier', 0], fromage: ['Comté ou emmental râpé', 0],
    huile_colza: ['1 bouteille d\'huile de colza', 0], huile_noix: ['1 petite bouteille d\'huile de noix', 0], huile_olive: ['Huile d\'olive (déjà au placard)', 0], beurre: ['Beurre (déjà au frigo)', 0],
    arachide: ['1 pot de purée de cacahuète 100 % (sans sel ni sucre)', 0], fruits_coque: ['1 sachet de poudre d\'amande', 0], sesame: ['1 pot de purée de sésame (tahin)', 0]
  };
  R.MATERIEL = [['bac', 'Bacs à glaçons en silicone avec couvercle (portions de 15 g)'], ['sachets', 'Sachets de congélation et un feutre pour noter nom et date']];
  /* Lundi de la semaine : la liste change chaque semaine. */
  R.semaine = d => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x.toISOString().slice(0, 10); };
  /* Liste de la semaine : quelques aliments jamais goûtés (une nouveauté tous les 2 à 3 jours), légumes d'abord, puis fruits, puis le reste ;
     plus de quoi refaire ce qu'il a aimé, et le petit matériel si la diversification commence. « tour » permet de demander une autre sélection. */
  R.courses = (S, d, mois, tour) => {
    const g = R.gouts(S), sem = R.semaine(d), n = 4;
    const fams = mois < 6 ? ['leg', 'fru', 'leg', 'fru', 'fec'] : ['leg', 'fru', 'pro', 'leg', 'fec', 'pro'];
    /* Ordre du catalogue (les plus simples d'abord) ; « Autre sélection » décale d'un cran dans chaque famille. */
    const parFam = f => fams.filter(x => x === f).length;
    const pool = {}; for (const f of new Set(fams)) { const l = R.AL.filter(a => a.f === f && !g[a.id] && R.ACHAT[a.id]), dec = l.length ? ((tour || 0) * parFam(f)) % l.length : 0; pool[f] = l.slice(dec).concat(l.slice(0, dec)); }
    const nouveaux = []; for (let k = 0; nouveaux.length < n && k < 30; k++) { const l = pool[fams[k % fams.length]]; if (l && l.length) nouveaux.push(l.shift()); }
    const aimes = Object.keys(g).filter(id => g[id].acc === 1 && R.ACHAT[id] && R.ACHAT[id][1] > 0).sort((a, b) => g[a].dernier < g[b].dernier ? 1 : -1).slice(0, 3);
    const base = []; if (!g.huile_colza && !g.huile_noix && !g.huile_olive) base.push('huile_colza');
    const mk = (id, t) => ({ id, t, nom: R.nom(id), achat: (R.ACHAT[id] || [R.nom(id), 0])[0], cubes: (R.ACHAT[id] || [0, 0])[1] });
    return { sem, nouveaux: nouveaux.map(a => mk(a.id, 'nouveau')), aimes: aimes.map(id => mk(id, 'aime')), base: base.map(id => mk(id, 'base')), materiel: (S.repas || []).length < 6 && !(S.congel || []).length ? R.MATERIEL : [] };
  };
  /* Congélateur : chaque fournée garde son nom, son nombre de cubes et sa date. Conservation environ 2 mois. */
  R.CONGEL_J = 60;
  R.stock = (S, d) => (S.congel || []).filter(c => c.n > 0).map(c => { const lim = (() => { const x = new Date(c.d + 'T12:00:00'); x.setDate(x.getDate() + R.CONGEL_J); return x.toISOString().slice(0, 10); })(), reste = Math.round((new Date(lim + 'T12:00:00') - new Date(d + 'T12:00:00')) / 864e5);
    return Object.assign({ lim, reste, etat: reste < 0 ? 'perime' : reste <= 10 ? 'vite' : 'ok' }, c); }).sort((a, b) => a.lim < b.lim ? -1 : 1);
  R.SANS_GACHIS = [
    'Une fournée = un seul aliment, cuit à la vapeur sans sel, mixé finement. Pas d\'huile avant de congeler : elle s\'ajoute au moment de servir.',
    'Versez la purée tiède dans un bac à glaçons : 1 cube ≈ 1 cuillère à soupe ≈ 15 g. À son âge, 1 cube par repas suffit largement.',
    'Congelez dès que c\'est froid. Le lendemain, démoulez les cubes dans un sachet marqué du nom et de la date, et notez la fournée ici : l\'appli vous dira quoi utiliser en premier.',
    'La veille au soir, un cube au réfrigérateur ; il se mange dans les 48 h. On ne recongèle jamais un cube décongelé.',
    'Petit pot entamé : prenez la portion dans un bol avec une cuillère propre, jamais directement dans le pot, et gardez le reste 48 h au réfrigérateur.',
    'Mélanges : une fois deux aliments goûtés séparément, on mélange simplement deux cubes (carotte + pomme de terre…), sans refaire de fournée.'
  ];

  if (typeof module !== 'undefined') module.exports = R; else window.SLR = R;
})();
