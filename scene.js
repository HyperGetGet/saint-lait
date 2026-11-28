/* Le Saint Lait — thème « Paysage » : une prairie peinte dont le ciel suit l'heure (lever, journée, coucher, nuit) et la météo.
   Tout est dessiné ici en SVG : aucune image extérieure, donc ça marche hors ligne. */
(function (g) {
  const SC = {};
  const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const toHex = c => '#' + c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  const mix = (a, b, t) => { const x = hex(a), y = hex(b); return toHex([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]); };
  const lum = h => { const c = hex(h).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  SC.mix = mix; SC.lum = lum;

  /* Les moments de la journée. Chaque palette : haut du ciel, bas du ciel, lueur à l'horizon, collines du fond, collines du milieu, prairie, nuages. */
  const K = {
    nuit: ['#0B1730', '#1E2F5C', '#2B3F73', '#1B2A4E', '#15223F', '#0F1A30', '#33456F'],
    aube: ['#2A3566', '#F2A27C', '#FFC9A0', '#6E6C9A', '#4E5683', '#36476A', '#F6B6A0'],
    lever: ['#6FA7D8', '#FFD3A1', '#FFE2B8', '#A9B7D6', '#7FA08A', '#5E8F5A', '#FFE3CF'],
    matin: ['#62B4EE', '#CDEBFA', '#FFF4D6', '#A8D0C8', '#7CC27F', '#58AE57', '#FFFFFF'],
    midi: ['#3FA2F0', '#BFE6FB', '#FFF7DE', '#9CD3C4', '#6DC56E', '#48A94A', '#FFFFFF'],
    aprem: ['#4C9FE6', '#D6ECF4', '#FFEFC2', '#A6CFB6', '#79BD63', '#55A544', '#FFFDF4'],
    dore: ['#5B8FD0', '#FFC98A', '#FFD9A0', '#B8A98F', '#8E9B55', '#6E8A3C', '#FFD8B0'],
    coucher: ['#5A5FA8', '#FF9E6B', '#FFB37A', '#8A6F8E', '#5F6470', '#44563F', '#FF9F8A'],
    crepuscule: ['#1C2A5A', '#6A5A8C', '#8A6FA0', '#2E3A66', '#222E52', '#172340', '#55508A']
  };
  const NOMS = { nuit: 'la nuit', aube: 'l\'aube', lever: 'le lever du soleil', matin: 'le matin', midi: 'le plein jour', aprem: 'l\'après-midi', dore: 'la fin d\'après-midi', coucher: 'le coucher du soleil', crepuscule: 'le crépuscule' };

  /* Météo : codes de l'Organisation météorologique mondiale regroupés en quelques décors. */
  SC.temps = code => code == null ? 'clair' : code === 0 ? 'clair' : code <= 2 ? 'nuages' : code === 3 ? 'couvert' : code <= 48 ? 'brouillard' : code <= 67 ? 'pluie' : code <= 77 ? 'neige' : code <= 82 ? 'pluie' : code <= 86 ? 'neige' : 'orage';
  SC.tempsNom = { clair: 'ciel dégagé', nuages: 'quelques nuages', couvert: 'ciel couvert', brouillard: 'brouillard', pluie: 'pluie', neige: 'neige', orage: 'orage' };

  /* État du décor à un instant donné. m : minutes depuis minuit ; lever, coucher : idem ; meteo : { code, nuages } ou null. */
  SC.etat = (m, lever, coucher, meteo) => {
    const midi = (lever + coucher) / 2;
    const pts = [[0, 'nuit'], [lever - 45, 'nuit'], [lever - 20, 'aube'], [lever + 10, 'lever'], [lever + 90, 'matin'], [midi, 'midi'], [coucher - 130, 'aprem'], [coucher - 40, 'dore'], [coucher, 'coucher'], [coucher + 35, 'crepuscule'], [coucher + 70, 'nuit'], [1440, 'nuit']];
    let i = 0; while (i < pts.length - 2 && m >= pts[i + 1][0]) i++;
    const a = pts[i], b = pts[i + 1], t = b[0] > a[0] ? Math.max(0, Math.min(1, (m - a[0]) / (b[0] - a[0]))) : 0;
    let c = K[a[1]].map((x, k) => mix(x, K[b[1]][k], t));
    const moment = t < 0.5 ? a[1] : b[1], jour = m >= lever - 20 && m <= coucher + 20;
    const tp = SC.temps(meteo ? meteo.code : null), couv = meteo ? Math.max(0, Math.min(1, (meteo.nuages || 0) / 100)) : 0.25;
    /* Par temps gris, tout le décor tire vers le gris-bleu, sans devenir triste. */
    const gris = tp === 'pluie' || tp === 'orage' ? 0.6 : tp === 'couvert' ? 0.5 : tp === 'neige' ? 0.45 : tp === 'brouillard' ? 0.5 : tp === 'nuages' ? 0.12 * couv : 0;
    if (gris) { const G = jour ? ['#8FA1B5', '#C9D3DC', '#DCE3E8', '#9FB0B4', '#7FA08A', '#648F60', '#E9EEF2'] : ['#111A2C', '#232E48', '#2C3852', '#1B2740', '#162036', '#101A2C', '#3A4662']; c = c.map((x, k) => mix(x, G[k], k < 3 ? gris : gris * 0.55)); }
    if (tp === 'neige') { c[3] = mix(c[3], '#FFFFFF', jour ? 0.55 : 0.25); c[4] = mix(c[4], '#FFFFFF', jour ? 0.7 : 0.3); c[5] = mix(c[5], '#FFFFFF', jour ? 0.82 : 0.35); }
    const p = (m - lever) / (coucher - lever);                      /* course du soleil : 0 au lever, 1 au coucher */
    const pn = m >= coucher ? (m - coucher) / (1440 - coucher + lever) : (m + 1440 - coucher) / (1440 - coucher + lever);   /* course de la lune */
    const sombre = lum(c[0]) < 0.16;                                 /* ciel sombre : le texte posé dessus doit être clair */
    return { c, moment, nom: NOMS[moment], jour, p, pn, temps: tp, couv, sombre, encre: sombre ? '#FFFFFF' : '#2B2233', nuitUI: m < lever - 25 || m >= coucher + 25 };
  };

  /* Petit générateur stable : les étoiles, les fleurs et la pluie tombent toujours aux mêmes endroits. */
  const rnd = seed => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const nuage = (x, y, s, fill, op) => '<g transform="translate(' + x + ' ' + y + ') scale(' + s + ')" fill="' + fill + '" opacity="' + op + '"><ellipse cx="0" cy="0" rx="26" ry="11"/><ellipse cx="-16" cy="3" rx="16" ry="8"/><ellipse cx="18" cy="4" rx="18" ry="8"/><ellipse cx="4" cy="-8" rx="14" ry="10"/><ellipse cx="-9" cy="-5" rx="11" ry="8"/></g>';

  /* La maison de la famille, dessinée de face côté jardin : toit de tuiles brunes, chien-assis, deux fenêtres de toit, façade crème aux volets bruns,
     pergola grise, grande terrasse en bois sur pilotis avec son garde-corps et ses jardinières. Origine : le pied des poteaux, au milieu. */
  const maison = (cx, gy, sc, E, c, d) => {
    const k = Math.max(0, Math.min(0.74, (0.26 - lum(c[5])) / 0.26 * 0.78)), ombre = mix(c[0], '#000000', 0.35), T = col => k ? mix(col, ombre, k) : col;
    const neige = E.temps === 'neige', nuit = k > 0.5, lueur = '#FFD98A';
    const mur = T('#EFE3C2'), murCote = T('#DCCDA6'), toit = T(neige ? '#EDEFF2' : '#7A4B38'), toitF = T(neige ? '#C9CED6' : '#5C382A'), bois = T('#A9753F'), boisF = T('#7F5529'), volet = T('#7A4A2B'), cadre = T('#474C55'), vitre = T('#66727F'), perg = T('#3B4048'), toile = T('#F4F4EE');
    const R = (x, y, w, h, f, extra) => '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="' + f + '"' + (extra || '') + '/>', P = (pts, f, extra) => '<polygon points="' + pts + '" fill="' + f + '"' + (extra || '') + '/>';
    let o = '<g transform="translate(' + cx.toFixed(1) + ' ' + gy.toFixed(1) + ') scale(' + sc + ')">';
    /* pignon de droite, puis la façade */
    o += P('30,0 42,-2 42,-57 30,-58', murCote) + P('30,-58 42,-57 27,-94', murCote) + R(40.5, -40, 1, 9, cadre) + R(-78, -58, 108, 58, mur);
    /* le toit, ses tuiles, la cheminée */
    o += P('-83,-57 35,-57 27,-95 -75,-95', toit); for (let i = 1; i < 6; i++) o += '<line x1="' + (-83 + i * 1.3) + '" y1="' + (-57 - i * 6.3) + '" x2="' + (35 - i * 1.3) + '" y2="' + (-57 - i * 6.3) + '" stroke="' + toitF + '" stroke-width="0.5" opacity="0.5"/>';
    o += R(19, -101, 4.5, 8, T('#B98A6A')) + R(18.3, -102.2, 5.9, 1.6, toitF) + R(-83, -58.2, 118, 1.6, T('#8E949C'));
    /* le chien-assis à gauche */
    o += P('-71,-66 -53,-66 -53,-80 -71,-80', T('#E6D9B6')) + R(-67.5, -78, 11, 11, nuit ? lueur : vitre) + R(-71, -80, 2, 14, volet) + R(-55, -80, 2, 14, volet) + P('-74,-79 -50,-79 -55,-87 -69,-87', toitF);
    /* les deux fenêtres de toit */
    for (const x of [-30, 4]) o += P((x) + ',-70 ' + (x + 13) + ',-70 ' + (x + 12) + ',-80 ' + (x + 1) + ',-80', cadre) + P((x + 1.3) + ',-71.2 ' + (x + 11.8) + ',-71.2 ' + (x + 11) + ',-78.8 ' + (x + 2) + ',-78.8', T('#A9C4D6'));
    /* fenêtres à volets et grande baie vitrée */
    for (const x of [-68, -46]) o += R(x - 4.2, -52, 4, 15, volet) + R(x + 10.2, -52, 4, 15, volet) + R(x, -52, 10, 15, cadre) + R(x + 1, -51, 8, 13, nuit && x === -46 ? lueur : vitre);
    o += R(-15, -54, 28, 25, cadre) + R(-13.6, -52.6, 12, 23.6, nuit ? lueur : vitre) + R(-0.4, -52.6, 12, 23.6, nuit ? lueur : vitre);
    if (nuit) o += '<ellipse cx="-1" cy="-40" rx="26" ry="18" fill="' + lueur + '" opacity="0.16"/>';
    /* la parabole sur le pignon */
    o += '<ellipse cx="45" cy="-62" rx="2.2" ry="3.4" fill="' + T('#D9DCE0') + '" transform="rotate(-20 45 -62)"/><line x1="42" y1="-58" x2="45" y2="-61" stroke="' + cadre + '" stroke-width="0.7"/>';
    /* la pergola : toile claire, cadre gris, trois poteaux */
    o += P('-25,-64 19,-64 22,-70 -22,-70', toile, ' opacity="0.92"'); for (const x of [-14, -3, 8]) o += '<line x1="' + x + '" y1="-64" x2="' + (x + 2.6) + '" y2="-70" stroke="' + perg + '" stroke-width="0.8"/>';
    o += R(-25.5, -65, 45, 1.8, perg) + R(-25.5, -65, 1.8, 36, perg) + R(-3.6, -65, 1.6, 36, perg) + R(17.7, -65, 1.8, 36, perg);
    /* sous la terrasse : l'ombre, les poteaux et leurs jambes de force */
    o += R(-97, -26, 176, 26, T('#2B221C'), ' opacity="0.62"');
    for (let x = -96; x <= 78; x += 29) o += R(x - 1.4, -27, 2.8, 27, bois) + '<path d="M' + x + ' -15 L' + (x - 7) + ' -26 M' + x + ' -15 L' + (x + 7) + ' -26" stroke="' + boisF + '" stroke-width="1.6" stroke-linecap="round" fill="none"/>' + R(x - 1.9, -1.6, 3.8, 1.6, T('#9AA0A6'));
    /* le plancher et ses bouts de solives */
    o += R(-99, -29.5, 180, 3.6, bois); for (let x = -96; x <= 78; x += 5.8) o += R(x, -28.6, 1.6, 1.8, boisF);
    /* le garde-corps : lisses basses en bois, câbles, main courante, poteaux */
    o += R(-98, -34.4, 178, 4.6, T('#B8824A')) + '<line x1="-98" y1="-32.1" x2="80" y2="-32.1" stroke="' + boisF + '" stroke-width="0.4"/>';
    for (const y of [-36.2, -37.8]) o += '<line x1="-98" y1="' + y + '" x2="80" y2="' + y + '" stroke="' + T('#C9CED4') + '" stroke-width="0.35"/>';
    o += R(-98.6, -40.4, 179.2, 1.3, bois); for (let x = -98; x <= 80; x += 22.25) o += R(x - 0.9, -40.4, 1.8, 11, boisF);
    /* jardinières et guirlande */
    [[-86, '#3F8F6B'], [-62, '#C26A45'], [-34, '#C26A45'], [34, '#3F8F6B'], [58, '#C26A45']].forEach(j => { o += R(j[0], -36.4, 9, 3.2, T(j[1]), ' rx="0.8"') + '<path d="M' + (j[0] + 1) + ' -36.4 q 1 -4 2 0 q 1.5 -5 2.6 0 q 1.4 -3.6 2.4 0Z" fill="' + T(neige ? '#EDEFF2' : '#4E9A4A') + '"/>'; });
    for (let x = -94; x <= 76; x += 8.5) o += '<circle' + (nuit ? ' class="scEt" style="' + d(2.4 + (Math.abs(x) % 3) * 0.5, x) + '"' : '') + ' cx="' + x + '" cy="' + (-41.6 - (Math.round(x) % 2 ? 0.5 : 0)) + '" r="' + (nuit ? 0.95 : 0.6) + '" fill="' + (nuit ? '#FFE9A8' : T('#FFFFFF')) + '"/>';
    /* l'hortensia au pied de la terrasse */
    o += '<g fill="' + T('#4E8A46') + '"><circle cx="-88" cy="-4" r="5"/><circle cx="-82" cy="-3" r="4"/></g><g fill="' + T(neige ? '#EDEFF2' : '#E7A9B8') + '"><circle cx="-90" cy="-6.5" r="2"/><circle cx="-85.5" cy="-7" r="2.2"/><circle cx="-81" cy="-5.5" r="1.8"/></g>';
    return o + '</g>';
  };

  /* Le décor en SVG. W×H : dimensions du dessin ; E : résultat de SC.etat ; t : secondes (pour que les animations reprennent où elles en étaient). */
  SC.svg = (E, W, H, t, opt) => {
    opt = opt || {};
    const c = E.c, id = opt.id || '', hz = opt.horizonY || H * (opt.horizon || 0.62), R = rnd(7), d = (dur, off) => 'animation-duration:' + dur + 's;animation-delay:-' + (((t || 0) + (off || 0)) % dur).toFixed(1) + 's';
    let o = '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="' + (opt.ancre || 'xMidYMax') + ' slice" aria-hidden="true" style="--scH:' + H + 'px"><defs>' +
      '<linearGradient id="scCiel' + id + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + c[0] + '"/><stop offset="0.72" stop-color="' + c[1] + '"/><stop offset="1" stop-color="' + c[2] + '"/></linearGradient>' +
      '<radialGradient id="scHaloG' + id + '"><stop offset="0" stop-color="#FFF6D0" stop-opacity="0.95"/><stop offset="0.35" stop-color="#FFE9A8" stop-opacity="0.45"/><stop offset="1" stop-color="#FFE9A8" stop-opacity="0"/></radialGradient>' +
      '<linearGradient id="scPre' + id + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + mix(c[5], '#FFFFFF', E.jour ? 0.16 : 0.04) + '"/><stop offset="1" stop-color="' + mix(c[5], '#000000', 0.12) + '"/></linearGradient></defs>';
    o += '<rect width="' + W + '" height="' + hz + '" fill="url(#scCiel' + id + ')"/><rect y="' + (hz - 1) + '" width="' + W + '" height="' + (H - hz + 1) + '" fill="' + c[2] + '"/>';
    /* étoiles */
    if (!E.jour || E.sombre) { const op = E.sombre ? (E.temps === 'clair' || E.temps === 'nuages' ? 0.9 : 0.25) : 0; o += '<g opacity="' + op + '">'; for (let i = 0; i < 26; i++) { const x = R() * W, y = R() * hz * 0.85, r = 0.5 + R() * 0.9; o += '<circle class="scEt" cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + r.toFixed(1) + '" fill="#FFFFFF" style="' + d(3 + (i % 4), i * 0.7) + '"/>'; } o += '</g>'; }
    /* soleil ou lune : un arc d'un bord à l'autre */
    const voile = E.temps === 'couvert' || E.temps === 'pluie' || E.temps === 'orage' || E.temps === 'neige' || E.temps === 'brouillard';
    if (E.p > -0.06 && E.p < 1.06) {
      const x = W * (0.12 + 0.76 * E.p), y = hz - Math.sin(Math.PI * Math.max(0, Math.min(1, E.p))) * hz * 0.82 + 4, bas = Math.sin(Math.PI * Math.max(0, Math.min(1, E.p))) < 0.35, col = bas ? '#FFB45E' : '#FFE27A';
      o += '<g opacity="' + (voile ? 0.35 : 1) + '"><circle class="scHalo" cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + (bas ? 46 : 36) + '" fill="url(#scHaloG' + id + ')" style="' + d(6) + '"/><circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="13" fill="' + col + '"/><circle cx="' + (x - 3).toFixed(1) + '" cy="' + (y - 3).toFixed(1) + '" r="8" fill="#FFF6D0" opacity="0.5"/></g>';
    } else {
      const x = W * (0.14 + 0.72 * E.pn), y = hz - Math.sin(Math.PI * E.pn) * hz * 0.78 + 2;
      o += '<g opacity="' + (voile ? 0.3 : 0.95) + '"><circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="22" fill="#DCE6FF" opacity="0.12"/><circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="10" fill="#F4F1DE"/><circle cx="' + (x + 4).toFixed(1) + '" cy="' + (y - 3).toFixed(1) + '" r="9" fill="' + c[0] + '"/></g>';
    }
    /* nuages qui dérivent ; plus le ciel est couvert, plus ils sont nombreux */
    const nb = voile ? 6 : E.temps === 'nuages' ? 3 + Math.round(E.couv * 2) : 2, opn = voile ? 0.92 : 0.86;
    for (let i = 0; i < nb; i++) { const y = hz * (0.14 + 0.5 * R()), s = 0.7 + R() * 0.8, dur = 110 + i * 37; o += '<g class="scNu" style="' + d(dur, i * dur / nb) + '">' + nuage(-40, y, s, c[6], opn - (i % 3) * 0.12) + '</g>'; }
    if (voile) o += '<rect width="' + W + '" height="' + (hz * 0.42) + '" fill="' + c[6] + '" opacity="0.35"/>';
    /* collines, de la plus lointaine à la plus proche */
    o += '<path d="M0 ' + (hz - 4) + ' C ' + W * 0.12 + ' ' + (hz - 30) + ', ' + W * 0.25 + ' ' + (hz - 34) + ', ' + W * 0.4 + ' ' + (hz - 12) + ' S ' + W * 0.7 + ' ' + (hz - 40) + ', ' + W * 0.85 + ' ' + (hz - 18) + ' S ' + W + ' ' + (hz - 20) + ', ' + W + ' ' + (hz - 16) + ' V' + H + ' H0Z" fill="' + c[3] + '"/>';
    o += '<path d="M0 ' + (hz + 10) + ' C ' + W * 0.15 + ' ' + (hz - 8) + ', ' + W * 0.3 + ' ' + (hz - 6) + ', ' + W * 0.48 + ' ' + (hz + 12) + ' S ' + W * 0.8 + ' ' + (hz - 14) + ', ' + W + ' ' + (hz + 6) + ' V' + H + ' H0Z" fill="' + c[4] + '"/>';
    /* deux arbres ronds sur la colline du milieu */
    const arbre = (x, y, s) => '<g transform="translate(' + x + ' ' + y + ') scale(' + s + ')"><rect x="-1.6" y="-4" width="3.2" height="12" rx="1.4" fill="' + mix(c[4], '#3B2A1E', 0.6) + '"/><g class="scAr" style="' + d(7, x) + '"><circle cx="0" cy="-12" r="10" fill="' + mix(c[5], '#0B3B1E', 0.28) + '"/><circle cx="-7" cy="-7" r="7" fill="' + mix(c[5], '#0B3B1E', 0.2) + '"/><circle cx="7" cy="-7" r="7.5" fill="' + mix(c[5], '#0B3B1E', 0.34) + '"/><circle cx="-3" cy="-15" r="5" fill="' + mix(c[5], '#FFFFFF', E.temps === 'neige' ? 0.7 : 0.12) + '"/></g></g>';
    if (opt.maison) o += arbre(W * 0.5 - 172, hz + 6, 0.9) + arbre(W * 0.5 + 150, hz + 2, 1.1) + arbre(W * 0.5 + 170, hz + 9, 0.75);
    else o += arbre(W * 0.8, hz + 2, 1.15) + arbre(W * 0.88, hz + 8, 0.8) + arbre(W * 0.2, hz + 6, 0.7);
    o += '<path d="M0 ' + (hz + 30) + ' C ' + W * 0.2 + ' ' + (hz + 14) + ', ' + W * 0.42 + ' ' + (hz + 18) + ', ' + W * 0.6 + ' ' + (hz + 30) + ' S ' + W * 0.9 + ' ' + (hz + 22) + ', ' + W + ' ' + (hz + 28) + ' V' + H + ' H0Z" fill="url(#scPre' + id + ')"/>';
    if (opt.maison) o += maison(W * 0.5 - 20, hz + 64, 1.08, E, c, d) + '<g transform="translate(' + (W * 0.5 - 168) + ' ' + (hz + 74) + ') scale(1.5)">' + arbre(0, 0, 1) + '</g>';
    /* la fontaine de lait : à sec tant qu'aucun tirage n'est noté, elle coule dès le premier et jaillit quand la journée est complète */
    if (opt.fontaine != null) {
      const niv = opt.fontaine, fx = opt.maison ? W * 0.5 + 126 : W * 0.5, fy = opt.maison ? hz + 68 : hz + 24, st = mix('#D2C8BB', c[3], E.jour ? 0.22 : 0.72), st2 = mix(st, '#000000', 0.2), lait = E.jour ? '#FFFEF8' : '#DCE4F7', creux = mix(st, '#000000', 0.38);
      const jet = (p, w) => '<path d="' + p + '" fill="none" stroke="' + lait + '" stroke-width="' + w + '" stroke-linecap="round" opacity="0.55"/><path class="scLait" d="' + p + '" fill="none" stroke="' + lait + '" stroke-width="' + w + '" stroke-linecap="round" style="' + d(0.7) + '"/>';
      o += '<g transform="translate(' + fx + ' ' + fy + ') scale(' + (opt.maison ? 1.12 : 1.3) + ') translate(' + (-fx) + ' ' + (-fy) + ')"><ellipse cx="' + fx + '" cy="' + (fy + 6) + '" rx="24" ry="3.5" fill="#000000" opacity="0.12"/><path d="M' + (fx - 21) + ' ' + fy + ' q 0 8 21 8 q 21 0 21 -8 Z" fill="' + st + '"/><ellipse cx="' + fx + '" cy="' + fy + '" rx="21" ry="5.5" fill="' + st2 + '"/><ellipse cx="' + fx + '" cy="' + fy + '" rx="18" ry="4.2" fill="' + (niv ? lait : creux) + '"/>' +
        '<rect x="' + (fx - 2.6) + '" y="' + (fy - 17) + '" width="5.2" height="17" rx="2" fill="' + st + '"/><path d="M' + (fx - 10.5) + ' ' + (fy - 17) + ' q 0 5 10.5 5 q 10.5 0 10.5 -5 Z" fill="' + st + '"/><ellipse cx="' + fx + '" cy="' + (fy - 17) + '" rx="10.5" ry="3" fill="' + st2 + '"/><ellipse cx="' + fx + '" cy="' + (fy - 17) + '" rx="8.4" ry="2.1" fill="' + (niv ? lait : creux) + '"/>' +
        '<rect x="' + (fx - 1.3) + '" y="' + (fy - 26) + '" width="2.6" height="9" rx="1.2" fill="' + st + '"/><circle cx="' + fx + '" cy="' + (fy - 26.5) + '" r="2.2" fill="' + st2 + '"/>';
      if (niv >= 1) o += jet('M' + fx + ' ' + (fy - 28) + ' q -4 -5 -6.5 10', 1.5) + jet('M' + fx + ' ' + (fy - 28) + ' q 4 -5 6.5 10', 1.5) + jet('M' + (fx - 9.5) + ' ' + (fy - 16) + ' q -4 2 -5.5 15', 1.6) + jet('M' + (fx + 9.5) + ' ' + (fy - 16) + ' q 4 2 5.5 15', 1.6);
      if (niv >= 2) { o += jet('M' + fx + ' ' + (fy - 28) + ' q -9 -15 -14.5 27', 1.4) + jet('M' + fx + ' ' + (fy - 28) + ' q 9 -15 14.5 27', 1.4) + jet('M' + fx + ' ' + (fy - 28) + ' v -9', 1.8); for (let i = 0; i < 5; i++) o += '<circle class="scEt" cx="' + (fx - 16 + i * 8) + '" cy="' + (fy - 34 + (i % 2) * 7) + '" r="1.1" fill="' + lait + '" style="' + d(1.6 + i * 0.3, i * 0.4) + '"/>'; }
      o += '</g>';
    }
    /* fleurs le jour, lucioles la nuit */
    if (E.jour && E.temps !== 'neige') { const F = ['#FFFFFF', '#FFE27A', '#FF9EB5', '#FFFFFF']; for (let i = 0, nf = Math.round(18 * Math.max(1, (H - hz) / 80)); i < nf; i++) { const x = R() * W, y = hz + 34 + R() * (H - hz - 40); o += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + (1 + R() * 0.9).toFixed(1) + '" fill="' + F[i % 4] + '" opacity="0.9"/>'; } }
    else if (!E.jour && (E.temps === 'clair' || E.temps === 'nuages')) for (let i = 0; i < 7; i++) { const x = R() * W, y = hz + 12 + R() * (H - hz - 26); o += '<circle class="scLu" cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="1.6" fill="#FFF3A0" style="' + d(4 + (i % 3), i * 1.3) + '"/>'; }
    /* quelques brins d'herbe qui bougent au premier plan */
    if (!opt.sansHerbe) for (let i = 0; i < 9; i++) { const x = W * (0.04 + i * 0.115) + R() * 8, y = H + 2, hh = 10 + R() * 9; o += '<path class="scHe" d="M' + x.toFixed(1) + ' ' + y + ' q -2 -' + (hh * 0.6).toFixed(1) + ' 1 -' + hh.toFixed(1) + ' q 1 ' + (hh * 0.5).toFixed(1) + ' 2 ' + hh.toFixed(1) + 'Z" fill="' + mix(c[5], '#000000', 0.18) + '" style="transform-origin:' + x.toFixed(1) + 'px ' + y + 'px;' + d(3.5 + (i % 3) * 0.6, i * 0.5) + '"/>'; }
    /* pluie, neige, brouillard */
    if (E.temps === 'pluie' || E.temps === 'orage') { let p = ''; for (let i = 0, np = Math.round(46 * Math.max(1, H / 260)); i < np; i++) { const x = R() * (W + 40) - 20, y = R() * H; p += '<line x1="' + x.toFixed(1) + '" y1="' + y.toFixed(1) + '" x2="' + (x - 3).toFixed(1) + '" y2="' + (y + 9).toFixed(1) + '"/>'; } const dp = Math.max(0.6, H / 420); o += '<g stroke="#E8F2FF" stroke-width="1" stroke-linecap="round" opacity="0.5"><g class="scPl" style="' + d(dp) + '">' + p + '</g><g transform="translate(0 -' + H + ')"><g class="scPl" style="' + d(dp) + '">' + p + '</g></g></g>'; }
    if (E.temps === 'neige') { let p = ''; for (let i = 0, nn = Math.round(40 * Math.max(1, H / 260)); i < nn; i++) p += '<circle cx="' + (R() * W).toFixed(1) + '" cy="' + (R() * H).toFixed(1) + '" r="' + (1 + R() * 1.2).toFixed(1) + '"/>'; const dn = Math.max(8, H / 40); o += '<g fill="#FFFFFF" opacity="0.9"><g class="scNe" style="' + d(dn) + '">' + p + '</g><g transform="translate(0 -' + H + ')"><g class="scNe" style="' + d(dn) + '">' + p + '</g></g></g>'; }
    if (E.temps === 'brouillard') o += '<rect class="scBr" y="' + (hz - 46) + '" width="' + (W * 1.4) + '" height="70" rx="35" fill="#FFFFFF" opacity="0.5" style="' + d(40) + '"/><rect width="' + W + '" height="' + H + '" fill="#FFFFFF" opacity="0.18"/>';
    return o + '</svg>';
  };

  /* Météo du moment (Open-Meteo, gratuit, sans compte). Gardée 30 minutes ; hors ligne, on garde la dernière connue pendant 3 heures. */
  const CLE = 'saintlait.meteo';
  SC.meteo = () => { try { const v = JSON.parse(localStorage.getItem(CLE)); return v && Date.now() - v.t < 3 * 3600000 ? v : null; } catch (e) { return null; } };
  SC.meteoMaj = (lat, lon, cb) => {
    let v = null; try { v = JSON.parse(localStorage.getItem(CLE)); } catch (e) {}
    if (v && Date.now() - v.t < 30 * 60000 && Math.abs(v.lat - lat) < 0.01 && Math.abs(v.lon - lon) < 0.01) return;
    if (SC._enCours || (typeof navigator !== 'undefined' && navigator.onLine === false)) return; SC._enCours = true;
    fetch('https://api.open-meteo.com/v1/forecast?latitude=' + lat.toFixed(2) + '&longitude=' + lon.toFixed(2) + '&current=weather_code,cloud_cover,temperature_2m&timezone=auto')
      .then(r => r.json()).then(j => { SC._enCours = false; if (!j || !j.current) return; localStorage.setItem(CLE, JSON.stringify({ t: Date.now(), lat, lon, code: j.current.weather_code, nuages: j.current.cloud_cover, temp: j.current.temperature_2m })); if (cb) cb(); })
      .catch(() => { SC._enCours = false; });
  };
  g.SLScene = SC;
  if (typeof module !== 'undefined') module.exports = SC;
})(typeof window !== 'undefined' ? window : globalThis);
