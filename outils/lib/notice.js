/*
 * Analyse des notices Roglo — module partagé.
 *
 * Il sert à deux endroits, avec le même code :
 *   - dans les outils Node (outils/enrichir.js) pour préparer les recherches ;
 *   - dans le navigateur, recopié tel quel dans index.html par outils/integrer-lib.js
 *     (bloc <script id="lib-notice">). Ne modifiez jamais la copie : modifiez ce fichier,
 *     puis relancez « node outils/integrer-lib.js ».
 *
 * Aucune dépendance, style ES5 : le fichier doit tourner dans tout navigateur.
 *
 * Forme des notices attendue (texte Roglo) :
 *   « né le 12 mars 1850, Paris, décédé le 4 mai 1920, Versailles (Yvelines)
 *     (à l'âge de 70 ans), officier de marine, chevalier de la Légion d'honneur »
 * et des unions : « Marié le 5 juin 1880, Brest (Finistère) ».
 */
(function (racine) {
'use strict';

var MOIS = { janvier: 1, fevrier: 2, mars: 3, avril: 4, mai: 5, juin: 6, juillet: 7, aout: 8,
  septembre: 9, octobre: 10, novembre: 11, decembre: 12,
  janv: 1, fevr: 2, fev: 2, avr: 4, juil: 7, sept: 9, oct: 10, nov: 11, dec: 12 };
var NOM_MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août',
  'septembre', 'octobre', 'novembre', 'décembre'];

/* même normalisation que le site : minuscules, sans accents, tirets = espaces */
function norm(s) {
  return (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[-\u2010\u2011\u2013]/g, ' ');
}
function mots(s) { return norm(s).replace(/[^a-z0-9]+/g, ' ').trim(); }

/* clé de rattachement d'une personne : stable d'un import Roglo à l'autre
   (les identifiants numériques, eux, sont recalculés à chaque écriture) */
function clePersonne(nom, naissance, deces) {
  return mots(nom) + '|' + (naissance || '') + '|' + (deces || '');
}

/* ---------- découpage ---------- */

/* coupe sur les virgules et points-virgules de premier niveau (hors parenthèses) */
function decouper(txt) {
  var r = [], prof = 0, cur = '';
  for (var i = 0; i < txt.length; i++) {
    var c = txt.charAt(i);
    if (c === '(') prof++;
    else if (c === ')') { if (prof > 0) prof--; }
    if ((c === ',' || c === ';') && prof === 0) { r.push(cur); cur = ''; }
    else cur += c;
  }
  r.push(cur);
  return r.map(function (s) { return s.replace(/\s+/g, ' ').trim(); }).filter(Boolean);
}

/* ---------- dates ---------- */

var RE_QUALIF = /^(vers le|vers|avant le|avant|apr[eè]s le|apr[eè]s|environ|peut-[eê]tre en|peut-[eê]tre le|peut-[eê]tre|ca\.?|entre le|entre)\s+/i;

/* lit une date en tête de texte ; rend {date, reste} — date = {a, m, j, q} ou null */
function lireDate(txt) {
  var t = (txt || '').replace(/^\s+/, ''), q = '';
  var mq = t.match(RE_QUALIF);
  if (mq) {
    q = norm(mq[1]).replace(/ (le|en)$/, '').replace(/\.$/, '');
    if (q === 'ca' || q === 'environ') q = 'vers';
    if (q === 'apres') q = 'après';
    if (q === 'peut etre') q = 'peut-être';
    t = t.slice(mq[0].length);
  }
  t = t.replace(/^(le|en|au mois de|au mois d')\s+/i, '');
  var m = t.match(/^(\d{1,2})\s*(?:er)?\s+([A-Za-zÀ-ÿ.]+)\s+(\d{3,4})\b/);
  if (m && MOIS[norm(m[2]).replace(/\.$/, '')]) {
    return { date: fin({ a: +m[3], m: MOIS[norm(m[2]).replace(/\.$/, '')], j: +m[1] }),
      reste: t.slice(m[0].length) };
  }
  m = t.match(/^([A-Za-zÀ-ÿ.]+)\s+(\d{3,4})\b/);
  if (m && MOIS[norm(m[1]).replace(/\.$/, '')]) {
    return { date: fin({ a: +m[2], m: MOIS[norm(m[1]).replace(/\.$/, '')] }), reste: t.slice(m[0].length) };
  }
  m = t.match(/^(\d{3,4})\b/);
  if (m) {
    var reste = t.slice(m[0].length);
    /* « entre 1850 et 1855 » : on retient la première borne */
    if (q === 'entre') reste = reste.replace(/^\s*et\s+(le\s+)?[^,;(]*?\d{3,4}/i, '');
    return { date: fin({ a: +m[1] }), reste: reste };
  }
  return { date: null, reste: txt || '' };
  function fin(d) { if (q) d.q = q; return d; }
}

function dateTexte(d) {
  if (!d || !d.a) return '';
  var s = d.j ? (d.j === 1 ? '1er' : d.j) + ' ' + NOM_MOIS[d.m - 1] + ' ' + d.a
    : d.m ? NOM_MOIS[d.m - 1] + ' ' + d.a : String(d.a);
  if (d.q === 'entre') return 'vers ' + s;
  return d.q ? d.q + ' ' + s : s;
}
function dateCle(d) { return d && d.a ? d.a * 10000 + (d.m || 0) * 100 + (d.j || 0) : 0; }

/* ---------- lieux ---------- */

var RE_AGE = /\(\s*[aà] l[’']\s*[aâ]ge d[e’'][^)]*\)/gi;
var RE_PARRAIN = /\((?:[^()]*\b)?(?:parrain|marraine|parrains|témoin|témoins|temoin|temoins)\b[^)]*\)/gi;
var RE_MOT_LIEU = /^(ch[aâ]teau|paroisse|abbaye|manoir|domaine|h[oô]pital|h[oô]tel|clinique|cimeti[eè]re|[eé]glise|chapelle|couvent|ferme|hameau|lieu-dit|maison|en mer|au front|aux arm[eé]es|sur le front|en son|en sa|dans |pr[eè]s )/i;

function nettoyerLieu(t) {
  return (t || '').replace(RE_AGE, ' ').replace(RE_PARRAIN, ' ')
    .replace(/^\s*(?:[aà]|au|aux|en)\s+(?=[A-ZÀ-Þ])/, '')
    .replace(/\s+/g, ' ').replace(/[\s.,;:]+$/, '').trim();
}
/* nom de la commune et indice entre parenthèses ou après virgule (département, pays…) */
function decomposerLieu(t) {
  var s = nettoyerLieu(t), nom = s, indice = '';
  var p = s.indexOf('(');
  if (p > 0) {
    nom = s.slice(0, p).trim();
    indice = s.slice(p).replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();
  } else {
    var v = s.indexOf(',');
    if (v > 0) { nom = s.slice(0, v).trim(); indice = s.slice(v + 1).trim(); }
  }
  return { nom: nom, indice: indice };
}
function cleLieu(t) { return mots(nettoyerLieu(t)); }

function ressembleLieu(t) {
  if (!t) return false;
  if (RE_MOT_LIEU.test(t)) return true;
  return /^[A-ZÀ-Þ]/.test(t) && !/^[A-Z]{1,5}\s?\d{2,4}\b/.test(t);
}

/* ---------- qualités : professions, titres, distinctions… ---------- */

var TYPES = { prof: 'Profession', titre: 'Titre', deco: 'Distinction', form: 'Formation',
  mil: 'Carrière militaire', rel: 'Vie religieuse', mand: 'Mandat', note: 'Mention' };
var ORDRE_TYPES = ['prof', 'mil', 'mand', 'rel', 'titre', 'form', 'deco', 'note'];

var CLASSES = [
  ['note', /^(sans (alliance|post[eé]rit[eé]|enfant|descendance|union)|c[eé]libataire|morte? pour la france|morte? au champ d'honneur|morte? en d[eé]portation|morte? en bas [aâ]ge|morte? jeune|morte? en couches|jumeau|jumelle|adopt[eé]e?|reconnue?|l[eé]gitim[eé]e?|d[eé]port[eé]e?|r[eé]sistante?|prisonnier de guerre)\b/],
  ['deco', /(l[eé]gion d'honneur|croix de guerre|m[eé]daille|ordre (national|royal|imp[eé]rial|de|du|des)|palmes acad[eé]miques|m[eé]rite (agricole|maritime|national)|compagnon de la lib[eé]ration|croix du combattant|saint louis|d[eé]cor[eé]e?|cit[eé]e? [aà] l'ordre|prix )/],
  ['form', /^(polytechnicien|polytechnique|saint cyrien|centralien|normalien|[eé]narque|ancien [eé]l[eè]ve|ancienne [eé]l[eè]ve|dipl[oô]m[eé]e?|licenci[eé]e?|agr[eé]g[eé]e?|bachelier|bacheli[eè]re|x \d{4}|[eé]cole |hec|essec|ena|sciences po|ing[eé]nieur (des|de l'[eé]cole|civil des|agronome|ecp|esme|icam|ensam))/],
  ['mil', /^(g[eé]n[eé]ral|colonel|lieutenant|sous lieutenant|capitaine|commandant|chef d'escadrons?|chef de bataillon|officier|sous officier|amiral|vice amiral|contre amiral|enseigne de vaisseau|aspirant|mar[eé]chal|sergent|caporal|soldat|zouave|cavalier|dragon|hussard|cuirassier|garde du corps|mousquetaire|militaire|aviateur|pilote de chasse|marin|l[eé]gionnaire|brigadier|adjudant|engag[eé] volontaire|saint cyr)\b/],
  ['rel', /^(pr[eê]tre|religieuse|religieux|abb[eé]|abbesse|chanoine|chanoinesse|[eé]v[eê]que|archev[eê]que|cardinal|moine|moniale|j[eé]suite|dominicain|dominicaine|b[eé]n[eé]dictin|b[eé]n[eé]dictine|carm[eé]lite|fr[eè]re |s[oœ]ur |p[eè]re blanc|cur[eé]|vicaire|pasteur|rabbin|missionnaire|novice|visitandine|ursuline|clarisse|trappiste|franciscain|franciscaine|aum[oô]nier|diacre|prieure?|sup[eé]rieure? )/],
  ['mand', /^(maire|adjoint au maire|d[eé]put[eé]e?|s[eé]nateur|s[eé]natrice|conseiller g[eé]n[eé]ral|conseill[eè]re g[eé]n[eé]rale|conseiller municipal|conseill[eè]re municipale|conseiller r[eé]gional|ministre|secr[eé]taire d'[eé]tat|pair de france|pr[eé]sident du conseil|[eé]chevin|bourgmestre|consul |capitoul|pr[eé]fet|sous pr[eé]fet|ambassadeur|ambassadrice|conseiller d'[eé]tat|membre de l'acad[eé]mie|membre de l'institut)/],
  ['titre', /^(duc|duchesse|marquis|marquise|comte|comtesse|vicomte|vicomtesse|baron|baronne|prince|princesse|chevalier|seigneur|sieur|[eé]cuyer|dame|vidame|ch[aâ]telain|ch[aâ]telaine|co seigneur|damoiseau)\b/]
];
function classerQualite(t) {
  var n = norm(t).replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim();
  for (var i = 0; i < CLASSES.length; i++) if (CLASSES[i][1].test(n)) return CLASSES[i][0];
  return 'prof';
}

/* ---------- événements ---------- */

var VERBES = [
  ['n', /^(n[ée]e?)(?![A-Za-zÀ-ÿ])/i, ''],
  ['b', /^(baptis[ée]e?|ondoy[ée]e?)(?![A-Za-zÀ-ÿ])/i, ''],
  ['d', /^(d[ée]c[ée]d[ée]e?|morte?)(?![A-Za-zÀ-ÿ])/i, ''],
  ['d', /^(tu[ée]e?|disparue?|assassin[ée]e?|guillotin[ée]e?|fusill[ée]e?|ex[ée]cut[ée]e?|noy[ée]e?)(?![A-Za-zÀ-ÿ])/i, 'cause'],
  ['i', /^(inhum[ée]e?|enterr[ée]e?)(?![A-Za-zÀ-ÿ])/i, '']
];
var LIB_EVT = { n: 'Naissance', b: 'Baptême', d: 'Décès', i: 'Inhumation', m: 'Mariage', u: 'Union' };

function lireVerbe(t) {
  for (var i = 0; i < VERBES.length; i++) {
    var m = t.match(VERBES[i][1]);
    if (m) return { t: VERBES[i][0], mot: m[1], cause: VERBES[i][2] ? m[1].toLowerCase() : '', reste: t.slice(m[0].length) };
  }
  return null;
}

/* complète un événement avec ce qui suit la date dans le même segment (« … à Paris ») */
function lieuDansReste(ev, reste) {
  var r = nettoyerLieu(reste.replace(/^\s*[-–—:]\s*/, ''));
  if (!r) return;
  var m = r.match(/^(?:[aà]|au|aux|en|dans|pr[eè]s de)\s+(.+)$/i);
  if (m && ressembleLieu(m[1])) ev.lieu = nettoyerLieu(m[1]);
  else if (ressembleLieu(r)) ev.lieu = r;
  else ev.detail = r;
}

/*
 * Analyse une notice de personne.
 * Rend { ev: [{t, date, lieu, cause, detail}], q: [{t, v}] }
 */
function analyserNotice(notice) {
  var res = { ev: [], q: [] };
  var segs = decouper(String(notice || '').replace(/\.\s*$/, ''));
  var courant = null;   /* événement encore sans lieu */
  var dernierLieu = null;
  segs.forEach(function (seg) {
    var brut = seg.replace(RE_AGE, ' ').replace(RE_PARRAIN, ' ').replace(/\s+/g, ' ').trim();
    if (!brut) return;
    var n = norm(brut).replace(/[’`]/g, "'");
    /* mentions qui commencent comme un événement mais n'en sont pas */
    if (/^morte? (pour la france|au champ d'honneur|en deportation|en bas age|jeune|en couches|sans )/.test(n)) {
      res.q.push({ t: 'note', v: brut }); courant = null; dernierLieu = null; return;
    }
    var v = lireVerbe(brut);
    if (v) {
      var ld = lireDate(v.reste);
      var ev = { t: v.t };
      if (ld.date) ev.date = ld.date;
      if (v.cause) ev.cause = v.cause;
      lieuDansReste(ev, ld.date ? ld.reste : v.reste);
      res.ev.push(ev);
      courant = ev.lieu ? null : ev;
      dernierLieu = ev.lieu ? ev : null;
      return;
    }
    if (courant && ressembleLieu(brut)) {
      courant.lieu = nettoyerLieu(brut);
      dernierLieu = courant; courant = null;
      return;
    }
    /* « Lyon, Rhône, France » : précision géographique à la suite d'un lieu */
    if (dernierLieu && /^[A-ZÀ-Þ]/.test(brut) && brut.split(' ').length <= 3
        && classerQualite(brut) === 'prof' && !/\d/.test(brut)) {
      dernierLieu.lieu += ', ' + brut;
      return;
    }
    courant = null; dernierLieu = null;
    res.q.push({ t: classerQualite(brut), v: brut });
  });
  /* « tué », « disparu » sans date ni lieu : simple mention */
  res.ev = res.ev.filter(function (e) {
    if (e.t === 'd' && e.cause && !e.date && !e.lieu) {
      res.q.push({ t: 'note', v: e.cause + (e.detail ? ' ' + e.detail : '') });
      return false;
    }
    return true;
  });
  return res;
}

/*
 * Analyse la formule d'union (« Marié le 5 juin 1880, Brest (Finistère) »).
 * Rend { t: 'm' | 'u', date, lieu, notes: [] } ou null si la formule ne dit rien (« Avec »).
 */
function analyserUnion(formule) {
  var segs = decouper(String(formule || ''));
  if (!segs.length) return null;
  var tete = segs[0], n = norm(tete);
  var ev = { t: /^mari/.test(n) ? 'm' : 'u', notes: [] };
  var reste = tete.replace(/^[A-Za-zÀ-ÿ]+(\s+(religieusement|civilement))?/, '');
  var ld = lireDate(reste);
  if (ld.date) ev.date = ld.date;
  lieuDansReste(ev, ld.date ? ld.reste : reste);
  var attendLieu = !ev.lieu;
  for (var i = 1; i < segs.length; i++) {
    var s = segs[i].replace(RE_AGE, ' ').replace(/\s+/g, ' ').trim();
    if (!s) continue;
    if (attendLieu && ressembleLieu(s)) { ev.lieu = nettoyerLieu(s); attendLieu = false; }
    else { ev.notes.push(s); attendLieu = false; }
  }
  if (ev.detail) { ev.notes.unshift(ev.detail); delete ev.detail; }
  if (!ev.date && !ev.lieu && !ev.notes.length && ev.t === 'u') return null;
  return ev;
}

/* années de naissance et de décès lues dans une notice (conjoint sans fiche, par exemple) */
function anneesDe(notice) {
  var a = analyserNotice(notice), r = { b: '', x: '' };
  a.ev.forEach(function (e) {
    if (!e.date) return;
    if ((e.t === 'n' || e.t === 'b') && !r.b) r.b = String(e.date.a);
    if ((e.t === 'd' || e.t === 'i') && !r.x) r.x = String(e.date.a);
  });
  return r;
}

/*
 * Personne présumée décédée : décès connu, ou née depuis plus de 110 ans.
 * Les recherches extérieures ne portent JAMAIS sur les autres.
 */
function presumeDecede(p, anneeRef) {
  if (p.x) return true;
  var a = analyserNotice(p.d || '');
  if (a.ev.some(function (e) { return e.t === 'd' || e.t === 'i'; })) return true;
  var b = +p.b || 0;
  if (!b) a.ev.forEach(function (e) { if (!b && e.t === 'n' && e.date) b = e.date.a; });
  return !!b && b <= anneeRef - 110;
}

/* prénom usuel et nom de famille (même règle que l'index du site) */
function decomposerNom(nom) {
  var t = String(nom || '').replace(/\s+/g, ' ').trim().split(' ');
  var k = -1;
  for (var i = 1; i < t.length; i++) {
    var w = t[i].toLowerCase();
    if (w === 'de' || w === 'du' || w === 'des' || w === "d'" || w === 'van' || w === 'von' || w === 'le'
        || w === 'la' || /^d['’]/.test(w)) { k = i; break; }
  }
  if (k < 0) k = t.length > 1 ? t.length - 1 : 0;
  return { prenoms: t.slice(0, k), prenom: t[0] || '', nom: t.slice(k).join(' ') };
}

var API = {
  norm: norm, mots: mots, clePersonne: clePersonne, decouper: decouper,
  lireDate: lireDate, dateTexte: dateTexte, dateCle: dateCle,
  nettoyerLieu: nettoyerLieu, decomposerLieu: decomposerLieu, cleLieu: cleLieu,
  classerQualite: classerQualite, TYPES: TYPES, ORDRE_TYPES: ORDRE_TYPES, LIB_EVT: LIB_EVT,
  analyserNotice: analyserNotice, analyserUnion: analyserUnion, anneesDe: anneesDe,
  presumeDecede: presumeDecede, decomposerNom: decomposerNom, NOM_MOIS: NOM_MOIS
};
if (typeof module !== 'undefined' && module.exports) module.exports = API;
else racine.GENEA_NOTICE = API;
})(typeof window !== 'undefined' ? window : this);
