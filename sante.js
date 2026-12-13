/* Le Saint Lait : la santé de bébé (vaccins, examens médicaux, prochains rendez-vous).
   Calendrier : calendrier des vaccinations 2026 (ministère de la Santé, Santé publique France ; sante.fr, Vidal) et examens obligatoires du carnet de santé. */
(function () {
  const H = {};
  /* Maladies couvertes par vaccin (nom commercial en minuscules). */
  H.VACCINS = {
    vaxelis: ['Hexavalent', 'Diphtérie, tétanos, polio, coqueluche, Hib, hépatite B'], hexyon: ['Hexavalent', 'Diphtérie, tétanos, polio, coqueluche, Hib, hépatite B'], infanrix: ['Hexavalent', 'Diphtérie, tétanos, polio, coqueluche, Hib, hépatite B'],
    vaxneuvance: ['Pneumocoque', 'Infections à pneumocoque'], prevenar: ['Pneumocoque', 'Infections à pneumocoque'],
    bexsero: ['Méningocoque B', 'Méningites à méningocoque B'], nimenrix: ['Méningocoques ACWY', 'Méningites à méningocoques A, C, W, Y'], menquadfi: ['Méningocoques ACWY', 'Méningites à méningocoques A, C, W, Y'],
    rotarix: ['Rotavirus', 'Gastro-entérite à rotavirus'], rotateq: ['Rotavirus', 'Gastro-entérite à rotavirus'],
    beyfortus: ['Bronchiolite (VRS)', 'Anticorps contre le virus de la bronchiolite'], 'm-m-rvaxpro': ['ROR', 'Rougeole, oreillons, rubéole'], priorix: ['ROR', 'Rougeole, oreillons, rubéole']
  };
  H.groupe = nom => { const k = String(nom || '').toLowerCase().split(/[\s(]/)[0]; return H.VACCINS[k] ? H.VACCINS[k][0] : nom; };
  H.maladies = nom => { const k = String(nom || '').toLowerCase().split(/[\s(]/)[0]; return H.VACCINS[k] ? H.VACCINS[k][1] : ''; };
  /* Calendrier du nourrisson : [âge en mois, groupe, libellé]. */
  H.CALENDRIER = [
    [2, 'Hexavalent', 'Hexavalent (DTCaP-Hib-hépatite B), 1re dose'], [2, 'Pneumocoque', 'Pneumocoque, 1re dose'], [2, 'Rotavirus', 'Rotavirus, 1re dose (recommandé)'],
    [3, 'Méningocoque B', 'Méningocoque B, 1re dose'], [3, 'Rotavirus', 'Rotavirus, 2e dose (recommandé)'],
    [4, 'Hexavalent', 'Hexavalent, 2e dose'], [4, 'Pneumocoque', 'Pneumocoque, 2e dose'],
    [5, 'Méningocoque B', 'Méningocoque B, 2e dose'], [6, 'Méningocoques ACWY', 'Méningocoques ACWY, 1re dose'],
    [11, 'Hexavalent', 'Hexavalent, rappel'], [11, 'Pneumocoque', 'Pneumocoque, rappel'],
    [12, 'Méningocoque B', 'Méningocoque B, rappel'], [12, 'Méningocoques ACWY', 'Méningocoques ACWY, rappel'], [12, 'ROR', 'ROR, 1re dose'], [16, 'ROR', 'ROR, 2e dose (entre 16 et 18 mois)']
  ];
  /* Examens médicaux obligatoires du carnet (âge en mois, 0.25 = 8 jours, 0.5 = 2e semaine). */
  /* Examens médicaux obligatoires (calendrier de l'agenda Mon espace santé, 2026). Âge en mois : 0.25 = 8 jours, 0.5 = 2e semaine. */
  H.EXAMENS = [[0.25, 'Examen des 8 jours'], [0.5, 'Examen de la 2e semaine'], [1, 'Examen à 1 mois'], [2, 'Examen à 2 mois'], [3, 'Examen à 3 mois'], [4, 'Examen à 4 mois'], [5, 'Examen à 5 mois'], [8, 'Examen à 8 mois'], [11, 'Examen à 11 mois'], [12, 'Examen à 12 mois'], [16, 'Examen entre 16 et 18 mois'], [23, 'Examen entre 23 et 24 mois']];
  const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  H.dateAge = (naissance, mois) => { const b = new Date(naissance + 'T12:00:00'); if (mois < 1) { b.setDate(b.getDate() + Math.round(mois * 30.4)); return ymd(b); } const y = b.getFullYear(), m = b.getMonth() + mois, fin = new Date(y, m + 1, 0).getDate(); return ymd(new Date(y, m, Math.min(b.getDate(), fin))); };
  /* Les doses prévues par le calendrier, chacune rapprochée des injections faites (dans l'ordre, par groupe). */
  H.suivi = (S) => {
    const faits = {}; (S.vaccins || []).slice().sort((a, b) => a.d < b.d ? -1 : 1).forEach(v => { const g = H.groupe(v.nom); (faits[g] = faits[g] || []).push(v); });
    const rang = {}; return H.CALENDRIER.map(([m, g, t]) => { const i = rang[g] = (rang[g] || 0) + 1, v = (faits[g] || [])[i - 1] || null; return { mois: m, groupe: g, titre: t, prevu: H.dateAge(S.set.naissance, m), fait: v }; });
  };
  /* Ce qui reste à faire : vaccins du calendrier pas encore faits (le rotavirus ne se donne plus après 6 mois) et examens pas encore notés. */
  H.prochains = (S, today) => {
    const fin6 = H.dateAge(S.set.naissance, 6), vac = H.suivi(S).filter(x => !x.fait && !(x.groupe === 'Rotavirus' && today > fin6));
    const ex = H.EXAMENS.map(([m, t]) => ({ mois: m, titre: t, prevu: H.dateAge(S.set.naissance, m), fait: (S.examens || []).find(e => e.type === t) || null })).filter(e => !e.fait);
    return { vaccins: vac.filter(x => x.prevu >= addDays(today, -45)), retard: vac.filter(x => x.prevu < addDays(today, -45)), examens: ex.filter(e => e.prevu >= addDays(today, -31)) };
  };
  /* Rendez-vous santé (vaccins et examens) prévus entre deux dates. */
  H.entre = (S, today, de, a) => { const P = H.prochains(S, today); return { vaccins: P.vaccins.filter(x => x.prevu >= de && x.prevu <= a), examens: P.examens.filter(x => x.prevu >= de && x.prevu <= a) }; };
  function addDays(d, n) { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return ymd(x); }
  function SL_diff(a, b) { return Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 864e5); }
  if (typeof module !== 'undefined') module.exports = H; else window.SLH = H;
})();
