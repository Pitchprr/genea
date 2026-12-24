/*
 * Fichier des personnes décédées de l'INSEE (décès depuis 1970), interrogé par l'API
 * publique matchID — https://deces.matchid.io — données ouvertes (Licence Ouverte).
 * Apporte : dates complètes et communes de naissance et de décès, coordonnées.
 */
'use strict';
const N = require('../notice.js');
const { verdict } = require('../rapprochement.js');

const NOM = 'insee';
const LIBELLE = 'Fichier des décès INSEE';

/* décès depuis 1970 seulement ; sans année de décès, il faut une naissance compatible */
function concerne(p) {
  if (!p.b) return false;
  if (p.x) return +p.x >= 1970;
  return +p.b >= 1865;
}

function dateInsee(s) {
  if (!s || s.length < 4) return null;
  const d = { a: +s.slice(0, 4) };
  const m = +s.slice(4, 6), j = +s.slice(6, 8);
  if (m) { d.m = m; if (j) d.j = j; }
  return d;
}
function ville(l) { return l ? [].concat(l.city || [])[0] || '' : ''; }
function lieuTexte(l) {
  if (!l) return '';
  const v = ville(l);
  if (!v) return '';
  if (l.countryCode && l.countryCode !== 'FRA') return v + ' (' + (l.country || '') + ')';
  return l.departmentCode ? v + ' (' + l.departmentCode + ')' : v;
}

async function chercher(reseau, p) {
  const dn = p.naissance;
  const q = new URLSearchParams({
    firstName: p.prenom, lastName: p.nom,
    birthDate: dn && dn.j ? String(dn.j).padStart(2, '0') + '/' + String(dn.m).padStart(2, '0') + '/' + dn.a : String(p.b),
    size: '5'
  });
  const rep = await reseau.json('https://deces.matchid.io/deces/api/v1/search?' + q, { pause: 1100 });
  if (rep === null) return { echec: true };
  const fiches = (rep.response && rep.response.persons) || [];
  const retenus = [];
  fiches.forEach(f => {
    const fiche = {
      prenoms: (f.name && f.name.first) || [], nom: (f.name && f.name.last) || '',
      naissance: dateInsee(f.birth && f.birth.date), deces: dateInsee(f.death && f.death.date)
    };
    const v = verdict(p, fiche);
    if (v) retenus.push({ v, f, fiche });
  });
  if (!retenus.length) return { trouve: null };
  /* plusieurs fiches compatibles : seule une fiche « sûre » unique est retenue */
  const surs = retenus.filter(r => r.v === 'sur');
  const choix = surs.length === 1 ? surs[0] : (retenus.length === 1 ? retenus[0] : null);
  if (!choix) return { trouve: null, ambigu: retenus.length };
  const f = choix.f, lieux = {}, ev = [];
  [['n', f.birth, choix.fiche.naissance], ['d', f.death, choix.fiche.deces]].forEach(x => {
    const l = x[1] && x[1].location, txt = lieuTexte(l);
    if (!x[2]) return;
    const e = { t: x[0], date: x[2], s: NOM };
    if (txt) {
      e.lieu = txt;
      if (l.latitude && l.longitude) lieux[N.cleLieu(txt)] = [+(+l.latitude).toFixed(4), +(+l.longitude).toFixed(4)];
    }
    ev.push(e);
  });
  const res = {
    confiance: choix.v, ev, q: [], lieux,
    src: [{ s: NOM, t: LIBELLE + (f.source ? ' (fichier ' + f.source + ')' : ''),
      u: 'https://deces.matchid.io/id/' + f.id }],
    resume: f.name.first.join(' ') + ' ' + f.name.last + ' — ' + N.dateTexte(choix.fiche.naissance)
      + ' ' + lieuTexte(f.birth && f.birth.location) + ' † ' + N.dateTexte(choix.fiche.deces)
      + ' ' + lieuTexte(f.death && f.death.location)
  };
  if (f.links && f.links.wikidata) res.wikidata = f.links.wikidata.replace(/^.*\//, '');
  return { trouve: res };
}

module.exports = { NOM, LIBELLE, concerne, chercher };
