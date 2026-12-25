// World: themed ground, waypoint roads (one or more), build plots, spawn portals, base, decor.
import * as THREE from 'three';
import { boxG, cylG, METAL } from './shapes.js';
import { liteKey } from './lite.js';
import { mergeStatic, referenced } from './merge.js';
import { cardMaterial, cardDepth, crownG, firG, palmG, grassG, rockG } from './flora.js';
import { groundMaterial, roadTexture, roadStrip, shadeByHeight, buildClouds, buildMountains, padTexture, swirlTexture } from './surface.js';

export const ROAD_WIDTH = 3.2;
const COARSE = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
const ROUGH = { STANDARD: '', SURF: 4 }, STONE = { STANDARD: '', SURF: 3 };   // surface shaders, see lite.js
const SAMPLES = 400;

export function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Arc-length parameterised polyline built from sequential waypoint nodes. */
class RoadPath {
  constructor(nodes) {
    this.curve = new THREE.CatmullRomCurve3(nodes.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
    this.pts = this.curve.getSpacedPoints(SAMPLES);
    this.cum = [0];
    for (let i = 1; i < this.pts.length; i++) {
      this.cum.push(this.cum[i - 1] + this.pts[i].distanceTo(this.pts[i - 1]));
    }
    this.length = this.cum[this.cum.length - 1];
  }
  /** Position (and unit tangent) at arc length s. */
  sample(s, outPos, outTan) {
    const { pts, cum } = this;
    s = Math.min(Math.max(s, 0), this.length);
    let lo = 0, hi = pts.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= s) lo = mid; else hi = mid;
    }
    const seg = cum[hi] - cum[lo] || 1;
    outPos.lerpVectors(pts[lo], pts[hi], (s - cum[lo]) / seg);
    if (outTan) outTan.subVectors(pts[hi], pts[lo]).normalize();
    return outPos;
  }
  distanceTo(x, z) {
    let best = Infinity;
    for (let i = 0; i < this.pts.length; i += 2) {
      const p = this.pts[i];
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  }
}

const hillY = (x, z) => {
  const r = Math.hypot(x, z * 1.3);
  if (r <= 44) return 0;
  const k = r - 44;
  return k * 0.32 + Math.sin(x * 0.21) * Math.cos(z * 0.17) * Math.min(k, 8) * 0.45;
};

function ribbon(path, columns, y) {
  const n = path.pts.length;
  const cols = columns.length;
  const pos = new Float32Array(n * cols * 3);
  const col = new Float32Array(n * cols * 3);
  const tan = new THREE.Vector3();
  const c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const a = path.pts[Math.max(0, i - 1)], b = path.pts[Math.min(n - 1, i + 1)];
    tan.subVectors(b, a).normalize();
    const nx = -tan.z, nz = tan.x;
    const p = path.pts[i];
    for (let j = 0; j < cols; j++) {
      const k = (i * cols + j) * 3;
      pos[k] = p.x + nx * columns[j].off;
      pos[k + 1] = y;
      pos[k + 2] = p.z + nz * columns[j].off;
      c.set(columns[j].color);
      const jitter = 0.94 + 0.06 * Math.sin(i * 0.9 + j * 2.1);
      col[k] = c.r * jitter; col[k + 1] = c.g * jitter; col[k + 2] = c.b * jitter;
    }
  }
  const idx = [];
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < cols - 1; j++) {
      const a = i * cols + j, b = a + 1, d = a + cols, e = d + 1;
      idx.push(a, b, d, b, e, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function buildGround(roadDist, theme) {
  const g = new THREE.PlaneGeometry(190, 190, 100, 100);
  g.rotateX(-Math.PI / 2);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, g.attributes.position.getX(i) / 7, g.attributes.position.getZ(i) / 7);
  const pos = g.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const A = new THREE.Color(theme.groundA), B = new THREE.Color(theme.groundB);
  const dirt = new THREE.Color(theme.edge), hill = new THREE.Color(theme.hill);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const y = hillY(x, z);
    pos.setY(i, y);
    const n = 0.5 + 0.5 * Math.sin(x * 0.37 + Math.cos(z * 0.23) * 2.1) * Math.cos(z * 0.29 - x * 0.07);
    c.copy(A).lerp(B, n);
    // bare, dry patches break up the lawn
    const b = Math.sin(x * 0.21 + 1.3) * Math.sin(z * 0.27 + x * 0.11) + 0.5 * Math.sin(x * 0.63 + z * 0.41) * Math.sin(z * 0.57 - 1);
    if (b > 0.35) c.lerp(dirt, Math.min(0.5, (b - 0.35) * 0.75));
    const d = roadDist(x, z);
    // worn verge that melts into the field
    if (d < 4.6) { const k = 1 - Math.max(0, d - 1.4) / 3.2; c.lerp(dirt, 0.62 * k * k * (3 - 2 * k)); }
    if (y > 2) c.lerp(hill, Math.min(1, (y - 2) / 10));
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, groundMaterial(theme));
  mesh.renderOrder = 0.5;      // after the other solid things: pixels they cover are not shaded twice
  mesh.receiveShadow = true;
  return mesh;
}

function buildPlots(paths, roadDist, basePos) {
  const plots = [];
  const tan = new THREE.Vector3();
  const p = new THREE.Vector3();
  const max = paths.length > 1 ? 14 : 12;
  const ts = [0.06, 0.12, 0.18, 0.24, 0.3, 0.36, 0.42, 0.48, 0.54, 0.6, 0.66, 0.72, 0.78, 0.84, 0.9, 0.95];
  let k = 0;
  for (const t of ts) {
    for (const path of paths) {
      if (plots.length >= max) return plots;
      k++;
      path.sample(t * path.length, p, tan);
      const nx = -tan.z, nz = tan.x;
      const sides = k % 2 ? [1, -1] : [-1, 1];
      let placed = false;
      for (const side of sides) {
        for (const off of [5.2, 6.2]) {
          const x = p.x + nx * side * off, z = p.z + nz * side * off;
          if (roadDist(x, z) < 4.3) continue;
          if (Math.abs(x) > 29 || Math.abs(z) > 20) continue;
          if (paths.some((q) => Math.hypot(x - q.pts[0].x, z - q.pts[0].z) < 6)) continue;
          if (Math.hypot(x - basePos.x, z - basePos.z) < 7) continue;
          if (plots.some((q) => Math.hypot(q.x - x, q.z - z) < 5.2)) continue;
          plots.push(new THREE.Vector3(x, 0, z));
          placed = true;
          break;
        }
        if (placed) break;
      }
    }
  }
  return plots;
}

function mergeGeos(list) {
  // minimal non-indexed merge (positions + normals)
  const parts = list.map((g) => (g.index ? g.toNonIndexed() : g));
  let n = 0;
  for (const g of parts) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
  let o = 0;
  for (const g of parts) {
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return out;
}

function decorGeometries(kind) {
  const trunk = new THREE.CylinderGeometry(0.14, 0.2, 0.9, 5);
  trunk.translate(0, 0.45, 0);
  if (kind === 'cactus') {
    const body = new THREE.CylinderGeometry(0.24, 0.32, 2.2, 14);
    body.translate(0, 1.1, 0);
    const arm1 = new THREE.CylinderGeometry(0.17, 0.19, 0.9, 6);
    arm1.translate(0.52, 1.35, 0);
    const arm1b = new THREE.CylinderGeometry(0.17, 0.17, 0.5, 6);
    arm1b.rotateZ(Math.PI / 2);
    arm1b.translate(0.3, 0.95, 0);
    const arm2 = new THREE.CylinderGeometry(0.15, 0.17, 0.7, 6);
    arm2.translate(-0.48, 1.6, 0);
    const arm2b = new THREE.CylinderGeometry(0.15, 0.15, 0.45, 6);
    arm2b.rotateZ(Math.PI / 2);
    arm2b.translate(-0.28, 1.28, 0);
    return { a: body, b: mergeGeos([arm1, arm1b, arm2, arm2b]), aColor: '#5c7346', bColors: ['#647b4c', '#566c42', '#6e8352'] };
  }
  if (kind === 'obsidian') {
    const spike = new THREE.ConeGeometry(0.7, 3.2, 5);
    spike.translate(0, 1.6, 0);
    const shard = new THREE.ConeGeometry(0.4, 1.8, 4);
    shard.rotateZ(0.5);
    shard.translate(0.6, 0.7, 0.2);
    return { a: shard, b: spike, aColor: '#1a1418', bColors: ['#231b22', '#2c2029', '#1b1519'] };
  }
  if (kind === 'shrub') {
    const bush = crownG([[0, 0.42, 0, 0.5], [0.45, 0.32, 0.15, 0.34]], 16, 0.52);
    const twig = new THREE.CylinderGeometry(0.05, 0.08, 0.5, 4);
    twig.translate(0, 0.25, 0);
    return { a: twig, b: bush, card: 'leaf', aColor: '#5a3a22', bColors: ['#7a8a3a', '#8a7a3a', '#6a7a32'] };
  }
  if (kind === 'deadtree') {
    const t = new THREE.CylinderGeometry(0.12, 0.28, 3.2, 5);
    t.translate(0, 1.6, 0);
    const br1 = new THREE.CylinderGeometry(0.05, 0.1, 1.4, 4);
    br1.rotateZ(0.9); br1.translate(0.5, 2.3, 0);
    const br2 = new THREE.CylinderGeometry(0.05, 0.09, 1.1, 4);
    br2.rotateZ(-1.0); br2.translate(-0.4, 2.7, 0.1);
    const br3 = new THREE.CylinderGeometry(0.04, 0.07, 0.9, 4);
    br3.rotateX(0.9); br3.translate(0, 2.0, 0.35);
    return { a: t, b: mergeGeos([br1, br2, br3]), aColor: '#3a3226', bColors: ['#3a3226', '#2e281e'] };
  }
  if (kind === 'palm') {
    // a leaning, segmented trunk and a crown of drooping fronds
    const segs = [];
    for (let i = 0; i < 4; i++) {
      const s = new THREE.CylinderGeometry(0.13 - i * 0.015, 0.16 - i * 0.015, 0.8, 6);
      s.translate(i * 0.12, 0.4 + i * 0.78, 0);
      segs.push(s);
    }
    return { a: mergeGeos(segs), b: palmG(0.42, 3.15), card: 'frond', aColor: '#75624a', bColors: ['#7f9a4a', '#92a650', '#a2b05c', '#718c44'] };
  }
  if (kind === 'lamp') {
    const post = new THREE.CylinderGeometry(0.07, 0.1, 3.4, 5);
    post.translate(0, 1.7, 0);
    const head = new THREE.BoxGeometry(0.5, 0.14, 0.24);
    head.translate(0.2, 3.4, 0);
    return { a: post, b: head, aColor: '#3a3a48', bColors: ['#ffe8a0', '#9ad8ff', '#ff9ad0'], glow: true };
  }
  const crown = firG();
  trunk.dispose();
  const stem = new THREE.CylinderGeometry(0.03, 0.15, 3.1, 6); stem.translate(0, 1.55, 0);
  if (kind === 'snowpine') return { a: stem, b: crown, card: 'needle', aColor: '#4e4236', bColors: ['#c9d4d8', '#a9b8b8', '#7f9488', '#4d6656'] };
  return { a: stem, b: crown, card: 'needle', aColor: '#57452f', bColors: ['#5f7d45', '#6c8848', '#557549', '#7c924e', '#648046'] };
}

function buildDecor(root, roadDist, plotPositions, basePos, theme, rand, paths) {
  const geos = decorGeometries(theme.decor);
  const rockGeo = rockG(0.68, 3);
  const trees = [];
  const rocks = [];
  let guard = 0;
  const treeMax = theme.decor === 'cactus' ? 60 : theme.decor === 'lamp' ? 0 : 110;
  if (theme.decor === 'lamp') {
    // street lamps along the roads
    for (const path of paths) {
      for (let s = 6, side = 1; s < path.length - 4; s += 7, side = -side) {
        const p = new THREE.Vector3(), t = new THREE.Vector3();
        path.sample(s, p, t);
        const x = p.x - t.z * side * 2.6, z = p.z + t.x * side * 2.6;
        if (roadDist(x, z) < ROAD_WIDTH * 0.75) continue;
        if (plotPositions.some((q) => Math.hypot(q.x - x, q.z - z) < 2.4)) continue;
        trees.push([x, 0, z, Math.atan2(t.x * side, t.z * side) + Math.PI / 2]);
      }
    }
  }
  while ((trees.length < treeMax || rocks.length < 45) && guard++ < 6000) {
    const x = (rand() - 0.5) * 120;
    const z = (rand() - 0.5) * 100;
    if (roadDist(x, z) < ROAD_WIDTH + 1.8) continue;
    if (plotPositions.some((q) => Math.hypot(q.x - x, q.z - z) < 3.2)) continue;
    if (Math.hypot(basePos.x - x, basePos.z - z) < 6.5) continue;
    const y = hillY(x, z);
    const inner = Math.abs(x) < 30 && Math.abs(z) < 20;
    if (rocks.length < 45 && rand() < 0.3) rocks.push([x, y, z]);
    else if (trees.length < treeMax && (!inner || rand() < 0.35)) trees.push([x, y, z]);
  }
  const aM = new THREE.MeshStandardMaterial({ color: geos.aColor, roughness: 1, defines: { ...ROUGH } });
  const bM = geos.card ? new THREE.Material() : geos.glow
    ? new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false })
    : new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: !!geos.b.attributes.color, flatShading: true, roughness: 0.9 });
  const rockM = new THREE.MeshStandardMaterial({ color: theme.rock, roughness: 1, defines: { ...ROUGH } });
  const sway = { pine: 0.05, snowpine: 0.035, shrub: 0.07, deadtree: 0.03, cactus: 0.008 }[theme.decor] || 0;
  if (sway) { addWind(aM, sway); if (!geos.glow && !geos.card) addWind(bM, sway); }
  const aI = new THREE.InstancedMesh(geos.a, aM, Math.max(1, trees.length));
  const bI = new THREE.InstancedMesh(geos.b, geos.card ? cardMaterial(geos.card, addWind, sway || 0.03) : bM, Math.max(1, trees.length));
  if (geos.card) bI.customDepthMaterial = cardDepth(geos.card);
  const rockI = new THREE.InstancedMesh(rockGeo, rockM, Math.max(1, rocks.length));
  aI.count = bI.count = trees.length;
  rockI.count = rocks.length;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3();
  const e = new THREE.Euler();
  const colors = geos.bColors.map((h) => new THREE.Color(h));
  trees.forEach(([x, y, z, rot], i) => {
    const k = rot !== undefined ? 1 : 0.75 + rand() * 0.8;
    q.setFromEuler(e.set(0, rot !== undefined ? rot : rand() * Math.PI * 2, 0));
    m.compose(v.set(x, y, z), q, s.set(k, rot !== undefined ? 1 : k * (0.9 + rand() * 0.4), k));
    aI.setMatrixAt(i, m);
    bI.setMatrixAt(i, m);
    bI.setColorAt(i, colors[(rand() * colors.length) | 0]);
  });
  rocks.forEach(([x, y, z], i) => {
    const k = 0.4 + rand() * 0.9;
    q.setFromEuler(e.set((rand() - 0.5) * 0.5, rand() * 6.28, (rand() - 0.5) * 0.5));
    m.compose(v.set(x, y + k * 0.12, z), q, s.set(k * 1.3, k * 0.8, k));
    rockI.setMatrixAt(i, m);
  });
  for (const im of [aI, bI, rockI]) {
    im.castShadow = true;
    im.receiveShadow = true;
    root.add(im);
  }
}

/* ---------------------------------------------------------- Detail pass */
// Grass tufts, leafy trees, bushes and roadside fences / kerb stones. Everything is instanced, so the
// whole pass costs about six draw calls whatever the map size.
const TUFTS = {
  pine: { n: 2600, cols: ['#8fa04c', '#a3a95a', '#b8b26c', '#7f9446'], h: 1 },
  snowpine: { n: 170, cols: ['#c8c4a4', '#d8d6c0', '#b4b498'], h: 0.75 },
  cactus: { n: 170, cols: ['#e8d49a', '#dcc284', '#f0dca8'], h: 0.8 },
  shrub: { n: 300, cols: ['#d8bc7a', '#c8a45e', '#e0c080'], h: 0.8 },
  deadtree: { n: 1500, cols: ['#8c9450', '#7c8848', '#a0a05c', '#6e7a42'], h: 1.3 },
  palm: { n: 1500, cols: ['#8f9854', '#a0a25e', '#7c8a4a'], h: 1 },
};
const BUSH = {
  pine: ['#76904a', '#889a50', '#64804a', '#98a25c'],
  snowpine: ['#c4cfd2', '#a3b0ae', '#5f7464'],
  deadtree: ['#3a4a28', '#4a5a30', '#2e3a20'],
  shrub: ['#8a8a3a', '#7a6a32'],
};
const FENCE = { pine: 'wood', snowpine: 'wood', deadtree: 'wood', cactus: 'stone', shrub: 'stone' };

function buildDetail(root, roadDist, plotPositions, basePos, theme, rand, paths, water) {
  const kind = theme.decor;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), v = new THREE.Vector3(), e = new THREE.Euler();
  const nearPlot = (x, z, r) => plotPositions.some((p) => Math.hypot(p.x - x, p.z - z) < r);
  const freeSpot = (x, z, road, plot) => roadDist(x, z) >= road && !nearPlot(x, z, plot) && Math.hypot(basePos.x - x, basePos.z - z) > 6.5;
  const paint = (im, cols, i) => im.setColorAt(i, cols[(rand() * cols.length) | 0]);
  const toCols = (list) => list.map((c) => new THREE.Color(c));
  const finish = (im, count, shadow) => {
    im.count = count;
    im.castShadow = shadow; im.receiveShadow = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    root.add(im);
  };

  // grass tufts: four thin blades fanned out
  const tuft = TUFTS[kind];
  if (tuft) {
    const geo = grassG(COARSE ? 1.15 : 0.95, 0.46 * tuft.h, COARSE ? 2 : 3);
    const mat = cardMaterial('grass', addWind, 0.35);
    const total = COARSE ? Math.round(tuft.n * 0.6) : tuft.n;
    const im = new THREE.InstancedMesh(geo, mat, total);
    const cols = toCols(tuft.cols);
    let k = 0, guard = 0;
    while (k < total && guard++ < total * 8) {
      // denser along the road verges, where the camera looks most
      const near = rand() < 0.45;
      let x, z;
      if (near) {
        const path = paths[(rand() * paths.length) | 0];
        const pt = new THREE.Vector3(), tg = new THREE.Vector3();
        path.sample(rand() * path.length, pt, tg);
        const off = (ROAD_WIDTH / 2 + 0.6 + rand() * 3) * (rand() < 0.5 ? -1 : 1);
        x = pt.x - tg.z * off; z = pt.z + tg.x * off;
      } else { x = (rand() - 0.5) * 110; z = (rand() - 0.5) * 90; }
      if (!freeSpot(x, z, ROAD_WIDTH / 2 + 0.5, 1.9)) continue;
      const k1 = 0.7 + rand() * 0.8;
      q.setFromEuler(e.set(0, rand() * 6.28, 0));
      m.compose(v.set(x, hillY(x, z), z), q, sc.set(k1, k1 * (0.8 + rand() * 0.5), k1));
      im.setMatrixAt(k, m); paint(im, cols, k); k++;
    }
    finish(im, k, false);
    im.receiveShadow = !COARSE;
    im.name = 'grass';
  }

  // leafy trees mixed into the pine woods (grass themes)
  if (kind === 'pine') {
    const n = 34;
    const trunk = new THREE.CylinderGeometry(0.13, 0.22, 1.6, 6); trunk.translate(0, 0.8, 0);
    const crown = crownG([[0, 2.25, 0, 1.0], [0.62, 2.5, 0.25, 0.7], [-0.52, 2.65, -0.3, 0.66], [0.05, 2.0, -0.65, 0.6]], 26, 0.74);
    const tM = new THREE.MeshStandardMaterial({ color: '#5e4c38', roughness: 1, defines: { ...ROUGH } });
    const cM = cardMaterial('leaf', addWind, 0.04);
    const tI = new THREE.InstancedMesh(trunk, tM, n), cI = new THREE.InstancedMesh(crown, cM, n);
    cI.customDepthMaterial = cardDepth('leaf');
    const cols = toCols(['#7b9646', '#8ea44e', '#6a8841', '#a0aa5a', '#c49a44']);
    let k = 0, guard = 0;
    while (k < n && guard++ < 3000) {
      const x = (rand() - 0.5) * 115, z = (rand() - 0.5) * 95;
      if (!freeSpot(x, z, ROAD_WIDTH + 2.4, 3.4)) continue;
      if (Math.abs(x) < 26 && Math.abs(z) < 17 && rand() < 0.7) continue;
      const k1 = 0.8 + rand() * 0.6;
      q.setFromEuler(e.set(0, rand() * 6.28, 0));
      m.compose(v.set(x, hillY(x, z), z), q, sc.set(k1, k1 * (0.9 + rand() * 0.3), k1));
      tI.setMatrixAt(k, m); cI.setMatrixAt(k, m);
      // autumn trees are rare
      cI.setColorAt(k, cols[rand() < 0.08 ? 4 : (rand() * 4) | 0]);
      k++;
    }
    finish(tI, k, true); finish(cI, k, true);
  }

  // bushes hugging the road verges
  const bush = BUSH[kind];
  if (bush) {
    const n = 70;
    const mat = cardMaterial('leaf', addWind, 0.06);
    const im = new THREE.InstancedMesh(crownG([[0, 0.3, 0, 0.5], [0.48, 0.24, 0.16, 0.36], [-0.4, 0.2, -0.2, 0.34]], 15, 0.46, 8), mat, n);
    im.customDepthMaterial = cardDepth('leaf');
    const cols = toCols(bush);
    let k = 0, guard = 0;
    while (k < n && guard++ < 2500) {
      const path = paths[(rand() * paths.length) | 0];
      const pt = new THREE.Vector3(), tg = new THREE.Vector3();
      path.sample(rand() * path.length, pt, tg);
      const off = (ROAD_WIDTH / 2 + 2.2 + rand() * 4) * (rand() < 0.5 ? -1 : 1);
      const x = pt.x - tg.z * off, z = pt.z + tg.x * off;
      if (!freeSpot(x, z, ROAD_WIDTH / 2 + 1.6, 2.8)) continue;
      const k1 = 0.7 + rand() * 0.7;
      q.setFromEuler(e.set(0, rand() * 6.28, 0));
      m.compose(v.set(x, hillY(x, z), z), q, sc.set(k1, k1, k1));
      im.setMatrixAt(k, m); paint(im, cols, k); k++;
    }
    finish(im, k, true);
  }

  // roadside fences (wooden posts + two rails) or kerb stones, in broken runs
  const fence = FENCE[kind];
  if (!fence) return;
  const posts = [], rails = [];
  paths.forEach((path, pi) => {
    if (water.includes(pi)) return;
    const step = fence === 'wood' ? 2.3 : 1.2;
    let prev = null;
    for (let st = 5; st < path.length - 9; st += step) {
      const run = Math.floor(st / 22) % 3;       // fence, fence other side, gap
      if (run === 2) { prev = null; continue; }
      const side = run === 0 ? 1 : -1;
      const pt = new THREE.Vector3(), tg = new THREE.Vector3();
      path.sample(st, pt, tg);
      const off = (ROAD_WIDTH / 2 + 0.95) * side;
      const x = pt.x - tg.z * off, z = pt.z + tg.x * off;
      if (!freeSpot(x, z, ROAD_WIDTH / 2 + 0.7, 2.4) || Math.hypot(basePos.x - x, basePos.z - z) < 8) { prev = null; continue; }
      const y = hillY(x, z);
      posts.push([x, y, z, Math.atan2(tg.x, tg.z)]);
      if (prev && Math.hypot(prev[0] - x, prev[2] - z) < step * 1.6) rails.push([prev, [x, y, z]]);
      prev = [x, y, z];
    }
  });
  const wood = fence === 'wood';
  const postG = wood ? new THREE.BoxGeometry(0.14, 1.05, 0.14) : rockG(0.32, 5, 1);
  postG.translate(0, wood ? 0.52 : 0.12, 0);
  const col = wood ? (kind === 'deadtree' ? '#4a3e2e' : kind === 'snowpine' ? '#6a5540' : '#7a6650') : theme.rock;
  const postM = new THREE.MeshStandardMaterial({ color: col, roughness: 1, defines: { ...ROUGH } });
  const pI = new THREE.InstancedMesh(postG, postM, Math.max(1, posts.length));
  posts.forEach(([x, y, z, r], i) => {
    const k1 = wood ? 1 : 0.7 + rand() * 0.6;
    q.setFromEuler(e.set(wood ? (rand() - 0.5) * 0.12 : rand() * 3, r + (wood ? 0 : rand() * 3), wood ? (rand() - 0.5) * 0.1 : 0));
    m.compose(v.set(x, y, z), q, sc.set(k1, wood ? 0.9 + rand() * 0.2 : k1 * 0.7, k1));
    pI.setMatrixAt(i, m);
  });
  finish(pI, posts.length, true);
  if (!wood || !rails.length) return;
  const railG = new THREE.BoxGeometry(0.07, 0.09, 1);
  const rI = new THREE.InstancedMesh(railG, postM, rails.length * 2);
  let k = 0;
  for (const [a, b] of rails) {
    const dx = b[0] - a[0], dz = b[2] - a[2], len = Math.hypot(dx, dz);
    q.setFromEuler(e.set(Math.atan2(a[1] - b[1], len), Math.atan2(dx, dz), 0, 'YXZ'));
    for (const h of [0.42, 0.8]) {
      m.compose(v.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + h, (a[2] + b[2]) / 2), q, sc.set(1, 1, len));
      rI.setMatrixAt(k++, m);
    }
  }
  finish(rI, k, true);
}

function buildPortal(path) {
  const g = new THREE.Group();
  const p0 = path.pts[0], p1 = path.pts[4];
  g.position.copy(p0);
  g.lookAt(p1.x, 0, p1.z);
  const stoneM = new THREE.MeshStandardMaterial({ color: '#5a5c5e', roughness: 0.9, defines: { ...STONE } });
  for (const sx of [-2.4, 2.4]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.8, 4.4, 0.8), stoneM);
    pillar.position.set(sx, 2.2, 0);
    pillar.castShadow = true;
    g.add(pillar);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.5, 1.4), stoneM);
    foot.position.set(sx, 0.25, 0);
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.5, 4), stoneM);
    horn.position.set(sx * 0.94, 5.0, 0); horn.rotation.z = Math.sign(sx) * 0.35;
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.2, 0.9), new THREE.MeshBasicMaterial({ color: '#ff5a68', toneMapped: false }));
    strip.position.set(sx, 2.3, 0);
    g.add(foot, horn, strip);
  }
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.95, 0.09, 8, 40), new THREE.MeshBasicMaterial({ color: '#ff8a7a', toneMapped: false }));
  ring.position.y = 2.3;
  g.add(ring);
  const discM = new THREE.MeshBasicMaterial({ map: swirlTexture(), transparent: true, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1.95, 40), discM);
  disc.position.y = 2.3;
  g.add(disc);
  g.userData = { ring, disc };
  return g;
}

function buildBase(path) {
  const g = new THREE.Group();
  const end = path.pts[path.pts.length - 1];
  const prev = path.pts[path.pts.length - 6];
  const dir = new THREE.Vector3().subVectors(end, prev).normalize();
  g.position.set(end.x + dir.x * 1.6, 0, end.z + dir.z * 1.6);
  g.lookAt(prev.x, 0, prev.z);
  const M = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.05, defines: { ...METAL }, ...o });
  const wallM = M('#a89d88', { defines: { ...STONE } }), stoneM = M('#857b6a', { defines: { ...STONE } }), darkM = M('#434d5a', { metalness: 0.4, roughness: 0.5 });
  const roofM = M('#4a6078', { roughness: 0.7, defines: { ...STONE } }), goldM = M('#a8843e', { metalness: 0.5, roughness: 0.45 });
  const add = (geo, mat, x, y, z) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
    return m;
  };
  const lit = (color) => new THREE.MeshBasicMaterial({ color, toneMapped: false });
  const lightM = lit('#6fe6ff'), lampM = lit('#ffc45a');
  // foundation in two steps with a light strip, then the curtain wall with a parapet
  add(cylG(4.3, 4.7, 0.45, 8), darkM, 0, 0.22, 0);
  add(cylG(3.9, 4.15, 0.4, 8), stoneM, 0, 0.62, 0);
  add(cylG(4.0, 4.0, 0.07, 8), lightM, 0, 0.46, 0).castShadow = false;
  add(cylG(2.95, 3.35, 2.4, 8), wallM, 0, 1.95, 0);
  add(cylG(3.25, 3.0, 0.35, 8), stoneM, 0, 3.2, 0);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + Math.PI / 16;
    add(boxG(0.62, 0.5, 0.34, 0.05), wallM, Math.sin(a) * 2.98, 3.6, Math.cos(a) * 2.98).rotation.y = a;
  }
  // four corner towers with blue roofs and gold tips
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4, x = Math.sin(a) * 3.15, z = Math.cos(a) * 3.15;
    add(cylG(0.72, 0.86, 3.6, 12), wallM, x, 2.2, z);
    add(cylG(0.9, 0.74, 0.35, 12), stoneM, x, 4.05, z);
    add(new THREE.ConeGeometry(0.98, 1.35, 18), roofM, x, 4.9, z);
    add(new THREE.SphereGeometry(0.11, 10, 8), goldM, x, 5.62, z);
    add(boxG(0.16, 0.6, 0.12, 0.02), lampM, x + Math.sin(a) * 0.74, 3.0, z + Math.cos(a) * 0.74).rotation.y = a;
  }
  // keep: main tower with buttresses, balcony, windows and a tall roof
  add(cylG(1.45, 1.75, 3.0, 12), wallM, 0, 4.7, 0);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.26;
    add(boxG(0.3, 2.6, 0.5, 0.05), stoneM, Math.sin(a + 0.52) * 1.62, 4.5, Math.cos(a + 0.52) * 1.62).rotation.set(-0.1, a + 0.52, 0, 'YXZ');
    add(boxG(0.36, 0.7, 0.12, 0.02), lampM, Math.sin(a) * 1.56, 5.0, Math.cos(a) * 1.56).rotation.y = a;
    add(boxG(0.36, 0.55, 0.12, 0.02), lampM, Math.sin(a) * 3.13, 2.3, Math.cos(a) * 3.13).rotation.y = a;
  }
  add(cylG(1.95, 1.5, 0.4, 12), stoneM, 0, 6.3, 0);
  add(cylG(1.98, 1.98, 0.08, 12), goldM, 0, 6.52, 0);
  add(new THREE.ConeGeometry(1.75, 1.7, 24), roofM, 0, 7.4, 0);
  add(cylG(0.32, 0.5, 0.3, 14), goldM, 0, 8.1, 0);
  // gate: dark arch, portcullis bars, gold lintel, lamps and steps
  add(boxG(2.1, 2.5, 0.6, 0.08), stoneM, 0, 1.75, 3.1);
  add(boxG(1.45, 1.95, 0.4, 0.05), darkM, 0, 1.6, 3.28);
  for (let i = 0; i < 4; i++) add(boxG(0.1, 1.8, 0.1, 0.01), goldM, -0.48 + i * 0.32, 1.6, 3.52);
  add(boxG(2.3, 0.28, 0.8, 0.06), goldM, 0, 3.02, 3.15);
  for (const [w, y, z] of [[2.5, 0.5, 4.1], [2.2, 0.72, 3.75]]) add(boxG(w, 0.24, 0.7, 0.04), wallM, 0, y, z);
  const flagM = M('#e2402f', { roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
  for (const sx of [-1, 1]) {
    add(cylG(0.06, 0.08, 4.4, 8), darkM, sx * 3.9, 2.5, 2.6);
    add(new THREE.BoxGeometry(0.05, 1.5, 0.95), flagM, sx * 3.9, 3.85, 3.1);
    add(new THREE.SphereGeometry(0.13, 10, 8), goldM, sx * 3.9, 4.75, 2.6);
    add(boxG(0.3, 0.3, 0.3, 0.04), darkM, sx * 1.35, 2.2, 3.5);
    add(new THREE.SphereGeometry(0.17, 10, 8), lampM, sx * 1.35, 2.46, 3.5).castShadow = false;
  }
  mergeStatic(g);
  const crystalM = new THREE.MeshStandardMaterial({ color: '#58e1ff', emissive: '#1fb8ff', emissiveIntensity: 1.6, flatShading: true, roughness: 0.2 });
  const crystal = add(new THREE.OctahedronGeometry(0.75, 0).scale(0.8, 1.25, 0.8), crystalM, 0, 9.4, 0);
  const halo = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.05, 6, 36).rotateX(Math.PI / 2), lightM);
  crystal.add(halo);
  crystal.castShadow = false;
  g.userData = { crystal, crystalM };
  return g;
}

export function buildWorld(map, theme) {
  stdCache = new Map();
  const root = new THREE.Group();
  const paths = map.roads.map((nodes) => new RoadPath(nodes));
  // a lava river (Volcano Island) is not walked, but nothing may be built or grow on it
  const lava = map.lava ? new RoadPath(map.lava) : null;
  const roadDist = (x, z) => {
    let d = Infinity;
    for (const p of paths) d = Math.min(d, p.distanceTo(x, z));
    if (lava) d = Math.min(d, lava.distanceTo(x, z) - 1.2);
    return d;
  };
  const rand = mulberry(1337 + map.id.length * 101);

  root.add(buildSky(theme));
  if (theme.stars) root.add(buildStars(rand));
  root.add(buildGround(roadDist, theme));

  root.add(buildMountains(theme, mulberry(31 + map.id.length * 17)));
  const clouds = theme.stars ? null : buildClouds(theme);
  if (clouds) root.add(clouds);

  const hw = ROAD_WIDTH / 2;
  const roadM = new THREE.MeshStandardMaterial({ map: roadTexture(theme.road, theme.decor === 'lamp'), roughness: 1, metalness: 0, transparent: true, depthWrite: false });
  const waterM = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.15, metalness: 0.3, transparent: true, opacity: 0.92 });
  paths.forEach((path, i) => {
    if ((map.water || []).includes(i)) {
      // a canal: sandy banks, shallow edge, deep blue middle
      const [bank, shallow, mid, deep] = theme.canal || ['#c8b27a', '#6ac0e8', '#2f8fd0', '#1f6fb8'];
      const canal = new THREE.Mesh(ribbon(path, [
        { off: -hw - 1.4, color: bank }, { off: -hw - 0.6, color: shallow }, { off: -1.0, color: mid },
        { off: 0, color: deep }, { off: 1.0, color: mid }, { off: hw + 0.6, color: shallow }, { off: hw + 1.4, color: bank },
      ], 0.03), waterM);
      if (theme.floes) root.add(buildFloes(path, hw, mulberry(99 + i)));
      canal.receiveShadow = true;
      root.add(canal);
      return;
    }
    const road = new THREE.Mesh(roadStrip(path, hw + 0.62, 0.035 + i * 0.004), roadM);
    road.renderOrder = 1;
    road.receiveShadow = true;
    root.add(road);
  });

  const lavaAnim = lava ? buildLava(root, lava, paths) : null;
  const base = buildBase(paths[0]);
  root.add(base);
  const plotPositions = buildPlots(paths, roadDist, base.position);
  // foundation: a bevelled hex slab in the colour of the land, an inset plate and a "+" while it is free
  const padGeo = mergeGeos([new THREE.CylinderGeometry(1.78, 1.98, 0.2, 6).translate(0, 0.1, 0), ...[0, 1, 2, 3, 4, 5].map((k) => {
    const a = (k / 6) * Math.PI * 2;
    return new THREE.CylinderGeometry(0.13, 0.15, 0.14, 6).translate(Math.sin(a) * 1.62, 0.25, Math.cos(a) * 1.62);
  })]);
  const land = new THREE.Color(theme.rock).lerp(new THREE.Color('#8f8a80'), 0.6);
  const padM = new THREE.MeshStandardMaterial({ color: land, roughness: 0.95, metalness: 0, flatShading: true, defines: { ...ROUGH } });
  const innerGeo = new THREE.CircleGeometry(1.4, 6).rotateZ(Math.PI / 6).rotateX(-Math.PI / 2);
  const innerM = new THREE.MeshStandardMaterial({ color: '#59636e', map: padTexture(), roughness: 0.8, metalness: 0.1 });
  const plusGeo = mergeGeos([new THREE.BoxGeometry(0.95, 0.05, 0.24), new THREE.BoxGeometry(0.24, 0.05, 0.95)]);
  const ringGeo = new THREE.RingGeometry(2.02, 2.12, 6).rotateZ(Math.PI / 6).rotateX(-Math.PI / 2);
  // All pads, inner rings and glow rings are drawn as three instanced meshes (3 draw calls for
  // every pad on the map). Each plot keeps an invisible pad mesh only so taps can raycast it.
  const nP = plotPositions.length;
  const padInst = new THREE.InstancedMesh(padGeo, padM, nP);
  padInst.receiveShadow = true;
  const innerInst = new THREE.InstancedMesh(innerGeo, innerM, nP);
  const ringInst = new THREE.InstancedMesh(ringGeo, new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), nP);
  const plusInst = new THREE.InstancedMesh(plusGeo, new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), nP);
  innerInst.receiveShadow = true;
  for (const im of [padInst, innerInst, ringInst, plusInst]) { im.frustumCulled = false; root.add(im); }
  const _pm = new THREE.Matrix4();
  const plots = plotPositions.map((pos, i) => {
    const group = new THREE.Group();
    group.position.copy(pos);
    const pad = new THREE.Mesh(padGeo, padM);
    pad.visible = false;                       // picking proxy (raycasts ignore visibility)
    group.add(pad);
    padInst.setMatrixAt(i, _pm.makeTranslation(pos.x, pos.y, pos.z));
    innerInst.setMatrixAt(i, _pm.makeTranslation(pos.x, pos.y + 0.215, pos.z));
    plusInst.setColorAt(i, new THREE.Color('#ffc247'));
    ringInst.setMatrixAt(i, _pm.makeTranslation(pos.x, pos.y + 0.06, pos.z));
    ringInst.setColorAt(i, new THREE.Color('#ffc247'));
    const plot = { index: i, pos, group, pad, ringColor: new THREE.Color('#ffc247'), turret: null, selected: false };
    group.traverse((o) => { o.userData.plot = plot; });
    root.add(group);
    return plot;
  });

  buildDecor(root, roadDist, plotPositions, base.position, theme, rand, paths);
  buildDetail(root, roadDist, plotPositions, base.position, theme, mulberry(777 + map.id.length * 13), paths, map.water || []);
  const beforePools = new Set(root.children);
  const poolAnim = theme.pools ? buildPools(root, roadDist, plotPositions, base.position, rand, theme.pools) : null;
  const poolMeshes = root.children.filter((c) => !beforePools.has(c));
  // Own RNG so the birds don't shift the seeded layout of landmarks and flowers.
  const birds = BIRDS[theme.decor] ? buildBirds(root, mulberry(4242 + map.id.length * 7), BIRDS[theme.decor]) : null;
  const landmarkAnim = theme.landmark ? buildLandmark(root, theme.landmark, rand, theme) : [];
  if (theme.flowers) buildFlowers(root, roadDist, plotPositions, rand);

  const portals = paths.map((p) => {
    const portal = buildPortal(p);
    root.add(portal);
    return portal;
  });

  // fewer draw calls: static pieces that share a material become one mesh
  mergeStatic(base, referenced(base.userData));
  mergeStatic(root, new Set(poolMeshes));

  const _rcol = new THREE.Color();
  const cBuilt = new THREE.Color('#58d6c0');
  const cFree = new THREE.Color('#ffc247');
  const cSel = new THREE.Color('#ffffff');
  function update(dt, t) {
    plots.forEach((p, i) => {
      const target = p.selected ? cSel : p.turret ? cBuilt : cFree;
      p.ringColor.lerp(target, Math.min(1, dt * 10));
      // additive blending: brightness stands in for opacity
      const pulse = p.selected ? 1 : p.turret ? 0.35 : 0.55 + 0.4 * Math.sin(t * 3 + i * 0.7);
      ringInst.setColorAt(i, _rcol.copy(p.ringColor).multiplyScalar(pulse));
      const s = p.selected ? 1.06 + 0.04 * Math.sin(t * 10) : 1;
      _pm.makeScale(s, 1, s).setPosition(p.pos.x, p.pos.y + 0.06, p.pos.z);
      ringInst.setMatrixAt(i, _pm);
      const ps = p.turret ? 0.0001 : p.selected ? 1.15 : 0.92 + 0.08 * Math.sin(t * 3 + i * 0.7);
      _pm.makeScale(ps, 1, ps).setPosition(p.pos.x, p.pos.y + 0.24, p.pos.z);
      plusInst.setMatrixAt(i, _pm);
      plusInst.setColorAt(i, p.ringColor);
    });
    plusInst.instanceColor.needsUpdate = plusInst.instanceMatrix.needsUpdate = true;
    clouds?.userData.update(dt);
    ringInst.instanceColor.needsUpdate = true;
    ringInst.instanceMatrix.needsUpdate = true;
    for (const portal of portals) {
      portal.userData.disc.rotation.z -= dt * 1.6;
      portal.userData.disc.material.opacity = 0.88 + 0.12 * Math.sin(t * 4);
    }
    WIND.uTime.value = t;
    if (poolAnim) poolAnim(t, dt);
    if (birds) birds.update(dt, t);
    for (const a of landmarkAnim) a(dt, t);
    if (lavaAnim) lavaAnim(t);
    const cr = base.userData.crystal;
    cr.rotation.y += dt * 1.2;
    cr.position.y = 9 + Math.sin(t * 2) * 0.25;
  }

  function dispose() {
    root.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { if (m.map && !m.map.userData?.shared) m.map.dispose(); m.dispose(); });
    });
  }

  /** Explosions and gunfire near birds make them scatter (pos: world Vector3, r: radius). */
  function disturb(pos, r = 14) { if (birds) birds.scare(pos, r); }

  return { root, paths, plots, portals, base, update, dispose, disturb };
}

/* ------------------------------------------------------ Sky, pools, landmarks */

function buildSky(theme) {
  const g = new THREE.SphereGeometry(320, 32, 16);
  const pos = g.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const top = new THREE.Color(theme.skyTop), hor = new THREE.Color(theme.sky), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 320;
    c.copy(hor).lerp(top, Math.pow(Math.max(0, y), 0.55));
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: false });
  const sky = new THREE.Mesh(g, m);
  sky.renderOrder = -10;
  return sky;
}

function buildStars(rand) {
  const n = 700;
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const u = rand() * 0.9 + 0.08, a = rand() * Math.PI * 2, r = 300;
    const y = u, s = Math.sqrt(1 - y * y);
    pos[i * 3] = Math.cos(a) * s * r; pos[i * 3 + 1] = y * r; pos[i * 3 + 2] = Math.sin(a) * s * r;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  return new THREE.Points(g, new THREE.PointsMaterial({ color: '#ffffff', size: 1.4, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.85 }));
}

function buildPools(root, roadDist, plotPositions, basePos, rand, spec) {
  const pools = [];
  const mats = [];
  let guard = 0;
  while (pools.length < spec.n && guard++ < 3000) {
    const x = (rand() - 0.5) * 70, z = (rand() - 0.5) * 50;
    const r = 1.2 + rand() * (spec.n < 4 ? 3.5 : 2.2);
    if (roadDist(x, z) < ROAD_WIDTH + r + 0.8) continue;
    if (plotPositions.some((q) => Math.hypot(q.x - x, q.z - z) < r + 2.6)) continue;
    if (Math.hypot(basePos.x - x, basePos.z - z) < r + 5.5) continue;
    if (pools.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + r + 1)) continue;
    let dry = true;                              // the hills would cut through the water
    for (let a = 0; a < 6.28; a += 0.5) if (hillY(x + Math.cos(a) * (r + 0.8), z + Math.sin(a) * (r + 0.8)) > 0.03) dry = false;
    if (!dry) continue;
    pools.push({ x, z, r });
  }
  const rimM = new THREE.MeshStandardMaterial({ color: spec.rim ? '#1a1214' : '#5a4a36', roughness: 1, defines: { ...ROUGH } });
  // clear the vegetation that was planted where the water is
  const m4 = new THREE.Matrix4();
  for (const o of root.children) {
    if (!o.isInstancedMesh || o.frustumCulled === false) continue;
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m4);
      const X = m4.elements[12], Z = m4.elements[14];
      if (pools.some((p) => Math.hypot(p.x - X, p.z - Z) < p.r + 0.5)) { m4.makeScale(0, 0, 0); m4.elements[13] = -50; o.setMatrixAt(i, m4); }
    }
  }
  // uneven shoreline; the water gets darker towards the middle
  const shore = (g, p, water) => {
    const a = g.attributes.position, col = [];
    for (let i = 0; i < a.count; i++) {
      const x = a.getX(i), y = a.getY(i), t = Math.atan2(y, x), k = 1 + 0.09 * Math.sin(t * 3 + p.x) + 0.05 * Math.sin(t * 5 + p.z);
      a.setX(i, x * k); a.setY(i, y * k);
      const d = Math.hypot(x, y) / p.r, l = spec.glow ? 1 : 0.42 + 0.5 * d * d; col.push(l, l, l);
    }
    if (water) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); else g.computeVertexNormals();
    return g;
  };
  for (const p of pools) {
    const mat = spec.glow
      ? new THREE.MeshBasicMaterial({ color: spec.color, vertexColors: true, toneMapped: false })
      : new THREE.MeshStandardMaterial({ color: spec.color, roughness: 0.12, metalness: 0.35, vertexColors: true, transparent: true, opacity: 0.88 });
    mats.push(mat);
    const disc = new THREE.Mesh(shore(new THREE.CircleGeometry(p.r, 40), p, true), mat);
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(p.x, 0.04, p.z);
    disc.receiveShadow = !spec.glow;
    root.add(disc);
    const rim = new THREE.Mesh(shore(new THREE.TorusGeometry(p.r + 0.1, 0.26, 5, 40), p), rimM);
    rim.rotation.x = -Math.PI / 2;
    rim.position.set(p.x, 0.04, p.z);
    rim.receiveShadow = true;
    root.add(rim);
  }
  // Expanding ripple rings, as if fish or drips touch the surface.
  const ripples = [];
  if (!spec.glow) {
    const rg = new THREE.RingGeometry(0.9, 1, 32);
    rg.rotateX(-Math.PI / 2);
    for (const p of pools) {
      for (let k = 0; k < 2; k++) {
        const m = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false });
        const ring = new THREE.Mesh(rg, m);
        ring.position.set(p.x, 0.06, p.z);
        root.add(ring);
        ripples.push({ ring, m, p, age: Math.random() * 3, life: 2.2 + Math.random() * 1.5 });
      }
    }
  }
  const a = new THREE.Color(spec.color), b = new THREE.Color(spec.color2);
  return (t, dt = 0.016) => {
    mats.forEach((m, i) => m.color.copy(a).lerp(b, 0.5 + 0.5 * Math.sin(t * 1.3 + i)));
    for (const r of ripples) {
      r.age += dt;
      if (r.age > r.life) {
        r.age = 0;
        const ang = Math.random() * Math.PI * 2, d = Math.random() * r.p.r * 0.6;
        r.ring.position.set(r.p.x + Math.cos(ang) * d, 0.06, r.p.z + Math.sin(ang) * d);
      }
      const k = r.age / r.life;
      const sc = 0.15 + k * Math.min(1.6, r.p.r * 0.5);
      r.ring.scale.set(sc, 1, sc);
      r.m.opacity = 0.35 * (1 - k);
    }
  };
}

let stdCache = new Map();
const std = (color, o = {}) => {
  const k = color + JSON.stringify(o);
  if (!stdCache.has(k)) stdCache.set(k, new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.95, defines: { STANDARD: '', SURF: 5 }, ...o }));
  return stdCache.get(k);
};
function mesh(parent, geo, mat, x, y, z, shadow = true) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = shadow;
  m.receiveShadow = shadow;
  parent.add(m);
  return m;
}
const onEdge = (rand, minR = 36) => {
  for (;;) {
    const x = (rand() - 0.5) * 130, z = (rand() - 0.5) * 110;
    if (Math.abs(x) > minR || Math.abs(z) > minR * 0.66) return [x, z];
  }
};

function buildLandmark(root, kind, rand, theme) {
  const anim = [];
  if (kind === 'windmill') {
    const g = new THREE.Group();
    g.position.set(35, 0, -22);
    g.rotation.y = -0.6;
    mesh(g, new THREE.CylinderGeometry(1.3, 2.1, 8, 20), std('#b9ad98', { defines: { ...STONE }, flatShading: false }), 0, 4, 0);
    mesh(g, new THREE.ConeGeometry(1.7, 2.2, 20), std('#6e4a3a', { flatShading: false }), 0, 9.1, 0);
    const blades = new THREE.Group();
    blades.position.set(0, 7.6, 1.8);
    g.add(blades);
    for (let i = 0; i < 4; i++) {
      const b = mesh(blades, new THREE.BoxGeometry(0.5, 5, 0.1), std('#d8cdb8'), 0, 2.6, 0);
      const arm = new THREE.Group();
      arm.rotation.z = (i * Math.PI) / 2;
      arm.add(b);
      blades.add(arm);
    }
    root.add(g);
    anim.push((dt) => { blades.rotation.z += dt * 0.8; });
    // a second one further back
    const g2 = g.clone();
    g2.position.set(-40, hillish(-40, -30), -30);
    g2.scale.setScalar(0.8);
    root.add(g2);
    const b2 = g2.children.find((c) => c.isGroup);
    anim.push((dt) => { b2.rotation.z += dt * 0.7; });
  } else if (kind === 'pyramids') {
    [[-40, -36, 14], [-22, -46, 10], [42, -40, 12]].forEach(([x, z, s]) => {
      const p = mesh(root, new THREE.ConeGeometry(s, s * 0.95, 4), std('#d9b16a', { roughness: 1 }), x, s * 0.47 + hillish(x, z), z);
      p.rotation.y = Math.PI / 4;
    });
  } else if (kind === 'crystals') {
    const m = new THREE.MeshStandardMaterial({ color: '#bfe8ff', emissive: '#3a8ac0', emissiveIntensity: 0.4, roughness: 0.1, metalness: 0.1, flatShading: true, transparent: true, opacity: 0.9 });
    for (let i = 0; i < 14; i++) {
      const [x, z] = onEdge(rand, 34);
      const h = 4 + rand() * 9;
      const c = mesh(root, new THREE.ConeGeometry(0.8 + rand() * 1.4, h, 5), m, x, h / 2 + hillish(x, z) - 0.5, z);
      c.rotation.set((rand() - 0.5) * 0.4, rand() * 3, (rand() - 0.5) * 0.4);
    }
  } else if (kind === 'mesas') {
    const layers = ['#a0502c', '#b8663e', '#8e4c2c', '#c97a4c'];
    for (let i = 0; i < 12; i++) {
      const [x, z] = onEdge(rand, 33);
      const r = 4 + rand() * 6, h = 5 + rand() * 9, y0 = hillish(x, z) - 0.5;
      const segs = 3;
      for (let k = 0; k < segs; k++) {
        const rr = r * (1 - k * 0.08);
        mesh(root, new THREE.CylinderGeometry(rr * 0.97, rr, h / segs, 9), std(layers[(i + k) % layers.length], { roughness: 1 }), x, y0 + (k + 0.5) * (h / segs), z);
      }
    }
  } else if (kind === 'mushrooms') {
    const capM = new THREE.MeshStandardMaterial({ color: '#8a7a4c', emissive: '#4a5a20', emissiveIntensity: 0.25, roughness: 0.8, defines: { ...ROUGH } });
    const capM2 = new THREE.MeshStandardMaterial({ color: '#8a5648', emissive: '#4a2040', emissiveIntensity: 0.25, roughness: 0.8, defines: { ...ROUGH } });
    const stemM = std('#d8d0b8');
    for (let i = 0; i < 16; i++) {
      const [x, z] = onEdge(rand, 32);
      const s = 1.5 + rand() * 3;
      const y0 = hillish(x, z);
      mesh(root, new THREE.CylinderGeometry(0.25 * s, 0.35 * s, 2.2 * s, 12), stemM, x, y0 + 1.1 * s, z);
      const cap = mesh(root, new THREE.SphereGeometry(1.1 * s, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2), i % 3 ? capM : capM2, x, y0 + 2.1 * s, z);
      cap.castShadow = true;
    }
  } else if (kind === 'volcano') {
    const v = mesh(root, new THREE.CylinderGeometry(9, 32, 26, 14, 1, true), std('#2a1c1c', { roughness: 1 }), 0, 12, -70, false);
    v.material.side = THREE.DoubleSide;
    const lavaTop = mesh(root, new THREE.CircleGeometry(9, 14), new THREE.MeshBasicMaterial({ color: '#ff6a1a', toneMapped: false }), 0, 24.5, -70, false);
    lavaTop.rotation.x = -Math.PI / 2;
    const v2 = mesh(root, new THREE.ConeGeometry(18, 20, 10), std('#241818', { roughness: 1 }), -55, 9, -45, false);
    v2.rotation.y = 0.3;
    anim.push((dt, t) => { lavaTop.material.color.setHSL(0.05, 1, 0.5 + 0.08 * Math.sin(t * 2)); });
  } else if (kind === 'icebergs') {
    const ice = new THREE.MeshStandardMaterial({ color: '#e8f6ff', emissive: '#4a8ab8', emissiveIntensity: 0.12, roughness: 0.3, metalness: 0.05, flatShading: true });
    const sea = mesh(root, new THREE.RingGeometry(46, 160, 40), new THREE.MeshStandardMaterial({ color: '#2a6a98', roughness: 0.2, metalness: 0.3 }), 0, 0.4, 0, false);
    sea.rotation.x = -Math.PI / 2;
    for (let i = 0; i < 16; i++) {
      const [x, z] = onEdge(rand, 38);
      const s = 2 + rand() * 5;
      const berg = mesh(root, new THREE.DodecahedronGeometry(s, 0), ice, x, hillish(x, z) + s * 0.35, z);
      berg.scale.set(1, 0.7 + rand() * 0.8, 1);
      berg.rotation.y = rand() * 3;
    }
    // a lighthouse on the far shore with a turning beam
    const lh = new THREE.Group();
    lh.position.set(36, hillish(36, -24), -24);
    mesh(lh, new THREE.CylinderGeometry(1.0, 1.5, 9, 10), std('#f2f2f2'), 0, 4.5, 0);
    for (let k = 0; k < 3; k++) mesh(lh, new THREE.CylinderGeometry(1.08 - k * 0.12, 1.2 - k * 0.12, 1.0, 10), std('#c8303a'), 0, 1.5 + k * 3, 0);
    mesh(lh, new THREE.CylinderGeometry(0.8, 0.8, 1.2, 10), new THREE.MeshBasicMaterial({ color: '#fff4c0', toneMapped: false }), 0, 9.6, 0, false);
    mesh(lh, new THREE.ConeGeometry(1.1, 1.3, 10), std('#2a2a30'), 0, 10.9, 0);
    const beam = mesh(lh, new THREE.ConeGeometry(2.4, 18, 12, 1, true).rotateZ(Math.PI / 2).translate(9, 0, 0), new THREE.MeshBasicMaterial({ color: '#fff4c0', transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }), 0, 9.6, 0, false);
    root.add(lh);
    anim.push((dt) => { beam.rotation.y += dt * 0.6; });
  } else if (kind === 'island') {
    // the erupting volcano behind the map, and the sea all around the island
    const sea = mesh(root, new THREE.RingGeometry(50, 160, 40), new THREE.MeshStandardMaterial({ color: '#1f5a7a', roughness: 0.25, metalness: 0.3 }), 0, 0.6, 0, false);
    sea.rotation.x = -Math.PI / 2;
    const v = mesh(root, new THREE.CylinderGeometry(7, 30, 30, 14, 1, true), std('#2e2622', { roughness: 1 }), 8, 14, -72, false);
    v.material.side = THREE.DoubleSide;
    const lavaTop = mesh(root, new THREE.CircleGeometry(7, 14), new THREE.MeshBasicMaterial({ color: '#ff6a1a', toneMapped: false }), 8, 28.6, -72, false);
    lavaTop.rotation.x = -Math.PI / 2;
    for (let k = 0; k < 4; k++) {
      const flow = mesh(root, new THREE.BoxGeometry(1.2, 0.3, 26), new THREE.MeshBasicMaterial({ color: '#ff5a10', toneMapped: false }), 8 + (k - 1.5) * 6, 16, -60, false);
      flow.rotation.set(-0.95, (k - 1.5) * 0.25, 0);
    }
    const plume = mesh(root, new THREE.ConeGeometry(9, 26, 10, 1, true), new THREE.MeshBasicMaterial({ color: '#3a3032', transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }), 8, 42, -72, false);
    plume.rotation.x = Math.PI;
    anim.push((dt, t) => {
      lavaTop.material.color.setHSL(0.05, 1, 0.5 + 0.1 * Math.sin(t * 2.3));
      plume.rotation.y += dt * 0.15;
      plume.scale.set(1 + 0.05 * Math.sin(t), 1, 1 + 0.05 * Math.sin(t));
    });
  } else if (kind === 'city') {
    const win = document.createElement('canvas');
    win.width = 64; win.height = 128;
    const cx = win.getContext('2d');
    cx.fillStyle = '#10121c'; cx.fillRect(0, 0, 64, 128);
    for (let y = 4; y < 128; y += 10) for (let x = 4; x < 64; x += 10) {
      if (Math.random() < 0.55) { cx.fillStyle = Math.random() < 0.8 ? '#ffd88a' : '#7ad8ff'; cx.fillRect(x, y, 5, 6); }
    }
    const tex = new THREE.CanvasTexture(win);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    const neon = ['#ff3d9f', '#3aa0ff', '#ffd24a', '#7affc0'];
    const cityM = new THREE.MeshStandardMaterial({ color: '#2a2c3a', emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.9, roughness: 0.7, flatShading: true });
    const signM = neon.map((c) => new THREE.MeshBasicMaterial({ color: c, toneMapped: false }));
    for (let i = 0; i < 34; i++) {
      const [x, z] = onEdge(rand, 34);
      const w = 4 + rand() * 6, d = 4 + rand() * 6, h = 8 + rand() * 26;
      const geo = new THREE.BoxGeometry(w, h, d);
      const uv = geo.attributes.uv;
      const rx = Math.max(1, Math.round(w / 3)), ry = Math.max(1, Math.round(h / 6));
      for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * rx, uv.getY(k) * ry);
      const b = mesh(root, geo, cityM, x, h / 2 + hillish(x, z) - 0.5, z);
      b.rotation.y = Math.round(rand() * 4) * (Math.PI / 2) + (rand() - 0.5) * 0.2;
      if (rand() < 0.5) {
        const sign = mesh(root, new THREE.BoxGeometry(w * 0.6, 0.8, 0.2), signM[i % neon.length], x, h * (0.5 + rand() * 0.4), z, false);
        sign.rotation.y = b.rotation.y;
        sign.translateZ(d / 2 + 0.15);
      }
    }
  }
  return anim;
}

function hillish(x, z) { return hillY(x, z); }

/** Ice floes drifting along the banks of a frozen canal (one merged mesh). */
function buildFloes(path, hw, rand) {
  const geos = [];
  const p = new THREE.Vector3(), t = new THREE.Vector3();
  for (let i = 0; i < 46; i++) {
    path.sample(rand() * path.length, p, t);
    const side = rand() < 0.5 ? -1 : 1;
    const off = (hw - 0.2 + rand() * 1.3) * side;
    const r = 0.35 + rand() * 0.75;
    const g = new THREE.CylinderGeometry(r, r * 1.08, 0.14, 5 + ((rand() * 3) | 0));
    g.rotateY(rand() * 3);
    g.translate(p.x - t.z * off, 0.06, p.z + t.x * off);
    geos.push(g.toNonIndexed());
  }
  const m = new THREE.Mesh(mergeGeos(geos), new THREE.MeshStandardMaterial({ color: '#f4fbff', roughness: 0.35, metalness: 0.05, flatShading: true }));
  m.receiveShadow = true;
  return m;
}

/** A glowing lava river with dark crusted banks, and a bridge wherever a road crosses it. */
function buildLava(root, lava, paths) {
  const lavaM = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  const river = new THREE.Mesh(ribbon(lava, [
    { off: -3.2, color: '#1c1614' }, { off: -2.4, color: '#4a1a0a' }, { off: -1.5, color: '#e8420e' },
    { off: 0, color: '#ffb03a' }, { off: 1.5, color: '#e8420e' }, { off: 2.4, color: '#4a1a0a' }, { off: 3.2, color: '#1c1614' },
  ], 0.02), lavaM);
  root.add(river);
  // bridges: find where each road passes over the river
  const stone = new THREE.MeshStandardMaterial({ color: '#5a524a', roughness: 1, flatShading: true });
  const wood = new THREE.MeshStandardMaterial({ color: '#6a4a2e', roughness: 0.9, flatShading: true });
  const chain = new THREE.MeshStandardMaterial({ color: '#2a2a2e', metalness: 0.6, roughness: 0.4, flatShading: true });
  for (const path of paths) {
    let best = null;
    for (let i = 0; i < path.pts.length; i += 2) {
      const q = path.pts[i];
      const d = lava.distanceTo(q.x, q.z);
      if (d < 1.0 && (!best || d < best.d)) best = { d, i };
    }
    if (!best) continue;
    const a = path.pts[Math.max(0, best.i - 2)], b = path.pts[Math.min(path.pts.length - 1, best.i + 2)], c = path.pts[best.i];
    const ang = Math.atan2(b.x - a.x, b.z - a.z);
    const g = new THREE.Group();
    g.position.set(c.x, 0, c.z);
    g.rotation.y = ang;
    const L = 8.5, Wd = 4.6;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(Wd, 0.14, L), wood);
    deck.position.y = 0.06;
    deck.receiveShadow = true;
    g.add(deck);
    for (let k = 0; k < 9; k++) {
      const plank = new THREE.Mesh(new THREE.BoxGeometry(Wd + 0.1, 0.04, 0.12), stone);
      plank.position.set(0, 0.15, -L / 2 + 0.5 + k * ((L - 1) / 8));
      g.add(plank);
    }
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const tower = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.6, 0.6), stone);
        tower.position.set(sx * (Wd / 2 + 0.3), 0.8, sz * (L / 2 - 0.3));
        tower.castShadow = true;
        g.add(tower);
      }
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, L - 0.6), chain);
      rail.position.set(sx * (Wd / 2 + 0.3), 1.0, 0);
      g.add(rail);
      for (let k = 1; k < 6; k++) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.9, 0.1), chain);
        post.position.set(sx * (Wd / 2 + 0.3), 0.5, -L / 2 + k * (L / 6));
        g.add(post);
      }
    }
    root.add(g);
  }
  return (t) => { lavaM.color.setScalar(0.85 + 0.15 * Math.sin(t * 1.7)); };
}

function buildFlowers(root, roadDist, plotPositions, rand) {
  const n = 380;
  const geo = new THREE.IcosahedronGeometry(0.055, 0);
  geo.scale(1, 0.5, 1);
  const fm = new THREE.MeshStandardMaterial({ color: '#ffffff', flatShading: true, roughness: 0.8 });
  addWind(fm, 1.2, true);
  const im = new THREE.InstancedMesh(geo, fm, n);
  const cols = ['#d8bc5a', '#e8e4d8', '#e8e4d8', '#a894c0', '#c86a58'].map((c) => new THREE.Color(c));
  const m = new THREE.Matrix4();
  let k = 0, guard = 0;
  while (k < n && guard++ < 8000) {
    const x = (rand() - 0.5) * 80, z = (rand() - 0.5) * 60;
    if (roadDist(x, z) < ROAD_WIDTH + 0.8) continue;
    if (plotPositions.some((q) => Math.hypot(q.x - x, q.z - z) < 2.3)) continue;
    m.makeTranslation(x, 0.14, z);
    im.setMatrixAt(k, m);
    im.setColorAt(k, cols[k % cols.length]);
    k++;
  }
  im.count = k;
  root.add(im);
}

/* ------------------------------------------------------------- Living map */

// Shared clock for wind; world.update() advances it.
const WIND = { uTime: { value: 0 } };

/** Sways instanced vegetation: the higher the vertex above the ground, the more it moves. */
function addWind(material, amount, flat = false) {
  material.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = WIND.uTime;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 wOrigin = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
      #else
        vec3 wOrigin = vec3(0.0);
      #endif
      float wH = ${flat ? '0.1' : 'max(position.y, 0.0)'};
      float wPhase = uTime * 1.7 + wOrigin.x * 0.31 + wOrigin.z * 0.23;
      float wGust = 0.6 + 0.4 * sin(uTime * 0.37 + wOrigin.x * 0.05);
      transformed.x += sin(wPhase) * ${amount.toFixed(3)} * wH * wH * wGust;
      transformed.z += cos(wPhase * 0.8) * ${(amount * 0.5).toFixed(3)} * wH * wH * wGust;`);
  };
  material.customProgramCacheKey = () => 'wind' + amount + flat + liteKey();
}

// Birds per decor: colour, count, size.
const BIRDS = {
  palm: { color: '#e8e8e8', n: 8, size: 0.7 }, // gulls
  pine: { color: '#2b2f36', n: 11, size: 0.65 },
  snowpine: { color: '#3a3f48', n: 7, size: 0.6 },
  cactus: { color: '#2a2220', n: 4, size: 0.9 }, // vultures
  shrub: { color: '#2a2220', n: 5, size: 0.8 },
  deadtree: { color: '#15161a', n: 9, size: 0.7 }, // crows
};

function buildBirds(root, rand, spec) {
  // One flock = 3 instanced meshes (bodies, left wings, right wings) → 3 draw calls in total.
  const wingGeo = new THREE.BufferGeometry();
  // One wing: a thin triangle from the body outwards (x > 0); the right wing is the mirror.
  wingGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.25, 0, 0, -0.25, 1, 0, -0.05], 3));
  wingGeo.computeVertexNormals();
  const m = new THREE.MeshBasicMaterial({ color: spec.color, side: THREE.DoubleSide });
  const bodyGeo = new THREE.ConeGeometry(0.12, 0.7, 4);
  bodyGeo.rotateX(Math.PI / 2);
  const bodies = new THREE.InstancedMesh(bodyGeo, m, spec.n);
  const lefts = new THREE.InstancedMesh(wingGeo, m, spec.n);
  const rights = new THREE.InstancedMesh(wingGeo, m, spec.n);
  for (const im of [bodies, lefts, rights]) { im.frustumCulled = false; root.add(im); }
  // Scratch hierarchy used only to compute matrices (never added to the scene).
  const g = new THREE.Object3D(), l = new THREE.Object3D(), r = new THREE.Object3D();
  g.add(l, r);
  g.scale.setScalar(spec.size);
  const cx = (rand() - 0.5) * 30, cz = (rand() - 0.5) * 20;
  const birds = [];
  for (let i = 0; i < spec.n; i++) {
    birds.push({
      rad: 10 + rand() * 18, h: 11 + rand() * 7, sp: (0.25 + rand() * 0.2) * (rand() < 0.5 ? -1 : 1),
      a: rand() * Math.PI * 2, flap: rand() * 6, scared: 0, lift: 0, x: 0, z: 0,
    });
  }
  return {
    update(dt, t) {
      birds.forEach((b, i) => {
        const boost = 1 + b.scared * 2.2;
        b.a += b.sp * dt * boost * (12 / b.rad);
        b.scared = Math.max(0, b.scared - dt * 0.25);
        b.lift += ((b.scared > 0 ? 9 : 0) - b.lift) * Math.min(1, dt * 1.5);
        b.x = cx + Math.cos(b.a) * b.rad;
        b.z = cz + Math.sin(b.a) * b.rad * 0.7;
        const y = b.h + b.lift + Math.sin(t * 0.7 + b.rad) * 0.8;
        g.position.set(b.x, y, b.z);
        const ahead = b.a + Math.sign(b.sp) * 0.1;
        g.lookAt(cx + Math.cos(ahead) * b.rad, y, cz + Math.sin(ahead) * b.rad * 0.7);
        // Glide most of the time, flap in bursts (all the time while scared).
        const flapping = b.scared > 0.05 || Math.sin(t * 0.5 + b.rad) > 0.3;
        b.flap += dt * (flapping ? 14 * boost : 2);
        const w = flapping ? Math.sin(b.flap) * 0.9 : 0.12;
        l.rotation.z = w;
        r.rotation.set(0, Math.PI, -w); // mirrored wing
        g.updateMatrixWorld(true);
        bodies.setMatrixAt(i, g.matrixWorld);
        lefts.setMatrixAt(i, l.matrixWorld);
        rights.setMatrixAt(i, r.matrixWorld);
      });
      bodies.instanceMatrix.needsUpdate = lefts.instanceMatrix.needsUpdate = rights.instanceMatrix.needsUpdate = true;
    },
    scare(pos, rr) {
      for (const b of birds) if (Math.hypot(b.x - pos.x, b.z - pos.z) < rr + 10) b.scared = 1;
    },
  };
}
