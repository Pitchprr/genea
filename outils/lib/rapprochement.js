/*
 * Rapprochement d'une personne de l'arbre avec une fiche trouvée dans une source.
 *
 * Le risque majeur d'un enrichissement automatique est l'homonyme : mieux vaut ne rien
 * ajouter qu'ajouter la vie d'un autre. D'où trois verdicts seulement :
 *   'sur'       — nom, prénom et au moins une date complète concordent, rien ne contredit ;
 *   'probable'  — les années concordent, sans date complète pour trancher : à valider à la main ;
 *   null        — rejeté.
 */
'use strict';
const N = require('./notice.js');

const PARTICULES = { de: 1, du: 1, des: 1, d: 1, la: 1, le: 1, les: 1, von: 1, van: 1, di: 1 };
function motsNom(s) { return N.mots(s).split(' ').filter(w => w && !PARTICULES[w]); }

/* noms de famille : égalité hors particules, ou inclusion (noms composés, noms à rallonge) */
function nomsConcordent(a, b) {
  const x = motsNom(a), y = motsNom(b);
  if (!x.length || !y.length) return false;
  const dans = (p, g) => p.every(w => g.indexOf(w) > -1);
  return dans(x, y) || dans(y, x);
}
/* prénoms : le prénom usuel de l'un figure parmi les prénoms de l'autre */
function prenomsConcordent(a, b) {
  const x = [].concat(a || []).map(N.mots).join(' ').split(' ').filter(Boolean);
  const y = [].concat(b || []).map(N.mots).join(' ').split(' ').filter(Boolean);
  if (!x.length || !y.length) return false;
  return y.indexOf(x[0]) > -1 || x.indexOf(y[0]) > -1;
}

/*
 * Compare deux dates {a,m,j} :
 *   'jour'      identiques au jour près ;
 *   'annee'     même année, sans précision suffisante pour aller plus loin ;
 *   'proche'    même année mais jour ou mois différent (les sources divergent souvent de
 *               quelques jours : naissance et baptême, décès et inhumation) ;
 *   'contredit' années différentes ;
 *   ''          inconnu d'un côté ou de l'autre.
 */
function comparerDates(a, b) {
  if (!a || !b || !a.a || !b.a) return '';
  if (a.q || b.q) return Math.abs(a.a - b.a) <= 2 ? 'annee' : 'contredit';
  if (a.a !== b.a) return 'contredit';
  if (a.m && b.m) {
    if (a.m !== b.m) return 'proche';
    if (a.j && b.j) return a.j === b.j ? 'jour' : 'proche';
  }
  return 'annee';
}

/* verdict tiré des deux comparaisons (naissance, décès) */
function verdictDates(n, d) {
  if (n === 'contredit' || d === 'contredit') return null;
  if (!n) return null;                              /* sans naissance commune, rien de fiable */
  const jour = n === 'jour' || d === 'jour', proche = n === 'proche' || d === 'proche';
  if (jour && !proche) return 'sur';
  if (d) return 'probable';                         /* mêmes années des deux côtés */
  return null;
}

/*
 * nous  : { prenoms, nom, naissance, deces }   (personne de l'arbre)
 * fiche : { prenoms, nom, naissance, deces }   (fiche de la source)
 */
function verdict(nous, fiche) {
  if (!nomsConcordent(nous.nom, fiche.nom)) return null;
  if (!prenomsConcordent(nous.prenoms, fiche.prenoms)) return null;
  return verdictDates(comparerDates(nous.naissance, fiche.naissance), comparerDates(nous.deces, fiche.deces));
}

module.exports = { nomsConcordent, prenomsConcordent, comparerDates, verdictDates, verdict, motsNom };
