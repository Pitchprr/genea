'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const N = require('../lib/notice.js');

test('notice complète : naissance, décès, lieux et qualités', () => {
  const r = N.analyserNotice("né le 12 mars 1850, Paris, décédé le 4 mai 1920, Versailles (Yvelines) (à l'âge de 70 ans), officier de marine, chevalier de la Légion d'honneur");
  assert.deepEqual(r.ev, [
    { t: 'n', date: { a: 1850, m: 3, j: 12 }, lieu: 'Paris' },
    { t: 'd', date: { a: 1920, m: 5, j: 4 }, lieu: 'Versailles (Yvelines)' }
  ]);
  assert.deepEqual(r.q, [
    { t: 'mil', v: 'officier de marine' },
    { t: 'deco', v: "chevalier de la Légion d'honneur" }
  ]);
});

test('dates partielles et approximatives', () => {
  const r = N.analyserNotice('née vers 1700, décédée avant 1760');
  assert.deepEqual(r.ev, [
    { t: 'n', date: { a: 1700, q: 'vers' } },
    { t: 'd', date: { a: 1760, q: 'avant' } }
  ]);
  assert.deepEqual(N.lireDate('en mars 1850, Paris').date, { a: 1850, m: 3 });
  assert.deepEqual(N.lireDate('le 1er août 1914').date, { a: 1914, m: 8, j: 1 });
  assert.deepEqual(N.lireDate('entre 1850 et 1855').date, { a: 1850, q: 'entre' });
  assert.equal(N.lireDate('sans date').date, null);
});

test('baptême avec parrains, inhumation, lieu-dit en minuscules', () => {
  const r = N.analyserNotice('né le 3 mai 1700, château de Brézé, baptisé le 5 mai 1700, Brézé (parrain: Jean Dupont, marraine: Anne Martin), décédé le 2 janvier 1770, inhumé le 4 janvier 1770, église Saint-Pierre de Saumur, seigneur de Brézé');
  assert.equal(r.ev.length, 4);
  assert.equal(r.ev[0].lieu, 'château de Brézé');
  assert.equal(r.ev[1].lieu, 'Brézé');
  assert.equal(r.ev[2].lieu, undefined);
  assert.equal(r.ev[3].lieu, 'église Saint-Pierre de Saumur');
  assert.deepEqual(r.q, [{ t: 'titre', v: 'seigneur de Brézé' }]);
});

test('« mort pour la France » est une mention, pas un décès', () => {
  const r = N.analyserNotice('né en 1890, tué le 22 août 1914, Rossignol (Belgique), mort pour la France, lieutenant au 3e RIC');
  assert.deepEqual(r.ev[1], { t: 'd', date: { a: 1914, m: 8, j: 22 }, cause: 'tué', lieu: 'Rossignol (Belgique)' });
  assert.deepEqual(r.q, [
    { t: 'note', v: 'mort pour la France' },
    { t: 'mil', v: 'lieutenant au 3e RIC' }
  ]);
});

test('lieu donné après « à » et précision géographique après virgule', () => {
  assert.equal(N.analyserNotice('né le 2 juin 1900 à Lyon').ev[0].lieu, 'Lyon');
  const r = N.analyserNotice('née le 2 juin 1900, Lyon, Rhône, France, institutrice');
  assert.equal(r.ev[0].lieu, 'Lyon, Rhône, France');
  assert.deepEqual(r.q, [{ t: 'prof', v: 'institutrice' }]);
});

test('classement des qualités', () => {
  const c = N.classerQualite;
  assert.equal(c('comte de La Tour'), 'titre');
  assert.equal(c("chevalier de la Légion d'honneur"), 'deco');
  assert.equal(c('polytechnicien (X 1890)'), 'form');
  assert.equal(c('général de division'), 'mil');
  assert.equal(c('religieuse du Sacré-Cœur'), 'rel');
  assert.equal(c('maire de Saumur'), 'mand');
  assert.equal(c('sans alliance'), 'note');
  assert.equal(c('négociant en vins'), 'prof');
});

test('formule d’union', () => {
  assert.deepEqual(N.analyserUnion('Marié le 5 juin 1880, Brest (Finistère)'),
    { t: 'm', notes: [], date: { a: 1880, m: 6, j: 5 }, lieu: 'Brest (Finistère)' });
  assert.deepEqual(N.analyserUnion('Mariée en 1902'), { t: 'm', notes: [], date: { a: 1902 } });
  assert.deepEqual(N.analyserUnion('Marié'), { t: 'm', notes: [] });
  assert.equal(N.analyserUnion('Avec'), null);
  assert.equal(N.analyserUnion(''), null);
  assert.deepEqual(N.analyserUnion('Marié le 3 mai 1950, Paris, divorcés en 1960').notes, ['divorcés en 1960']);
});

test('clés et lieux', () => {
  assert.equal(N.clePersonne('Anne-Marie de Saint-Exupéry', '1850', '1920'), 'anne marie de saint exupery|1850|1920');
  assert.equal(N.clePersonne('Jean Dupont', '', ''), 'jean dupont||');
  assert.equal(N.cleLieu("Versailles (Yvelines) (à l'âge de 70 ans)"), 'versailles yvelines');
  assert.deepEqual(N.decomposerLieu('Versailles (Yvelines)'), { nom: 'Versailles', indice: 'Yvelines' });
  assert.deepEqual(N.decomposerLieu('Lyon, Rhône, France'), { nom: 'Lyon', indice: 'Rhône, France' });
  assert.deepEqual(N.decomposerLieu('Paris'), { nom: 'Paris', indice: '' });
});

test('personne présumée décédée', () => {
  assert.equal(N.presumeDecede({ b: '1990' }, 2026), false);
  assert.equal(N.presumeDecede({ b: '1950', d: 'né le 3 mai 1950, Paris' }, 2026), false);
  assert.equal(N.presumeDecede({ b: '1950', x: '2010' }, 2026), true);
  assert.equal(N.presumeDecede({ d: 'née en 1930, décédée' }, 2026), true);
  assert.equal(N.presumeDecede({ b: '1900' }, 2026), true);
  assert.equal(N.presumeDecede({}, 2026), false);
  assert.equal(N.presumeDecede({ d: 'né le 4 mars 1905' }, 2026), true);
});

test('prénom et nom de famille', () => {
  assert.deepEqual(N.decomposerNom('Jean Marie de La Tour du Pin'), { prenoms: ['Jean', 'Marie'], prenom: 'Jean', nom: 'de La Tour du Pin' });
  assert.deepEqual(N.decomposerNom('Victor Marie Hugo'), { prenoms: ['Victor', 'Marie'], prenom: 'Victor', nom: 'Hugo' });
  assert.deepEqual(N.decomposerNom('Hugo'), { prenoms: [], prenom: 'Hugo', nom: 'Hugo' });
});

test('années lues dans la notice d’un conjoint', () => {
  assert.deepEqual(N.anneesDe('née le 3 mai 1860, Nantes, décédée en 1930'), { b: '1860', x: '1930' });
  assert.deepEqual(N.anneesDe('fille de Jean'), { b: '', x: '' });
});

test('affichage des dates', () => {
  assert.equal(N.dateTexte({ a: 1850, m: 3, j: 1 }), '1er mars 1850');
  assert.equal(N.dateTexte({ a: 1850, q: 'vers' }), 'vers 1850');
  assert.equal(N.dateTexte({ a: 1850, m: 8 }), 'août 1850');
});
