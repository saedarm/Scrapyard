// Authoritative match simulation. Runs in the browser (offline / test drive) and on the Node server.
// Robots are built from Bot Lab designs: a box chassis plus parts, each part its own collider with its own health.
import { MATCH_TIME, PIT_OPEN_AT, FLIP_KO_TIME, ARENA } from './config.js';
import { PARTS, ARMOR, partFrame, partMass, partHp, chassisMass } from './parts.js';

export const DT = 1 / 60;
const G = 20; // gravity

// ---------- vector helpers ----------
const v = (x = 0, y = 0, z = 0) => ({ x, y, z });
const va = (a) => v(a[0], a[1], a[2]);
const add = (a, b) => v(a.x + b.x, a.y + b.y, a.z + b.z);
const sub = (a, b) => v(a.x - b.x, a.y - b.y, a.z - b.z);
const scl = (a, s) => v(a.x * s, a.y * s, a.z * s);
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a, b) => v(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
const len = (a) => Math.hypot(a.x, a.y, a.z);
const norm = (a) => { const l = len(a) || 1; return scl(a, 1 / l); };
function rot(q, p) {
  const ix = q.w * p.x + q.y * p.z - q.z * p.y, iy = q.w * p.y + q.z * p.x - q.x * p.z;
  const iz = q.w * p.z + q.x * p.y - q.y * p.x, iw = -q.x * p.x - q.y * p.y - q.z * p.z;
  return v(ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y, iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z, iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x);
}
const inv = (q) => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w });
const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const flat = (a) => { const l = Math.hypot(a.x, a.z) || 1; return v(a.x / l, 0, a.z / l); };

const SAWS = [[0, -10], [10, 0], [0, 10], [-10, 0]];
const HAMMERS = [{ x: -ARENA.half + 2.2, z: 0 }, { x: ARENA.half - 2.2, z: 0 }];
const WEAPON_ANIM = { spinner: 'spin', drum: 'spin', disc: 'spin', saw: 'spin', flail: 'spin', hammer: 'swing', axe: 'swing', flipper: 'flip', lifter: 'flip', crusher: 'jaw', lance: 'ext', flame: 'active', magnet: 'active', rotor: 'throttle', thruster: 'active', tesla: 'ready' };

export function createSim(RAPIER, { seed = 1 } = {}) {
  const world = new RAPIER.World(v(0, -G, 0));
  world.timestep = DT;
  const events = [];
  const bots = new Map();
  const owners = new Map(); // collider handle -> { bot, part }
  let rng = seed >>> 0;
  const rand = () => ((rng = (rng * 1664525 + 1013904223) >>> 0) / 4294967296);

  // ---------- arena ----------
  const H = ARENA.half, P = ARENA.pit;
  const ground = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  const slab = (cx, cz, hx, hz) => world.createCollider(RAPIER.ColliderDesc.cuboid(hx, 0.5, hz).setTranslation(cx, -0.5, cz).setFriction(0.9), ground);
  slab(0, -(H + P) / 2, H, (H - P) / 2); slab(0, (H + P) / 2, H, (H - P) / 2);
  slab(-(H + P) / 2, 0, (H - P) / 2, P); slab((H + P) / 2, 0, (H - P) / 2, P);
  const pitCover = world.createCollider(RAPIER.ColliderDesc.cuboid(P, 0.5, P).setTranslation(0, -0.5, 0).setFriction(0.9), ground);
  const wall = (cx, cz, hx, hz) => world.createCollider(RAPIER.ColliderDesc.cuboid(hx, 8, hz).setTranslation(cx, 8, cz).setFriction(0.2).setRestitution(0.3), ground);
  wall(0, -H - 0.5, H + 1, 0.5); wall(0, H + 0.5, H + 1, 0.5); wall(-H - 0.5, 0, 0.5, H + 1); wall(H + 0.5, 0, 0.5, H + 1);
  world.createCollider(RAPIER.ColliderDesc.cuboid(H, 0.5, H).setTranslation(0, 16.5, 0), ground); // ceiling for flyers
  world.createCollider(RAPIER.ColliderDesc.cuboid(P, 0.5, P).setTranslation(0, -8, 0), ground);

  const state = { t: 0, phase: 'countdown', countdown: 3, pitOpen: false, saw: [0, 0, 0, 0], hammer: [0, 0], winner: null, reason: '', practice: false };
  const projectiles = [];
  const drops = [];

  // ---------- robots ----------
  function addBot(id, design, isAI = false) {
    const ch = design.chassis;
    const n = bots.size, ang = (n / 6) * Math.PI * 2 + Math.PI / 4, r = 13;
    const pos = v(Math.cos(ang) * r, 1.4, Math.sin(ang) * r);
    const yaw = Math.atan2(-pos.x, -pos.z);
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(pos.x, pos.y, pos.z)
      .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) })
      .setLinearDamping(0.15).setAngularDamping(2.2).setCcdEnabled(true));
    const cm = chassisMass(ch);
    const chassisCol = world.createCollider(RAPIER.ColliderDesc.cuboid(ch.w / 2, ch.h / 2, ch.l / 2).setMass(cm.mass).setFriction(0.45).setRestitution(0.1)
      .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(800), body);
    const bot = {
      id, design, isAI, body, chassisCol, ch, armorMult: ARMOR[ch.armor].mult,
      hp: cm.hp, maxHp: cm.hp, mass: cm.mass, radius: Math.max(ch.w, ch.l) / 2,
      input: { thr: 0, turn: 0, aimYaw: null, lmb: false, rmb: false, q: false, e: false, lift: false, boost: false, srim: false },
      prev: {}, parts: [], energy: 1, energyMax: 1, boostE: 1, srimCd: 0, immobileT: 0, turret: yaw,
      stun: 0, burn: 0, burnBy: null, oiled: 0, ko: false, koReason: '', dealt: 0, taken: 0, lastHitBy: null, grounded: false,
    };
    owners.set(chassisCol.handle, { bot, part: null });
    design.parts.forEach((p, i) => {
      const def = PARTS[p.t], fr = partFrame(ch, p), s = p.s || 1;
      let desc;
      if (def.orient === 'wheel' && p.t !== 'track') {
        desc = RAPIER.ColliderDesc.ball(def.r * s).setTranslation(fr.center[0], fr.center[1], fr.center[2]).setFriction(0.04);
      } else {
        const hx = Math.max(0.03, (fr.hi[0] - fr.lo[0]) / 2), hy = Math.max(0.03, (fr.hi[1] - fr.lo[1]) / 2), hz = Math.max(0.03, (fr.hi[2] - fr.lo[2]) / 2);
        // rotors, gadgets and spinning blades are mostly swept air: keep their solid part small
        const shrink = def.cat === 'flight' || def.cat === 'gadget' || ['spinner', 'disc', 'saw', 'lance', 'drum'].includes(p.t) ? 0.55 : 0.85;
        desc = RAPIER.ColliderDesc.cuboid(hx * shrink, hy * (p.t === 'track' || p.t === 'hover' ? 1 : shrink), hz * shrink).setTranslation(fr.center[0], fr.center[1], fr.center[2])
          .setFriction(p.t === 'track' || p.t === 'hover' ? 0.04 : 0.3);
      }
      const col = world.createCollider(desc.setMass(partMass(p)).setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(800), body);
      const part = { i, t: p.t, def, p, fr, s, key: p.key || def.key || 'auto', hp: partHp(p), maxHp: partHp(p), alive: true, col,
        anim: 0, cd: 0, grab: null, flailCd: {}, grounded: false };
      bot.parts.push(part); owners.set(col.handle, { bot, part });
      bot.mass += partMass(p);
      bot.radius = Math.max(bot.radius, Math.hypot(fr.center[0], fr.center[2]) * 0.8);
    });
    bot.energyMax = 1 + bot.parts.filter(q => q.t === 'battery').reduce((a, q) => a + q.s, 0);
    bot.energy = bot.energyMax;
    bots.set(id, bot);
    return bot;
  }

  function removeBot(id) { const b = bots.get(id); if (!b) return; world.removeRigidBody(b.body); bots.delete(id); }
  const setInput = (id, inp) => { const b = bots.get(id); if (b && inp) Object.assign(b.input, inp); };

  function frame(b) {
    const q = b.body.rotation(), p = b.body.translation();
    return { q, p, fwd: rot(q, v(0, 0, 1)), right: rot(q, v(1, 0, 0)), up: rot(q, v(0, 1, 0)) };
  }
  const toWorld = (f, a) => add(f.p, rot(f.q, va(a)));
  const dirWorld = (f, a) => rot(f.q, va(a));
  const alive = (b, t) => b.parts.filter(q => q.alive && (!t || q.t === t));

  // ---------- damage ----------
  function damage(target, amount, hitPoint, attacker, kind) {
    if (target.ko || amount <= 0) return;
    amount *= target.armorMult;
    const f = frame(target);
    // nearest live part soaks most of it, the chassis (control board) takes the rest
    let best = null, bd = 1e9;
    for (const q of target.parts) {
      if (!q.alive) continue;
      const c = toWorld(f, q.fr.center), ext = Math.max(q.fr.hi[0] - q.fr.lo[0], q.fr.hi[1] - q.fr.lo[1], q.fr.hi[2] - q.fr.lo[2]) / 2;
      const d = len(sub(c, hitPoint)) - ext;
      if (d < bd) { bd = d; best = q; }
    }
    if (best && bd < 0.45) {
      const share = best.t === 'armor' ? 0.85 : 0.65;
      best.hp -= amount * share; target.hp -= amount * (1 - share);
      if (best.hp <= 0) detach(target, best, hitPoint);
    } else target.hp -= amount;
    target.taken += amount;
    if (attacker && attacker !== target) { attacker.dealt += amount; target.lastHitBy = attacker.id; }
    events.push({ e: 'hit', p: [hitPoint.x, hitPoint.y, hitPoint.z], a: Math.round(amount), k: kind });
    if (target.hp <= 0) knockOut(target, 'DESTROYED');
  }

  function detach(b, q, at) {
    if (!q.alive) return;
    q.alive = false; q.hp = 0; q.grab = null;
    owners.delete(q.col.handle); world.removeCollider(q.col, true);
    b.mass -= partMass(q.p);
    if (q.t === 'battery') b.energyMax = Math.max(1, b.energyMax - q.s);
    events.push({ e: 'break', id: b.id, i: q.i, p: [at.x, at.y, at.z] });
  }

  function knockOut(b, reason) {
    if (b.ko) return;
    b.ko = true; b.koReason = reason; b.hp = Math.max(0, b.hp);
    const p = b.body.translation();
    events.push({ e: 'ko', id: b.id, reason, by: b.lastHitBy, p: [p.x, p.y, p.z] });
    if (reason === 'DESTROYED') {
      b.body.applyImpulse(v((rand() - 0.5) * 4 * b.mass, 7 * b.mass, (rand() - 0.5) * 4 * b.mass), true);
      b.body.applyTorqueImpulse(v(rand() * 40, rand() * 40, rand() * 40), true);
      for (const q of b.parts) if (q.alive && rand() < 0.5) detach(b, q, p);
    }
  }

  const clampImpulse = (imp, maxV, mass) => { const l = len(imp), m = maxV * mass; return l > m ? scl(imp, m / l) : imp; };
  const knock = (o, imp, maxV) => o.body.applyImpulse(clampImpulse(imp, maxV, o.mass), true);

  // Weapon reach test for part q of robot b against robot t. Returns hit point or null.
  function inZone(b, q, t, f = frame(b), mul = 1) {
    const def = q.def, s = q.s, tp = t.body.translation();
    const pw = toWorld(f, q.fr.pos), aim = dirWorld(f, q.fr.aim);
    let c, r;
    if (q.t === 'spinner' && q.p.face === 'top') { c = add(pw, scl(f.up, 0.2)); r = 0.6 * s; }
    else { const reach = (def.reach || 1) * s * mul; c = add(pw, scl(aim, reach * 0.55)); r = reach * 0.6 + 0.3; }
    const d = sub(tp, c);
    if (Math.abs(d.y) > 1.3) return null;
    const dist = Math.hypot(d.x, d.z);
    if (dist - t.radius * 0.75 > r) return null;
    return add(c, scl(norm(v(d.x, 0, d.z)), Math.min(dist, r)));
  }
  // any part of b that could hit t right now (used by AI)
  const canHit = (b, t, key) => b.parts.some(q => q.alive && q.def.cat === 'weapon' && (!key || q.key === key) && inZone(b, q, t, undefined, 1.25));

  // ---------- per-robot update ----------
  function updateBot(b) {
    const f = frame(b), inp = b.input, vel = b.body.linvel();
    b.srimCd = Math.max(0, b.srimCd - DT); b.stun = Math.max(0, b.stun - DT); b.oiled = Math.max(0, b.oiled - DT);
    if (b.burn > 0 && !b.ko) { b.burn -= DT; damage(b, 7 * DT, add(f.p, v(0, 0.5, 0)), bots.get(b.burnBy), 'burn'); }
    if (f.p.y < -2.5) knockOut(b, 'PITTED');
    const heading = Math.atan2(f.fwd.x, f.fwd.z);
    b.turret = inp.aimYaw != null ? inp.aimYaw : heading;
    if (b.ko || state.phase !== 'fight') { for (const q of b.parts) if (WEAPON_ANIM[q.t] === 'spin' || q.t === 'rotor') q.anim = Math.max(0, q.anim - DT * 0.5); return; }

    const stunned = b.stun > 0;
    const traction = b.oiled > 0 ? 0.3 : 1;
    // ----- wheels / treads -----
    let turn = inp.turn;
    if (inp.aimYaw != null && Math.abs(inp.turn) < 0.1) turn = clamp(wrap(inp.aimYaw - heading) * 2.5, -1, 1);
    const L = clamp(inp.thr - turn, -1, 1), R = clamp(inp.thr + turn, -1, 1);
    const drive = alive(b).filter(q => q.def.power);
    let groundedN = 0;
    for (const q of drive) {
      const c = toWorld(f, q.fr.center), r = q.def.r * q.s;
      const hit = world.castRay(new RAPIER.Ray(c, v(0, -1, 0)), r + 0.14, true, undefined, undefined, undefined, b.body);
      q.grounded = !!hit; if (q.grounded) groundedN++;
    }
    b.grounded = groundedN > 0;
    const boosting = inp.boost && b.boostE > 0.05 && b.grounded && !alive(b, 'thruster').length;
    b.boostE = clamp(b.boostE + (boosting ? -DT * 0.6 : DT * 0.18), 0, 1);
    if (groundedN && !stunned) {
      const fwd = flat(f.fwd), vf = dot(vel, fwd);
      for (const q of drive) {
        if (!q.grounded) continue;
        const sideIn = q.p.face === 'left' ? L : R;
        const vmax = q.def.vmax * (0.85 + 0.15 * q.s) * (boosting ? 1.5 : 1);
        const F = traction * sideIn * q.def.power * q.s * 900 * (boosting ? 1.7 : 1) * Math.max(0, 1 - Math.sign(sideIn) * vf / vmax);
        b.body.applyImpulseAtPoint(scl(fwd, F * DT), toWorld(f, q.fr.center), true);
      }
      const gripK = Math.min(0.5, 0.25 * Math.max(...drive.filter(q => q.grounded).map(q => q.def.grip))) * (b.oiled > 0 ? 0.08 : 1);
      b.body.applyImpulse(scl(f.right, -dot(vel, f.right) * b.mass * gripK), true);
      const frac = groundedN / Math.max(1, drive.length);
      b.body.applyTorqueImpulse(scl(f.up, traction * (R - L) * b.mass * 13 * DT * frac), true);
      if (Math.abs(inp.thr) < 0.05 && Math.abs(turn) < 0.05) b.body.applyImpulse(scl(fwd, -vf * b.mass * 0.05), true);
    }

    // ----- energy-powered movement -----
    let using = false;
    const rotors = alive(b, 'rotor'), pads = alive(b, 'hover'), jets = alive(b, 'thruster');
    const powered = b.energy > 0.01;
    // body-height check for "airborne"
    const below = world.castRay(new RAPIER.Ray(f.p, v(0, -1, 0)), 3, true, undefined, undefined, undefined, b.body);
    const height = below ? below.timeOfImpact : 3;
    let airControl = false;
    if (rotors.length && f.up.y > 0.2 && !stunned) {
      const cap = rotors.reduce((a, q) => a + q.def.lift * q.s * q.s, 0);
      const airborne = !b.grounded && height > b.ch.h / 2 + 0.4;
      let thr = inp.lift ? 1.05 : airborne ? 0.94 : 0;
      if (!powered) thr *= 0.55;
      const total = thr * Math.min(cap, b.mass * 1.3) * G;
      for (const q of rotors) {
        q.anim = thr ? clamp(thr, 0, 1) : Math.max(0, q.anim - DT);
        if (!thr) continue;
        b.body.applyImpulseAtPoint(scl(f.up, total * (q.def.lift * q.s * q.s / cap) * DT), toWorld(f, q.fr.center), true);
      }
      if (thr) { b.energy -= 0.05 * rotors.length * DT; using = true; airControl = airborne || inp.lift; }
    } else for (const q of rotors) q.anim = Math.max(0, q.anim - DT);
    if (pads.length >= 3 && f.up.y > 0.3 && !stunned) {
      const cap = pads.reduce((a, q) => a + q.def.lift * q.s * q.s, 0), k = Math.min(1, cap / b.mass) * (powered ? 1 : 0.4);
      let hovering = false;
      for (const q of pads) {
        const c = toWorld(f, q.fr.center);
        const hit = world.castRay(new RAPIER.Ray(c, v(0, -1, 0)), 1.6, true, undefined, undefined, undefined, b.body);
        if (!hit) continue;
        hovering = true;
        const h = hit.timeOfImpact, vy = b.body.linvel().y;
        const Fz = Math.max(0, k * (b.mass * G / pads.length) * (1 + (0.55 - h) * 4) - vy * b.mass * 2.5 / pads.length);
        b.body.applyImpulseAtPoint(v(0, Fz * DT, 0), c, true);
      }
      if (hovering) { b.energy -= 0.025 * pads.length * DT; using = true; airControl = true; if (!b.grounded) b.grounded = height < 1.2; }
    }
    if (airControl && !stunned) {
      const fwd = flat(f.fwd);
      b.body.applyImpulse(scl(fwd, inp.thr * b.mass * 9 * DT), true);
      b.body.applyTorqueImpulse(scl(v(0, 1, 0), turn * b.mass * 2.2 * DT * 6), true);
      // gyro: keep level, damp spin
      const av = b.body.angvel();
      const level = cross(f.up, v(0, 1, 0));
      b.body.applyTorqueImpulse(v((level.x * 30 - av.x * 5) * b.mass * DT, -av.y * b.mass * 1.5 * DT, (level.z * 30 - av.z * 5) * b.mass * DT), true);
      const vl = b.body.linvel();
      b.body.applyImpulse(v(-vl.x * b.mass * 0.6 * DT, -vl.y * b.mass * 0.8 * DT, -vl.z * b.mass * 0.6 * DT), true); // air drag
    }
    for (const q of jets) {
      const on = inp.boost && powered && !stunned;
      q.anim = on ? 1 : 0;
      if (!on) continue;
      const n = dirWorld(f, [q.fr.m[0][2], q.fr.m[1][2], q.fr.m[2][2]]); // part +z (nozzle) in world
      b.body.applyImpulseAtPoint(scl(n, -q.def.force * q.s * q.s * DT), toWorld(f, q.fr.center), true);
      b.energy -= 0.3 * DT; using = true;
    }

    // speed cap so nothing tunnels through walls
    const lv = b.body.linvel(), sp = len(lv);
    if (sp > 20) b.body.setLinvel(scl(lv, 20 / sp), true);

    // immobilized: can't drive, fly or hover for 10 s
    const canMove = (b.grounded && drive.some(q => q.grounded)) || (rotors.length && f.up.y > 0.3 && powered) || (pads.length >= 3 && f.up.y > 0.3) || jets.length;
    const speed = len(vel);
    b.immobileT = !canMove && speed < 1 ? b.immobileT + DT : 0;
    if (b.immobileT > FLIP_KO_TIME) knockOut(b, 'IMMOBILIZED');

    // self-righting
    if (inp.srim && b.srimCd <= 0 && f.up.y < 0.5) {
      b.body.applyImpulse(v(0, b.mass * 6, 0), true);
      b.body.applyTorqueImpulse(scl(f.fwd, b.mass * 3.4), true);
      b.srimCd = 3; events.push({ e: 'srim', id: b.id });
    }

    // ----- weapons + gadgets -----
    const others = [...bots.values()].filter(o => o !== b && !o.ko);
    for (const q of b.parts) {
      if (!q.alive) continue;
      q.cd = Math.max(0, q.cd - DT);
      const down = !stunned && (q.key === 'auto' || !!inp[q.key]);
      const click = down && (q.key === 'auto' || !b.prev[q.key]);
      if (q.def.cat === 'weapon' || q.t === 'wedge') weapon(b, q, f, vel, others, down);
      else if (q.def.cat === 'gadget') { if (gadget(b, q, f, others, down, click)) using = true; }
    }
    for (const k of ['lmb', 'rmb', 'q', 'e']) b.prev[k] = !!inp[k];
    b.energy = clamp(b.energy + (using ? 0 : DT * (0.14 + 0.06 * b.energyMax)), 0, b.energyMax);
  }

  function weapon(b, q, f, vel, others, fire) {
    const t = q.t, d = q.def, s = q.s;
    const aim = dirWorld(f, q.fr.aim), right = v(aim.z, 0, -aim.x);
    const dmg = (d.dmg || 0) * Math.pow(s, 1.5);
    if (t === 'flipper' || t === 'lifter') q.anim = Math.max(0, q.anim - DT * (t === 'lifter' ? 1.4 : 2.5));
    if (t === 'lance') q.anim = Math.max(0, q.anim - DT * 4);

    if (t === 'spinner' || t === 'drum' || t === 'disc') {
      const rate = { spinner: 0.55, drum: 1.1, disc: 0.4 }[t] / Math.sqrt(s);
      q.anim = clamp(q.anim + (fire ? DT * rate : -DT * 0.25), 0, 1);
      if (q.cd > 0 || q.anim < 0.25) return;
      for (const o of others) {
        const cp = inZone(b, q, o, f); if (!cp) continue;
        const e = q.anim;
        damage(o, dmg * e * e + 5, cp, b, 'spin');
        const tp = o.body.translation(), out = flat(sub(tp, toWorld(f, q.fr.pos)));
        if (t === 'spinner') {
          const tang = cross(f.up, out);
          const imp = add(add(out, scl(tang, 0.7)), v(0, 0.55, 0));
          knock(o, scl(imp, o.mass * 14 * e), 14);
          o.body.applyTorqueImpulse(v(0, o.mass * 6 * e, 0), true);
          b.body.applyImpulse(clampImpulse(scl(imp, -b.mass * 5 * e * (o.mass / (o.mass + b.mass) * 2)), 7, b.mass), true);
          q.anim *= 0.35;
        } else if (t === 'drum') {
          knock(o, add(scl(aim, o.mass * 4 * e), v(0, o.mass * 11 * e, 0)), 12);
          o.body.applyTorqueImpulse(scl(right, -o.mass * 3.5 * e), true);
          b.body.applyImpulse(scl(aim, -b.mass * 2.5 * e), true);
          q.anim *= 0.5;
        } else {
          knock(o, add(scl(aim, o.mass * 5 * e), v(0, o.mass * 15 * e, 0)), 16);
          o.body.applyTorqueImpulse(scl(right, -o.mass * 9 * e), true);
          b.body.applyImpulse(add(scl(aim, -b.mass * 4 * e), v(0, b.mass * 2.5 * e, 0)), true);
          q.anim *= 0.3;
        }
        q.cd = d.cd; break;
      }
    } else if (t === 'hammer' || t === 'axe') {
      const dur = t === 'axe' ? 0.28 : 0.45;
      if (q.anim > 0) {
        const prev = q.anim; q.anim = Math.max(0, q.anim - DT / dur);
        if (prev > 0.5 && q.anim <= 0.5) for (const o of others) {
          const cp = inZone(b, q, o, f); if (!cp) continue;
          damage(o, dmg, cp, b, 'hammer');
          o.body.applyImpulseAtPoint(v(0, -o.mass * (t === 'axe' ? 4 : 8), 0), cp, true);
        }
      } else if (fire && q.cd <= 0) { q.anim = 1; q.cd = d.cd; events.push({ e: 'swing', id: b.id }); }
    } else if (t === 'flipper' || t === 'lifter') {
      if (fire && q.cd <= 0) {
        q.anim = 1; q.cd = d.cd; events.push({ e: 'flip', id: b.id });
        for (const o of others) {
          const cp = inZone(b, q, o, f); if (!cp) continue;
          damage(o, dmg, cp, b, 'flip');
          if (t === 'flipper') { knock(o, add(scl(aim, o.mass * 3), v(0, o.mass * 10.5 * s, 0)), 13); o.body.applyTorqueImpulse(scl(right, o.mass * 5.5), true); b.body.applyImpulse(v(0, -b.mass * 2, 0), true); }
          else { knock(o, add(scl(aim, o.mass * 1.5), v(0, o.mass * 5.5 * s, 0)), 7); o.body.applyTorqueImpulse(scl(right, o.mass * 2.2), true); }
        }
      }
    } else if (t === 'crusher') {
      let tg = q.grab ? bots.get(q.grab) : null;
      if (!fire || !tg || tg.ko || !inZone(b, q, tg, f, 1.5)) { if (q.grab && !fire) events.push({ e: 'release', id: b.id }); q.grab = null; tg = null; }
      if (fire && !tg) for (const o of others) if (inZone(b, q, o, f)) { q.grab = o.id; tg = o; events.push({ e: 'clamp', id: b.id }); break; }
      q.anim = clamp(q.anim + (fire ? DT * 4 : -DT * 3), 0, tg ? 1 : 0.55);
      if (tg) {
        const tp = tg.body.translation(), mouth = add(toWorld(f, q.fr.pos), scl(aim, 0.65 * s + tg.radius * 0.6));
        const want = add(mouth, v(0, 0.35, 0));
        tg.body.applyImpulse(sub(scl(sub(want, tp), tg.mass * 0.35), scl(sub(tg.body.linvel(), vel), tg.mass * 0.18)), true);
        damage(tg, dmg * DT, mouth, b, 'crush');
        if (rand() < 0.15) events.push({ e: 'spark', p: [mouth.x, mouth.y + 0.3, mouth.z] });
      }
    } else if (t === 'saw') {
      q.anim = clamp(q.anim + (fire ? DT * 3 : -DT * 1.5), 0, 1);
      if (q.anim > 0.5) for (const o of others) {
        const cp = inZone(b, q, o, f); if (!cp) continue;
        damage(o, dmg * DT * q.anim, cp, b, 'saw');
        o.body.applyImpulse(v(0, o.mass * 0.25, 0), true);
        if (rand() < 0.3) events.push({ e: 'spark', p: [cp.x, cp.y, cp.z] });
      }
    } else if (t === 'lance') {
      if (fire && q.cd <= 0) {
        q.anim = 1; q.cd = d.cd; events.push({ e: 'lance', id: b.id });
        for (const o of others) {
          const cp = inZone(b, q, o, f); if (!cp) continue;
          damage(o, dmg, cp, b, 'lance');
          knock(o, add(scl(aim, o.mass * 9), v(0, o.mass * 2, 0)), 10);
          b.body.applyImpulse(scl(aim, -b.mass * 2), true); break;
        }
      }
    } else if (t === 'wedge') {
      for (const o of others) {
        const cp = inZone(b, q, o, f, 0.85); if (!cp) continue;
        const closing = dot(sub(vel, o.body.linvel()), aim);
        if (closing > 2) o.body.applyImpulse(v(0, o.mass * closing * 0.09, 0), true);
      }
    }
  }

  // returns true if it used energy this tick
  function gadget(b, q, f, others, hold, click) {
    const t = q.t, d = q.def, s = q.s;
    const dir = v(Math.sin(b.turret), 0, Math.cos(b.turret));
    const origin = add(toWorld(f, q.fr.pos), scl(f.up, 0.4));
    const toward = (o) => { const dd = sub(o.body.translation(), f.p); const dist = Math.hypot(dd.x, dd.z) || 1; return { d: dd, dist, cos: (dd.x * dir.x + dd.z * dir.z) / dist }; };
    const dmg = (d.dmg || 0) * Math.pow(s, 1.5);
    if (t === 'flame') {
      q.anim = hold && b.energy > 0.02 ? 1 : 0;
      if (!q.anim) return false;
      b.energy -= d.energy * DT;
      for (const o of others) { const tw = toward(o); if (tw.dist < d.range * s && tw.cos > 0.87 && Math.abs(tw.d.y) < 1.5) { damage(o, dmg * DT, o.body.translation(), b, 'flame'); o.burn = 3; o.burnBy = b.id; } }
      return true;
    }
    if (t === 'tesla') {
      q.anim = q.cd > 0 ? 0 : 1;
      if (!click || q.cd > 0 || b.energy < d.energy) return false;
      let best = null, bd = d.range * s;
      for (const o of others) { const tw = toward(o); if (tw.dist < bd) { bd = tw.dist; best = o; } }
      if (!best) return false;
      b.energy -= d.energy; q.cd = d.cd;
      const tp = best.body.translation();
      damage(best, dmg, tp, b, 'zap'); best.stun = 1.5;
      events.push({ e: 'zap', a: [origin.x, origin.y + 0.4, origin.z], b: [tp.x, tp.y + 0.3, tp.z] });
      return true;
    }
    if (t === 'bolts') {
      if (!click || q.cd > 0 || b.energy < d.energy) return false;
      b.energy -= d.energy; q.cd = d.cd;
      const p0 = add(origin, scl(dir, 0.6));
      projectiles.push({ owner: b.id, p: p0, v: add(scl(dir, 32), v(0, 0.8, 0)), life: 1.1, dmg });
      events.push({ e: 'shot', p: [p0.x, p0.y, p0.z] });
      return true;
    }
    if (t === 'flail') {
      const spinning = hold && b.energy > 0.02;
      q.anim = clamp(q.anim + (spinning ? DT * 2 : -DT * 1.2), 0, 1);
      for (const k in q.flailCd) q.flailCd[k] -= DT;
      if (q.anim > 0.5) for (const o of others) {
        const pw = toWorld(f, q.fr.pos), dd = sub(o.body.translation(), pw), dist = Math.hypot(dd.x, dd.z) || 1;
        if (dist < d.range * s + o.radius && Math.abs(dd.y) < 1.3 && !(q.flailCd[o.id] > 0)) {
          q.flailCd[o.id] = 0.5;
          damage(o, dmg * q.anim, add(o.body.translation(), v(0, 0.5, 0)), b, 'flail');
          const out = v(dd.x / dist, 0, dd.z / dist);
          knock(o, scl(add(out, v(-out.z, 0, out.x)), o.mass * 5 * q.anim), 6);
        }
      }
      if (spinning) { b.energy -= d.energy * DT; return true; }
      return false;
    }
    if (t === 'magnet') {
      q.anim = hold && b.energy > 0.02 ? 1 : 0;
      if (!q.anim) return false;
      b.energy -= d.energy * DT;
      for (const o of others) {
        const tw = toward(o);
        if (tw.dist < d.range * s && tw.dist > 1.2 + b.radius && tw.cos > 0.75) o.body.applyImpulse(scl(v(-tw.d.x, 0, -tw.d.z), (1 / tw.dist) * o.mass * 22 * s * DT * (1.2 - tw.dist / d.range)), true);
      }
      return true;
    }
    if (t === 'oil' || t === 'mines') {
      if (!click || q.cd > 0 || b.energy < d.energy) return false;
      b.energy -= d.energy; q.cd = d.cd;
      const back = sub(f.p, scl(flat(f.fwd), b.ch.l / 2 + (t === 'oil' ? 1.3 : 0.7)));
      const kind = t === 'oil' ? 'oil' : 'mine';
      const mine = drops.filter(x => x.owner === b.id && x.t === kind);
      if (mine.length >= (t === 'oil' ? 2 : 3)) drops.splice(drops.indexOf(mine[0]), 1);
      drops.push({ t: kind, owner: b.id, x: back.x, z: back.z, life: t === 'oil' ? 14 : 60, arm: 1, dmg });
      events.push({ e: 'drop', t });
      return true;
    }
    return false;
  }

  function updateProjectiles() {
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const pr = projectiles[i], p0 = pr.p;
      pr.v.y -= 4 * DT; const p1 = add(p0, scl(pr.v, DT)); pr.p = p1; pr.life -= DT;
      let hitBot = null;
      for (const o of bots.values()) {
        if (o.id === pr.owner || o.ko) continue;
        const c = add(o.body.translation(), v(0, 0.2, 0));
        const seg = sub(p1, p0), tt = clamp(dot(sub(c, p0), seg) / (dot(seg, seg) || 1), 0, 1);
        if (len(sub(c, add(p0, scl(seg, tt)))) < o.radius * 0.85) { hitBot = o; break; }
      }
      if (hitBot) { damage(hitBot, pr.dmg, p1, bots.get(pr.owner), 'bolt'); knock(hitBot, scl(pr.v, hitBot.mass * 0.06), 3); projectiles.splice(i, 1); }
      else if (pr.life <= 0 || Math.abs(p1.x) > H || Math.abs(p1.z) > H || p1.y < 0) { events.push({ e: 'spark', p: [p1.x, Math.max(0.05, p1.y), p1.z] }); projectiles.splice(i, 1); }
    }
  }

  function updateDrops() {
    for (let i = drops.length - 1; i >= 0; i--) {
      const d = drops[i]; d.life -= DT; d.arm -= DT;
      if (d.life <= 0 || (state.pitOpen && Math.abs(d.x) < P && Math.abs(d.z) < P)) { drops.splice(i, 1); continue; }
      for (const o of bots.values()) {
        if (o.ko) continue;
        const p = o.body.translation(), dist = Math.hypot(p.x - d.x, p.z - d.z);
        if (d.t === 'oil' && dist < 1.9 && p.y < 1.2) o.oiled = 0.25;
        if (d.t === 'mine' && d.arm <= 0 && o.id !== d.owner && dist < 1.1 && p.y < 1.4) {
          damage(o, d.dmg, v(d.x, 0.2, d.z), bots.get(d.owner), 'mine');
          knock(o, v((p.x - d.x) * o.mass * 2, o.mass * 9, (p.z - d.z) * o.mass * 2), 10);
          o.body.applyTorqueImpulse(v((rand() - 0.5) * o.mass * 6, 0, (rand() - 0.5) * o.mass * 6), true);
          events.push({ e: 'boom', p: [d.x, 0.2, d.z] });
          drops.splice(i, 1); break;
        }
      }
    }
  }

  // ---------- hazards ----------
  function updateHazards() {
    const t = state.t;
    if (!state.pitOpen && t >= PIT_OPEN_AT && !state.practice) { state.pitOpen = true; world.removeCollider(pitCover, true); events.push({ e: 'say', text: 'THE PIT IS OPEN!' }); }
    SAWS.forEach(([x, z], i) => {
      const ph = (t + i * 1.75) % 7;
      state.saw[i] += ((ph < 2 ? 1 : 0) - state.saw[i]) * 0.15;
      if (state.saw[i] < 0.5) return;
      for (const b of bots.values()) {
        if (b.ko) continue; const p = b.body.translation();
        if (Math.hypot(p.x - x, p.z - z) < 1.6 && p.y < 1.4) {
          damage(b, 45 * DT, v(x, 0.4, z), null, 'saw');
          b.body.applyImpulse(v((p.x - x) * b.mass * 0.4, b.mass * 0.6, (p.z - z) * b.mass * 0.4), true);
          if (rand() < 0.3) events.push({ e: 'spark', p: [x, 0.5, z] });
        }
      }
    });
    HAMMERS.forEach((h, i) => {
      const ph = ((t + i * 3) % 6) / 6, prev = state.hammer[i];
      state.hammer[i] = ph < 0.08 ? 1 - ph / 0.08 : Math.min(1, (ph - 0.08) / 0.4);
      if (state.hammer[i] < 0.15 && prev >= 0.15) {
        events.push({ e: 'slam', p: [h.x, 0, h.z] });
        for (const b of bots.values()) {
          if (b.ko) continue; const p = b.body.translation();
          if (Math.abs(p.x - h.x) < 1.8 && Math.abs(p.z - h.z) < 1.6 && p.y < 2.5) { damage(b, 55, v(p.x, p.y + 0.6, p.z), null, 'hammer'); b.body.applyImpulse(v(0, -b.mass * 6, 0), true); }
        }
      }
    });
    for (const b of bots.values()) {
      if (b.ko) continue; const p = b.body.translation();
      if (Math.abs(p.z) > H - 1.4 && p.y < 2) { damage(b, 30 * DT, v(p.x, 0.5, Math.sign(p.z) * (H - 0.3)), null, 'spike'); b.body.applyImpulse(v(0, 0, -Math.sign(p.z) * b.mass * 0.6), true); }
    }
  }

  // which face of robot b points toward world point p
  function faceToward(b, p) {
    const f = frame(b), l = rot(inv(f.q), sub(p, f.p));
    const ax = Math.abs(l.x) / b.ch.w, ay = Math.abs(l.y) / b.ch.h, az = Math.abs(l.z) / b.ch.l;
    if (az >= ax && az >= ay) return l.z > 0 ? 'front' : 'back';
    if (ax >= ay) return l.x > 0 ? 'left' : 'right';
    return l.y > 0 ? 'top' : 'bottom';
  }

  const eq = new RAPIER.EventQueue(true);
  function step() {
    if (state.phase === 'countdown') { state.countdown -= DT; if (state.countdown <= 0) { state.phase = 'fight'; events.push({ e: 'say', text: 'FIGHT!' }); } }
    else if (state.phase === 'fight') state.t += DT;
    for (const b of bots.values()) updateBot(b);
    if (state.phase === 'fight') { updateHazards(); updateProjectiles(); updateDrops(); }
    world.step(eq);

    const hits = new Map(); // one ram per robot pair per tick
    eq.drainContactForceEvents((e) => {
      const A = owners.get(e.collider1()), B = owners.get(e.collider2());
      if (!A && !B) return;
      const force = e.maxForceMagnitude();
      const hurt = (victim, other) => {
        if (!victim || victim.ko || state.phase !== 'fight') return;
        const key = victim.id + '>' + (other ? other.id : 'w'); if (hits.has(key)) return; hits.set(key, 1);
        let bonus = 1;
        if (other) {
          const face = faceToward(other, victim.body.translation());
          if (other.parts.some(q => q.alive && q.t === 'wedge' && q.p.face === face)) bonus = 2.6;
          else if (other.parts.some(q => q.alive && q.t === 'spike' && q.p.face === face)) bonus = 1.8;
        }
        const dmg = Math.min(40, (force / (victim.mass * 60)) * 1.2) * bonus;
        if (dmg > 2) {
          const tp = victim.body.translation(), op = other ? other.body.translation() : tp;
          damage(victim, dmg, add(tp, scl(sub(op, tp), 0.35)), other, 'ram');
        }
      };
      const a = A && A.bot, b = B && B.bot;
      if (a && b && a !== b) { hurt(a, b); hurt(b, a); } else if (!(a && b)) hurt(a || b, null);
    });
    if (state.phase === 'fight') checkEnd();
  }

  function checkEnd() {
    if (state.practice) return;
    const aliveBots = [...bots.values()].filter(b => !b.ko);
    let winner = null, reason = '';
    if (bots.size > 1 && aliveBots.length <= 1) { winner = aliveBots[0] || null; reason = 'KNOCKOUT'; }
    else if (state.t >= MATCH_TIME) {
      let best = -1;
      for (const b of aliveBots) { const sc = b.dealt + b.hp * 0.5; if (sc > best) { best = sc; winner = b; } }
      reason = "JUDGES' DECISION";
    }
    if (reason) { state.phase = 'over'; state.winner = winner ? winner.id : null; state.reason = reason; events.push({ e: 'over', winner: state.winner, reason }); }
  }

  function snapshot() {
    const out = [];
    for (const b of bots.values()) {
      const p = b.body.translation(), q = b.body.rotation(), fw = rot(q, v(0, 0, 1));
      out.push({
        id: b.id, p: [r3(p.x), r3(p.y), r3(p.z)], q: [r3(q.x), r3(q.y), r3(q.z), r3(q.w)],
        hp: r1(b.hp), mh: b.maxHp, pt: b.parts.map(x => x.alive ? r2(x.anim) : -1),
        be: r2(b.boostE), en: r2(b.energy / b.energyMax), ft: r1(b.immobileT), ty: r3(wrap(b.turret - Math.atan2(fw.x, fw.z))),
        st: b.stun > 0 ? 1 : 0, bu: b.burn > 0 ? 1 : 0, ko: b.ko ? b.koReason : 0, d: Math.round(b.dealt), sp: r1(len(b.body.linvel())),
      });
    }
    return { t: r1(state.t), ph: state.phase, cd: r1(state.countdown), pit: state.pitOpen ? 1 : 0, saw: state.saw.map(r2), ham: state.hammer.map(r2), w: state.winner, why: state.reason, bots: out,
      pr: projectiles.map(x => [r2(x.p.x), r2(x.p.y), r2(x.p.z)]), dr: drops.map(d => [d.t === 'oil' ? 0 : 1, r2(d.x), r2(d.z), d.arm <= 0 ? 1 : 0, r1(d.life)]) };
  }

  const drainEvents = () => events.splice(0);
  return { world, bots, state, addBot, removeBot, setInput, step, snapshot, drainEvents, inZone, canHit, frame };
}

const r3 = (x) => Math.round(x * 1000) / 1000;
const r2 = (x) => Math.round(x * 100) / 100;
const r1 = (x) => Math.round(x * 10) / 10;

export { SAWS, HAMMERS };
