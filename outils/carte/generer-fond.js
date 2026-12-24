#!/usr/bin/env node
/*
 * Fabrique le fond de carte embarqué dans index.html (outils/carte/fond.json) à partir de
 * Natural Earth (domaine public), distribué par le paquet npm « world-atlas ».
 * À relancer seulement pour changer la précision ou l'emprise du fond :
 *
 *   npm pack world-atlas && tar xzf world-atlas-*.tgz
 *   node outils/carte/generer-fond.js package/
 *   node outils/integrer-lib.js
 *
 * Deux couches : l'Europe et le pourtour méditerranéen en détail, le monde en simplifié.
 * Chaque tracé est une suite d'entiers : x0, y0 puis les écarts successifs (dx, dy),
 * en centièmes (Europe) ou dixièmes (monde) de degré.
 */
'use strict';
const fs = require('fs');
const path = require('path');

function decoder(topo) {
  const { scale: s, translate: t } = topo.transform;
  return topo.arcs.map(arc => { let x = 0, y = 0; return arc.map(p => { x += p[0]; y += p[1]; return [x * s[0] + t[0], y * s[1] + t[1]]; }); });
}
function anneau(arcs, idx) {
  let r = [];
  idx.forEach(i => { const a = i < 0 ? arcs[~i].slice().reverse() : arcs[i]; r = r.concat(r.length ? a.slice(1) : a); });
  return r;
}
function anneauxDe(topo, arcs, objet) {
  const r = [];
  const geo = g => {
    if (g.type === 'GeometryCollection') g.geometries.forEach(geo);
    else if (g.type === 'Polygon') g.arcs.forEach(a => r.push(anneau(arcs, a)));
    else if (g.type === 'MultiPolygon') g.arcs.forEach(p => p.forEach(a => r.push(anneau(arcs, a))));
  };
  geo(topo.objects[objet]);
  return r;
}
/* frontières : les arcs partagés par deux pays */
function frontieres(topo, arcs) {
  const n = {};
  const voir = a => a.forEach(i => { const k = i < 0 ? ~i : i; n[k] = (n[k] || 0) + 1; });
  topo.objects.countries.geometries.forEach(g => {
    if (g.type === 'Polygon') g.arcs.forEach(voir);
    else if (g.type === 'MultiPolygon') g.arcs.forEach(p => p.forEach(voir));
  });
  return Object.keys(n).filter(k => n[k] > 1).map(k => arcs[k]);
}
/* découpe d'un polygone par un rectangle (Sutherland–Hodgman) */
function decouper(pts, b) {
  const bords = [
    [p => p[0] >= b[0], (p, q) => [b[0], p[1] + (q[1] - p[1]) * (b[0] - p[0]) / (q[0] - p[0])]],
    [p => p[0] <= b[2], (p, q) => [b[2], p[1] + (q[1] - p[1]) * (b[2] - p[0]) / (q[0] - p[0])]],
    [p => p[1] >= b[1], (p, q) => [p[0] + (q[0] - p[0]) * (b[1] - p[1]) / (q[1] - p[1]), b[1]]],
    [p => p[1] <= b[3], (p, q) => [p[0] + (q[0] - p[0]) * (b[3] - p[1]) / (q[1] - p[1]), b[3]]]
  ];
  let r = pts;
  bords.forEach(([dedans, croise]) => {
    const e = r; r = [];
    for (let i = 0; i < e.length; i++) {
      const p = e[i], q = e[(i + 1) % e.length];
      if (dedans(p)) { r.push(p); if (!dedans(q)) r.push(croise(p, q)); }
      else if (dedans(q)) r.push(croise(p, q));
    }
  });
  return r;
}
/* tronçons d'une ligne situés dans le rectangle */
function troncons(pts, b) {
  const r = []; let cur = [];
  pts.forEach(p => {
    if (p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3]) cur.push(p);
    else { if (cur.length > 1) r.push(cur); cur = []; }
  });
  if (cur.length > 1) r.push(cur);
  return r;
}
/* simplification de Douglas–Peucker */
function simplifier(pts, tol) {
  if (pts.length < 3) return pts;
  const garde = new Uint8Array(pts.length); garde[0] = garde[pts.length - 1] = 1;
  const pile = [[0, pts.length - 1]];
  while (pile.length) {
    const [a, b] = pile.pop(); let max = 0, im = -1;
    const [x1, y1] = pts[a], [x2, y2] = pts[b], dx = x2 - x1, dy = y2 - y1, l = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) {
      const t = l ? Math.max(0, Math.min(1, ((pts[i][0] - x1) * dx + (pts[i][1] - y1) * dy) / l)) : 0;
      const d = Math.hypot(pts[i][0] - x1 - t * dx, pts[i][1] - y1 - t * dy);
      if (d > max) { max = d; im = i; }
    }
    if (max > tol && im > 0) { garde[im] = 1; pile.push([a, im], [im, b]); }
  }
  return pts.filter((_, i) => garde[i]);
}
function aire(pts) { let s = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; s += p[0] * q[1] - q[0] * p[1]; } return Math.abs(s) / 2; }
function coder(pts, k) {
  const r = []; let px = 0, py = 0;
  pts.forEach((p, i) => {
    const x = Math.round(p[0] * k), y = Math.round(p[1] * k);
    if (i && x === px && y === py) return;
    r.push(i ? x - px : x, i ? y - py : y); px = x; py = y;
  });
  return r;
}
function couche(dossier, taille, emprise, tol, k, aireMin) {
  const terres = JSON.parse(fs.readFileSync(path.join(dossier, 'land-' + taille + '.json'), 'utf8'));
  const pays = JSON.parse(fs.readFileSync(path.join(dossier, 'countries-' + taille + '.json'), 'utf8'));
  const t = anneauxDe(terres, decoder(terres), 'land')
    .map(a => emprise ? decouper(a, emprise) : a).filter(a => a.length > 3 && aire(a) >= aireMin)
    .map(a => coder(simplifier(a.concat([a[0]]), tol), k)).filter(a => a.length >= 8);
  let f = frontieres(pays, decoder(pays));
  if (emprise) f = [].concat(...f.map(l => troncons(l, emprise)));
  f = f.map(l => coder(simplifier(l, tol), k)).filter(l => l.length >= 4);
  const c = { k, t, f };
  if (emprise) c.b = emprise;
  return c;
}

const dossier = process.argv[2];
if (!dossier) { console.error('Usage : node outils/carte/generer-fond.js <dossier du paquet world-atlas>'); process.exit(1); }
const fond = {
  e: couche(dossier, '50m', [-13, 33, 33, 62], 0.035, 100, 0.012),
  m: couche(dossier, '110m', null, 0.25, 10, 0.6)
};
const sortie = path.join(__dirname, 'fond.json');
fs.writeFileSync(sortie, JSON.stringify(fond), 'utf8');
console.log('Écrit ' + sortie + ' : ' + fs.statSync(sortie).size + ' octets — Europe ' + fond.e.t.length + ' terres, '
  + fond.e.f.length + ' frontières ; monde ' + fond.m.t.length + ' terres, ' + fond.m.f.length + ' frontières.');
