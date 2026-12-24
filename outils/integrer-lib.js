#!/usr/bin/env node
/*
 * Recopie dans index.html les ressources partagées dont le site a besoin :
 *   - outils/lib/notice.js   → <script id="lib-notice">   (analyse des notices)
 *   - outils/carte/fond.json → <script id="fond-carte">   (fond de carte embarqué)
 * À relancer après toute modification de l'un de ces deux fichiers.
 * Ne touche pas au bloc de données : aucune phrase de passe n'est demandée.
 *
 *   node outils/integrer-lib.js [--fichier <index.html>] [--verifier]
 *
 * --verifier : n'écrit rien, sort en erreur si index.html n'est pas à jour.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const iF = args.indexOf('--fichier');
const fichier = iF > -1 ? args[iF + 1] : path.join(__dirname, '..', 'index.html');
const verifier = args.indexOf('--verifier') > -1;

function blocs() {
  const lib = fs.readFileSync(path.join(__dirname, 'lib', 'notice.js'), 'utf8');
  const fond = fs.readFileSync(path.join(__dirname, 'carte', 'fond.json'), 'utf8').trim();
  if (/<\/script/i.test(lib) || /<\/script/i.test(fond)) throw new Error('« </script » interdit dans les ressources intégrées');
  return '<script id="fond-carte" type="application/json">' + fond + '</script>\n'
    + '<script id="lib-notice">\n' + lib + '</script>\n';
}
const DEBUT = '<!-- ressources intégrées par outils/integrer-lib.js : ne pas modifier ici -->\n';
const FIN = '<!-- fin des ressources intégrées -->\n';

function integrer(html) {
  const bloc = DEBUT + blocs() + FIN;
  const a = html.indexOf(DEBUT), b = html.indexOf(FIN);
  if (a > -1 && b > a) return html.slice(0, a) + bloc + html.slice(b + FIN.length);
  const ancre = html.indexOf('<script id="data" type="application/octet-stream">');
  if (ancre < 0) throw new Error('Bloc de données introuvable dans ' + fichier);
  return html.slice(0, ancre) + bloc + html.slice(ancre);
}

if (require.main === module) {
  const html = fs.readFileSync(fichier, 'utf8');
  const html2 = integrer(html);
  if (html2 === html) { console.log(path.basename(fichier) + ' est à jour.'); process.exit(0); }
  if (verifier) { console.error(path.basename(fichier) + ' n\'est pas à jour : lancez « node outils/integrer-lib.js ».'); process.exit(1); }
  fs.writeFileSync(fichier, html2, 'utf8');
  console.log(path.basename(fichier) + ' : ressources intégrées mises à jour.');
}
module.exports = { integrer };
