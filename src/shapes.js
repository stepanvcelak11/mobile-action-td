// Building blocks of every model: boxes with chamfered edges and round cylinders with a small bevel.
// The bevels catch the light, which is what makes a part read as machined metal and not as a cube.
// Same arguments as THREE.BoxGeometry / CylinderGeometry; normals are baked, so use smooth materials.
import * as THREE from 'three';

function geo(tris, normals) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tris), 3));
  if (normals) g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(normals), 3));
  else g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

export function boxG(w, h, d, c = Math.min(0.055, Math.min(w, h, d) * 0.2)) {
  if (Math.min(w, h, d) < 0.09) return new THREE.BoxGeometry(w, h, d).toNonIndexed();
  const H = [w / 2, h / 2, d / 2], out = [];
  // polygon of corner points, wound to face away from the centre
  const face = (pts) => {
    const [a, b, e] = pts;
    const u = b.map((v, i) => v - a[i]), v = e.map((x, i) => x - a[i]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    if (n[0] * a[0] + n[1] * a[1] + n[2] * a[2] < 0) pts.reverse();
    for (let i = 1; i < pts.length - 1; i++) out.push(...pts[0], ...pts[i], ...pts[i + 1]);
  };
  // corner s (signs), lying on the face of axis k
  const P = (s, k) => s.map((v, i) => v * (i === k ? H[i] : H[i] - c));
  const S = [-1, 1];
  for (let k = 0; k < 3; k++) {
    const a = (k + 1) % 3, b = (k + 2) % 3;
    const sg = (x, y, z) => { const s = [0, 0, 0]; s[k] = x; s[a] = y; s[b] = z; return s; };
    for (const x of S) face([P(sg(x, -1, -1), k), P(sg(x, 1, -1), k), P(sg(x, 1, 1), k), P(sg(x, -1, 1), k)]);
    for (const y of S) for (const z of S) face([P(sg(-1, y, z), a), P(sg(1, y, z), a), P(sg(1, y, z), b), P(sg(-1, y, z), b)]);
  }
  for (const x of S) for (const y of S) for (const z of S) face([P([x, y, z], 0), P([x, y, z], 1), P([x, y, z], 2)]);
  return geo(out);
}

/** Up to 8 sides and a big radius = a faceted prism (hexagonal bases); otherwise a round, smooth barrel. */
export function cylG(rt, rb, h, seg = 8, hs = 1, open = false, ...rest) {
  if (open || rest.length) return new THREE.CylinderGeometry(rt, rb, h, seg, hs, open, ...rest);
  const R = Math.max(rt, rb), flat = seg <= 8 && R > 0.4;
  const n = flat ? seg : R < 0.05 ? 6 : R < 0.13 ? 10 : R < 0.45 ? 14 : 22;
  const c = R < 0.09 || h < 0.05 ? 0 : Math.min(0.05, R * 0.16, h * 0.3);
  const prof = c ? [[0, h / 2], [Math.max(0, rt - c), h / 2], [rt, h / 2 - c], [rb, -h / 2 + c], [Math.max(0, rb - c), -h / 2], [0, -h / 2]] : [[0, h / 2], [rt, h / 2], [rb, -h / 2], [0, -h / 2]];
  const pos = [], nor = [];
  for (let j = 0; j < prof.length - 1; j++) {
    const [r0, y0] = prof[j], [r1, y1] = prof[j + 1];
    const l = Math.hypot(r1 - r0, y1 - y0) || 1, nr = (y0 - y1) / l, ny = (r1 - r0) / l;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, b = ((i + 1) / n) * Math.PI * 2, m = (a + b) / 2;
      const v = (r, y, t) => { const q = flat ? m : t; pos.push(Math.sin(t) * r, y, Math.cos(t) * r); nor.push(Math.sin(q) * nr, ny, Math.cos(q) * nr); };
      if (r1 > 0) { v(r0, y0, a); v(r1, y1, a); v(r1, y1, b); }
      if (r0 > 0) { v(r0, y0, a); v(r1, y1, b); v(r0, y0, b); }
    }
  }
  return geo(pos, nor);
}

/** Armour hull: a side profile [[z, y], …] extruded across x, with bevelled edges. */
export function hullG(profile, width, bevel = 0.06) {
  const s = new THREE.Shape(profile.map(([z, y]) => new THREE.Vector2(-z, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: width - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 1 });
  g.translate(0, 0, -(width - bevel * 2) / 2);
  g.rotateY(Math.PI / 2);
  g.deleteAttribute('uv');
  const f = g.index ? g.toNonIndexed() : g;
  f.computeVertexNormals();
  return f;
}

// Surface kinds for MeshStandardMaterial, drawn by the shader patch in lite.js: no textures, no UVs.
export const METAL = { STANDARD: '', SURF: 1 };
export const HIDE = { STANDARD: '', SURF: 2 };
