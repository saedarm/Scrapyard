import RAPIER from '@dimforge/rapier3d-compat';
import { createSim } from '../shared/sim.js';
import { aiInput } from '../shared/ai.js';
import { PRESETS } from '../shared/parts.js';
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
// 2) matches between random presets
let errs = 0; const wins = {}, dealt = {};
for (let m = 0; m < 24; m++) {
  const sim = createSim(RAPIER, { seed: m + 1 }), memos = {};
  for (let i = 0; i < 4; i++) { const d = PRESETS[(m * 3 + i * 5) % PRESETS.length]; sim.addBot('b' + i, d, true); }
  let steps = 0; const t0 = Date.now();
  try {
    while (sim.state.phase !== 'over' && steps < 60 * 190) { for (const b of sim.bots.values()) sim.setInput(b.id, aiInput(sim, b, memos[b.id] ??= {})); sim.step(); sim.drainEvents(); steps++; }
  } catch (e) { errs++; console.log('ERR', e.stack); break; }
  const s = sim.snapshot();
  for (const b of sim.bots.values()) { const n = b.design.name; dealt[n] = (dealt[n] || []).concat(b.dealt); if (s.w === b.id) wins[n] = (wins[n] || 0) + 1; }
  if (!quiet && m < 4) console.log('match', m, s.why, 't', s.t, 'ms/step', ((Date.now() - t0) / steps).toFixed(2), 'bytes', JSON.stringify(s).length, [...sim.bots.values()].map(b => `${b.design.name}:${b.ko || 'alive'}`).join(', '));
}
console.log('errors', errs);
for (const n in dealt) console.log(n.padEnd(16), 'avg dealt', Math.round(dealt[n].reduce((a, b) => a + b) / dealt[n].length), 'wins', wins[n] || 0, '/', dealt[n].length);
