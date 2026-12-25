// Natural vegetation and stones: crowns are made of leaf and needle cards (alpha-tested textures painted
// once on a canvas), grass is clumps of real blades, rocks are rounded and weathered. No image files.
import * as THREE from 'three';
import { liteKey } from './lite.js';

// phones get fewer, larger cards
const FEW = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/* -------------------------------------------------------------- textures */
const texCache = {};
/** Greyscale card (tinted per instance). kind: leaf | needle | grass | frond */
function cardTexture(kind) {
  if (texCache[kind]) return texCache[kind];
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), r = rng(kind.length * 91 + 5);
  const tone = (l) => { const v = Math.round(l * 255); return `rgb(${v},${v},${Math.round(v * 0.9)})`; };
  g.lineCap = 'round';
  if (kind === 'leaf') {
    for (let i = 0; i < 230; i++) {
      const a = r() * 6.283, d = Math.sqrt(r()) * 104, k = i / 230;
      g.save(); g.translate(128 + Math.cos(a) * d, 128 + Math.sin(a) * d); g.rotate(a + (r() - 0.5) * 2.4);
      g.fillStyle = tone(0.38 + k * 0.42 + r() * 0.2);
      const L = 11 + r() * 8, W = L * 0.42;
      g.beginPath(); g.moveTo(-L, 0); g.quadraticCurveTo(0, -W * 1.5, L, 0); g.quadraticCurveTo(0, W * 1.5, -L, 0); g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.18)'; g.lineWidth = 1; g.beginPath(); g.moveTo(-L, 0); g.lineTo(L, 0); g.stroke();
      g.restore();
    }
  } else if (kind === 'needle') {
    // a fir branch, stem at the bottom edge, tip at the top
    const twig = (x, y, a, L, d) => {
      const x2 = x + Math.cos(a) * L, y2 = y + Math.sin(a) * L;
      g.strokeStyle = tone(0.3); g.lineWidth = d ? 2 : 5; g.beginPath(); g.moveTo(x, y); g.lineTo(x2, y2); g.stroke();
      const n = Math.round(L / 2.6);
      for (let i = 0; i < n; i++) {
        const t = i / n, nx = x + (x2 - x) * t, ny = y + (y2 - y) * t;
        for (const s of [-1, 1]) {
          const na = a + s * (0.75 + r() * 0.35), nl = 11 + r() * 8;
          g.strokeStyle = tone(0.42 + t * 0.32 + r() * 0.24); g.lineWidth = 2.6;
          g.beginPath(); g.moveTo(nx, ny); g.lineTo(nx + Math.cos(na) * nl, ny + Math.sin(na) * nl); g.stroke();
        }
      }
    };
    const up = -Math.PI / 2;
    for (let i = 0; i < 9; i++) for (const s of [-1, 1]) twig(128, 250 - i * 23, up + s * (0.95 - i * 0.03), Math.max(20, 104 - i * 9 + r() * 12), 1);
    twig(128, 254, up, 226, 0);
  } else {
    const n = kind === 'grass' ? 34 : 0;
    for (let i = 0; i < n; i++) {
      const x = 20 + r() * 216, h = 110 + r() * 134, lean = (r() - 0.5) * 100, w = 3.4 + r() * 3.4;
      const gr = g.createLinearGradient(0, 256, 0, 256 - h);
      gr.addColorStop(0, tone(0.3 + r() * 0.1)); gr.addColorStop(1, tone(0.68 + r() * 0.3));
      g.fillStyle = gr;
      g.beginPath(); g.moveTo(x - w, 258); g.quadraticCurveTo(x - w * 0.6 + lean * 0.2, 256 - h * 0.6, x + lean, 256 - h);
      g.quadraticCurveTo(x + w * 0.8 + lean * 0.2, 256 - h * 0.6, x + w, 258); g.fill();
    }
    if (kind === 'frond') {
      for (let i = 0; i < 46; i++) for (const s of [-1, 1]) {
        const y = 250 - i * 5, L = 22 + 92 * Math.sin(Math.min(1, (i + 5) / 46) * 2.9);
        g.strokeStyle = tone(0.45 + r() * 0.45); g.lineWidth = 4.2;
        g.beginPath(); g.moveTo(128, y); g.quadraticCurveTo(128 + s * L * 0.6, y - 16, 128 + s * L, y + 4 + r() * 8); g.stroke();
      }
      g.strokeStyle = tone(0.75); g.lineWidth = 5; g.beginPath(); g.moveTo(128, 256); g.lineTo(128, 16); g.stroke();
    }
  }
  // spread the colour under the transparent texels, so far-away mip levels get no dark fringe
  const im = g.getImageData(0, 0, S, S), d = im.data;
  let sum = 0, cnt = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { sum += d[i]; cnt++; }
  const avg = sum / Math.max(1, cnt);
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] < 8) { d[i] = d[i + 1] = avg; d[i + 2] = avg * 0.9; d[i + 3] = 1; }
  const t = new THREE.DataTexture(new Uint8Array(d.buffer.slice(0)), S, S, THREE.RGBAFormat);
  t.flipY = true; t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 2;
  t.needsUpdate = true; t.userData = { shared: true };
  return (texCache[kind] = t);
}

/** Double-sided card material whose normals are not flipped, so a crown shades like one soft volume. */
export function cardMaterial(kind, addWind, sway) {
  const m = new THREE.MeshLambertMaterial({ color: '#ffffff', map: cardTexture(kind), vertexColors: true, alphaTest: 0.42, side: THREE.DoubleSide });
  addWind(m, sway);
  const wind = m.onBeforeCompile;
  m.onBeforeCompile = (sh) => {
    wind(sh);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace(/gl_FrontFacing \? 1\.0 : - ?1\.0/, '1.0'))
      // mip levels average the leaves away; raise alpha with distance to keep crowns full
      .replace('#include <alphatest_fragment>', `diffuseColor.a *= 1.0 + 0.45 * max( 0.0, log2( max( fwidth( vMapUv.x ), fwidth( vMapUv.y ) ) * 256.0 ) );
      #include <alphatest_fragment>`);
  };
  m.customProgramCacheKey = () => 'card' + sway + liteKey();
  return m;
}
/** Shadow material with the leaves cut out (InstancedMesh.customDepthMaterial). */
export function cardDepth(kind) {
  return new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: cardTexture(kind), alphaTest: 0.42, side: THREE.DoubleSide });
}

/* -------------------------------------------------------------- geometry */
class Cards {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; }
  /** Quad from `at`: right and up are full edge vectors (up starts at the bottom centre). normal(p) and shade(p) per corner. */
  add(at, right, up, normal, shade, bend = 0) {
    const o = this.p.length / 3, v = new THREE.Vector3();
    for (const [a, b] of [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]]) {
      v.copy(at).addScaledVector(right, a).addScaledVector(up, b);
      if (b) v.y -= bend;
      const n = normal(v), s = shade(v);
      this.p.push(v.x, v.y, v.z); this.n.push(n.x, n.y, n.z); this.u.push(a + 0.5, b); this.c.push(s, s, s);
    }
    this.i.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  build() {
    const g = new THREE.BufferGeometry();
    const f = (a, k) => new THREE.Float32BufferAttribute(a, k);
    g.setAttribute('position', f(this.p, 3)); g.setAttribute('normal', f(this.n, 3));
    g.setAttribute('uv', f(this.u, 2)); g.setAttribute('color', f(this.c, 3)); g.setIndex(this.i);
    return g;
  }
}
const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** Leafy crown: cards scattered over a few overlapping blobs [x, y, z, radius]. */
export function crownG(blobs, perBlob, size, seed = 3) {
  if (FEW) { perBlob = Math.round(perBlob * 0.6); size *= 1.25; }
  const r = rng(seed), out = new Cards();
  let y0 = 1e9, y1 = -1e9;
  const mid = V(0, 0, 0);
  for (const [x, y, z, R] of blobs) { y0 = Math.min(y0, y - R); y1 = Math.max(y1, y + R); mid.add(V(x, y, z)); }
  mid.divideScalar(blobs.length); mid.y -= 0.25;
  const normal = (p) => p.clone().sub(mid).normalize().add(V(0, 0.35, 0)).normalize();
  const shade = (p) => 0.5 + 0.75 * Math.min(1, Math.max(0, (p.y - y0) / (y1 - y0)));
  for (const [x, y, z, R] of blobs) for (let i = 0; i < perBlob; i++) {
    // evenly spread directions (golden spiral), cards lie roughly along the crown surface
    const t = (i + 0.5) / perBlob, ph = i * 2.39996 + r(), cy = 1 - 1.85 * t, sr = Math.sqrt(Math.max(0, 1 - cy * cy));
    const dir = V(Math.cos(ph) * sr, cy, Math.sin(ph) * sr);
    const face = dir.clone().add(V(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(1.0)).normalize();
    const right = V(0, 1, 0).cross(face); if (right.lengthSq() < 0.02) right.set(1, 0, 0); right.normalize();
    const up = face.clone().cross(right).normalize();
    const roll = r() * 6.28, R2 = right.clone().multiplyScalar(Math.cos(roll)).addScaledVector(up, Math.sin(roll));
    const U2 = face.clone().cross(R2).normalize(), s = size * (0.8 + r() * 0.45);
    const at = V(x, y, z).addScaledVector(dir, R * 0.72).addScaledVector(U2, -s / 2);
    out.add(at, R2.multiplyScalar(s), U2.multiplyScalar(s), normal, shade);
  }
  return out.build();
}

/** Fir: whorls of drooping branch cards around the trunk. */
export function firG(seed = 9) {
  const r = rng(seed), out = new Cards();
  const H = 3.5, tiers = FEW ? 6 : 8;
  const normal = (p) => V(p.x, 0.55, p.z).normalize();
  const shade = (p) => (0.42 + 0.5 * Math.min(1, Math.hypot(p.x, p.z) / 0.9)) * (0.8 + 0.42 * p.y / H);
  for (let t = 0; t < tiers; t++) {
    const k = t / (tiers - 1), y = 0.62 + k * (H - 1.15), L = 1.3 * (1 - k * 0.76), n = FEW ? 5 : t < 5 ? 6 : 5, a0 = r() * 6.28;
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * 6.283 + (r() - 0.5) * 0.35, len = L * (0.85 + r() * 0.3), ca = Math.cos(a), sa = Math.sin(a);
      const tilt = (r() - 0.5) * 0.5, w = len * (FEW ? 1.15 : 0.95);
      out.add(V(ca * 0.03, y + r() * 0.1, sa * 0.03), V(-sa * w, tilt * w, ca * w), V(ca * len, -0.22 * len + k * 0.35, sa * len), normal, shade, 0.1 * len);
    }
  }
  for (const a of [0.3, 1.87]) out.add(V(0, H - 0.95, 0), V(Math.cos(a) * 0.62, 0, Math.sin(a) * 0.62), V(0, 1.0, 0), normal, () => 1.05);
  return out.build();
}

/** Palm crown: arching fronds, two segments each. */
export function palmG(cx, cy) {
  const out = new Cards(), r = rng(4);
  const normal = () => V(0, 1, 0);
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * 6.283 + r() * 0.3, len = 1.9 + r() * 0.4, ca = Math.cos(a), sa = Math.sin(a), rise = 0.55 - (i % 3) * 0.4;
    out.add(V(cx, cy, 0), V(-sa * 1.0, 0.18 * (r() - 0.5), ca * 1.0), V(ca * len, rise * len * 0.6, sa * len), normal, (p) => 0.75 + 0.35 * Math.min(1, Math.hypot(p.x - cx, p.z) / 1.6), 0.55 * len);
  }
  return out.build();
}

/** A clump of grass: three crossed cards. */
export function grassG(w = 0.95, h = 0.5, n = 3) {
  const out = new Cards(), normal = () => V(0, 1, 0);
  for (let i = 0; i < n; i++) {
    const a = i * (3.14 / n);
    out.add(V(Math.sin(a) * 0.08, -0.03, Math.cos(a) * 0.08), V(Math.cos(a) * w, 0, Math.sin(a) * w), V(0, h, 0), normal, (p) => (p.y > 0.1 ? 1.1 : 0.62));
  }
  return out.build();
}

/** Weathered boulder: a lumpy, cut sphere with half-soft edges. */
export function rockG(R = 0.6, seed = 1, detail = 2) {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, r = rng(seed), v = V(0, 0, 0);
  const cuts = Array.from({ length: 9 }, () => [V(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), 0.66 + r() * 0.22]);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    for (const [n, d] of cuts) { const k = v.dot(n) - d; if (k > 0) v.addScaledVector(n, -k * 0.94); }
    v.multiplyScalar(R * (1 + 0.045 * Math.sin(v.x * 7 + 1) * Math.sin(v.y * 6) + 0.03 * Math.sin(v.z * 11 + v.x * 5)));
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  // average the normals of touching corners, then mix with the face normal
  const n = g.attributes.normal, sum = new Map(), key = (i) => `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
  for (let i = 0; i < p.count; i++) { const k = key(i), s = sum.get(k) || V(0, 0, 0); s.add(v.fromBufferAttribute(n, i)); sum.set(k, s); }
  for (let i = 0; i < p.count; i++) { v.copy(sum.get(key(i))).normalize().multiplyScalar(1.6).add(V(n.getX(i), n.getY(i), n.getZ(i))).normalize(); n.setXYZ(i, v.x, v.y, v.z); }
  return g;
}
