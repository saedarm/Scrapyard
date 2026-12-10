// Bot Lab parts system. A robot design is a box chassis plus parts snapped onto its faces.
// Shared by the Bot Lab, the simulation (client + server) and validation.
//
// design = { name, color, cls, chassis: { w, h, l, armor }, parts: [ { t, face, u, v, rot, s, key } ] }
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
  spinner:  { cat: 'weapon', name: 'Bar Spinner',     mass: 30, hp: 90, faces: [...SIDES, 'top'], orient: 'yaw', reach: 1.2, dmg: 60, cd: 0.3, mode: 'hold', key: 'lmb', desc: 'Hold to spin up. Mount on top to hit all around' },
  drum:     { cat: 'weapon', name: 'Drum Spinner',    mass: 28, hp: 90, faces: SIDES, orient: 'yaw', reach: 0.6, dmg: 54, cd: 0.25, mode: 'hold', key: 'lmb', desc: 'Spins up fast, pops robots straight up' },
  disc:     { cat: 'weapon', name: 'Vertical Disc',   mass: 38, hp: 90, faces: SIDES, orient: 'yaw', reach: 1.0, dmg: 90, cd: 0.5, mode: 'hold', key: 'lmb', desc: 'Slow spin-up, enormous hits that flip robots' },
  saw:      { cat: 'weapon', name: 'Buzz Saw',        mass: 16, hp: 70, faces: [...SIDES, 'top', 'bottom'], orient: 'yaw', reach: 1.1, dmg: 60, cd: 0, mode: 'hold', key: 'lmb', desc: 'Hold. Steady grinding damage per second' },
  hammer:   { cat: 'weapon', name: 'Hammer',          mass: 24, hp: 90, faces: [...SIDES, 'top'], orient: 'yaw', reach: 1.25, dmg: 48, cd: 1.1, mode: 'click', key: 'lmb', desc: 'Click. Overhead smash' },
  axe:      { cat: 'weapon', name: 'Hatchet',         mass: 18, hp: 80, faces: [...SIDES, 'top'], orient: 'yaw', reach: 1.15, dmg: 28, cd: 0.55, mode: 'click', key: 'lmb', desc: 'Click. Quick chops' },
  flipper:  { cat: 'weapon', name: 'Flipper',         mass: 22, hp: 90, faces: SIDES, orient: 'yaw', reach: 0.95, dmg: 14, cd: 1.8, mode: 'click', key: 'lmb', desc: 'Click. Launches robots into the air. Mount low' },
  lifter:   { cat: 'weapon', name: 'Forklift',        mass: 20, hp: 90, faces: SIDES, orient: 'yaw', reach: 1.1, dmg: 6, cd: 0.8, mode: 'click', key: 'lmb', desc: 'Click. Tips robots up so you can shove them' },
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
  spinner: (d, face) => face === 'top' ? [-0.6, 0, -0.6, 0.6, 0.3, 0.6] : [-0.6, -0.1, 0, 0.6, 0.12, 1.45],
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

// ---------------- geometry ----------------
export function faceInfo(ch, face) {
  const W = ch.w / 2, H = ch.h / 2, L = ch.l / 2;
  switch (face) {
    case 'front': return { n: [0, 0, 1], ur: W, vr: H, yaw0: 0, at: (u, v) => [u, v, L] };
    case 'back': return { n: [0, 0, -1], ur: W, vr: H, yaw0: Math.PI, at: (u, v) => [-u, v, -L] };
    case 'left': return { n: [1, 0, 0], ur: L, vr: H, yaw0: Math.PI / 2, at: (u, v) => [W, v, -u] };
    case 'right': return { n: [-1, 0, 0], ur: L, vr: H, yaw0: -Math.PI / 2, at: (u, v) => [-W, v, u] };
    case 'top': return { n: [0, 1, 0], ur: W, vr: L, yaw0: 0, at: (u, v) => [u, H, v] };
    case 'bottom': return { n: [0, -1, 0], ur: W, vr: L, yaw0: 0, at: (u, v) => [u, -H, v] };
  }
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
  if (d.orient === 'wheel') { yaw = p.face === 'left' ? 0 : Math.PI; m = rotY(yaw); }
  else if (d.orient === 'normal') {
    if (p.face === 'top') m = [[1, 0, 0], [0, 0, 1], [0, -1, 0]];        // +z -> +y
    else if (p.face === 'bottom') m = [[1, 0, 0], [0, 0, -1], [0, 1, 0]]; // +z -> -y
    else { yaw = f.yaw0; m = rotY(yaw); }
  } else {
    yaw = f.yaw0 + ((p.face === 'top' || p.face === 'bottom') ? (p.rot || 0) * Math.PI / 2 : 0);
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
  return { pos: origin, m, yaw, aim, n: f.n, lo, hi, center, s };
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
  const area = 2 * (ch.w * ch.h + ch.w * ch.l + ch.h * ch.l);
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
  for (const p of (Array.isArray(d.parts) ? d.parts : []).slice(0, 40)) {
    const def = PARTS[p && p.t]; if (!def || !def.faces.includes(p.face)) continue;
    const f = faceInfo(out.chassis, p.face);
    out.parts.push({
      t: p.t, face: p.face, u: clampN(p.u, -f.ur, f.ur, 0), v: clampN(p.v, -f.vr, f.vr, 0),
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
].map(sanitizeDesign);
