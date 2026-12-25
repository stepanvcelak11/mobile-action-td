// The inside of the turret: a real 3D armoured frame fixed to the camera, with a dashboard screen
// (turret, heat, base health, hostiles). It is built for the current field of view and aspect, so it
// hugs the edges of any screen: phone, tablet or desktop.
//
//   const cockpit = createCockpit(camera);
//   cockpit.show(on, accentColor);
//   cockpit.update({ sx, sy, kick, name, heat, over, hp, foes, wave, status });   // once per frame
import * as THREE from 'three';

const Z = 0.62;            // distance of the front face from the eye
export function createCockpit(camera) {
  const root = new THREE.Group();
  root.visible = false;
  camera.add(root);

  // Drawn after everything else on a fresh depth buffer: barrels come out from under the dashboard
  // instead of cutting through it, and the frame still sorts correctly against itself.
  const mat = (o) => new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0.15, transparent: true, fog: false, ...o });
  const steel = mat({ color: '#4c5662', emissive: '#4c5662', emissiveIntensity: 0.16 });
  const dark = mat({ color: '#272d35', emissive: '#272d35', emissiveIntensity: 0.6 });
  const light = mat({ color: '#a4afba', emissive: '#a4afba', emissiveIntensity: 0.1 });
  const accent = new THREE.MeshBasicMaterial({ color: '#ffb52e', transparent: true, fog: false, toneMapped: false });
  const green = new THREE.MeshBasicMaterial({ color: '#6fd66a', transparent: true, fog: false, toneMapped: false });
  const red = new THREE.MeshBasicMaterial({ color: '#5a1a16', transparent: true, fog: false, toneMapped: false });

  const cv = document.createElement('canvas');
  cv.width = 640; cv.height = 160;
  const g = cv.getContext('2d');
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const screenM = new THREE.MeshBasicMaterial({ map: tex, transparent: true, fog: false, toneMapped: false });

  let key = '', drawn = '', first = null;
  const add = (geo, m, x = 0, y = 0, z = 0) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    o.frustumCulled = false;
    o.renderOrder = 100;
    root.add(o);
    return o;
  };

  function build(fov, aspect) {
    for (const o of [...root.children]) { o.geometry.dispose(); root.remove(o); }
    const H = Math.tan(THREE.MathUtils.degToRad(fov / 2)) * Z, W = H * aspect;
    const tall = aspect < 1, u = Math.min(H, W);
    // edges of the opening
    const T = H - u * (tall ? 0.12 : 0.1), S = W - u * (tall ? 0.05 : 0.13);
    const B = -H + u * (tall ? 0.34 : 0.3), c = u * (tall ? 0.14 : 0.2);
    const open = [[-S, B + c * 0.7], [-S, T - c], [-S + c, T], [S - c, T], [S, T - c], [S, B + c * 0.7], [S - c * 0.8, B], [-S + c * 0.8, B]];
    const plate = (k, depth, m, z) => {
      const s = new THREE.Shape([[-W * 1.5, -H * 1.5], [W * 1.5, -H * 1.5], [W * 1.5, H * 1.5], [-W * 1.5, H * 1.5]].map((p) => new THREE.Vector2(...p)));
      s.holes.push(new THREE.Path(open.map(([x, y]) => new THREE.Vector2(x * k, y * k))));
      const geo = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false });
      return add(geo, m, 0, 0, z);
    };
    // thick outer armour seen through the opening, then the inner frame with a glowing seal line
    first = plate(1.05, 0.11, dark, -Z - 0.15);
    first.renderOrder = 99;
    // a clear is ignored while depth writing is off (particles leave it off), so switch it on first
    first.onBeforeRender = (r) => { r.state.buffers.depth.setMask(true); r.clearDepth(); };
    plate(1.0, 0.05, steel, -Z - 0.05);
    const seal = (a, b, w, m, z) => {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const o = add(new THREE.BoxGeometry(len + w, w, w), m, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, z);
      o.rotation.z = Math.atan2(b[1] - a[1], b[0] - a[0]);
    };
    open.forEach((p, i) => seal(p, open[(i + 1) % 8], u * 0.018, light, -Z));
    seal([-S * 0.34, T + u * 0.022], [S * 0.34, T + u * 0.022], u * 0.01, accent, -Z + 0.004);
    // bolts
    const bolt = new THREE.CylinderGeometry(u * 0.013, u * 0.016, 0.014, 6).rotateX(Math.PI / 2);
    for (const x of [-1, 1]) {
      for (const y of [T - c * 1.5, 0, B + c * 1.6]) add(bolt.clone(), light, x * (S + u * 0.04), y, -Z + 0.005);
      add(bolt.clone(), light, x * S * 0.62, T + u * 0.045, -Z + 0.005);
    }
    bolt.dispose();
    // dashboard: a sloped console with the screen, lamps and switches
    const dh = B + H, cons = Math.min(S * 0.98, u * 1.35);
    const box = add(new THREE.BoxGeometry(cons * 2, dh * 1.5, 0.06), steel, 0, B - dh * 0.72, -Z + 0.045);
    box.rotation.x = -0.35;
    // sizes are given on the front plane and pulled toward the eye by k, so nothing falls off the screen
    const k = (Z - 0.1) / Z, sh = Math.min(dh * 0.4, cons * (tall ? 0.66 : 0.6) / 4) * k, sw = sh * 4;
    const y0 = (-H + dh * 0.07) * k + sh;
    const bez = add(new THREE.BoxGeometry(sw * 2.08, sh * 2.2, 0.02), dark, 0, y0, -Z + 0.085);
    const scr = add(new THREE.PlaneGeometry(sw * 2, sh * 2), screenM, 0, y0, -Z + 0.1);
    
    if (!tall) {
      for (const x of [-1, 1]) {
        [green, accent, red].forEach((m, i) => add(new THREE.SphereGeometry(u * 0.013, 8, 6), m, x * (sw + u * (0.07 + i * 0.05)), y0 + sh * 0.5, -Z + 0.09));
        for (let i = 0; i < 3; i++) {
          const s = add(new THREE.BoxGeometry(u * 0.014, u * 0.05, u * 0.02), light, x * (sw + u * (0.07 + i * 0.05)), y0 - sh * 0.35, -Z + 0.1);
          s.rotation.x = i % 2 ? 0.5 : -0.5;
        }
      }
    }
  }

  const css = "600 30px 'Barlow Condensed', 'Arial Narrow', sans-serif", big = "700 40px 'Barlow Condensed', 'Arial Narrow', sans-serif";
  function draw(s) {
    const heat = Math.round(s.heat), k = [s.name, heat, s.over, s.hp.toFixed(2), s.foes, s.wave, s.status].join('|');
    if (k === drawn) return;
    drawn = k;
    g.fillStyle = '#0c1614'; g.fillRect(0, 0, 640, 160);
    g.fillStyle = 'rgba(120,255,225,0.035)';
    for (let y = 0; y < 160; y += 5) g.fillRect(0, y, 640, 2);
    const bar = (x, label, v, col, txt) => {
      g.font = css; g.textAlign = 'left'; g.fillStyle = '#8fb8ae'; g.fillText(label, x, 108);
      g.textAlign = 'right'; g.fillStyle = '#e8fff9'; g.fillText(txt, x + 280, 108);
      g.fillStyle = 'rgba(255,255,255,0.14)'; g.fillRect(x, 120, 280, 18);
      g.fillStyle = col; g.fillRect(x, 120, 280 * Math.max(0, Math.min(1, v)), 18);
    };
    g.font = big; g.textAlign = 'left'; g.fillStyle = '#ffc75c'; g.fillText(s.name, 28, 56);
    g.font = css; g.textAlign = 'right'; g.fillStyle = s.status ? '#ffc75c' : '#8fe3d3';
    g.fillText(s.status || `WAVE ${s.wave}  /  HOSTILES ${s.foes}`, 612, 54);
    bar(28, s.over ? 'OVERHEATED' : 'HEAT', heat / 100, s.over || heat > 80 ? '#ff5548' : heat > 50 ? '#ffb52e' : '#58d6c0', `${heat}%`);
    bar(332, 'BASE', s.hp, s.hp < 0.35 ? '#ff5548' : '#6fd66a', `${Math.round(s.hp * 100)}%`);
    tex.needsUpdate = true;
  }

  return {
    get on() { return root.visible; },
    show(on, color) {
      root.visible = !!on;
      if (on && color) accent.color.set(color);
    },
    update(s) {
      if (!root.visible) return;
      const k = `${s.fov.toFixed(1)}|${camera.aspect.toFixed(3)}`;
      if (k !== key) { key = k; build(s.fov, camera.aspect); }
      // the cabin lags a hair behind the view and jumps with the recoil
      root.position.set(s.sx * 0.22, -s.sy * 0.22 - s.kick * 0.12, s.kick * 0.25);
      root.rotation.z = s.sx * 0.12;
      // keep the frame on the screen edges while recoil widens the lens
      const f = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / Math.tan(THREE.MathUtils.degToRad(s.fov / 2));
      root.scale.set(f, f, 1);
      red.color.set(s.over ? '#ff5548' : '#5a1a16');
      draw(s);
    },
  };
}
