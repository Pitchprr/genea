'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../lib/rapprochement.js');
const E = require('../lib/enrichissement.js');
const geo = require('../lib/sources/geo.js');

const hugo = { prenoms: ['Victor', 'Marie'], nom: 'Hugo', naissance: { a: 1802, m: 2, j: 26 }, deces: { a: 1885, m: 5, j: 22 } };

test('comparaison de dates', () => {
  assert.equal(R.comparerDates({ a: 1802, m: 2, j: 26 }, { a: 1802, m: 2, j: 26 }), 'jour');
  assert.equal(R.comparerDates({ a: 1802 }, { a: 1802, m: 2, j: 26 }), 'annee');
  assert.equal(R.comparerDates({ a: 1802, m: 2, j: 26 }, { a: 1802, m: 2, j: 21 }), 'proche');
  assert.equal(R.comparerDates({ a: 1802, m: 2, j: 26 }, { a: 1803, m: 2, j: 26 }), 'contredit');
  assert.equal(R.comparerDates({ a: 1700, q: 'vers' }, { a: 1702 }), 'annee');
  assert.equal(R.comparerDates(null, { a: 1802 }), '');
});

test('verdict : sûr quand une date complète concorde et que rien ne contredit', () => {
  assert.equal(R.verdict(hugo, { prenoms: ['Victor'], nom: 'HUGO', naissance: { a: 1802, m: 2, j: 26 }, deces: { a: 1885, m: 5, j: 22 } }), 'sur');
  assert.equal(R.verdict(hugo, { prenoms: ['Victor'], nom: 'Hugo', naissance: { a: 1802, m: 2, j: 26 }, deces: null }), 'sur');
  assert.equal(R.verdict({ prenoms: ['Victor'], nom: 'Hugo', naissance: { a: 1802 }, deces: { a: 1885, m: 5, j: 22 } },
    { prenoms: ['Victor'], nom: 'Hugo', naissance: { a: 1802, m: 2, j: 26 }, deces: { a: 1885, m: 5, j: 22 } }), 'sur');
});

test('verdict : probable quand seules les années concordent, ou qu’un jour diverge', () => {
  assert.equal(R.verdict({ prenoms: ['Victor'], nom: 'Hugo', naissance: { a: 1802 }, deces: { a: 1885 } },
    { prenoms: ['Victor'], nom: 'Hugo', naissance: { a: 1802, m: 2, j: 26 }, deces: { a: 1885, m: 5, j: 22 } }), 'probable');
  assert.equal(R.verdict(hugo, { prenoms: ['Victor'], nom: 'Hugo', naissance: { a: 1802, m: 2, j: 21 }, deces: { a: 1885, m: 5, j: 22 } }), 'probable');
});

test('verdict : rejet des homonymes', () => {
  /* même nom, même année de naissance, rien d'autre : trop faible */
  assert.equal(R.verdict({ prenoms: ['Jean'], nom: 'Martin', naissance: { a: 1850 }, deces: null },
    { prenoms: ['Jean'], nom: 'Martin', naissance: { a: 1850, m: 3, j: 2 }, deces: { a: 1920 } }), null);
  assert.equal(R.verdict(hugo, { prenoms: ['Victor'], nom: 'Hugo', naissance: { a: 1802, m: 2, j: 26 }, deces: { a: 1890 } }), null);
  assert.equal(R.verdict(hugo, { prenoms: ['Abel'], nom: 'Hugo', naissance: { a: 1802, m: 2, j: 26 }, deces: null }), null);
  assert.equal(R.verdict(hugo, { prenoms: ['Victor'], nom: 'Dupont', naissance: { a: 1802, m: 2, j: 26 }, deces: null }), null);
  assert.equal(R.verdict({ prenoms: ['Victor'], nom: 'Hugo', naissance: null, deces: { a: 1885, m: 5, j: 22 } },
    { prenoms: ['Victor'], nom: 'Hugo', naissance: { a: 1802 }, deces: { a: 1885, m: 5, j: 22 } }), null);
});

test('noms à particule et prénoms multiples', () => {
  assert.equal(R.nomsConcordent('de La Tour du Pin', 'LA TOUR DU PIN'), true);
  assert.equal(R.nomsConcordent('Audemard d\'Alançon', 'Alançon'), true);
  assert.equal(R.nomsConcordent('Hugo', 'Hugon'), false);
  assert.equal(R.prenomsConcordent(['Georges', 'Jean', 'Raymond'], ['Georges']), true);
  assert.equal(R.prenomsConcordent(['Jean'], ['Georges', 'Jean']), true);
  assert.equal(R.prenomsConcordent(['Paul'], ['Georges', 'Jean']), false);
});

test('recensement : vivants écartés, copies réunies, homonymes indiscernables signalés', () => {
  const familles = require('./fixtures/familles-publiques.json').familles;
  const { personnes, lieux } = E.recenser(familles, 2026);
  const de = nom => personnes.find(p => p.nomComplet === nom);
  assert.equal(personnes.length, 16);
  assert.equal(de('Victor Marie Hugo').decede, true);
  assert.equal(de('Paul Exemple').decede, false);
  assert.equal(de('Zoé Exemple').decede, false);
  assert.equal(de('Albert Exemple').decede, true);
  assert.deepEqual(de('Victor Marie Hugo').naissance, { a: 1802, m: 2, j: 26 });
  assert.equal(de('Léopoldine Hugo').sexe, 'F');
  assert.ok(lieux.has('Besançon (Doubs)'));
  assert.ok(lieux.has('Bruxelles (Belgique)'));

  const double = [{ n: 'Jean Martin', b: '1850', d: 'né le 3 mai 1850, Lyon' }, { n: 'Jean Martin', b: '1850', d: 'né le 9 août 1850, Lille' },
    { n: 'Anne Durand', b: '1800', x: '1870', d: 'née en 1800' }, { n: 'Anne Durand', b: '1800', x: '1870', d: 'née le 2 mai 1800, Paris' }];
  const r = E.recenser(double, 2026).personnes;
  assert.equal(r.length, 2);
  assert.equal(r.find(p => p.nomComplet === 'Jean Martin').ambigu, true);
  assert.equal(r.find(p => p.nomComplet === 'Anne Durand').ambigu, false);
  assert.equal(r.find(p => p.nomComplet === 'Anne Durand').copies, 2);
});

test('magasin : rangement, retrait, élagage des vivants', () => {
  const m = E.magasinVide();
  E.ranger(m, 'a|1800|1870', 'wikidata', { confiance: 'sur', ev: [{ t: 'n', lieu: 'Paris', s: 'wikidata' }], q: [], src: [], lieux: { paris: [48.85, 2.35] } });
  E.ranger(m, 'b|1990|', 'wikidata', { confiance: 'sur', q: [{ t: 'prof', v: 'x' }] });
  assert.deepEqual(m.pers['a|1800|1870'].s.wikidata, { c: 'sur', ev: [{ t: 'n', lieu: 'Paris' }] });
  assert.deepEqual(m.lieux, { paris: [48.85, 2.35] });
  assert.equal(E.elaguer(m, [{ cle: 'a|1800|1870', decede: true }, { cle: 'b|1990|', decede: false }]), 1);
  assert.deepEqual(Object.keys(m.pers), ['a|1800|1870']);
  E.retirer(m, 'a|1800|1870', 'wikidata');
  assert.deepEqual(m.pers, {});
  assert.deepEqual(E.magasinDe({ v: 99, pers: { x: 1 } }), E.magasinVide());
  assert.deepEqual(Object.keys(E.magasinVide()), ['v', 'date', 'lieux', 'pers', 'refus']);
});

test('nom de commune tiré d’un lieu', () => {
  assert.equal(geo.nomCommune('château de Brézé'), 'Brézé');
  assert.equal(geo.nomCommune('Paris 8e'), 'Paris');
  assert.equal(geo.nomCommune('Lyon 3ème arrondissement'), 'Lyon');
  assert.equal(geo.nomCommune('église Saint-Pierre de Saumur'), 'Saumur');
  assert.equal(geo.nomCommune('Versailles'), 'Versailles');
});

test('branche familiale : porteurs du nom et leur descendance, mots entiers', () => {
  const arbre = [{ n: 'Anne Durand', b: '1850', u: [{ s: 'Jean Martin', c: [
    { n: 'Luc Martin', b: '1880', c: [{ n: 'Eve Petit', b: '1910' }] },
    { n: 'Paul Martinet', b: '1882' }] }] }, { n: 'Marc Martin', b: '1700' }];
  assert.deepEqual([...E.branche(arbre, 'martin')], ['luc martin|1880|', 'eve petit|1910|', 'marc martin|1700|']);
  assert.equal(E.branche(arbre, 'Anne Durand').size, 4);
  assert.equal(E.branche(arbre, 'Inconnu').size, 0);
});
