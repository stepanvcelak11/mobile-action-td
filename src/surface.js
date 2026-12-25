// Procedural surface art: every texture is painted once on a canvas, so the game ships no image files.
//   groundTexture(kind)  tileable detail (grass blades, sand ripples, snow, cracked rock)
//   roadTexture(colors)  road strip with ruts, gravel and ragged, transparent edges
//   padTexture()         concrete foundation for the build pads
//   buildClouds(theme) / buildMountains(theme, rand)   the horizon behind the battlefield
import * as THREE from 'three';
import { liteKey } from './lite.js';

const COARSE = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
/** Draw something at (x, y) and at its wrapped copies, so the tile has no seams. */
function wrapped(S, x, y, r, fn) {
  for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
    if (x + ox > -r && x + ox < S + r && y + oy > -r && y + oy < S + r) fn(x + ox, y + oy);
  }
}
function blotches(g, S, r, n, min, max, tones) {
  for (let i = 0; i < n; i++) {
    const rad = min + r() * (max - min), tone = tones[(r() * tones.length) | 0];
    wrapped(S, r() * S, r() * S, rad, (x, y) => {
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, tone); gr.addColorStop(1, tone.replace(/[\d.]+\)$/, '0)'));
      g.fillStyle = gr;
      g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    });
  }
}

const GROUND_KIND = { pine: 'grass', palm: 'grass', deadtree: 'grass', cactus: 'sand', shrub: 'sand', snowpine: 'snow', obsidian: 'rock', lamp: 'rock' };
export function groundTexture(decor) {
  const kind = GROUND_KIND[decor] || 'grass';
  const S = 512, [c, g] = canvas(S, S), r = rng(77);
  g.fillStyle = '#d2d2d2';
  g.fillRect(0, 0, S, S);
  blotches(g, S, r, 46, 40, 120, ['rgba(255,255,255,0.20)', 'rgba(110,110,110,0.20)']);
  if (kind === 'grass') {
    blotches(g, S, r, 90, 8, 34, ['rgba(255,240,200,0.22)', 'rgba(60,62,48,0.22)']);
    for (let i = 0; i < 9000; i++) {
      const len = 3 + r() * 7, a = r() * 6.283, l = r();
      g.strokeStyle = l < 0.5 ? `rgba(58,62,40,${0.08 + r() * 0.2})` : `rgba(255,248,215,${0.08 + r() * 0.2})`;
      g.lineWidth = 0.8 + r();
      wrapped(S, r() * S, r() * S, 18, (x, y) => { g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); g.stroke(); });
    }
  } else if (kind === 'sand') {
    for (let k = 0; k < 32; k++) {
      const y0 = (k / 32) * S, amp = 5 + r() * 3;
      for (const [dy, col] of [[0, 'rgba(255,250,235,0.16)'], [4, 'rgba(110,85,60,0.10)']]) {
        g.strokeStyle = col; g.lineWidth = 3;
        g.beginPath();
        for (let x = 0; x <= S; x += 8) g.lineTo(x, y0 + dy + Math.sin((x / S) * Math.PI * 4 + k * 0.7) * amp);
        g.stroke();
      }
    }
    speckle(g, S, r, 900);
  } else if (kind === 'snow') {
    blotches(g, S, r, 60, 14, 44, ['rgba(255,255,255,0.5)', 'rgba(150,170,195,0.18)']);
    speckle(g, S, r, 260);
  } else {
    speckle(g, S, r, 1300);
    g.lineCap = 'round';
    for (let k = 0; k < 26; k++) {
      let x = r() * S, y = r() * S, a = r() * 6.28;
      for (let j = 0; j < 9; j++) {
        const nx = x + Math.cos(a) * 16, ny = y + Math.sin(a) * 16;
        g.strokeStyle = 'rgba(30,26,26,0.45)'; g.lineWidth = 2.4 - j * 0.2;
        wrapped(S, x, y, 20, (X, Y) => { g.beginPath(); g.moveTo(X, Y); g.lineTo(X + nx - x, Y + ny - y); g.stroke(); });
        x = (nx + S) % S; y = (ny + S) % S; a += (r() - 0.5) * 1.3;
      }
    }
  }
  return finish(new THREE.CanvasTexture(c), true, true);
}
function speckle(g, S, r, n) {
  for (let i = 0; i < n; i++) {
    const rad = 0.8 + r() * 2.2, x = r() * S, y = r() * S;
    g.fillStyle = 'rgba(60,55,50,0.35)'; g.beginPath(); g.arc(x + 1, y + 1, rad, 0, 7); g.fill();
    g.fillStyle = `rgba(255,255,255,${0.25 + r() * 0.35})`; g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill();
  }
}
function finish(t, ws, wt) {
  t.wrapS = ws ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.wrapT = wt ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = COARSE ? 1 : 4;
  return t;
}

/** Ground material: vertex colours × detail sampled at two scales, so the tiling never shows. */
export function groundMaterial(theme) {
  const m = new (COARSE ? THREE.MeshLambertMaterial : THREE.MeshStandardMaterial)({ vertexColors: true, map: groundTexture(theme.decor), ...(COARSE ? {} : { roughness: 0.96, metalness: 0 }) });
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `
      vec3 dA = texture2D( map, vMapUv ).rgb;
      vec3 dB = texture2D( map, vMapUv * 0.173 + 0.37 ).rgb;
      diffuseColor.rgb *= dA * dB * 1.95;`);
  };
  m.customProgramCacheKey = () => 'ground' + liteKey();
  return m;
}

const hex = (h, a) => { const n = parseInt(h.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };

/** Road strip: x = across the road (with a soft ragged fringe), y = along it (tiles). */
export function roadTexture([edge, main, bright, track], paved) {
  const W = 256, H = 512, [c, g] = canvas(W, H), r = rng(5);
  const pad = 34;                                   // fringe on both sides
  g.fillStyle = main;
  g.fillRect(0, 0, W, H);
  const wrapY = (y, rad, fn) => { for (const o of [-H, 0, H]) if (y + o > -rad && y + o < H + rad) fn(y + o); };
  // tone variation
  for (let i = 0; i < 90; i++) {
    const rad = 14 + r() * 46, x = r() * W, tone = [bright, edge, main][(r() * 3) | 0];
    wrapY(r() * H, rad, (y) => {
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, hex(tone, 0.38)); gr.addColorStop(1, hex(tone, 0));
      g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    });
  }
  if (paved) {
    // city street: slabs, kerb lines and a dashed centre line
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 2;
    for (let y = 0; y < H; y += 128) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    g.fillStyle = track;
    for (const x of [pad + 10, W - pad - 14]) g.fillRect(x, 0, 4, H);
    for (let y = 16; y < H; y += 128) g.fillRect(W / 2 - 3, y, 6, 64);
  } else {
    // wheel ruts: a dark groove with a light lip
    for (const x of [W * 0.34, W * 0.66]) {
      for (const [dx, w, col] of [[0, 26, hex(track, 0.5)], [0, 13, hex(edge, 0.42)], [-16, 5, hex(bright, 0.55)], [16, 5, hex(bright, 0.5)]]) {
        g.strokeStyle = col; g.lineWidth = w; g.beginPath();
        for (let y = -8; y <= H + 8; y += 8) g.lineTo(x + dx + Math.sin((y / H) * Math.PI * 4 + x) * 3.5, y);
        g.stroke();
      }
    }
    for (let i = 0; i < 480; i++) {
      const rad = 0.8 + r() * r() * 4.2, x = r() * W;
      wrapY(r() * H, 6, (y) => {
        g.fillStyle = 'rgba(0,0,0,0.28)'; g.beginPath(); g.ellipse(x + 1.2, y + 1.4, rad * 1.15, rad, 0, 0, 7); g.fill();
        g.fillStyle = hex(r() < 0.5 ? bright : '#cfc6b8', 0.75); g.beginPath(); g.ellipse(x, y, rad * 1.1, rad * 0.9, 0, 0, 7); g.fill();
      });
    }
  }
  // ragged, fading edges
  const img = g.getImageData(0, 0, W, H), d = img.data;
  const n1 = [...Array(9)].map(() => r() * 6.28);
  for (let y = 0; y < H; y++) {
    const v = (y / H) * Math.PI * 2;
    const jl = Math.sin(v * 5 + n1[0]) * 5 + Math.sin(v * 11 + n1[1]) * 4 + Math.sin(v * 23 + n1[2]) * 3;
    const jr = Math.sin(v * 4 + n1[3]) * 5 + Math.sin(v * 13 + n1[4]) * 4 + Math.sin(v * 27 + n1[5]) * 3;
    for (let x = 0; x < W; x++) {
      const e = x < W / 2 ? x - (paved ? 8 : jl + 14) : W - 1 - x - (paved ? 8 : jr + 14);
      const a = Math.max(0, Math.min(1, e / (paved ? 3 : 22)));
      d[(y * W + x) * 4 + 3] = 255 * a * a * (3 - 2 * a);
    }
  }
  g.putImageData(img, 0, 0);
  return finish(new THREE.CanvasTexture(c), false, true);
}

/** Textured strip along a road path. */
export function roadStrip(path, halfWidth, y) {
  const n = path.pts.length, pos = new Float32Array(n * 6), uv = new Float32Array(n * 4), nor = new Float32Array(n * 6), idx = [];
  const tan = new THREE.Vector3();
  const tile = halfWidth * 4;
  for (let i = 0; i < n; i++) {
    tan.subVectors(path.pts[Math.min(n - 1, i + 1)], path.pts[Math.max(0, i - 1)]).normalize();
    const p = path.pts[i];
    for (const [j, s] of [[0, -1], [1, 1]]) {
      const k = i * 2 + j;
      pos.set([p.x - tan.z * halfWidth * s, y, p.z + tan.x * halfWidth * s], k * 3);
      nor.set([0, 1, 0], k * 3);
      uv.set([j, path.cum[i] / tile], k * 2);
    }
    if (i < n - 1) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** Vertex gradient by height: dark at the bottom, light at the top. Gives foliage volume for free. */
export function shadeByHeight(geo, low = 0.62, high = 1.18) {
  const p = geo.attributes.position, col = new Float32Array(p.count * 3);
  let y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < p.count; i++) { y0 = Math.min(y0, p.getY(i)); y1 = Math.max(y1, p.getY(i)); }
  for (let i = 0; i < p.count; i++) {
    const k = low + (high - low) * ((p.getY(i) - y0) / (y1 - y0 || 1));
    col.set([k, k, k * 0.97], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

/* ------------------------------------------------------------------ horizon */
let cloudTex = null;
function cloudTexture() {
  if (cloudTex) return cloudTex;
  const W = 1024, H = 256, [c, g] = canvas(W, H), r = rng(21);
  for (let k = 0; k < 17; k++) {
    const cx = r() * W, cy = 60 + r() * 130, s = 0.45 + r() * 0.85;
    for (let i = 0; i < 26; i++) {
      const u = r() * 2 - 1, x = cx + u * 100 * s, rad = (12 + r() * 26) * s * (1 - Math.abs(u) * 0.55), y = cy - r() * 20 * s * (1 - u * u);
      for (const o of [-W, 0, W]) {
        const gr = g.createRadialGradient(x + o, y - rad * 0.2, 0, x + o, y, rad);
        gr.addColorStop(0, 'rgba(255,255,255,0.34)'); gr.addColorStop(0.6, 'rgba(255,255,255,0.16)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.fillRect(x + o - rad, y - rad, rad * 2, rad * 2);
      }
    }
  }
  cloudTex = finish(new THREE.CanvasTexture(c), true, false);
  cloudTex.userData = { shared: true };
  return cloudTex;
}
export function buildClouds(theme) {
  const sky = new THREE.Color(theme.sky);
  const lum = sky.r * 0.3 + sky.g * 0.6 + sky.b * 0.1;
  const color = lum > 0.3 ? new THREE.Color('#ffffff').lerp(sky, 0.12) : sky.clone().lerp(new THREE.Color('#ffffff'), 0.16);
  const geo = new THREE.SphereGeometry(300, 32, 8, 0, Math.PI * 2, Math.PI * 0.2, Math.PI * 0.275);
  const m = new THREE.MeshBasicMaterial({ map: cloudTexture(), color, transparent: true, opacity: lum > 0.3 ? 0.95 : 0.7, side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false });
  const mesh = new THREE.Mesh(geo, m);
  mesh.renderOrder = -9;
  mesh.userData.update = (dt) => { mesh.rotation.y += dt * 0.004; };
  return mesh;
}

/** Two hazy ridges behind the map, tinted toward the sky the farther they are. */
export function buildMountains(theme, rand) {
  const g = new THREE.Group();
  const sky = new THREE.Color(theme.sky), hill = new THREE.Color(theme.hill);
  [[205, 34, 34, 0.74], [160, 22, 24, 0.5]].forEach(([R, base, amp, haze], ring) => {
    const n = 150, pos = [], col = [], idx = [];
    const ph = [...Array(6)].map(() => rand() * 6.28);
    const top = hill.clone().lerp(sky, haze), low = hill.clone().lerp(sky, Math.min(1, haze + 0.24));
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      const ridge = 0.5 + 0.5 * Math.sin(a * 3 + ph[0]) * Math.cos(a * 5 + ph[1]);
      const peak = 1 - Math.abs(Math.sin(a * 11 + ph[2] + Math.sin(a * 4 + ph[3])));
      const fine = 1 - Math.abs(Math.sin(a * 29 + ph[4]));
      const h = base + amp * (0.45 * ridge + 0.42 * peak + 0.13 * fine);
      pos.push(Math.cos(a) * R, -12, Math.sin(a) * R, Math.cos(a) * R, h, Math.sin(a) * R);
      const k = 0.94 + 0.12 * peak;
      col.push(low.r, low.g, low.b, top.r * k, top.g * k, top.b * k);
      if (i < n) { const q = i * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false, toneMapped: false }));
    mesh.renderOrder = -8 + ring;
    g.add(mesh);
  });
  return g;
}

export function padTexture() {
  const S = 256, [c, g] = canvas(S, S), r = rng(9);
  g.fillStyle = '#c3c6c8'; g.fillRect(0, 0, S, S);
  blotches(g, S, r, 40, 14, 50, ['rgba(255,255,255,0.3)', 'rgba(80,84,90,0.25)']);
  speckle(g, S, r, 260);
  return finish(new THREE.CanvasTexture(c), true, true);
}

/** Spiral energy for the enemy gate. */
export function swirlTexture() {
  const S = 256, [c, g] = canvas(S, S);
  const bg = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  bg.addColorStop(0, '#fff0d8'); bg.addColorStop(0.16, '#ff9a6a'); bg.addColorStop(0.45, '#d81e4a'); bg.addColorStop(1, '#4a0828');
  g.fillStyle = bg; g.fillRect(0, 0, S, S);
  g.lineCap = 'round';
  for (let k = 0; k < 5; k++) {
    for (const [w, col] of [[15, 'rgba(60,4,34,0.5)'], [5, 'rgba(255,196,160,0.75)']]) {
      g.strokeStyle = col; g.lineWidth = w; g.beginPath();
      for (let i = 0; i <= 40; i++) {
        const u = i / 40, a = (k / 5) * 6.283 + u * 4.2 + (w > 10 ? 0.35 : 0), r = 14 + u * 118;
        g.lineTo(S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r);
      }
      g.stroke();
    }
  }
  return finish(new THREE.CanvasTexture(c), false, false);
}
