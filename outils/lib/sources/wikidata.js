/*
 * Wikidata (https://www.wikidata.org, licence CC0) : pour les personnes qui y ont une fiche,
 * apporte profession, fonctions, distinctions, formation, résidences, sépulture, portrait,
 * et les renvois vers Wikipédia, la base Léonore (Légion d'honneur), la BnF, l'Assemblée nationale.
 *
 * Recherche en deux temps, par lots, pour ne pas multiplier les requêtes :
 *   1. les noms exacts (libellé ou alias français) → candidats avec leurs dates ;
 *   2. le détail des seules fiches retenues.
 */
'use strict';
const N = require('../notice.js');
const { comparerDates, verdictDates } = require('../rapprochement.js');

const NOM = 'wikidata';
const LIBELLE = 'Wikidata';
const POINT = 'https://query.wikidata.org/sparql';
const LOT = 40;

function concerne(p) { return !!p.b; }

async function sparql(reseau, requete) {
  const rep = await reseau.json(POINT + '?format=json&query=' + encodeURIComponent(requete),
    { pause: 1500, entetes: { Accept: 'application/sparql-results+json' }, delaiMax: 70000 });
  return rep && rep.results ? rep.results.bindings : null;
}
const lit = s => '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"@fr';
function dateWd(s) {
  const m = String(s || '').match(/^(-?\d{1,4})-(\d\d)-(\d\d)/);
  if (!m || m[1].charAt(0) === '-') return null;
  const d = { a: +m[1] };
  /* 1er janvier : très souvent une année seule enregistrée sans précision */
  if (!(m[2] === '01' && m[3] === '01')) { d.m = +m[2]; d.j = +m[3]; }
  return d;
}

/* formes sous lesquelles la personne peut être libellée */
function libelles(p) {
  const r = [p.nomComplet];
  const court = (p.prenom + ' ' + p.nom).trim();
  if (court && r.indexOf(court) < 0) r.push(court);
  return r;
}

/* étape 1 : candidats pour un lot de personnes — rend { cle: {qid, confiance} } */
async function trouver(reseau, personnes) {
  const parLibelle = {};
  personnes.forEach(p => libelles(p).forEach(l => { (parLibelle[l] = parLibelle[l] || []).push(p); }));
  const noms = Object.keys(parLibelle);
  if (!noms.length) return {};
  const lignes = await sparql(reseau,
    'SELECT ?nom ?p ?b ?d WHERE { VALUES ?nom { ' + noms.map(lit).join(' ') + ' } '
    + '{ ?p rdfs:label ?nom } UNION { ?p skos:altLabel ?nom } '
    + '?p wdt:P31 wd:Q5 . OPTIONAL { ?p wdt:P569 ?b } OPTIONAL { ?p wdt:P570 ?d } }');
  if (lignes === null) return null;
  const cand = {}, dates = {};   /* cle → { qid → verdict } */
  lignes.forEach(l => {
    const qid = l.p.value.replace(/^.*\//, '');
    const b = dateWd(l.b && l.b.value), d = dateWd(l.d && l.d.value);
    (parLibelle[l.nom.value] || []).forEach(p => {
      const v = verdictDates(comparerDates(p.naissance, b), comparerDates(p.deces, d));
      if (!v) return;
      cand[p.cle] = cand[p.cle] || {};
      if (cand[p.cle][qid] !== 'sur') cand[p.cle][qid] = v;
      dates[qid] = '° ' + (N.dateTexte(b) || '?') + ' † ' + (N.dateTexte(d) || '?');
    });
  });
  const res = {};
  Object.keys(cand).forEach(cle => {
    const qids = Object.keys(cand[cle]);
    const surs = qids.filter(q => cand[cle][q] === 'sur');
    if (surs.length === 1) res[cle] = { qid: surs[0], confiance: 'sur', dates: dates[surs[0]] };
    else if (qids.length === 1) res[cle] = { qid: qids[0], confiance: cand[cle][qids[0]], dates: dates[qids[0]] };
    /* plusieurs fiches possibles : on s'abstient */
  });
  return res;
}

const PROPS = ['P106', 'P39', 'P166', 'P69', 'P551', 'P19', 'P20', 'P119', 'P410', 'P241', 'P607', 'P97',
  'P18', 'P11152', 'P268', 'P4123'];

function annees(debut, fin) {
  const a = dateWd(debut), b = dateWd(fin);
  if (a && b) return a.a === b.a ? ' (' + a.a + ')' : ' (' + a.a + '–' + b.a + ')';
  if (a) return ' (à partir de ' + a.a + ')';
  if (b) return ' (jusqu’en ' + b.a + ')';
  return '';
}
function coord(s) {
  const m = String(s || '').match(/Point\(([-\d.]+) ([-\d.]+)\)/);
  return m ? [+(+m[2]).toFixed(4), +(+m[1]).toFixed(4)] : null;
}

/* « écrivain ou écrivaine » → la forme qui convient à la personne */
function accorder(lib, sexe) {
  const m = lib.match(/^(.+) ou (.+)$/);
  if (!m || !sexe || N.mots(m[1]).slice(0, 3) !== N.mots(m[2]).slice(0, 3)) return lib;
  return sexe === 'F' ? m[2] : m[1];
}

/* étape 2 : détail des fiches retenues — rend { qid: trouvaille } */
async function detailler(reseau, qids) {
  if (!qids.length) return {};
  const vals = qids.map(q => 'wd:' + q).join(' ');
  const faits = await sparql(reseau,
    'SELECT ?p ?k ?v ?vLabel ?debut ?fin ?coord WHERE { VALUES ?p { ' + vals + ' } '
    + 'VALUES (?k ?pp ?ps) { ' + PROPS.map(x => '("' + x + '" p:' + x + ' ps:' + x + ')').join(' ') + ' } '
    + '?p ?pp ?st . ?st ?ps ?v . ?st wikibase:rank ?rang . FILTER(?rang != wikibase:DeprecatedRank) '
    + 'OPTIONAL { ?st pq:P580 ?debut } OPTIONAL { ?st pq:P582 ?fin } OPTIONAL { ?v wdt:P625 ?coord } '
    + 'SERVICE wikibase:label { bd:serviceParam wikibase:language "fr,en". } }');
  const entete = await sparql(reseau,
    'SELECT ?p ?nom ?desc ?article ?b ?d WHERE { VALUES ?p { ' + vals + ' } '
    + 'OPTIONAL { ?p rdfs:label ?nom FILTER(LANG(?nom) = "fr") } '
    + 'OPTIONAL { ?p schema:description ?desc FILTER(LANG(?desc) = "fr") } '
    + 'OPTIONAL { ?article schema:about ?p ; schema:isPartOf <https://fr.wikipedia.org/> } '
    + 'OPTIONAL { ?p wdt:P569 ?b } OPTIONAL { ?p wdt:P570 ?d } }');
  if (faits === null || entete === null) return null;
  const res = {};
  const de = qid => (res[qid] = res[qid] || { ev: [], q: [], lieux: {}, src: [], vus: {} });
  entete.forEach(l => {
    const qid = l.p.value.replace(/^.*\//, ''), r = de(qid);
    if (l.desc && !r.bio) r.bio = l.desc.value;
    if (l.nom && !r.nom) r.nom = l.nom.value;
    if (l.b && !r.b) r.b = dateWd(l.b.value);
    if (l.d && !r.d) r.d = dateWd(l.d.value);
    if (l.article && !r.article) r.article = decodeURI(l.article.value);
  });
  faits.forEach(l => {
    const qid = l.p.value.replace(/^.*\//, ''), r = de(qid), k = l.k.value;
    const lib = l.vLabel ? l.vLabel.value : '';
    if (!lib || /^Q\d+$/.test(lib)) return;            /* valeur sans libellé français ni anglais */
    const cleVu = k + '|' + lib + '|' + (l.debut ? l.debut.value : '');
    if (r.vus[cleVu]) return;
    r.vus[cleVu] = 1;
    const ans = annees(l.debut && l.debut.value, l.fin && l.fin.value);
    const lieu = t => {
      /* un seul lieu de naissance, de décès, de sépulture : le premier énoncé */
      if (t !== 'r' && r.ev.some(e => e.t === t)) return;
      const e = { t, lieu: lib, s: NOM };
      const dd = dateWd(l.debut && l.debut.value); if (dd) e.date = { a: dd.a };
      const c = coord(l.coord && l.coord.value);
      if (c) r.lieux[N.cleLieu(lib)] = c;
      r.ev.push(e);
    };
    if (k === 'P106') r.q.push({ t: N.classerQualite(lib), v: lib, s: NOM });
    else if (k === 'P39') r.q.push({ t: 'mand', v: lib + ans, s: NOM });
    else if (k === 'P166') r.q.push({ t: 'deco', v: lib + ans, s: NOM });
    else if (k === 'P69') r.q.push({ t: 'form', v: lib + ans, s: NOM });
    else if (k === 'P410') r.q.push({ t: 'mil', v: lib, s: NOM });
    else if (k === 'P241') r.q.push({ t: 'mil', v: 'arme : ' + lib, s: NOM });
    else if (k === 'P607') r.q.push({ t: 'mil', v: 'a pris part à : ' + lib, s: NOM });
    else if (k === 'P97') r.q.push({ t: 'titre', v: lib, s: NOM });
    else if (k === 'P551') lieu('r');
    else if (k === 'P19') lieu('n');
    else if (k === 'P20') lieu('d');
    else if (k === 'P119') lieu('i');
    else if (k === 'P18' && !r.img) r.img = decodeURIComponent(l.v.value.replace(/^.*Special:FilePath\//, ''));
    else if (k === 'P11152') r.src.push({ s: 'leonore', t: 'Base Léonore (Légion d’honneur)',
      u: 'https://www.leonore.archives-nationales.culture.gouv.fr/ui/notice/' + encodeURIComponent(lib) });
    else if (k === 'P268') r.src.push({ s: 'bnf', t: 'Notice de la BnF', u: 'https://catalogue.bnf.fr/ark:/12148/cb' + lib });
    else if (k === 'P4123') r.src.push({ s: 'an', t: 'Base des députés (Assemblée nationale)',
      u: 'https://www2.assemblee-nationale.fr/sycomore/fiche/(num_dept)/' + encodeURIComponent(lib) });
  });
  Object.keys(res).forEach(qid => {
    const r = res[qid];
    /* naissance et décès : la date vient de l'en-tête, le lieu des faits */
    r.ev.forEach(e => {
      if (e.t === 'n' && r.b) e.date = r.b;
      if (e.t === 'd' && r.d) e.date = r.d;
    });
    if (r.article) r.src.unshift({ s: 'wikipedia', t: 'Article Wikipédia', u: r.article });
    r.src.unshift({ s: NOM, t: LIBELLE, u: 'https://www.wikidata.org/wiki/' + qid });
    r.resume = (r.nom || qid) + (r.bio ? ' — ' + r.bio : '');
    delete r.vus; delete r.article; delete r.b; delete r.d; delete r.nom;
  });
  return res;
}

/* rend { cle: trouvaille } pour un lot ; null si la source ne répond pas */
async function chercherLot(reseau, personnes, dejaConnus) {
  const cand = await trouver(reseau, personnes);
  if (cand === null) return null;
  /* une fiche désignée par le fichier INSEE (rapprochement déjà sûr) prime */
  Object.keys(dejaConnus || {}).forEach(cle => { cand[cle] = { qid: dejaConnus[cle], confiance: 'sur' }; });
  const qids = Object.keys(cand).map(c => cand[c].qid).filter((q, i, a) => a.indexOf(q) === i);
  const det = await detailler(reseau, qids);
  if (det === null) return null;
  const res = {}, sexe = {};
  personnes.forEach(p => { sexe[p.cle] = p.sexe; });
  Object.keys(cand).forEach(cle => {
    const d = det[cand[cle].qid];
    if (!d) return;
    const t = res[cle] = Object.assign({ confiance: cand[cle].confiance }, JSON.parse(JSON.stringify(d)));
    if (cand[cle].dates) t.resume += ' (' + cand[cle].dates + ')';
    const vus = {};
    t.q = t.q.map(x => Object.assign(x, { v: accorder(x.v, sexe[cle]) }))
      .filter(x => !vus[x.t + x.v] && (vus[x.t + x.v] = 1));
  });
  return res;
}

module.exports = { NOM, LIBELLE, LOT, concerne, chercherLot, trouver, detailler, dateWd };
