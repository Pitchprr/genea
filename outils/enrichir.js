#!/usr/bin/env node
/*
 * Enrichissement des fiches : recherche, dans des sources publiques, d'informations
 * complémentaires sur les personnes DÉCÉDÉES de l'arbre, et géocodage des lieux des notices.
 *
 * Usage :
 *   node outils/enrichir.js                      Cherche dans toutes les sources et met à jour index.html
 *   node outils/enrichir.js --a-blanc            Cherche et affiche le bilan, sans rien écrire
 *   node outils/enrichir.js --etat               Affiche ce que contient déjà index.html, sans réseau
 *   node outils/enrichir.js --valider            Intègre les rapprochements « probables » que vous avez acceptés
 *   node outils/enrichir.js --purger             Retire tous les enrichissements de index.html
 *
 * Options :
 *   --sources insee,wikidata,geo   Sources à interroger (défaut : toutes)
 *   --famille "Nom"                Limite à une branche : les personnes de ce nom et leur descendance
 *   --personne "Nom"               Limite aux personnes dont le nom contient ces mots
 *   --limite N                     Au plus N personnes par source (pour un essai)
 *   --hors-ligne                   N'utilise que le cache (aucune requête)
 *   --fichier <chemin>             index.html à traiter (défaut : celui du projet)
 *
 * Sources :
 *   insee     Fichier des personnes décédées de l'INSEE (décès depuis 1970), via l'API matchID
 *   wikidata  Wikidata : profession, fonctions, distinctions, résidences, portrait, liens
 *   geo       Coordonnées des lieux des notices (geo.api.gouv.fr, puis OpenStreetMap)
 *
 * Confidentialité :
 *   - seules les personnes décédées (décès connu, ou nées depuis plus de 110 ans) sont recherchées ;
 *     le nom d'une personne vivante n'est jamais envoyé à une source ;
 *   - le cache des réponses et les fichiers de validation restent dans donnees-privees/ (hors git) ;
 *   - les trouvailles sont écrites dans le bloc de données de index.html, chiffré comme le reste.
 *
 * Un rapprochement n'est intégré d'office que s'il est sûr (nom, prénom et une date complète
 * concordent). Les rapprochements seulement probables sont listés dans
 * donnees-privees/enrichissement-a-valider.json : pour chacun, remplacez « "accepter": null »
 * par true (même personne) ou false (homonyme), puis lancez --valider. Vos décisions sont
 * mémorisées dans index.html : elles ne vous seront pas redemandées.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const N = require('./lib/notice.js');
const { normaliser, enrichissementsDe, structurer, ouvrir, enregistrer } = require('./lib/coffre.js');
const { Reseau } = require('./lib/reseau.js');
const E = require('./lib/enrichissement.js');
const insee = require('./lib/sources/insee.js');
const wikidata = require('./lib/sources/wikidata.js');
const geo = require('./lib/sources/geo.js');

const SOURCES = ['insee', 'wikidata', 'geo'];

function lireArgs() {
  const a = process.argv.slice(2), o = { sources: SOURCES.slice() };
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--a-blanc') o.aBlanc = true;
    else if (a[i] === '--etat') o.etat = true;
    else if (a[i] === '--valider') o.valider = true;
    else if (a[i] === '--purger') o.purger = true;
    else if (a[i] === '--hors-ligne') o.horsLigne = true;
    else if (a[i] === '--sources') o.sources = String(a[++i] || '').split(',').map(s => s.trim()).filter(Boolean);
    else if (a[i] === '--famille') o.famille = a[++i];
    else if (a[i] === '--personne') o.personne = a[++i];
    else if (a[i] === '--limite') o.limite = +a[++i];
    else if (a[i] === '--fichier') o.fichier = a[++i];
    else if (a[i] === '--aide' || a[i] === '-h') o.aide = true;
    else { console.error('Argument inconnu : ' + a[i] + ' (voir --aide)'); process.exit(1); }
  }
  const inconnues = o.sources.filter(s => SOURCES.indexOf(s) < 0);
  if (inconnues.length) { console.error('Source inconnue : ' + inconnues.join(', ') + ' — choix : ' + SOURCES.join(', ')); process.exit(1); }
  return o;
}

function afficherBilan(magasin) {
  const b = E.bilan(magasin);
  console.log('  Personnes enrichies : ' + b.personnes
    + Object.keys(b.parSource).map(s => ' · ' + s + ' ' + b.parSource[s]).join(''));
  console.log('  Lieux situés : ' + b.lieux
    + (b.lieuxIncertains ? ' (dont ' + b.lieuxIncertains + ' incertains)' : '')
    + (b.lieuxIntrouvables ? ' · introuvables : ' + b.lieuxIntrouvables : ''));
  if (magasin.date) console.log('  Dernière mise à jour : ' + magasin.date);
}

function progression(titre, i, total) {
  if (!process.stdout.isTTY) { if (i === total || i % 50 === 0) console.log('  ' + titre + ' : ' + i + '/' + total); return; }
  process.stdout.write('\r  ' + titre + ' : ' + i + '/' + total + (i === total ? '\n' : ''));
}

(async () => {
  const args = lireArgs();
  if (args.aide) {
    console.log(fs.readFileSync(__filename, 'utf8').split('*/')[0].replace(/^#!.*\n\/\*\n?/, '').replace(/^ \* ?/gm, ''));
    return;
  }
  const fichier = args.fichier || path.join(__dirname, '..', 'index.html');
  const prive = path.join(path.dirname(fichier), 'donnees-privees');
  const fValidation = path.join(prive, 'enrichissement-a-valider.json');
  const fAttente = path.join(prive, 'enrichissement-en-attente.json');   /* détail des trouvailles à valider */

  const coffre = await ouvrir(fichier);
  const familles = normaliser(coffre.donnees);
  const magasin = E.magasinDe(enrichissementsDe(coffre.donnees));
  const anneeRef = new Date().getFullYear();
  const { personnes } = E.recenser(familles, anneeRef);
  const decedes = personnes.filter(p => p.decede);

  console.log('Arbre : ' + personnes.length + ' personnes, dont ' + decedes.length + ' décédées (seules recherchées) et '
    + (personnes.length - decedes.length) + ' vivantes ou de statut inconnu (jamais recherchées).');

  if (args.etat) { afficherBilan(magasin); return; }

  if (args.purger) {
    await enregistrer(fichier, coffre, structurer(familles, null));
    console.log('Enrichissements retirés de ' + path.basename(fichier) + '. Pour annuler : node outils/maj-donnees.js --restaurer');
    return;
  }

  /* décisions de validation manuelle : { 'cle|source': true/false } */
  const decisions = {};
  let enAttente = [], details = {};
  if (fs.existsSync(fValidation)) {
    try {
      enAttente = JSON.parse(fs.readFileSync(fValidation, 'utf8'));
      enAttente.forEach(d => { decisions[d.cle + '|' + d.source] = d.accepter; });
      if (fs.existsSync(fAttente)) details = JSON.parse(fs.readFileSync(fAttente, 'utf8'));
    } catch (e) { console.error('Fichier de validation illisible (' + fValidation + ') : ' + e.message); process.exit(1); }
  }

  /* écrit les rapprochements encore en attente (ou retire les fichiers s'il n'y en a plus) */
  const ecrireAttente = l => {
    if (!l.length) { [fValidation, fAttente].forEach(f => { if (fs.existsSync(f)) fs.unlinkSync(f); }); return; }
    fs.mkdirSync(prive, { recursive: true });
    const d = {};
    l.forEach(x => { const k = x.cle + '|' + x.source; if (details[k]) d[k] = details[k]; });
    fs.writeFileSync(fValidation, JSON.stringify(l, null, 1), 'utf8');
    fs.writeFileSync(fAttente, JSON.stringify(d), 'utf8');
    console.log('\n' + l.length + ' rapprochement(s) probable(s) à valider dans ' + path.relative(process.cwd(), fValidation)
      + '\n  → pour chacun, remplacez « "accepter": null » par true (c\'est bien la même personne) ou false (homonyme),'
      + '\n    puis lancez : node outils/enrichir.js --valider');
  };

  /* --valider : applique les décisions, sans aucune recherche */
  if (args.valider) {
    const connues = new Set(decedes.filter(p => !p.ambigu).map(p => p.cle));
    let oui = 0, non = 0;
    const reste = enAttente.filter(x => {
      const k = x.cle + '|' + x.source;
      if (!connues.has(x.cle)) return false;                /* personne sortie de l'arbre */
      if (x.accepter === false) { magasin.refus[k] = 1; E.retirer(magasin, x.cle, x.source); non++; return false; }
      if (x.accepter !== true) return true;
      if (!details[k]) { console.log('  ⚠ ' + x.dans_l_arbre + ' : détail absent, relancez une recherche.'); return true; }
      E.ranger(magasin, x.cle, x.source, Object.assign({}, details[k], { confiance: 'valide' }));
      delete magasin.refus[k]; oui++;
      return false;
    });
    console.log('Validation : ' + oui + ' accepté(s), ' + non + ' refusé(s), ' + reste.length + ' encore en attente.');
    if (args.aBlanc) { console.log('Essai à blanc : rien n\'a été écrit.'); return; }
    if (oui || non) {
      magasin.date = new Date().toISOString().slice(0, 10);
      await enregistrer(fichier, coffre, structurer(familles, magasin));
      console.log(path.basename(fichier) + ' mis à jour. Pour annuler : node outils/maj-donnees.js --restaurer');
    }
    ecrireAttente(reste);
    return;
  }

  const reseau = new Reseau({ dossier: path.join(prive, 'cache-enrichissement'),
    horsLigne: args.horsLigne, journal: m => console.log('    ⚠ ' + m) });

  /* sélection des personnes à rechercher */
  let cibles = decedes.filter(p => !p.ambigu);
  let portee = personnes;          /* personnes dont les lieux sont à situer */
  if (args.famille) {
    const cles = E.branche(familles, args.famille);
    if (!cles.size) {
      console.error('Aucune personne de ce nom : ' + args.famille + '. Descendances de l\'arbre : ' + familles.map(f => f.n).join(' · '));
      process.exit(1);
    }
    portee = personnes.filter(p => cles.has(p.cle));
    cibles = cibles.filter(p => cles.has(p.cle));
    console.log('Branche « ' + args.famille + ' » : ' + portee.length + ' personnes, dont ' + cibles.length + ' à rechercher.');
  }
  if (args.personne) {
    const m = N.mots(args.personne).split(' ');
    const concerne = p => m.every(w => (' ' + N.mots(p.nomComplet) + ' ').indexOf(' ' + w + ' ') > -1);
    cibles = cibles.filter(concerne);
    portee = portee.filter(concerne);
  }
  const ambigus = decedes.filter(p => p.ambigu).length;
  if (ambigus) console.log('  ' + ambigus + ' personne(s) écartée(s) : homonymes aux mêmes années, indiscernables.');

  /*
   * Sort d'une trouvaille. Les décisions prises à la main (acceptée, refusée) sont gardées dans
   * le magasin lui-même : elles suivent index.html et ne sont jamais redemandées.
   */
  const aValider = [];
  const noter = (p, source, t) => {
    const k = p.cle + '|' + source;
    const dejaValide = magasin.pers[p.cle] && magasin.pers[p.cle].s[source] && magasin.pers[p.cle].s[source].c === 'valide';
    if (t.confiance === 'sur' || decisions[k] === true || (dejaValide && decisions[k] !== false)) {
      if (t.confiance !== 'sur') t.confiance = 'valide';
      E.ranger(magasin, p.cle, source, t);
      delete magasin.refus[k];
      return 'integre';
    }
    E.retirer(magasin, p.cle, source);
    if (decisions[k] === false) magasin.refus[k] = 1;
    if (magasin.refus[k]) return 'refus';
    details[k] = t;
    aValider.push({ cle: p.cle, source, dans_l_arbre: p.nomComplet
      + ' (° ' + (N.dateTexte(p.naissance) || '?') + ' † ' + (N.dateTexte(p.deces) || '?') + ')',
      dans_la_source: t.resume, lien: t.src && t.src[0] ? t.src[0].u : '', accepter: null });
    return 'attente';
  };
  const stats = {};
  const compter = (s, k) => { stats[s] = stats[s] || { cherche: 0, integre: 0, attente: 0, refus: 0, introuvable: 0, echec: 0 }; stats[s][k]++; };

  /* 1. fichier des décès INSEE */
  const fichesWikidata = {};   /* fiches Wikidata désignées par l'INSEE */
  if (args.sources.indexOf('insee') > -1) {
    let l = cibles.filter(insee.concerne);
    if (args.limite) l = l.slice(0, args.limite);
    console.log('\nFichier des décès INSEE — ' + l.length + ' personnes concernées (décès depuis 1970).');
    for (let i = 0; i < l.length; i++) {
      const p = l[i], r = await insee.chercher(reseau, p);
      compter('insee', 'cherche');
      if (r.echec) compter('insee', 'echec');
      else if (r.trouve) {
        const sort = noter(p, 'insee', r.trouve);
        compter('insee', sort);
        if (sort === 'integre' && r.trouve.wikidata) fichesWikidata[p.cle] = r.trouve.wikidata;
      } else E.retirer(magasin, p.cle, 'insee');
      progression('recherche', i + 1, l.length);
    }
  }

  /* 2. Wikidata, par lots */
  if (args.sources.indexOf('wikidata') > -1) {
    let l = cibles.filter(wikidata.concerne);
    if (args.limite) l = l.slice(0, args.limite);
    console.log('\nWikidata — ' + l.length + ' personnes concernées.');
    for (let i = 0; i < l.length; i += wikidata.LOT) {
      const lot = l.slice(i, i + wikidata.LOT), connus = {};
      lot.forEach(p => { if (fichesWikidata[p.cle]) connus[p.cle] = fichesWikidata[p.cle]; });
      const r = await wikidata.chercherLot(reseau, lot, connus);
      lot.forEach(p => {
        compter('wikidata', 'cherche');
        if (r === null) return compter('wikidata', 'echec');
        if (r[p.cle]) compter('wikidata', noter(p, 'wikidata', r[p.cle]));
        else E.retirer(magasin, p.cle, 'wikidata');
      });
      progression('recherche', Math.min(i + wikidata.LOT, l.length), l.length);
    }
  }

  /* 3. géocodage des lieux — tous les lieux des notices, plus ceux des trouvailles */
  if (args.sources.indexOf('geo') > -1) {
    const tous = new Set(), dedans = new Set(portee.map(p => p.cle));
    portee.forEach(p => p.lieux.forEach(l => tous.add(l)));
    Object.keys(magasin.pers).filter(cle => dedans.has(cle)).forEach(cle => Object.keys(magasin.pers[cle].s).forEach(s =>
      (magasin.pers[cle].s[s].ev || []).forEach(e => { if (e.lieu) tous.add(e.lieu); })));
    const parCle = {};
    tous.forEach(t => { const k = N.cleLieu(t); if (k && !(k in parCle)) parCle[k] = t; });
    let l = Object.keys(parCle).filter(k => magasin.lieux[k] === undefined);
    if (args.limite) l = l.slice(0, args.limite);
    console.log('\nLieux — ' + Object.keys(parCle).length + ' lieux distincts, ' + l.length + ' à situer.');
    for (let i = 0; i < l.length; i++) {
      const c = await geo.geocoder(reseau, parCle[l[i]]);
      compter('geo', 'cherche');
      if (c === undefined) compter('geo', 'echec');
      else { magasin.lieux[l[i]] = c || 0; compter('geo', c ? 'integre' : 'introuvable'); }
      progression('géocodage', i + 1, l.length);
    }
  }

  const elagues = E.elaguer(magasin, personnes);
  magasin.date = new Date().toISOString().slice(0, 10);

  console.log('\nBilan de ce passage');
  Object.keys(stats).forEach(s => {
    const x = stats[s];
    console.log('  ' + s + ' : ' + x.cherche + ' recherches, ' + x.integre + ' intégrées'
      + (x.introuvable ? ', ' + x.introuvable + ' introuvables' : '')
      + (x.attente ? ', ' + x.attente + ' à valider' : '')
      + (x.refus ? ', ' + x.refus + ' déjà écartées par vous' : '')
      + (x.echec ? ', ' + x.echec + ' sans réponse de la source (à relancer)' : ''));
  });
  console.log('  Requêtes : ' + reseau.compte.reseau + ' sur le réseau, ' + reseau.compte.cache + ' servies par le cache.');
  if (elagues) console.log('  ' + elagues + ' fiche(s) enrichie(s) retirée(s) : personne absente de l\'arbre ou non décédée.');
  console.log('\nContenu après ce passage');
  afficherBilan(magasin);

  if (args.aBlanc) {
    console.log('\nEssai à blanc : rien n\'a été écrit.');
    if (aValider.length) console.log(aValider.length + ' rapprochement(s) probable(s) seraient à valider.');
    return;
  }
  const vide = !Object.keys(magasin.pers).length && !Object.keys(magasin.lieux).length && !Object.keys(magasin.refus).length;
  const r = await enregistrer(fichier, coffre, structurer(familles, vide ? null : magasin));
  console.log('\n' + path.basename(fichier) + ' mis à jour' + (r.enClair ? ' (données EN CLAIR : chiffrez avant tout commit).' : ' et rechiffré.')
    + '\nPour annuler : node outils/maj-donnees.js --restaurer');
  /* les attentes d'un passage précédent, hors de celui-ci, sont conservées */
  const traitees = new Set(cibles.map(p => p.cle));
  ecrireAttente(enAttente.filter(x => !traitees.has(x.cle) || args.sources.indexOf(x.source) < 0
    || (!magasin.refus[x.cle + '|' + x.source] && !(magasin.pers[x.cle] && magasin.pers[x.cle].s[x.source])
      && !aValider.some(y => y.cle === x.cle && y.source === x.source))).concat(aValider));
})();
