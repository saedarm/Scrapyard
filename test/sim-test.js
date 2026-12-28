import assert from 'node:assert/strict';
import RAPIER from '@dimforge/rapier3d-compat';
import { createSim } from '../shared/sim.js';
import { aiInput } from '../shared/ai.js';
import { PRESETS, sanitizeDesign } from '../shared/parts.js';
import { ARENAS } from '../shared/config.js';
await RAPIER.init();
const quiet = process.argv.includes('--quiet');
// 1) each preset alone: settle, then drive forward 2 s, then (if rotors) climb 2 s
for (const d of PRESETS) {
  const sim = createSim(RAPIER); sim.state.practice = true;
  const b = sim.addBot('p', d);
  for (let i = 0; i < 300; i++) sim.step();
  const y0 = b.body.translation().y, p0 = b.body.translation();
  sim.setInput('p', { thr: 1, boost: d.name === 'Rocket Brick' });
  for (let i = 0; i < 120; i++) sim.step();
  const p1 = b.body.translation(), f = sim.frame(b);
  let fly = '';
  if (b.parts.some(q => q.t === 'rotor')) { sim.setInput('p', { thr: 0, lift: true }); for (let i = 0; i < 120; i++) sim.step(); fly = ' climb->' + b.body.translation().y.toFixed(2); }
  console.log(d.name.padEnd(16), 'restY', y0.toFixed(2), 'upY', f.up.y.toFixed(2), 'moved', Math.hypot(p1.x - p0.x, p1.z - p0.z).toFixed(1) + 'm', fly, 'grounded', b.grounded);
}
// 2) jointed weapons: drive each one into a parked robot on the tabletop and see that it does its job
const chassis = { w: 1.7, h: 0.5, l: 2, armor: 'titanium' }, wheels = PRESETS[0].parts.filter(p => p.t === 'wheel_m');
const want = { // damage, plus how fast the target should get thrown (m/s, up or in any direction)
  spinner: { dmg: 40, v: 4 }, drum: { dmg: 25, up: 3 }, disc: { dmg: 50, up: 4 }, hammer: { dmg: 20 }, axe: { dmg: 12 }, flipper: { dmg: 10, up: 4 }, lifter: { dmg: 3 },
};
for (const t in want) {
  const sim = createSim(RAPIER, { arena: 'tabletop' }); sim.state.practice = true;
  const a = sim.addBot('a', sanitizeDesign({ name: t, cls: 'heavy', chassis, parts: [...wheels, { t, face: 'front', u: 0, v: t === 'flipper' || t === 'lifter' ? -0.2 : 0 }] }));
  const b = sim.addBot('b', sanitizeDesign({ name: 'target', cls: 'middle', chassis, parts: wheels })), w = a.parts.at(-1);
  const spin = w.joint.spin; let v = 0, up = 0;
  for (let i = 0; i < 700; i++) {
    const p = a.body.translation(), q = b.body.translation(), gap = Math.hypot(q.x - p.x, q.z - p.z), go = i > 330;
    const close = t === 'hammer' || t === 'axe' ? gap < 2.9 : gap < 2.5;
    sim.setInput('a', { aimYaw: Math.atan2(q.x - p.x, q.z - p.z), thr: go && !(close && !spin) ? 0.6 : 0, lmb: spin || (close && (t === 'lifter' || i % 40 === 0)) });
    sim.step(); const lv = b.body.linvel(); if (b.taken > 0) { v = Math.max(v, Math.hypot(lv.x, lv.y, lv.z)); up = Math.max(up, lv.y); }
    if (b.ko) break;
  }
  console.log(t.padEnd(8), 'dealt', Math.round(a.dealt), 'threw it at', v.toFixed(1), 'm/s, up', up.toFixed(1));
  assert.ok(a.dealt >= want[t].dmg, `${t} dealt only ${a.dealt}`); assert.ok(v >= (want[t].v || 0) && up >= (want[t].up || 0), `${t} threw the target at ${v} m/s, ${up} up`);
}

// 3) arena rules
{
  const sim = createSim(RAPIER, { arena: 'tabletop' }); const a = sim.addBot('a', PRESETS[0]), b = sim.addBot('b', PRESETS[1]);
  for (let i = 0; i < 600 && sim.state.phase !== 'over'; i++) { sim.setInput('a', { thr: -1 }); sim.step(); }
  assert.equal(a.koReason, 'PUSHED OFF'); assert.equal(sim.state.winner, 'b');
}
{
  const sim = createSim(RAPIER, { arena: 'hill' }); const a = sim.addBot('a', PRESETS[0]); sim.addBot('b', PRESETS[4]);
  for (let i = 0; i < 60 * 70 && sim.state.phase !== 'over'; i++) { const p = a.body.translation(); sim.setInput('a', { thr: Math.hypot(p.x, p.z) > 1 ? 1 : 0 }); sim.step(); }
  assert.equal(sim.state.reason, 'KING OF THE HILL'); assert.equal(sim.state.winner, 'a');
}
console.log('arena rules ok');

// 4) matches between random presets
let errs = 0; const wins = {}, dealt = {};
for (let m = 0; m < 24; m++) {
  const arena = Object.keys(ARENAS)[m % 3], sim = createSim(RAPIER, { seed: m + 1, arena }), memos = {};
  for (let i = 0; i < 4; i++) { const d = PRESETS[(m * 3 + i * 5) % PRESETS.length]; sim.addBot('b' + i, d, true); }
  let steps = 0; const t0 = Date.now();
  try {
    while (sim.state.phase !== 'over' && steps < 60 * 190) { for (const b of sim.bots.values()) sim.setInput(b.id, aiInput(sim, b, memos[b.id] ??= {})); sim.step(); sim.drainEvents(); steps++; }
  } catch (e) { errs++; console.log('ERR', e.stack); break; }
  const s = sim.snapshot();
  for (const b of sim.bots.values()) { const n = b.design.name; dealt[n] = (dealt[n] || []).concat(b.dealt); if (s.w === b.id) wins[n] = (wins[n] || 0) + 1; }
  if (!quiet && m < 4) console.log('match', m, arena, s.why, 't', s.t, 'ms/step', ((Date.now() - t0) / steps).toFixed(2), 'bytes', JSON.stringify(s).length, [...sim.bots.values()].map(b => `${b.design.name}:${b.ko || 'alive'}`).join(', '));
  for (const b of sim.bots.values()) { const p = b.body.translation(); assert.ok(Math.abs(p.x) < 30 && Math.abs(p.z) < 30, `${b.design.name} left the building`); }
}
assert.equal(errs, 0);
for (const n in dealt) console.log(n.padEnd(16), 'avg dealt', Math.round(dealt[n].reduce((a, b) => a + b) / dealt[n].length), 'wins', wins[n] || 0, '/', dealt[n].length);
