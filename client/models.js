// 3D models for Bot Lab designs: a chassis plus one model per part, placed with the same
// partFrame() math the physics uses, so what you build is exactly what fights.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { PARTS, jointOf, partFrame, chassisPoints, topOutline, isBox } from '../shared/parts.js';

const ARMOR_COLOR = { aluminum: 0xb8bec6, titanium: 0x8a8f99, steel: 0x5b6068 };

export function makeMaterials(design) {
  const color = new THREE.Color(design.color);
  return {
    color,
    paint: new THREE.MeshPhysicalMaterial({ color, metalness: 0.35, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.15 }),
    armor: new THREE.MeshStandardMaterial({ color: ARMOR_COLOR[design.chassis.armor], metalness: 0.95, roughness: 0.5 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x1b1d21, metalness: 0.6, roughness: 0.6 }),
    tire: new THREE.MeshStandardMaterial({ color: 0x111214, roughness: 0.92 }),
    blade: new THREE.MeshStandardMaterial({ color: 0xe6eaee, metalness: 1, roughness: 0.18 }),
    red: new THREE.MeshStandardMaterial({ color: 0xff3b1f, metalness: 0.8, roughness: 0.3 }),
    yellow: new THREE.MeshStandardMaterial({ color: 0xffc400, metalness: 0.7, roughness: 0.35 }),
    glow: new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(1.6) }),
    cyan: new THREE.MeshBasicMaterial({ color: 0x55ddff }),
  };
}

const mesh = (geo, mat, x = 0, y = 0, z = 0, shadow = true) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = shadow; return m; };
const cylX = (r, len, seg = 16) => new THREE.CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2);
const cylZ = (r1, r2, len, seg = 14) => new THREE.CylinderGeometry(r1, r2, len, seg).rotateX(Math.PI / 2);

export function sawGeometry(r, teeth) {
  const s = new THREE.Shape();
  for (let i = 0; i < teeth; i++) {
    const a0 = (i / teeth) * Math.PI * 2, a1 = ((i + 0.6) / teeth) * Math.PI * 2;
    s.lineTo(Math.cos(a0) * r * 0.86, Math.sin(a0) * r * 0.86); s.lineTo(Math.cos(a1) * r, Math.sin(a1) * r);
  }
  s.holes.push(new THREE.Path().absarc(0, 0, r * 0.15, 0, Math.PI * 2, true));
  return new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: false }).translate(0, 0, -0.025);
}

// Build one part in its canonical frame (+z = aim/out, +y = up; wheels: +x = out).
// Returns { obj, spin?, spinAxis?, hinge?, rod?, turret?, muzzle?, glowMat? }
export function buildPart(p, M, face) {
  const d = PARTS[p.t], g = new THREE.Group(), v = { obj: g };
  switch (p.t) {
    case 'wheel_s': case 'wheel_m': case 'wheel_l': case 'wheel_k': {
      const x = 0.02 + d.w / 2, spin = new THREE.Group(); spin.position.x = x; g.add(spin);
      spin.add(mesh(cylX(d.r, d.w, 22), M.tire));
      spin.add(mesh(new THREE.CylinderGeometry(d.r * 0.5, d.r * 0.5, d.w + 0.02, 6).rotateZ(Math.PI / 2), M.armor));
      if (p.t === 'wheel_k') for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2, c = mesh(new THREE.ConeGeometry(0.035, 0.12, 5), M.blade, 0, Math.sin(a) * (d.r + 0.04), Math.cos(a) * (d.r + 0.04)); c.rotation.x = a + Math.PI / 2; spin.add(c); }
      v.spin = spin; v.spinAxis = 'x'; v.wheel = true; break;
    }
    case 'track': {
      const x = 0.02 + d.w / 2;
      g.add(mesh(new RoundedBoxGeometry(d.w, d.r * 2, d.len, 3, d.r * 0.95), M.tire, x, 0, 0));
      for (const z of [-0.55, -0.18, 0.18, 0.55]) g.add(mesh(cylX(d.r * 0.6, d.w + 0.03, 10), M.armor, x, 0, z * d.len / 1.5, false));
      for (let i = 0; i < 9; i++) g.add(mesh(new THREE.BoxGeometry(d.w + 0.01, 0.03, 0.06), M.dark, x, d.r + 0.005, -d.len / 2 + 0.15 + i * (d.len - 0.3) / 8, false));
      break;
    }
    case 'hover': {
      g.add(mesh(new THREE.CylinderGeometry(0.34, 0.3, 0.1, 20), M.dark, 0, -0.06, 0));
      g.add(mesh(new THREE.TorusGeometry(0.31, 0.04, 8, 24).rotateX(Math.PI / 2), M.armor, 0, -0.1, 0));
      v.glowMat = new THREE.MeshBasicMaterial({ color: 0x55ddff });
      g.add(mesh(new THREE.CircleGeometry(0.24, 20).rotateX(Math.PI / 2), v.glowMat, 0, -0.115, 0, false));
      break;
    }
    case 'rotor': {
      g.add(mesh(new THREE.CylinderGeometry(0.05, 0.07, 0.38, 10), M.dark, 0, 0.19, 0));
      const spin = new THREE.Group(); spin.position.y = 0.4; g.add(spin);
      spin.add(mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.08, 12), M.red));
      for (const a of [0, Math.PI]) { const b = mesh(new THREE.BoxGeometry(d.r * 0.95, 0.02, 0.12), M.dark); b.position.x = Math.cos(a) * d.r * 0.5; b.rotation.x = 0.15 * (a ? -1 : 1); spin.add(b); }
      v.blur = new THREE.Mesh(new THREE.CircleGeometry(d.r, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xaabbcc, transparent: true, opacity: 0, depthWrite: false }));
      v.blur.position.y = 0.41; g.add(v.blur);
      g.add(mesh(new THREE.TorusGeometry(d.r + 0.02, 0.025, 6, 40).rotateX(Math.PI / 2), M.paint, 0, 0.4, 0));
      v.spin = spin; v.spinAxis = 'y'; break;
    }
    case 'thruster': {
      g.add(mesh(cylZ(0.12, 0.17, 0.42), M.dark, 0, 0, 0.22));
      g.add(mesh(new THREE.TorusGeometry(0.17, 0.025, 6, 20), M.armor, 0, 0, 0.43));
      v.glowMat = new THREE.MeshBasicMaterial({ color: 0x331100 });
      g.add(mesh(new THREE.CircleGeometry(0.14, 16), v.glowMat, 0, 0, 0.435, false));
      v.muzzle = new THREE.Object3D(); v.muzzle.position.z = 0.5; g.add(v.muzzle); break;
    }
    case 'battery': {
      g.add(mesh(new RoundedBoxGeometry(0.4, 0.24, 0.3, 2, 0.03), M.dark, 0, 0.12, 0));
      g.add(mesh(new THREE.BoxGeometry(0.41, 0.06, 0.31), M.yellow, 0, 0.16, 0, false));
      for (const x of [-0.1, 0.1]) g.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.06, 8), x < 0 ? M.red : M.armor, x, 0.27, 0));
      break;
    }
    case 'armor': {
      g.add(mesh(new RoundedBoxGeometry(0.6, 0.4, 0.06, 2, 0.02), M.armor, 0, 0, 0.03));
      for (const [x, y] of [[-0.24, -0.15], [0.24, -0.15], [-0.24, 0.15], [0.24, 0.15]]) g.add(mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.03, 8).rotateX(Math.PI / 2), M.blade, x, y, 0.07, false));
      break;
    }
    case 'wedge': {
      const w = mesh(new THREE.BoxGeometry(1.0, 0.05, 0.9), M.armor, 0, -0.05, 0.42); w.rotation.x = Math.atan2(0.4, 0.85); g.add(w);
      g.add(mesh(new THREE.BoxGeometry(1.0, 0.04, 0.06), M.paint, 0, -0.24, 0.84));
      break;
    }
    case 'spike': g.add(mesh(new THREE.ConeGeometry(0.09, 0.45, 8).rotateX(Math.PI / 2), M.blade, 0, 0, 0.225)); g.add(mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.04, 10).rotateX(Math.PI / 2), M.dark, 0, 0, 0.02)); break;

    case 'spinner': {
      const top = face === 'top', J = jointOf({ t: 'spinner', face });
      const spin = new THREE.Group(); spin.position.set(...J.pivot); g.add(spin);
      if (top) { // long bar with teeth hanging past the chassis
        g.add(mesh(new THREE.CylinderGeometry(0.1, 0.14, 0.24, 12), M.dark, 0, 0.12, 0));
        spin.add(mesh(new THREE.BoxGeometry(2.24, 0.08, 0.24), M.blade));
        for (const s of [-1, 1]) spin.add(mesh(new THREE.BoxGeometry(0.1, 0.44, 0.28), M.red, s * 1.1, -0.18, 0));
      } else {
        g.add(mesh(new THREE.BoxGeometry(0.35, 0.14, 0.8), M.dark, 0, 0, 0.4));
        spin.add(mesh(new THREE.BoxGeometry(1.2, 0.1, 0.26), M.blade));
        for (const s of [-1, 1]) spin.add(mesh(new THREE.BoxGeometry(0.18, 0.12, 0.32), M.red, s * 0.56, 0, 0));
      }
      spin.add(mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.16, 12), M.armor));
      v.spin = spin; v.spinAxis = 'y'; v.spinRate = J.vmax; break;
    }
    case 'drum': {
      for (const s of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(0.08, 0.2, 0.45), M.dark, s * 0.46, 0, 0.18));
      const spin = new THREE.Group(); spin.position.set(0, 0, 0.3); g.add(spin);
      spin.add(mesh(cylX(0.22, 0.85), M.blade));
      for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2, t = mesh(new THREE.BoxGeometry(0.85, 0.1, 0.1), M.red, 0, Math.sin(a) * 0.24, Math.cos(a) * 0.24); t.rotation.x = -a; spin.add(t); }
      v.spin = spin; v.spinAxis = 'x'; v.spinRate = -45; break;
    }
    case 'disc': {
      for (const s of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(0.06, 0.3, 0.6), M.dark, s * 0.12, 0, 0.25));
      const spin = new THREE.Group(); spin.position.set(0, 0, 0.45); g.add(spin);
      spin.add(mesh(cylX(0.5, 0.09, 28), M.blade));
      for (let k = 0; k < 2; k++) { const a = k * Math.PI, t = mesh(new THREE.BoxGeometry(0.12, 0.16, 0.2), M.red, 0, Math.sin(a) * 0.52, Math.cos(a) * 0.52); t.rotation.x = -a; spin.add(t); }
      spin.add(mesh(cylX(0.1, 0.2, 10), M.red));
      v.spin = spin; v.spinAxis = 'x'; v.spinRate = -42; break;
    }
    case 'saw': {
      g.add(mesh(new THREE.BoxGeometry(0.12, 0.12, 0.75), M.dark, 0, 0, 0.35));
      const spin = mesh(sawGeometry(0.42, 18), M.blade, 0, 0, 0.72); spin.rotation.y = Math.PI / 2; g.add(spin);
      v.spin = spin; v.spinAxis = 'z'; v.spinRate = 40; break;
    }
    case 'hammer': case 'axe': {
      g.add(mesh(new THREE.BoxGeometry(0.3, 0.2, 0.3), M.dark, 0, 0.1, 0));
      const arm = new THREE.Group(); arm.position.set(0, 0.22, 0); g.add(arm);
      arm.add(mesh(new THREE.BoxGeometry(0.1, 0.1, 1.0), M.dark, 0, 0, 0.5));
      if (p.t === 'hammer') { arm.add(mesh(new THREE.BoxGeometry(0.46, 0.34, 0.26), M.armor, 0, -0.1, 1.0)); const sp = mesh(new THREE.ConeGeometry(0.09, 0.28, 8), M.blade, 0, -0.38, 1.0); sp.rotation.x = Math.PI; arm.add(sp); }
      else { const s = new THREE.Shape(); s.moveTo(0, 0.1); s.lineTo(0.38, 0.24); s.quadraticCurveTo(0.46, 0, 0.38, -0.24); s.lineTo(0, -0.1); const ax = mesh(new THREE.ExtrudeGeometry(s, { depth: 0.04, bevelEnabled: false }).translate(0, 0, -0.02), M.blade, 0, -0.04, 0.96); ax.rotation.set(Math.PI / 2, Math.PI / 2, 0); arm.add(ax); }
      v.hinge = arm; break;
    }
    case 'flipper': case 'lifter': {
      const plate = new THREE.Group(); g.add(plate);
      g.add(mesh(new THREE.BoxGeometry(0.5, 0.14, 0.12), M.dark, 0, 0.02, 0.04));
      if (p.t === 'flipper') { const pl = mesh(new THREE.BoxGeometry(1.0, 0.05, 0.9), M.armor, 0, 0, 0.45); plate.add(pl); plate.add(mesh(new THREE.BoxGeometry(1.0, 0.04, 0.1), M.paint, 0, 0, 0.9)); }
      else for (const s of [-1, 1]) { plate.add(mesh(new THREE.BoxGeometry(0.14, 0.06, 1.05), M.armor, s * 0.3, 0, 0.53)); plate.add(mesh(new THREE.BoxGeometry(0.14, 0.04, 0.12), M.red, s * 0.3, -0.02, 1.04)); }
      v.hinge = plate; break;
    }
    case 'crusher': {
      g.add(mesh(new THREE.BoxGeometry(0.4, 0.07, 0.9), M.armor, 0, -0.16, 0.45));
      for (let i = -1; i <= 1; i++) g.add(mesh(new THREE.ConeGeometry(0.045, 0.15, 6), M.blade, i * 0.13, -0.06, 0.8));
      g.add(mesh(new THREE.BoxGeometry(0.22, 0.45, 0.2), M.dark, 0, 0.1, 0.05));
      const arm = new THREE.Group(); arm.position.set(0, 0.32, 0.05); g.add(arm);
      arm.add(mesh(new THREE.BoxGeometry(0.16, 0.14, 1.0), M.dark, 0, 0, 0.5));
      const beak = mesh(new THREE.ConeGeometry(0.11, 0.45, 4), M.blade, 0, -0.22, 0.95); beak.rotation.x = Math.PI; arm.add(beak);
      g.add(mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.4, 8), M.yellow, 0, 0.35, -0.1));
      v.jaw = arm; break;
    }
    case 'lance': {
      g.add(mesh(cylZ(0.11, 0.11, 0.65), M.dark, 0, 0, 0.32));
      g.add(mesh(new THREE.TorusGeometry(0.11, 0.02, 6, 16), M.yellow, 0, 0, 0.6, false));
      const rod = new THREE.Group(); rod.position.z = 0.25; g.add(rod);
      rod.add(mesh(cylZ(0.045, 0.045, 0.9), M.blade, 0, 0, 0.3));
      rod.add(mesh(new THREE.ConeGeometry(0.1, 0.32, 8).rotateX(Math.PI / 2), M.red, 0, 0, 0.85));
      v.rod = rod; break;
    }
    case 'flame': case 'tesla': case 'bolts': case 'magnet': {
      g.add(mesh(new THREE.CylinderGeometry(0.2, 0.23, 0.1, 16), M.dark, 0, 0.05, 0));
      const tur = new THREE.Group(); tur.position.y = 0.1; g.add(tur); v.turret = tur;
      if (p.t === 'flame') {
        const tank = mesh(new THREE.CapsuleGeometry(0.1, 0.3, 4, 10), M.red, 0.16, 0.12, -0.08); tank.rotation.x = Math.PI / 2; tur.add(tank);
        tur.add(mesh(cylZ(0.05, 0.08, 0.55), M.armor, 0, 0.12, 0.25));
        tur.add(mesh(new THREE.SphereGeometry(0.03), M.cyan, 0, 0.12, 0.55, false));
        v.muzzle = new THREE.Object3D(); v.muzzle.position.set(0, 0.12, 0.56); tur.add(v.muzzle);
      } else if (p.t === 'tesla') {
        tur.add(mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.45, 14), new THREE.MeshStandardMaterial({ color: 0xb87333, metalness: 1, roughness: 0.35 }), 0, 0.25, 0));
        for (let i = 0; i < 5; i++) tur.add(mesh(new THREE.TorusGeometry(0.12, 0.014, 6, 18).rotateX(Math.PI / 2), M.dark, 0, 0.07 + i * 0.08, 0, false));
        v.glowMat = new THREE.MeshBasicMaterial({ color: 0x66ccff });
        tur.add(mesh(new THREE.SphereGeometry(0.13, 16, 12), v.glowMat, 0, 0.58, 0));
      } else if (p.t === 'bolts') {
        tur.add(mesh(new RoundedBoxGeometry(0.32, 0.2, 0.4, 2, 0.04), M.dark, 0, 0.12, 0));
        for (const s of [-1, 1]) tur.add(mesh(cylZ(0.035, 0.045, 0.5), M.armor, s * 0.07, 0.12, 0.38));
        tur.add(mesh(new THREE.BoxGeometry(0.09, 0.16, 0.18), M.red, 0.19, 0.12, -0.05));
      } else {
        const u = mesh(new THREE.TorusGeometry(0.2, 0.075, 10, 24, Math.PI), new THREE.MeshStandardMaterial({ color: 0xd0202a, metalness: 0.4, roughness: 0.4 }), 0, 0.28, 0.05);
        u.rotation.set(0, Math.PI / 2, Math.PI / 2); tur.add(u);
        for (const s of [-1, 1]) tur.add(mesh(new THREE.BoxGeometry(0.15, 0.15, 0.1), M.blade, 0, 0.28 + s * 0.2, 0.24));
        v.glowMat = new THREE.MeshBasicMaterial({ color: 0x220000 });
        tur.add(mesh(new THREE.PlaneGeometry(0.13, 0.55), v.glowMat, 0, 0.28, 0.3, false));
      }
      break;
    }
    case 'flail': {
      g.add(mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.5, 10), M.dark, 0, 0.25, 0));
      const spin = new THREE.Group(); spin.position.y = 0.5; g.add(spin);
      for (const s of [-1, 1]) {
        const ch = mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.1, 6), M.armor, s * 0.55, 0, 0); ch.rotation.z = Math.PI / 2; spin.add(ch);
        spin.add(mesh(new THREE.IcosahedronGeometry(0.16, 0), M.blade, s * 1.2, 0, 0));
        for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2, c = mesh(new THREE.ConeGeometry(0.035, 0.13, 5), M.red, s * 1.2 + Math.cos(a) * 0.16, Math.sin(a) * 0.16, 0); c.rotation.z = a - Math.PI / 2; spin.add(c); }
      }
      v.spin = spin; v.spinAxis = 'y'; v.spinRate = 22; break;
    }
    case 'oil': g.add(mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.42, 14).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x1d3b8f, metalness: 0.6, roughness: 0.4 }), 0, 0.16, 0)); g.add(mesh(cylZ(0.04, 0.04, 0.2), M.dark, 0, 0.08, -0.2)); break;
    case 'mines': g.add(mesh(new THREE.BoxGeometry(0.42, 0.24, 0.36), new THREE.MeshStandardMaterial({ color: 0x4a5a2a, metalness: 0.5, roughness: 0.6 }), 0, 0.12, 0)); for (const s of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(0.06, 0.06, 0.06), M.red, s * 0.12, 0.27, 0, false)); break;
  }
  return v;
}

// Place a part view into robot space using the shared frame math.
export function placePart(view, ch, p) {
  const fr = partFrame(ch, p), m = fr.m;
  const mat = new THREE.Matrix4().set(m[0][0], m[0][1], m[0][2], fr.pos[0], m[1][0], m[1][1], m[1][2], fr.pos[1], m[2][0], m[2][1], m[2][2], fr.pos[2], 0, 0, 0, 1);
  mat.decompose(view.obj.position, view.obj.quaternion, view.obj.scale);
  view.obj.scale.setScalar(fr.s);
  view.yaw = fr.yaw;
  return fr;
}

// The chassis solid. Boxes get rounded edges, drawn shapes use the same hull as the physics.
export function chassisGeometry(ch, rounded = true) {
  if (isBox(ch)) return rounded ? new RoundedBoxGeometry(ch.w, ch.h, ch.l, 3, Math.min(0.08, ch.h * 0.2)) : new THREE.BoxGeometry(ch.w, ch.h, ch.l);
  return new ConvexGeometry(chassisPoints(ch).map(p => new THREE.Vector3(...p)));
}
function deckGeometry(ch) {
  if (isBox(ch)) return new RoundedBoxGeometry(ch.w * 0.84, 0.05, ch.l * 0.84, 2, 0.02);
  const o = topOutline(ch), cz = o.reduce((a, p) => a + p[1], 0) / o.length;
  const pts = o.flatMap(([x, z]) => [-0.025, 0.025].map(y => new THREE.Vector3(x * 0.84, y, cz + (z - cz) * 0.84)));
  return new ConvexGeometry(pts);
}

// Whole robot. Returns a view with group, parts[], paint material, etc.
export function buildRobot(design) {
  const M = makeMaterials(design), ch = design.chassis;
  const group = new THREE.Group();
  const chassis = new THREE.Mesh(chassisGeometry(ch), M.paint);
  chassis.castShadow = chassis.receiveShadow = true; group.add(chassis);
  const top = new THREE.Mesh(deckGeometry(ch), M.armor);
  top.position.y = ch.h / 2 + 0.005; top.receiveShadow = true; group.add(top);
  const led = new THREE.Mesh(new THREE.BoxGeometry(ch.w * 0.4, 0.04, 0.02), M.glow); led.position.set(0, ch.h * 0.25, ch.l / 2 + 0.005); if (isBox(ch)) group.add(led);
  let floor = -ch.h / 2;
  const parts = design.parts.map((p) => {
    const view = buildPart(p, M, p.face), fr = placePart(view, ch, p); group.add(view.obj);
    if (PARTS[p.t].cat === 'drive') floor = Math.min(floor, fr.lo[1]);
    return view;
  });
  // flippers rest with their nose on the floor; in the lab and showroom there's no physics to put it there
  design.parts.forEach((p, i) => {
    const J = jointOf(p); if (J?.kind !== 'hinge') return;
    const pv = parts[i]; pv.J = J; pv.parked = J.plate ? Math.min(J.rest, Math.asin(Math.max(0, Math.min(1, (pv.obj.position.y - floor) / (J.plate[1] * p.s))))) : J.rest;
    pv.hinge.rotation.x = pv.parked;
  });
  return { group, chassis, parts, paint: M.paint, materials: M, color: M.color.getHex(), design, hitFlash: 0, maxHp: 1 };
}

// Animate from a snapshot bot ({ pt, ty, sp, st }) or a demo object.
export function animateRobot(view, b, dt) {
  const pt = b.pt || [];
  view.parts.forEach((pv, i) => {
    const a = pt[i] ?? 0;
    if (a < 0) { pv.obj.visible = false; return; }
    pv.obj.visible = true;
    if (pv.wheel) pv.spin.rotation.x += (b.sp || 0) * dt / 0.35;
    else if (pv.spin) pv.spin.rotation[pv.spinAxis] += dt * pv.spinRate * Math.max(a, 0);
    if (pv.blur) pv.blur.material.opacity = Math.min(0.35, a * 0.4);
    if (pv.spin && pv.blur) pv.spin.rotation.y += dt * 50 * a;
    if (pv.hinge) { const r = b.demo ? pv.parked : pv.J.rest; pv.hinge.rotation.x = r + (pv.J.fire - r) * a; }
    if (pv.jaw) pv.jaw.rotation.x = -0.5 + a * 0.75;
    if (pv.rod) pv.rod.position.z = 0.25 + a * 1.3;
    if (pv.turret) pv.turret.rotation.y = (b.ty || 0) - pv.yaw;
    if (pv.glowMat) {
      const t = view.design.parts[i].t;
      if (t === 'tesla') pv.glowMat.color.setHex(a > 0 ? 0x66ccff : 0x223344);
      else if (t === 'magnet') pv.glowMat.color.setHex(a > 0 ? 0xff3040 : 0x220000);
      else if (t === 'thruster') pv.glowMat.color.setHex(a > 0 ? 0xffaa44 : 0x331100);
      else if (t === 'hover') pv.glowMat.color.setHex(b.ko ? 0x111111 : 0x55ddff);
    }
  });
  view.hitFlash = Math.max(0, view.hitFlash - dt * 5);
  const stun = b.st ? Math.random() * 0.6 : 0;
  view.paint.emissive.setRGB(view.hitFlash * 0.9, view.hitFlash * 0.5 + stun * 0.4, view.hitFlash * 0.2 + stun);
}

// Demo animation for showrooms: every part does its thing on a loop.
export function demoState(design, t) {
  const pulse = Math.max(0, Math.sin(t * 1.7)), on = Math.sin(t * 0.9) > 0.3 ? 1 : 0;
  const pt = design.parts.map((p) => {
    switch (p.t) {
      case 'spinner': case 'drum': case 'disc': case 'saw': case 'flail': return 0.6;
      case 'rotor': return 1;
      case 'hammer': case 'axe': { const k = (t / 1.5) % 1; return k < 0.15 ? k / 0.15 : k < 0.3 ? 1 : Math.max(0, 1 - (k - 0.3) / 0.35); }
      case 'flipper': case 'lifter': case 'crusher': return pulse;
      case 'lance': return pulse > 0.9 ? 1 : 0;
      case 'flame': case 'magnet': case 'thruster': return on;
      case 'tesla': return 1;
      default: return 0;
    }
  });
  return { pt, ty: Math.sin(t * 0.8) * 1.2, sp: 0, demo: true };
}
