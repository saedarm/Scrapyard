// Bot Lab parts system. A robot design is a box chassis plus parts snapped onto its faces.
// Shared by the Bot Lab, the simulation (client + server) and validation.
//
// design = { name, color, cls, chassis: { w, h, l, armor }, parts: [ { t, face, u, v, rot, s, key } ] }
//   chassis.shape (optional): half of the top-down outline, [[x, z], ...] with x 0..1 and z -1..1 (1 = the width / length slider).
//     It is mirrored and made convex. chassis.nose (optional): meters the top front edge is cut back, for a wedge nose.
//   face: front | back | left | right | top | bottom   (left = +x, right = -x, front = +z)
//   u, v: position on that face (meters from face center)
//   rot: 0-3 quarter turns (top/bottom only), s: size 0.7-1.4, key: lmb | rmb | q | e | auto

export const CLASSES = {
  light:  { name: 'Lightweight',  limit: 150 },
  middle: { name: 'Middleweight', limit: 250 },
  heavy:  { name: 'Heavyweight',  limit: 350 },
};

export const ARMOR = {
  aluminum: { name: 'Aluminum', density: 3, mult: 0.95 },
  titanium: { name: 'Titanium', density: 5, mult: 0.72 },
  steel:    { name: 'Steel',    density: 8, mult: 0.6 },
};

export const CHASSIS_LIMITS = { w: [0.9, 2.6], h: [0.25, 0.9], l: [0.9, 2.8] };

export const KEYS = { lmb: 'Left click', rmb: 'Right click', q: 'Q', e: 'E', auto: 'Always on' };

const SIDES = ['front', 'back', 'left', 'right'];
const ALL = [...SIDES, 'top', 'bottom'];

// box = canonical bounding box [minx, miny, minz, maxx, maxy, maxz] at size 1 (used for overlap checks)
// orient: yaw (aims along the face or its rotation), normal (points out of the face), wheel (axle out the side)
export const PARTS = {
  // ---- drive ----
  wheel_s:  { cat: 'drive', name: 'Small Wheel',   mass: 4,  hp: 40,  faces: ['left', 'right'], orient: 'wheel', r: 0.28, w: 0.16, power: 0.7, vmax: 10.5, grip: 1, desc: 'Light and quick' },
  wheel_m:  { cat: 'drive', name: 'Wheel',         mass: 7,  hp: 60,  faces: ['left', 'right'], orient: 'wheel', r: 0.38, w: 0.2, power: 1.0, vmax: 11.5, grip: 1, desc: 'All-rounder' },
  wheel_l:  { cat: 'drive', name: 'Big Wheel',     mass: 11, hp: 80,  faces: ['left', 'right'], orient: 'wheel', r: 0.5, w: 0.24, power: 1.4, vmax: 12.5, grip: 1, desc: 'Fast, tall. Big enough to drive upside down' },
  wheel_k:  { cat: 'drive', name: 'Spiked Wheel',  mass: 10, hp: 70,  faces: ['left', 'right'], orient: 'wheel', r: 0.42, w: 0.22, power: 1.1, vmax: 11, grip: 1.6, desc: 'Extra grip, harder to push around' },
  track:    { cat: 'drive', name: 'Tank Tread',    mass: 24, hp: 160, faces: ['left', 'right'], orient: 'wheel', r: 0.25, w: 0.26, len: 1.5, power: 2.6, vmax: 8.5, grip: 1.8, desc: 'Huge grip and pushing power, slow' },
  hover:    { cat: 'drive', name: 'Hover Pad',     mass: 8,  hp: 50,  faces: ['bottom'], orient: 'yaw', lift: 60, desc: 'Floats you off the floor. 3+ pads to hover. Uses power' },

  // ---- flight ----
  rotor:    { cat: 'flight', name: 'Rotor',        mass: 10, hp: 45,  faces: ['top'], orient: 'yaw', r: 0.75, lift: 75, desc: 'Lifts 75 kg each. Hold Space to climb. Uses power' },
  thruster: { cat: 'flight', name: 'Jet Thruster', mass: 9,  hp: 50,  faces: ALL, orient: 'normal', force: 1400, desc: 'Shift to fire. Pushes away from where the nozzle points' },

  // ---- power + armor ----
  battery:  { cat: 'power', name: 'Battery',       mass: 12, hp: 60,  faces: ['top', 'back'], orient: 'yaw', energy: 1, desc: 'More power for gadgets, rotors and jets' },
  armor:    { cat: 'armor', name: 'Armor Plate',   mass: 9,  hp: 150, faces: ALL, orient: 'normal', desc: 'Soaks up hits on that side' },
  wedge:    { cat: 'armor', name: 'Wedge Plate',   mass: 8,  hp: 120, faces: SIDES, orient: 'yaw', desc: 'Gets under robots. Rams with this side hit harder' },
  spike:    { cat: 'armor', name: 'Ram Spike',     mass: 4,  hp: 60,  faces: ALL, orient: 'normal', desc: 'Rams with this side hit harder' },

  // ---- weapons ----  reach: how far in front of the mount it hits; mode: hold or click
  spinner:  { cat: 'weapon', name: 'Bar Spinner',     mass: 30, hp: 90, faces: [...SIDES, 'top'], orient: 'yaw', reach: 1.2, dmg: 100, cd: 0.3, mode: 'hold', key: 'lmb', desc: 'Hold to spin up. On top it becomes a long bar that hits all around' },
  drum:     { cat: 'weapon', name: 'Drum Spinner',    mass: 28, hp: 90, faces: SIDES, orient: 'yaw', reach: 0.6, dmg: 58, cd: 0.25, mode: 'hold', key: 'lmb', desc: 'Spins up fast, pops robots straight up' },
  disc:     { cat: 'weapon', name: 'Vertical Disc',   mass: 38, hp: 90, faces: SIDES, orient: 'yaw', reach: 1.0, dmg: 130, cd: 0.5, mode: 'hold', key: 'lmb', desc: 'Slow spin-up, enormous hits that flip robots' },
  saw:      { cat: 'weapon', name: 'Buzz Saw',        mass: 16, hp: 70, faces: [...SIDES, 'top', 'bottom'], orient: 'yaw', reach: 1.1, dmg: 60, cd: 0, mode: 'hold', key: 'lmb', desc: 'Hold. Steady grinding damage per second' },
  hammer:   { cat: 'weapon', name: 'Hammer',          mass: 24, hp: 90, faces: [...SIDES, 'top'], orient: 'yaw', reach: 1.25, dmg: 48, cd: 1.1, mode: 'click', key: 'lmb', desc: 'Click. Overhead smash' },
  axe:      { cat: 'weapon', name: 'Hatchet',         mass: 18, hp: 80, faces: [...SIDES, 'top'], orient: 'yaw', reach: 1.15, dmg: 28, cd: 0.55, mode: 'click', key: 'lmb', desc: 'Click. Quick chops' },
  flipper:  { cat: 'weapon', name: 'Flipper',         mass: 22, hp: 90, faces: SIDES, orient: 'yaw', reach: 0.95, dmg: 30, cd: 1.4, mode: 'click', key: 'lmb', desc: 'Click. Slides under robots and launches them. Mount low' },
  lifter:   { cat: 'weapon', name: 'Forklift',        mass: 20, hp: 90, faces: SIDES, orient: 'yaw', reach: 1.1, dmg: 12, cd: 0.8, mode: 'hold', key: 'lmb', desc: 'Hold to lift, let go to lower. Tips robots up so you can shove them' },
  crusher:  { cat: 'weapon', name: 'Crusher Jaws',    mass: 34, hp: 110, faces: SIDES, orient: 'yaw', reach: 1.0, dmg: 45, cd: 0, mode: 'hold', key: 'lmb', desc: 'Hold. Grabs, carries and crushes' },
  lance:    { cat: 'weapon', name: 'Pneumatic Lance', mass: 14, hp: 70, faces: [...SIDES, 'top'], orient: 'yaw', reach: 2.2, dmg: 34, cd: 1.0, mode: 'click', key: 'lmb', desc: 'Click. Long-reach spike that knocks robots back' },

  // ---- gadgets ----
  flame:    { cat: 'gadget', name: 'Flamethrower',  mass: 18, hp: 60, faces: ['top'], orient: 'yaw', turret: true, range: 4.5, dmg: 14, energy: 0.35, mode: 'hold', key: 'rmb', desc: 'Turret. Sets robots on fire' },
  tesla:    { cat: 'gadget', name: 'Tesla Coil',    mass: 20, hp: 60, faces: ['top'], orient: 'yaw', turret: true, range: 4.5, dmg: 15, energy: 0.6, cd: 3.5, mode: 'click', key: 'rmb', desc: 'Stuns the nearest robot for 1.5 s' },
  bolts:    { cat: 'gadget', name: 'Bolt Launcher', mass: 16, hp: 60, faces: ['top'], orient: 'yaw', turret: true, range: 30, dmg: 12, energy: 0.14, cd: 0.45, mode: 'click', key: 'rmb', desc: 'Turret. Fires steel bolts' },
  magnet:   { cat: 'gadget', name: 'Electromagnet', mass: 24, hp: 70, faces: ['top'], orient: 'yaw', turret: true, range: 8, energy: 0.3, mode: 'hold', key: 'rmb', desc: 'Turret. Drags robots toward you' },
  flail:    { cat: 'gadget', name: 'Top Flail',     mass: 22, hp: 70, faces: ['top'], orient: 'yaw', range: 1.4, dmg: 12, energy: 0.25, mode: 'hold', key: 'rmb', desc: 'Spinning mace that hits everything around you' },
  oil:      { cat: 'gadget', name: 'Oil Dumper',    mass: 10, hp: 50, faces: ['top', 'back'], orient: 'yaw', energy: 0.5, cd: 3, mode: 'click', key: 'e', desc: 'Dumps a slick behind you' },
  mines:    { cat: 'gadget', name: 'Mine Dropper',  mass: 15, hp: 50, faces: ['top', 'back'], orient: 'yaw', dmg: 38, energy: 0.45, cd: 2.5, mode: 'click', key: 'e', desc: 'Drops mines behind you (3 live max)' },
};

// canonical bounding boxes at size 1 (part frame: +z = aim/out, +y = up, wheels: +x = out)
const BOX = {
  wheel_s: (d) => [0.02, -d.r, -d.r, 0.02 + d.w, d.r, d.r],
  wheel_m: (d) => [0.02, -d.r, -d.r, 0.02 + d.w, d.r, d.r],
  wheel_l: (d) => [0.02, -d.r, -d.r, 0.02 + d.w, d.r, d.r],
  wheel_k: (d) => [0.02, -d.r, -d.r, 0.02 + d.w, d.r, d.r],
  track: (d) => [0.02, -d.r, -d.len / 2, 0.02 + d.w, d.r, d.len / 2],
  hover: () => [-0.35, -0.14, -0.35, 0.35, 0, 0.35],
  rotor: (d) => [-d.r, 0, -d.r, d.r, 0.45, d.r],
  thruster: () => [-0.15, -0.15, 0, 0.15, 0.15, 0.5],
  battery: () => [-0.2, 0, -0.15, 0.2, 0.25, 0.15],
  armor: () => [-0.3, -0.2, 0, 0.3, 0.2, 0.06],
  wedge: () => [-0.5, -0.25, 0, 0.5, 0.15, 0.85],
  spike: () => [-0.09, -0.09, 0, 0.09, 0.09, 0.45],
  spinner: (d, face) => face === 'top' ? [-1.0, 0.17, -1.0, 1.0, 0.32, 1.0] : [-0.6, -0.1, 0, 0.6, 0.12, 1.45],
  drum: () => [-0.5, -0.25, 0, 0.5, 0.25, 0.55],
  disc: () => [-0.15, -0.55, 0, 0.15, 0.55, 1.0],
  saw: () => [-0.1, -0.42, 0, 0.1, 0.42, 1.15],
  hammer: () => [-0.25, -0.1, -0.25, 0.25, 1.15, 0.35],
  axe: () => [-0.2, -0.1, -0.2, 0.2, 1.0, 0.3],
  flipper: () => [-0.5, -0.08, 0, 0.5, 0.1, 0.95],
  lifter: () => [-0.45, -0.08, 0, 0.45, 0.12, 1.1],
  crusher: () => [-0.25, -0.2, 0, 0.25, 0.45, 1.1],
  lance: () => [-0.12, -0.12, 0, 0.12, 0.12, 1.0],
  flame: () => [-0.25, 0, -0.25, 0.25, 0.5, 0.35],
  tesla: () => [-0.2, 0, -0.2, 0.2, 0.8, 0.2],
  bolts: () => [-0.25, 0, -0.25, 0.25, 0.4, 0.35],
  magnet: () => [-0.25, 0, -0.25, 0.25, 0.6, 0.35],
  flail: () => [-0.15, 0, -0.15, 0.15, 0.6, 0.15],
  oil: () => [-0.22, 0, -0.2, 0.22, 0.32, 0.2],
  mines: () => [-0.22, 0, -0.2, 0.22, 0.3, 0.2],
};

export const CATEGORIES = [
  ['drive', 'Drive'], ['flight', 'Flight'], ['weapon', 'Weapons'], ['gadget', 'Gadgets'], ['armor', 'Armor'], ['power', 'Power'],
];

// ---------------- jointed weapons ----------------
// These weapons are two pieces: a base bolted to the chassis and a moving body on a motorized joint.
// All numbers are in the part frame at size 1. Boxes are [cx, cy, cz, hx, hy, hz]; moving boxes are relative to the pivot.
//   spin:  turns freely about `axis`. vmax rad/s, inertia (kg m2, beefed up so hits feel right), torque limit, r = tip radius
//   hinge: turns about x between `rest` and `fire` (radians, negative = up), driven by a spring motor (k, c)
export const JOINTS = {
  spinner: { kind: 'spin', axis: 'y', dir: 1, vmax: 45, inertia: 14, torque: 480, r: 0.62, pivot: [0, 0.02, 0.85],
    base: [0, 0.02, 0.35, 0.14, 0.06, 0.33], move: [[0, 0, 0, 0.6, 0.06, 0.13]] },
  // on top it's a full-body spinner: a long bar with teeth hanging down past the chassis
  spinner_top: { kind: 'spin', axis: 'y', dir: 1, vmax: 32, inertia: 26, torque: 620, r: 1.15, pivot: [0, 0.24, 0],
    base: [0, 0.1, 0, 0.12, 0.1, 0.12], move: [[0, 0, 0, 1.12, 0.04, 0.12], [1.1, -0.2, 0, 0.05, 0.2, 0.14], [-1.1, -0.2, 0, 0.05, 0.2, 0.14]] },
  drum: { kind: 'spin', axis: 'x', dir: -1, vmax: 45, inertia: 7, torque: 330, r: 0.3, pivot: [0, 0, 0.3],
    base: [0, 0, 0.06, 0.46, 0.09, 0.06], move: [[0, 0, 0, 0.42, 0.24, 0.1], [0, 0, 0, 0.42, 0.1, 0.24]] },
  disc: { kind: 'spin', axis: 'x', dir: -1, vmax: 42, inertia: 16, torque: 360, r: 0.58, pivot: [0, 0, 0.45],
    base: [0, 0, 0.12, 0.13, 0.12, 0.12], move: [[0, 0, 0, 0.05, 0.58, 0.14], [0, 0, 0, 0.05, 0.3, 0.38]] },
  hammer: { kind: 'hinge', rest: -1.2, fire: 0.55, pivot: [0, 0.22, 0], k: 1600, c: 40, kBack: 2200, cBack: 420, hold: 0.45,
    base: [0, 0.1, 0, 0.15, 0.1, 0.15], move: [[0, -0.1, 1.0, 0.23, 0.17, 0.13], [0, 0, 0.45, 0.05, 0.05, 0.42]], share: [0.85, 0.15] },
  axe: { kind: 'hinge', rest: -1.2, fire: 0.55, pivot: [0, 0.22, 0], k: 1500, c: 25, kBack: 1600, cBack: 200, hold: 0.26,
    base: [0, 0.1, 0, 0.15, 0.1, 0.15], move: [[0, -0.12, 0.96, 0.05, 0.26, 0.24], [0, 0, 0.45, 0.05, 0.05, 0.42]], share: [0.8, 0.2] },
  flipper: { kind: 'hinge', rest: 0.5, fire: -1.0, pivot: [0, 0, 0], k: 60000, c: 900, kBack: 60, cBack: 25, hold: 0.3,
    base: [0, 0.02, 0.04, 0.25, 0.07, 0.06], plate: [0.5, 0.95, 0.05] },
  lifter: { kind: 'hinge', rest: 0.5, fire: -0.7, pivot: [0, 0, 0], k: 6500, c: 2200, kBack: 60, cBack: 60, hold: 0,
    base: [0, 0.02, 0.04, 0.25, 0.07, 0.06], plate: [0.4, 1.08, 0.05] },
};

export const jointOf = (p) => p.t === 'spinner' && p.face === 'top' ? JOINTS.spinner_top : JOINTS[p.t];

// ---------------- geometry ----------------
const LIP = 0.08; // height of the blunt front edge of a wedge nose

// Convex hull of 2D points, counter-clockwise.
function hull2(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list) => {
    const o = [];
    for (const q of list) {
      while (o.length > 1) { const a = o[o.length - 2], b = o[o.length - 1]; if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) > 1e-9) break; o.pop(); }
      o.push(q);
    }
    o.pop(); return o;
  };
  return [...half(p), ...half(p.reverse())];
}

// Top-down outline of the chassis in meters, as [x, z] points.
export function outline(ch) {
  const W = ch.w / 2, L = ch.l / 2;
  if (!ch.shape) return [[W, -L], [W, L], [-W, L], [-W, -L]];
  return hull2(ch.shape.flatMap(([x, z]) => [[x * W, z * L], [-x * W, z * L]]));
}
const edges = (poly) => poly.map((a, i) => [a, poly[(i + 1) % poly.length]]);

// Where the outline is crossed at coordinate `t` along axis k (0 = x, 1 = z), on the side `sign`, and which way it faces there.
function crossing(ch, k, t, sign) {
  const o = 1 - k; let best = -1e9, n = [0, 0];
  const poly = outline(ch), lim = Math.max(...poly.map(p => p[k]));
  t = Math.max(-lim, Math.min(lim, t));
  for (const [a, b] of edges(poly)) {
    const lo = Math.min(a[k], b[k]), hi = Math.max(a[k], b[k]);
    if (hi - lo < 1e-6 || t < lo - 1e-6 || t > hi + 1e-6) continue;
    const at = sign * (a[o] + (b[o] - a[o]) * (t - a[k]) / (b[k] - a[k]));
    let nx = b[1] - a[1], nz = -(b[0] - a[0]); const l = Math.hypot(nx, nz); nx /= l; nz /= l;
    if (nx * (a[0] + b[0]) + nz * (a[1] + b[1]) < 0) { nx = -nx; nz = -nz; }
    if ([nx, nz][o] * sign < 1e-3) continue;
    if (at > best + 1e-6) { best = at; n = [nx, nz]; } else if (at > best - 1e-6) n = [n[0] + nx, n[1] + nz]; // on a corner: average
  }
  return { at: sign * best, yaw: Math.atan2(n[0], n[1]) };
}
const noseCut = (ch, v) => !ch.nose ? 0 : ch.nose * Math.max(0, Math.min(1, (v + ch.h / 2 - LIP) / (ch.h - LIP)));

// Corner points of the chassis solid, [x, y, z]. Used for the collider and the 3D model.
export function chassisPoints(ch) {
  const H = ch.h / 2, poly = outline(ch), out = poly.map(([x, z]) => [x, -H, z]);
  if (!ch.nose) return [...out, ...poly.map(([x, z]) => [x, H, z])];
  out.push(...poly.map(([x, z]) => [x, -H + LIP, z]), ...topOutline(ch).map(([x, z]) => [x, H, z]));
  return out;
}
export function topOutline(ch) {
  const poly = outline(ch); if (!ch.nose) return poly;
  const cut = ch.l / 2 - ch.nose, out = [];
  for (const [a, b] of edges(poly)) {
    if (a[1] <= cut) out.push(a);
    if ((a[1] < cut) !== (b[1] < cut)) out.push([a[0] + (b[0] - a[0]) * (cut - a[1]) / (b[1] - a[1]), cut]);
  }
  return out;
}
const polyArea = (p) => Math.abs(edges(p).reduce((s, [a, b]) => s + a[0] * b[1] - b[0] * a[1], 0)) / 2;

export const isBox = (ch) => !ch.shape && !ch.nose;

export function faceInfo(ch, face) {
  const W = ch.w / 2, H = ch.h / 2, L = ch.l / 2;
  switch (face) {
    case 'front': return { n: [0, 0, 1], ur: W, vr: H, yaw: (u) => crossing(ch, 0, u, 1).yaw, at: (u, v) => [u, v, crossing(ch, 0, u, 1).at - noseCut(ch, v)] };
    case 'back': return { n: [0, 0, -1], ur: W, vr: H, yaw: (u) => crossing(ch, 0, -u, -1).yaw, at: (u, v) => [-u, v, crossing(ch, 0, -u, -1).at] };
    case 'left': return { n: [1, 0, 0], ur: L, vr: H, yaw: (u) => crossing(ch, 1, -u, 1).yaw, at: (u, v) => [crossing(ch, 1, -u, 1).at, v, -u] };
    case 'right': return { n: [-1, 0, 0], ur: L, vr: H, yaw: (u) => crossing(ch, 1, u, -1).yaw, at: (u, v) => [crossing(ch, 1, u, -1).at, v, u] };
    case 'top': return { n: [0, 1, 0], ur: W, vr: L, yaw: () => 0, at: (u, v) => [u, H, v] };
    case 'bottom': return { n: [0, -1, 0], ur: W, vr: L, yaw: () => 0, at: (u, v) => [u, -H, v] };
  }
}

// Nearest spot to (u, v) that is actually on the chassis surface.
export function clampToFace(ch, face, u, v) {
  const f = faceInfo(ch, face), lim = (x, r) => Math.max(-r, Math.min(r, x));
  u = lim(u, f.ur); v = lim(v, f.vr);
  if (isBox(ch)) return [u, v];
  if (face === 'top' || face === 'bottom') {
    const z1 = face === 'top' ? ch.l / 2 - (ch.nose || 0) : ch.l / 2;
    v = Math.min(v, z1); return [lim(u, Math.max(0, crossing(ch, 1, v, 1).at)), v];
  }
  if ((face === 'left' || face === 'right') && ch.nose) { // the side gets lower along the nose
    const z = face === 'left' ? -u : u, into = z - (ch.l / 2 - ch.nose);
    if (into > 0) v = Math.min(v, ch.h / 2 - (ch.h - LIP) * into / ch.nose);
  }
  return [u, v];
}

// rotation of a part as a 3x3 matrix (columns = part x, y, z axes in robot space)
function rotY(a) { const c = Math.cos(a), s = Math.sin(a); return [[c, 0, s], [0, 1, 0], [-s, 0, c]]; } // rows
const mul = (m, p) => [m[0][0] * p[0] + m[0][1] * p[1] + m[0][2] * p[2], m[1][0] * p[0] + m[1][1] * p[1] + m[1][2] * p[2], m[2][0] * p[0] + m[2][1] * p[1] + m[2][2] * p[2]];

// Full transform of a placed part in robot-local space.
// Returns { pos, m (3x3 rows), yaw, aim, n, box (robot-space AABB) }
export function partFrame(ch, p) {
  const d = PARTS[p.t], f = faceInfo(ch, p.face), s = p.s || 1;
  const pos = f.at(p.u, p.v);
  let m, yaw = 0;
  if (d.orient === 'wheel' && ch.shape) { // clear the widest bit of chassis the wheel runs along
    const r = (d.len ? d.len / 2 : d.r) * s, sg = p.face === 'left' ? 1 : -1;
    for (const z of [-1, -0.5, 0.5, 1]) { const x = crossing(ch, 1, pos[2] + z * r, sg).at; if (x * sg > pos[0] * sg) pos[0] = x; }
  }
  if (d.orient === 'wheel') { yaw = p.face === 'left' ? 0 : Math.PI; m = rotY(yaw); }
  else if (d.orient === 'normal') {
    if (p.face === 'top') m = [[1, 0, 0], [0, 0, 1], [0, -1, 0]];        // +z -> +y
    else if (p.face === 'bottom') m = [[1, 0, 0], [0, 0, -1], [0, 1, 0]]; // +z -> -y
    else { yaw = f.yaw(p.u); m = rotY(yaw); }
  } else {
    yaw = f.yaw(p.u) + ((p.face === 'top' || p.face === 'bottom') ? (p.rot || 0) * Math.PI / 2 : 0);
    m = rotY(yaw);
  }
  const b = BOX[p.t](d, p.face).map(x => x * s);
  // lift parts mounted on top so their box sits on the surface; hang bottom parts below
  const off = [0, 0, 0];
  if (d.orient === 'yaw' && p.face === 'top') off[1] = Math.max(0, -b[1]);
  if (d.orient === 'yaw' && p.face === 'bottom') off[1] = Math.min(0, -b[4]);
  const origin = [pos[0] + off[0], pos[1] + off[1], pos[2] + off[2]];
  // robot-space AABB from the 8 corners
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const x of [b[0], b[3]]) for (const y of [b[1], b[4]]) for (const z of [b[2], b[5]]) {
    const q = mul(m, [x, y, z]);
    for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], q[k] + origin[k]); hi[k] = Math.max(hi[k], q[k] + origin[k]); }
  }
  const aim = [Math.sin(yaw), 0, Math.cos(yaw)];
  const center = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  return { pos: origin, m, yaw, aim, n: f.n, lo, hi, center, box: b, s };
}

export function overlaps(ch, parts, i, candidate = parts[i]) {
  const a = partFrame(ch, candidate), e = 0.025;
  for (let j = 0; j < parts.length; j++) {
    if (j === i) continue;
    const b = partFrame(ch, parts[j]);
    if (a.lo[0] < b.hi[0] - e && a.hi[0] > b.lo[0] + e && a.lo[1] < b.hi[1] - e && a.hi[1] > b.lo[1] + e && a.lo[2] < b.hi[2] - e && a.hi[2] > b.lo[2] + e) return j;
  }
  return -1;
}

export function mirrorOf(p) {
  const m = { ...p, u: -p.u };
  if (p.face === 'left') m.face = 'right'; else if (p.face === 'right') m.face = 'left';
  if ((p.face === 'top' || p.face === 'bottom') && (p.rot === 1 || p.rot === 3)) m.rot = 4 - p.rot;
  return m;
}
export function isSelfMirror(p) { return p.face !== 'left' && p.face !== 'right' && Math.abs(p.u) < 0.01; }

// ---------------- stats ----------------
export function chassisMass(ch) {
  const poly = outline(ch), around = edges(poly).reduce((s, [a, b]) => s + Math.hypot(b[0] - a[0], b[1] - a[1]), 0);
  const area = around * ch.h + polyArea(poly) + polyArea(topOutline(ch));
  return { mass: Math.round(area * ARMOR[ch.armor].density + 10), hp: Math.round(120 + area * 15), area };
}
export const partMass = (p) => PARTS[p.t].mass * (p.s || 1) ** 2;
export const partHp = (p) => PARTS[p.t].hp * (p.s || 1);

export function designStats(d) {
  const ch = chassisMass(d.chassis);
  let mass = ch.mass, power = 0, vmax = 99, wheels = 0, lift = 0, hover = 0, energy = 1, weapons = 0, rotors = 0, pads = 0, jets = 0;
  for (const p of d.parts) {
    const def = PARTS[p.t], s = p.s || 1;
    mass += partMass(p);
    if (def.power) { power += def.power * s; vmax = Math.min(vmax, def.vmax * (0.85 + 0.15 * s)); wheels++; }
    if (p.t === 'rotor') { lift += def.lift * s * s; rotors++; }
    if (p.t === 'hover') { hover += def.lift * s * s; pads++; }
    if (p.t === 'thruster') jets++;
    if (p.t === 'battery') energy += def.energy * s;
    if (def.cat === 'weapon' || def.cat === 'gadget') weapons++;
  }
  mass = Math.round(mass);
  const limit = CLASSES[d.cls].limit;
  const accel = power * 900 / mass;
  const speed = wheels ? Math.min(vmax, 6 + accel * 0.3) : 0;
  const warn = [];
  if (mass > limit) warn.push(`Overweight by ${mass - limit} kg`);
  if (!wheels && rotors < 2 && pads < 3 && !jets) warn.push("No drive. It can't move");
  if (rotors && lift < mass) warn.push(`Rotors lift ${Math.round(lift)} kg, robot weighs ${mass} kg. It won't fly`);
  if (pads && pads < 3) warn.push('Hover needs at least 3 pads');
  if (pads >= 3 && hover < mass) warn.push(`Hover pads hold ${Math.round(hover)} kg, robot weighs ${mass} kg`);
  if (!weapons) warn.push('No weapons. Ramming only');
  if (wheels) { const L = d.parts.filter(p => PARTS[p.t].power && p.face === 'left').length, R = d.parts.filter(p => PARTS[p.t].power && p.face === 'right').length; if (!L || !R) warn.push('Drive on one side only. It will spin in circles'); }
  return { mass, limit, ok: mass <= limit, chassisHp: ch.hp, power, speed, wheels, lift, hover, rotors, pads, jets, energy, weapons, canFly: rotors >= 1 && lift >= mass, canHover: pads >= 3 && hover >= mass, warn };
}

// ---------------- validation ----------------
const clampN = (x, a, b, d) => { x = Number(x); return Number.isFinite(x) ? Math.max(a, Math.min(b, x)) : d; };
// Clean up a drawn outline. Returns undefined for a plain box or anything unusable.
export function sanitizeShape(shape) {
  if (!Array.isArray(shape)) return undefined;
  let pts = shape.slice(0, 10).filter(p => Array.isArray(p) && Number.isFinite(+p[0]) && Number.isFinite(+p[1]))
    .map(([x, z]) => [clampN(x, 0, 1, 0), clampN(z, -1, 1, 0)]);
  if (pts.length < 2) return undefined;
  const mx = Math.max(...pts.map(p => p[0])), z0 = Math.min(...pts.map(p => p[1])), z1 = Math.max(...pts.map(p => p[1]));
  if (mx < 0.1 || z1 - z0 < 0.1) return undefined;
  // stretch to fill the width and length sliders, then keep only the points on the convex outline
  const r = (x) => Math.round(x * 1000) / 1000;
  pts = pts.map(([x, z]) => [r(x / mx), r((z - z0) / (z1 - z0) * 2 - 1)]);
  pts = hull2(pts.flatMap(([x, z]) => [[x, z], [-x, z]])).filter(p => p[0] >= 0).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const box = pts.some(p => p[0] === 1 && p[1] === 1) && pts.some(p => p[0] === 1 && p[1] === -1);
  return box ? undefined : pts;
}

export function sanitizeDesign(d) {
  if (!d || typeof d !== 'object') return null;
  const ch = d.chassis || {};
  const out = {
    name: String(d.name || 'Bot').slice(0, 16),
    color: /^#[0-9a-f]{6}$/i.test(d.color) ? d.color : '#e8402a',
    cls: CLASSES[d.cls] ? d.cls : 'middle',
    chassis: {
      w: clampN(ch.w, ...CHASSIS_LIMITS.w, 1.8), h: clampN(ch.h, ...CHASSIS_LIMITS.h, 0.5), l: clampN(ch.l, ...CHASSIS_LIMITS.l, 2),
      armor: ARMOR[ch.armor] ? ch.armor : 'titanium',
    },
    parts: [],
  };
  const shape = sanitizeShape(ch.shape), nose = clampN(ch.nose, 0, out.chassis.l * 0.5, 0);
  if (shape) out.chassis.shape = shape;
  if (nose >= 0.05) out.chassis.nose = nose;
  for (const p of (Array.isArray(d.parts) ? d.parts : []).slice(0, 40)) {
    const def = PARTS[p && p.t]; if (!def || !def.faces.includes(p.face)) continue;
    const [u, v] = clampToFace(out.chassis, p.face, clampN(p.u, -9, 9, 0), clampN(p.v, -9, 9, 0));
    out.parts.push({
      t: p.t, face: p.face, u, v,
      rot: (p.rot | 0) & 3, s: clampN(p.s, 0.7, 1.4, 1), key: KEYS[p.key] ? p.key : (def.key || 'auto'),
    });
  }
  return out;
}
export function validDesign(d) { const s = d && sanitizeDesign(d); return s && designStats(s).ok ? s : null; }

// ---------------- presets ----------------
const wheelV = (h, r, clear = 0.1) => -h / 2 + r - clear;
function pairWheels(t, h, us, s = 1, clear) {
  const r = PARTS[t].r * s, out = [];
  for (const u of us) for (const face of ['left', 'right']) out.push({ t, face, u, v: wheelV(h, r, clear), s });
  return out;
}
const P = (t, face, u, v, extra = {}) => ({ t, face, u, v, rot: 0, s: 1, ...extra });

export const PRESETS = [
  { name: 'Buzzkill', color: '#e8402a', cls: 'middle', chassis: { w: 1.7, h: 0.5, l: 2.0, armor: 'titanium' },
    parts: [...pairWheels('wheel_m', 0.5, [-0.55, 0.55]), P('saw', 'front', 0, 0), P('flame', 'top', 0, -0.3)] },
  { name: 'Tombstone Jr', color: '#9aa0a8', cls: 'heavy', chassis: { w: 2.0, h: 0.45, l: 2.0, armor: 'steel' },
    parts: [...pairWheels('wheel_m', 0.45, [-0.6, 0.6]), P('spinner', 'front', 0, 0, { s: 1.15 }), P('armor', 'back', -0.45, 0), P('armor', 'back', 0.45, 0)] },
  { name: 'Quadcopter Carl', color: '#2ad6d0', cls: 'middle', chassis: { w: 1.6, h: 0.5, l: 1.6, armor: 'aluminum' },
    parts: [...[[-0.8, -0.8], [0.8, -0.8], [-0.8, 0.8], [0.8, 0.8]].map(([u, v]) => P('rotor', 'top', u, v, { s: 0.75 })),
      ...pairWheels('wheel_s', 0.5, [-0.5, 0.5], 1, 0.08), P('lance', 'front', 0, 0), P('tesla', 'top', 0, 0.1), P('mines', 'top', 0, -0.55)] },
  { name: 'Hovercraft Hal', color: '#2a8be8', cls: 'middle', chassis: { w: 1.8, h: 0.45, l: 2.2, armor: 'titanium' },
    parts: [...[[-0.55, -0.7], [0.55, -0.7], [-0.55, 0.7], [0.55, 0.7]].map(([u, v]) => P('hover', 'bottom', u, v)),
      P('thruster', 'back', -0.5, 0), P('thruster', 'back', 0.5, 0), P('wedge', 'front', 0, -0.05), P('flame', 'top', 0, 0.5), P('magnet', 'top', 0, -0.4)] },
  { name: 'Grabby Gus', color: '#36c46b', cls: 'heavy', chassis: { w: 1.8, h: 0.55, l: 2.0, armor: 'titanium' },
    parts: [...pairWheels('track', 0.55, [0]), P('crusher', 'front', 0, 0), P('magnet', 'top', 0, -0.3)] },
  { name: 'Flip Flop', color: '#f2c230', cls: 'middle', chassis: { w: 1.7, h: 0.45, l: 2.0, armor: 'titanium' },
    parts: [...pairWheels('wheel_l', 0.45, [-0.6, 0.6], 1, 0.28), P('flipper', 'front', 0, -0.2), P('flipper', 'back', 0, -0.2, { key: 'rmb' })] },
  { name: 'Hammer Time', color: '#b04ae8', cls: 'heavy', chassis: { w: 2.0, h: 0.55, l: 2.4, armor: 'titanium' },
    parts: [...pairWheels('wheel_m', 0.55, [-0.75, 0, 0.75]), P('hammer', 'top', -0.5, 0.65), P('hammer', 'top', 0.5, 0.65), P('spike', 'back', -0.5, 0), P('spike', 'back', 0.5, 0), P('spike', 'back', 0, 0)] },
  { name: 'Rocket Brick', color: '#f08a24', cls: 'light', chassis: { w: 1.4, h: 0.4, l: 1.6, armor: 'steel' },
    parts: [...pairWheels('wheel_s', 0.4, [-0.45, 0.45], 1, 0.08), P('thruster', 'back', -0.35, 0), P('thruster', 'back', 0.35, 0), P('drum', 'front', 0, -0.05)] },
  { name: 'Twin Spin', color: '#e8e8e8', cls: 'middle', chassis: { w: 1.6, h: 0.45, l: 1.8, armor: 'titanium' },
    parts: [...pairWheels('wheel_m', 0.45, [-0.5, 0.5]), P('spinner', 'top', 0, 0, { s: 1.3 }), P('wedge', 'front', 0, -0.1)] },
  { name: 'Firestarter', color: '#ff6a00', cls: 'middle', chassis: { w: 1.8, h: 0.5, l: 2.2, armor: 'titanium' },
    parts: [...pairWheels('wheel_k', 0.5, [-0.65, 0.65]), P('flame', 'top', -0.45, 0.35), P('flame', 'top', 0.45, 0.35), P('battery', 'top', 0, -0.25), P('oil', 'back', 0, 0), P('wedge', 'front', 0, -0.1)] },
  { name: 'Doorstop', color: '#2ad6d0', cls: 'middle', chassis: { w: 1.7, h: 0.5, l: 2.2, armor: 'titanium', shape: [[1, -1], [1, 0.2], [0.65, 1]], nose: 0.7 },
    parts: [...pairWheels('wheel_m', 0.5, [-0.6, 0.65], 1, 0.14), P('disc', 'back', 0, 0.05), P('axe', 'top', 0, -0.1, { key: 'rmb' })] },
].map(sanitizeDesign);
