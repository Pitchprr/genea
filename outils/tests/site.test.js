'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { integrer } = require('../integrer-lib.js');

const fichier = path.join(__dirname, '..', '..', 'index.html');
const html = fs.readFileSync(fichier, 'utf8');

test('index.html embarque la version courante du module de notices et du fond de carte', () => {
  assert.equal(integrer(html), html, 'index.html n’est pas à jour : lancez « node outils/integrer-lib.js »');
});

test('le bloc de données de index.html est chiffré (jamais de données en clair dans le dépôt)', () => {
  const m = html.match(/<script id="data" type="application\/octet-stream">([\s\S]*?)<\/script>/);
  assert.ok(m, 'bloc de données introuvable');
  const d = JSON.parse(m[1]);
  assert.ok(d.c && d.s && d.v && !d.clair, 'le bloc de données doit être chiffré');
});

test('le script principal du site est syntaxiquement valide', () => {
  const scripts = [...html.matchAll(/<script(?:\s+id="lib-notice")?>([\s\S]*?)<\/script>/g)].map(x => x[1]);
  assert.ok(scripts.length >= 3);
  scripts.forEach(s => { new Function(s); });
});
