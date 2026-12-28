// Client-side prediction for your own robot online.
// We run the same sim locally and apply your inputs right away. Each server snapshot says which of your
// ticks it includes, so we jump to the server's state and replay the ticks it hasn't seen yet.
// Whatever error is left is blended out over a few frames instead of snapping.
// Only movement is predicted. Weapons, damage and knockouts always come from the server.
import { createSim } from '../shared/sim.js';

const MAX_REPLAY = 45;  // 0.75 s. Past that the connection is too far gone to guess
const SNAP = 3;         // meters of error that gets a hard correction

const mulq = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];

export function createPredictor(RAPIER, { roster, myId, arena }) {
  const sim = createSim(RAPIER, { arena, predict: true });
  for (const r of roster) sim.addBot(r.id, r.design);
  const me = sim.bots.get(myId); me.predicted = true;
  const inputs = new Map();
  let tick = 0, ready = false, offP = [0, 0, 0], offQ = [0, 0, 0, 1];

  const raw = () => { const p = me.body.translation(), q = me.body.rotation(); return { p: [p.x, p.y, p.z], q: [q.x, q.y, q.z, q.w] }; };
  const shown = () => { const r = raw(); return { p: r.p.map((x, i) => x + offP[i]), q: mulq(offQ, r.q) }; };

  return {
    get tick() { return tick; },
    get ready() { return ready; },
    // one 60 Hz tick with this input
    step(input) {
      tick++; inputs.set(tick, input); inputs.delete(tick - 120);
      if (ready) { sim.setInput(myId, input); sim.step(); }
    },
    // server snapshot arrived. snapshot.bots[me].ak = the last of our ticks it includes
    reconcile(s) {
      const b = s.bots.find(x => x.id === myId); if (!b) return;
      const before = ready ? shown() : null;
      sim.applySnapshot(s); ready = true;
      for (let n = Math.max(b.ak + 1, tick - MAX_REPLAY); n <= tick; n++) { const i = inputs.get(n); if (i) sim.setInput(myId, i); sim.step(); }
      if (!before) return;
      const now = raw(), err = before.p.map((x, i) => x - now.p[i]);
      if (Math.hypot(...err) > SNAP) { offP = [0, 0, 0]; offQ = [0, 0, 0, 1]; return; }
      offP = err; offQ = mulq(before.q, [-now.q[0], -now.q[1], -now.q[2], now.q[3]]);
    },
    // where to draw our robot. dt blends out the leftover correction.
    pose(dt) {
      const k = Math.pow(0.0005, dt); // about half gone every 90 ms
      offP = offP.map(x => x * k);
      const s = offQ[3] < 0 ? -1 : 1, q = [offQ[0] * s * k, offQ[1] * s * k, offQ[2] * s * k, 1 + (offQ[3] * s - 1) * k], l = Math.hypot(...q); offQ = q.map(x => x / l);
      const v = me.body.linvel();
      return { ...shown(), sp: Math.hypot(v.x, v.y, v.z) };
    },
    free() { sim.world.free(); },
  };
}
