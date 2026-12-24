#!/usr/bin/env node
/*
 * Outil de mise à jour des données de index.html (chiffrées ou en clair).
 *
 * Usage :
 *   node outils/maj-donnees.js --exporter donnees.json     Écrit le JSON en clair (à supprimer après usage !)
 *   node outils/maj-donnees.js --ajouter famille.json      Ajoute une nouvelle descendance (racine ou {familles:[...]})
 *   node outils/maj-donnees.js --importer donnees.json     Remplace toutes les données par ce fichier
 *   node outils/maj-donnees.js --dechiffrer                Mode développement : stocke les données EN CLAIR (plus de mot de passe)
 *   node outils/maj-donnees.js --chiffrer                  Rechiffre les données (fin du mode développement)
 *   node outils/maj-donnees.js --restaurer                 Annule la dernière modification (index.html.avant)
 *   Options : --fichier <chemin>  index.html à traiter (défaut : celui du projet)
 *
 * La phrase de passe n'est demandée que si nécessaire (données chiffrées, ou --chiffrer).
 * Elle peut aussi être fournie via la variable d'environnement BRAQ_PHRASE (pour les scripts).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { normaliser, reindexer, compter, enrichissementsDe, ouvrir, enregistrer, structurer } = require('./lib/coffre.js');

function lireArgs() {
  const a = process.argv.slice(2), o = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--exporter') o.exporter = a[++i];
    else if (a[i] === '--ajouter') o.ajouter = a[++i];
    else if (a[i] === '--importer') o.importer = a[++i];
    else if (a[i] === '--dechiffrer') o.dechiffrer = true;
    else if (a[i] === '--chiffrer') o.chiffrer = true;
    else if (a[i] === '--restaurer') o.restaurer = true;
    else if (a[i] === '--fichier') o.fichier = a[++i];
    else { console.error('Argument inconnu :', a[i]); process.exit(1); }
  }
  return o;
}

(async () => {
  const args = lireArgs();
  const fichier = args.fichier || path.join(__dirname, '..', 'index.html');
  const sauvegarde = fichier + '.avant';

  if (args.restaurer) {
    if (!fs.existsSync(sauvegarde)) { console.error('Aucune sauvegarde trouvée (' + sauvegarde + ').'); process.exit(1); }
    fs.copyFileSync(sauvegarde, fichier);
    console.log('Restauré : ' + fichier + ' est revenu à l\'état d\'avant la dernière modification.');
    process.exit(0);
  }
  if (!args.exporter && !args.ajouter && !args.importer && !args.dechiffrer && !args.chiffrer) {
    console.log('Rien à faire. Options : --exporter <f> | --ajouter <f> | --importer <f> | --dechiffrer | --chiffrer | --restaurer [--fichier <index.html>]');
    process.exit(0);
  }

  const coffre = await ouvrir(fichier);
  const { enClair, donnees } = coffre;
  if (enClair) console.log('Source : données EN CLAIR (mode développement).');
  /* les enrichissements (outils/enrichir.js) survivent aux imports : ils sont rattachés
     aux personnes par leur nom et leurs dates, pas par leur numéro */
  let enrichissements = enrichissementsDe(donnees);

  let familles = normaliser(donnees);
  console.log('Données actuelles : ' + familles.map(r => r.n + ' (' + compter(r) + ' pers.)').join(' · '));

  if (args.exporter) {
    fs.writeFileSync(args.exporter, JSON.stringify(donnees, null, 1), 'utf8');
    console.log('Exporté en clair vers ' + args.exporter + ' — pensez à SUPPRIMER ce fichier après usage.');
    process.exit(0);
  }

  if (args.ajouter) {
    const nouvelles = normaliser(JSON.parse(fs.readFileSync(args.ajouter, 'utf8')));
    nouvelles.forEach(r => {
      if (!r.n) { console.error('Racine sans nom (champ n) dans ' + args.ajouter); process.exit(1); }
      console.log('Ajout : ' + r.n + ' (' + compter(r) + ' pers.)');
    });
    familles = familles.concat(nouvelles);
  }
  if (args.importer) {
    const importe = JSON.parse(fs.readFileSync(args.importer, 'utf8'));
    familles = normaliser(importe);
    if (enrichissementsDe(importe)) enrichissements = enrichissementsDe(importe);
    console.log('Remplacement complet par ' + args.importer);
  }

  const total = reindexer(familles); // identifiants uniques + générations recalculées
  const structure = structurer(familles, enrichissements);
  const sortirEnClair = args.dechiffrer || (enClair && !args.chiffrer);
  await enregistrer(fichier, coffre, structure, { enClair: sortirEnClair });
  console.log('Terminé : ' + familles.length + ' famille(s), ' + total + ' personnes.');
  if (sortirEnClair) {
    console.log('⚠ Les données sont stockées EN CLAIR (aucun mot de passe demandé au chargement).');
    console.log('⚠ Ne publiez PAS le site dans cet état — lancez « node outils/maj-donnees.js --chiffrer » avant toute mise en ligne ou commit.');
  } else {
    console.log('index.html rechiffré (nouveau sel/IV) — le mot de passe est de nouveau exigé.');
  }
  console.log('Pour annuler : node outils/maj-donnees.js --restaurer');
})();
