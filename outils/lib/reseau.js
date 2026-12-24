/*
 * Accès réseau des outils d'enrichissement : cache sur disque, débit limité par site,
 * reprises sur erreur passagère. Aucune dépendance (fetch de Node ≥ 18).
 *
 * Le cache vit dans donnees-privees/ (hors dépôt git) : les requêtes contiennent
 * des noms de personnes de l'arbre.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/* identifiant volontairement neutre : ni nom de famille, ni nom du projet */
const AGENT = 'outil-genealogie-local/1.0';
const attendre = ms => new Promise(r => setTimeout(r, ms));

class Reseau {
  /* options : dossier (cache), horsLigne (ne lit que le cache), journal (fonction) */
  constructor(options) {
    const o = options || {};
    this.dossier = o.dossier || null;
    this.horsLigne = !!o.horsLigne;
    this.journal = o.journal || (() => {});
    this.dernier = {};          /* dernier appel par site */
    this.compte = { reseau: 0, cache: 0, echecs: 0 };
    if (this.dossier) fs.mkdirSync(this.dossier, { recursive: true });
  }
  cheminCache(url) {
    return path.join(this.dossier, crypto.createHash('sha1').update(url).digest('hex') + '.json');
  }
  /*
   * Rend le JSON de l'URL, ou null si la source ne répond pas (l'échec n'est pas mis en cache :
   * la personne sera retentée au prochain passage).
   * options : pause (ms entre deux appels au même site), entetes, essais
   */
  async json(url, options) {
    const o = options || {};
    if (this.dossier) {
      const f = this.cheminCache(url);
      if (fs.existsSync(f)) {
        try { this.compte.cache++; return JSON.parse(fs.readFileSync(f, 'utf8')).c; } catch (e) { /* cache illisible : on refait */ }
      }
    }
    if (this.horsLigne) return null;
    const site = new URL(url).host;
    const essais = o.essais || 4;
    for (let n = 1; n <= essais; n++) {
      const depuis = Date.now() - (this.dernier[site] || 0);
      const pause = o.pause || 1000;
      if (depuis < pause) await attendre(pause - depuis);
      this.dernier[site] = Date.now();
      try {
        const rep = await fetch(url, {
          headers: Object.assign({ 'User-Agent': AGENT, Accept: 'application/json' }, o.entetes || {}),
          signal: AbortSignal.timeout(o.delaiMax || 45000)
        });
        if (rep.status === 429 || rep.status >= 500) {
          const ra = +rep.headers.get('retry-after') || 0;
          await attendre(Math.min(60000, Math.max(ra * 1000, 2000 * n * n)));
          continue;
        }
        if (!rep.ok) { this.compte.echecs++; this.journal(site + ' : réponse ' + rep.status); return null; }
        const c = await rep.json();
        this.compte.reseau++;
        if (this.dossier) fs.writeFileSync(this.cheminCache(url), JSON.stringify({ u: url, t: new Date().toISOString(), c }), 'utf8');
        return c;
      } catch (e) {
        if (n === essais) { this.compte.echecs++; this.journal(site + ' : ' + (e.cause && e.cause.code || e.name || e.message)); return null; }
        await attendre(1500 * n);
      }
    }
    this.compte.echecs++;
    this.journal(site + ' : trop de refus, abandon pour cette requête');
    return null;
  }
}

module.exports = { Reseau, AGENT };
