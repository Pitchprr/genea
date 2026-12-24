/*
 * Géocodage des lieux cités dans les notices, pour la carte des fiches.
 *   - communes françaises : API Découpage administratif de l'État (geo.api.gouv.fr) ;
 *   - le reste : Nominatim (OpenStreetMap), une requête par seconde au plus.
 * Seuls des noms de lieux sont envoyés, jamais de noms de personnes.
 *
 * Rend [lat, lon] ou [lat, lon, 1] quand la localisation est incertaine
 * (plusieurs communes du même nom sans département pour trancher).
 */
'use strict';
const N = require('../notice.js');

const NON_LIEU = /^(en mer|au front|aux armees|sur le front|inconnu|lieu inconnu)\b/;
const PAYS_FR = /^(france|fr)$/;

/* « château de Brézé » → « Brézé » ; « Paris 8e » → « Paris » */
function nomCommune(nom) {
  return nom
    .replace(/^(ch[aâ]teau|manoir|domaine|abbaye|paroisse|hameau|ferme|lieu-dit|cimeti[eè]re|[eé]glise|chapelle|couvent|h[oô]pital|clinique)\s+(?:(?:saint|sainte|notre)[- ][A-Za-zÀ-ÿ-]+\s+)?(?:de la|de l['’]|du|des|de|d['’])\s*/i, '')
    .replace(/\s+(\d{1,2}|[IVX]{1,5})\s*(er|e|[eè]me)?(\s+arrondissement)?$/i, '')
    .replace(/\s+\d{5}$/, '')
    .trim();
}

async function communeFrancaise(reseau, nom, indice) {
  const rep = await reseau.json('https://geo.api.gouv.fr/communes?nom=' + encodeURIComponent(nom)
    + '&fields=nom,code,codeDepartement,departement,centre,population&boost=population&limit=15', { pause: 120 });
  if (!rep || !rep.length) return rep === null ? undefined : null;
  const cible = N.mots(nom);
  let c = rep.filter(x => N.mots(x.nom) === cible && x.centre);
  if (!c.length) return null;
  const ind = N.mots(indice);
  if (ind) {
    const parDep = c.filter(x => {
      const dep = x.departement ? N.mots(x.departement.nom) : '';
      return (dep && (' ' + ind + ' ').indexOf(' ' + dep + ' ') > -1)
        || (' ' + ind + ' ').indexOf(' ' + String(x.codeDepartement).toLowerCase() + ' ') > -1
        || new RegExp('\\b' + x.codeDepartement + '\\d{3}\\b').test(indice);
    });
    if (parDep.length) {
      const x = parDep.sort((a, b) => (b.population || 0) - (a.population || 0))[0];
      return [+x.centre.coordinates[1].toFixed(4), +x.centre.coordinates[0].toFixed(4)];
    }
    if (!ind.split(' ').some(w => PAYS_FR.test(w))) return null;   /* indice étranger ou inconnu */
  }
  c.sort((a, b) => (b.population || 0) - (a.population || 0));
  const p = [+c[0].centre.coordinates[1].toFixed(4), +c[0].centre.coordinates[0].toFixed(4)];
  /* homonymes sans indice : la plus peuplée, signalée incertaine sauf si elle domine nettement */
  if (c.length > 1 && !((c[0].population || 0) >= 10 * (c[1].population || 1))) p.push(1);
  return p;
}

async function nominatim(reseau, nom, indice) {
  const rep = await reseau.json('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=fr&q='
    + encodeURIComponent(indice ? nom + ', ' + indice : nom), { pause: 1100 });
  if (rep === null) return undefined;
  if (!rep.length) return null;
  const p = [+(+rep[0].lat).toFixed(4), +(+rep[0].lon).toFixed(4)];
  if (!indice) p.push(1);
  return p;
}

/* rend les coordonnées, null (introuvable) ou undefined (source muette : à retenter) */
async function geocoder(reseau, texte) {
  const d = N.decomposerLieu(texte);
  if (!d.nom || NON_LIEU.test(N.mots(d.nom))) return null;
  const nom = nomCommune(d.nom);
  if (!nom) return null;
  const fr = await communeFrancaise(reseau, nom, d.indice);
  if (fr) return fr;
  const osm = await nominatim(reseau, nom, d.indice);
  if (osm === undefined && fr === undefined) return undefined;
  return osm || null;
}

module.exports = { geocoder, nomCommune };
