/*
 * Coffre des données : lecture, déchiffrement et réécriture du bloc de données de index.html.
 * Partagé par maj-donnees.js et enrichir.js.
 */
'use strict';
const fs = require('fs');
const { webcrypto: wc } = require('crypto');

/* saisie masquée : lecture directe des touches, une étoile par caractère réellement tapé */
function demanderUneFois(invite) {
  return new Promise(res => {
    const entree = process.stdin;
    if (!entree.isTTY) {   /* entrée redirigée (script) : lecture simple */
      const rl = require('readline').createInterface({ input: entree, output: process.stdout });
      process.stdout.write(invite);
      rl.question('', r => { rl.close(); res(r); });
      return;
    }
    process.stdout.write(invite);
    const etaitBrut = entree.isRaw;
    entree.setRawMode(true);
    entree.resume();
    entree.setEncoding('utf8');
    let saisie = '';
    const surTouche = t => {
      for (const c of t) {
        if (c === '\r' || c === '\n') {              /* validation */
          entree.removeListener('data', surTouche);
          entree.setRawMode(etaitBrut || false);
          entree.pause();
          process.stdout.write('\n');
          return res(saisie);
        }
        if (c === '\u0003') {                         /* Ctrl+C */
          entree.setRawMode(etaitBrut || false);
          process.stdout.write('\n');
          process.exit(130);
        }
        if (c === '\u007f' || c === '\b') {           /* effacement */
          if (saisie.length) { saisie = saisie.slice(0, -1); process.stdout.write('\b \b'); }
          continue;
        }
        if (c < ' ') continue;                        /* touches de contrôle ignorées */
        saisie += c;
        process.stdout.write('*');
      }
    };
    entree.on('data', surTouche);
  });
}
async function demanderPhrase(confirmer) {
  if (process.env.BRAQ_PHRASE) return process.env.BRAQ_PHRASE;
  for (let essai = 1; essai <= 3; essai++) {
    const p1 = await demanderUneFois('Phrase de passe : ');
    if (!p1) { console.error('  Phrase vide — recommencez.\n'); continue; }
    if (!confirmer) return p1;
    const p2 = await demanderUneFois('Confirmez la phrase : ');
    if (p1 === p2) return p1;
    console.error('  Les deux saisies diffèrent'
      + (essai < 3 ? ' — recommencez.\n' : ' — abandon après 3 tentatives.'));
  }
  process.exit(1);
}

const b64 = buf => Buffer.from(buf).toString('base64');
const deb64 = s => new Uint8Array(Buffer.from(s, 'base64'));

async function clef(phrase, sel, iterations, usages) {
  const km = await wc.subtle.importKey('raw', Buffer.from(phrase, 'utf8'), 'PBKDF2', false, ['deriveKey']);
  return wc.subtle.deriveKey({ name: 'PBKDF2', salt: sel, iterations, hash: 'SHA-256' },
    km, { name: 'AES-GCM', length: 256 }, false, usages);
}

function extraireBloc(html) {
  const m = html.match(/<script id="data" type="application\/octet-stream">([\s\S]*?)<\/script>/);
  if (!m) { console.error('Bloc de données introuvable dans index.html'); process.exit(1); }
  return m[1];
}

async function chiffrer(objet, phrase, iterations) {
  const sel = wc.getRandomValues(new Uint8Array(16));
  const iv = wc.getRandomValues(new Uint8Array(12));
  const k = await clef(phrase, sel, iterations, ['encrypt']);
  const c = await wc.subtle.encrypt({ name: 'AES-GCM', iv }, k, Buffer.from(JSON.stringify(objet), 'utf8'));
  return JSON.stringify({ s: b64(sel), v: b64(iv), c: b64(c), i: iterations });
}

/* — manipulation de l'arbre — */
function enfantsDe(n) {
  const r = [];
  (n.u || []).forEach(u => (u.c || []).forEach(c => r.push(c)));
  (n.c || []).forEach(c => r.push(c));
  return r;
}
function parcourir(n, fn, prof) {
  fn(n, prof || 0);
  enfantsDe(n).forEach(c => parcourir(c, fn, (prof || 0) + 1));
}
function normaliser(d) {
  if (Array.isArray(d)) return d;
  if (d.familles) return d.familles;
  return [d];
}
function reindexer(familles) {
  let id = 1, total = 0;
  familles.forEach(r => parcourir(r, (n, prof) => { n.i = id++; n.g = prof; total++; }));
  return total;
}
function compter(r) { let c = 0; parcourir(r, () => c++); return c; }


/* enrichissements conservés à côté des familles (voir outils/enrichir.js) */
function enrichissementsDe(d) {
  return (d && !Array.isArray(d) && d.enrichissements) || null;
}
/* forme écrite dans index.html : une racine seule, ou { familles, enrichissements } */
function structurer(familles, enrichissements) {
  if (enrichissements) return { familles, enrichissements };
  return familles.length === 1 ? familles[0] : { familles };
}

/* lit index.html et rend les données en clair (demande la phrase si elles sont chiffrées) */
async function ouvrir(fichier) {
  const html = fs.readFileSync(fichier, 'utf8');
  const D = JSON.parse(extraireBloc(html));
  const enClair = !D.c;
  let phrase = null, donnees;
  if (enClair) {
    donnees = D.clair;
  } else {
    phrase = await demanderPhrase(false);
    const k = await clef(phrase, deb64(D.s), D.i, ['decrypt']);
    let clair;
    try {
      clair = await wc.subtle.decrypt({ name: 'AES-GCM', iv: deb64(D.v) }, k, deb64(D.c));
    } catch (e) {
      console.error('Phrase de passe incorrecte (ou données corrompues).');
      process.exit(1);
    }
    donnees = JSON.parse(Buffer.from(clair).toString('utf8'));
  }
  return { html, D, enClair, phrase, donnees, iterations: D.i || 310000 };
}

/* réécrit le bloc de données ; une copie de l'état précédent est gardée dans <fichier>.avant */
async function enregistrer(fichier, coffre, structure, options) {
  const o = options || {};
  const sortirEnClair = o.enClair !== undefined ? o.enClair : coffre.enClair;
  let bloc, phrase = coffre.phrase;
  if (sortirEnClair) {
    bloc = JSON.stringify({ clair: structure, i: coffre.iterations });
  } else {
    if (!phrase) phrase = await demanderPhrase(true);
    bloc = await chiffrer(structure, phrase, coffre.iterations);
  }
  const html2 = coffre.html.replace(/(<script id="data" type="application\/octet-stream">)[\s\S]*?(<\/script>)/,
    (_, a, b) => a + bloc + b);
  fs.copyFileSync(fichier, fichier + '.avant');
  fs.writeFileSync(fichier, html2, 'utf8');
  return { enClair: sortirEnClair };
}

module.exports = { demanderPhrase, extraireBloc, chiffrer, enfantsDe, parcourir, normaliser,
  reindexer, compter, enrichissementsDe, structurer, ouvrir, enregistrer };
