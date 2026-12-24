/*
 * Cœur de l'enrichissement : recensement des personnes de l'arbre, magasin des trouvailles.
 *
 * Le magasin est écrit dans le bloc de données de index.html (donc chiffré avec le reste),
 * sous la clé « enrichissements » :
 *   { v: 1, date: '2026-12-24',
 *     lieux: { '<clé de lieu>': [lat, lon] | [lat, lon, 1] (incertain) | 0 (introuvable) },
 *     pers:  { '<clé de personne>': { s: { '<source>': { c, ev, q, src, bio, img } } } },
 *     refus: { '<clé de personne>|<source>': 1 }   (rapprochements écartés à la main) }
 * c vaut 'sur' (rapprochement automatique) ou 'valide' (accepté à la main).
 * Les personnes y sont désignées par nom + années (clePersonne), pas par leur numéro :
 * le magasin survit ainsi à un nouvel import depuis Roglo.
 */
'use strict';
const N = require('./notice.js');
const { parcourir } = require('./coffre.js');
const { comparerDates } = require('./rapprochement.js');

const VERSION = 1;
const PLAFOND = 12;

function magasinVide() { return { v: VERSION, date: '', lieux: {}, pers: {}, refus: {} }; }
function magasinDe(enr) {
  if (!enr || enr.v !== VERSION) return magasinVide();
  return { v: VERSION, date: enr.date || '', lieux: enr.lieux || {}, pers: enr.pers || {}, refus: enr.refus || {} };
}

/* la date la plus précise d'un type d'événement, parmi plusieurs notices */
function meilleureDate(analyses, types, annee) {
  let d = null;
  analyses.forEach(a => a.ev.forEach(e => {
    if (types.indexOf(e.t) < 0 || !e.date) return;
    if (!d || N.dateCle(e.date) % 10000 > N.dateCle(d) % 10000 && !e.date.q) d = e.date;
  }));
  if (!d && annee) d = { a: +annee };
  return d;
}

/*
 * Recense les personnes : une entrée par clé (les copies d'une même personne dans
 * plusieurs descendances sont réunies). Rend { personnes: [...], lieux: Set }.
 */
function recenser(familles, anneeRef) {
  const parCle = {}, lieux = new Set();
  familles.forEach(racine => parcourir(racine, n => {
    const cle = N.clePersonne(n.n, n.b, n.x);
    const a = N.analyserNotice(n.d || '');
    const p = parCle[cle] = parCle[cle] || { cle, nomComplet: n.n, b: n.b || '', x: n.x || '',
      lieux: new Set(), sexe: '', analyses: [], notices: [], copies: 0 };
    const noterLieux = evs => evs.forEach(e => { if (e && e.lieu) { lieux.add(e.lieu); p.lieux.add(e.lieu); } });
    noterLieux(a.ev);
    (n.u || []).forEach(u => {
      noterLieux([N.analyserUnion(u.p)]);
      noterLieux(N.analyserNotice(u.d || '').ev);
    });
    if (!p.sexe) p.sexe = /(^|[\s(,])née[\s,)]/i.test((n.d || '') + ' ') ? 'F' : /(^|[\s(,])né[\s,)]/i.test((n.d || '') + ' ') ? 'M' : (n.s || '');
    p.copies++; p.analyses.push(a); p.notices.push(n.d || '');
  }));
  const personnes = Object.keys(parCle).map(cle => {
    const p = parCle[cle];
    const nom = N.decomposerNom(p.nomComplet);
    p.prenom = nom.prenom; p.prenoms = nom.prenoms; p.nom = nom.nom;
    p.naissance = meilleureDate(p.analyses, ['n'], p.b);
    p.deces = meilleureDate(p.analyses, ['d'], p.x);
    p.decede = p.notices.some(d => N.presumeDecede({ b: p.b, x: p.x, d }, anneeRef))
      || N.presumeDecede({ b: p.b, x: p.x }, anneeRef);
    /* homonymes stricts (même nom, mêmes années) que leurs dates distinguent : on s'abstient */
    p.ambigu = false;
    for (let i = 0; i < p.analyses.length && !p.ambigu; i++) for (let j = i + 1; j < p.analyses.length; j++) {
      const di = meilleureDate([p.analyses[i]], ['n']), dj = meilleureDate([p.analyses[j]], ['n']);
      const c = comparerDates(di, dj);
      if (c === 'contredit' || c === 'proche') p.ambigu = true;
    }
    return p;
  });
  return { personnes, lieux };
}

/*
 * Clés des personnes d'une branche familiale : toute personne portant ce nom de famille, où
 * qu'elle figure dans l'arbre, et sa descendance ; ou la descendance entière dont le fondateur
 * porte ce nom complet. Les mots doivent concorder en entier (« Hugo » ne prend pas « Hugon »).
 */
function branche(familles, nom) {
  const cherches = N.mots(nom).split(' ').filter(Boolean), cles = new Set();
  if (!cherches.length) return cles;
  const concorde = t => { const m = N.mots(t).split(' '); return cherches.every(w => m.indexOf(w) > -1); };
  familles.forEach(racine => parcourir(racine, n => {
    if (concorde(N.decomposerNom(n.n).nom) || (n === racine && concorde(n.n)))
      parcourir(n, d => cles.add(N.clePersonne(d.n, d.b, d.x)));
  }));
  return cles;
}

/* range une trouvaille dans le magasin */
function ranger(magasin, cle, source, t) {
  const fiche = magasin.pers[cle] = magasin.pers[cle] || { s: {} };
  const r = { c: t.confiance };
  if (t.ev && t.ev.length) r.ev = t.ev;
  if (t.q && t.q.length) {
    /* au plus PLAFOND mentions par rubrique : certaines fiches alignent des dizaines de décorations */
    const n = {};
    r.q = t.q.filter(x => (n[x.t] = (n[x.t] || 0) + 1) <= PLAFOND).map(x => ({ t: x.t, v: x.v }));
  }
  if (t.src && t.src.length) r.src = t.src;
  if (t.bio) r.bio = t.bio;
  if (t.img) r.img = t.img;
  if (r.ev) r.ev = r.ev.map(e => { const c = Object.assign({}, e); delete c.s; return c; });
  fiche.s[source] = r;
  Object.keys(t.lieux || {}).forEach(k => { if (!magasin.lieux[k]) magasin.lieux[k] = t.lieux[k]; });
}
function retirer(magasin, cle, source) {
  const f = magasin.pers[cle];
  if (!f || !f.s[source]) return;
  delete f.s[source];
  if (!Object.keys(f.s).length) delete magasin.pers[cle];
}

/* ôte du magasin les personnes disparues de l'arbre ou qui ne doivent plus y figurer */
function elaguer(magasin, personnes) {
  const garde = {};
  personnes.forEach(p => { if (p.decede && !p.ambigu) garde[p.cle] = 1; });
  let n = 0;
  Object.keys(magasin.pers).forEach(cle => { if (!garde[cle]) { delete magasin.pers[cle]; n++; } });
  Object.keys(magasin.refus).forEach(k => { if (!garde[k.slice(0, k.lastIndexOf('|'))]) delete magasin.refus[k]; });
  return n;
}

function bilan(magasin) {
  const b = { personnes: 0, parSource: {}, lieux: 0, lieuxIntrouvables: 0, lieuxIncertains: 0 };
  Object.keys(magasin.pers).forEach(cle => {
    b.personnes++;
    Object.keys(magasin.pers[cle].s).forEach(s => { b.parSource[s] = (b.parSource[s] || 0) + 1; });
  });
  Object.keys(magasin.lieux).forEach(k => {
    const v = magasin.lieux[k];
    if (!v) b.lieuxIntrouvables++; else { b.lieux++; if (v[2]) b.lieuxIncertains++; }
  });
  return b;
}

module.exports = { VERSION, magasinVide, magasinDe, recenser, branche, ranger, retirer, elaguer, bilan };
