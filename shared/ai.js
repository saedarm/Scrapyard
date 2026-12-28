// House-bot brain for any Bot Lab design: chase a target, fire whatever can reach,
// fly if it has rotors, avoid the pit, spike walls and open edges, hold the hill, self-right.

export function aiInput(sim, bot, memo = {}) {
  const f = sim.frame(bot);
  const inp = { thr: 0, turn: 0, aimYaw: null, lmb: false, rmb: false, q: false, e: false, lift: false, boost: false, srim: f.up.y < 0.3 };
  const enemies = [...sim.bots.values()].filter(o => o !== bot && !o.ko);
  if (!enemies.length) return inp;

  memo.t = (memo.t || 0) - 1;
  if (!memo.target || memo.t <= 0 || !sim.bots.get(memo.target) || sim.bots.get(memo.target).ko) {
    enemies.sort((a, b) => dist(bot, a) - dist(bot, b));
    memo.target = (Math.random() < 0.75 ? enemies[0] : enemies[enemies.length - 1]).id; memo.t = 240;
  }
  const tgt = sim.bots.get(memo.target), tp = tgt.body.translation(), p = f.p;
  let gx = tp.x, gz = tp.z;

  const has = (t) => bot.parts.some(q => q.alive && q.t === t);
  const flyer = has('rotor') && !bot.parts.some(q => q.alive && q.def.power);
  if (has('rotor')) {
    // flyers cruise at about 1.6 m; others only use rotors to get unstuck
    const height = p.y;
    inp.lift = flyer ? height < 1.6 : (memo.stuck || 0) > 60;
  }

  const lv = bot.body.linvel(), speed = Math.hypot(lv.x, lv.z);
  memo.stuck = speed < 0.6 ? (memo.stuck || 0) + 1 : 0;
  if (memo.stuck > 90) { memo.reverse = 50; memo.stuck = 0; }
  if (memo.reverse > 0 && (sim.arena.walls || Math.max(Math.abs(p.x), Math.abs(p.z)) < sim.arena.half - 3)) { memo.reverse--; inp.thr = -1; inp.turn = 0.7; return inp; }

  const { half, pit, walls, hill } = sim.arena, P = pit + 1.5;
  const d = Math.hypot(tp.x - p.x, tp.z - p.z);
  if (hill && !flyer) { // take the hill, and only leave it for someone close enough to hit
    const onHill = Math.max(Math.abs(p.x), Math.abs(p.z)) < hill.half - 0.6;
    if (!onHill && d > 3.5) { gx = 0; gz = 0; }
    else if (onHill && d > 5) { gx = p.x + (tp.x - p.x) * 0.01; gz = p.z + (tp.z - p.z) * 0.01; memo.stuck = 0; memo.hold = true; }
  }
  if (pit && sim.state.pitOpen && !flyer && Math.abs(p.x) < P + 2 && Math.abs(p.z) < P + 2) { const away = Math.atan2(p.x, p.z); gx = p.x + Math.sin(away) * 6; gz = p.z + Math.cos(away) * 6; }
  if (sim.arena.spikes && Math.abs(p.z) > half - 3) gz = 0;
  if (!walls) { // stay on the table, and turn back early when sliding toward an edge
    const lim = half - 1.6, soon = 0.35;
    gx = Math.max(-lim, Math.min(lim, gx)); gz = Math.max(-lim, Math.min(lim, gz));
    if (Math.max(Math.abs(p.x + lv.x * soon), Math.abs(p.z + lv.z * soon)) > half - 1.1) { gx = 0; gz = 0; }
  }

  inp.aimYaw = Math.atan2(gx - p.x, gz - p.z);
  const heading = Math.atan2(f.fwd.x, f.fwd.z);
  const err = Math.abs(wrap(inp.aimYaw - heading));
  inp.thr = err < 1.2 ? 1 : 0.15;
  if (memo.hold) { inp.thr = 0; memo.hold = false; }
  if (!walls && err > 0.6 && Math.max(Math.abs(p.x), Math.abs(p.z)) > half - 2.5) inp.thr = 0; // turn first, then drive
  inp.boost = walls && d > 8 && err < 0.3 && (bot.boostE > 0.5 || bot.energy > bot.energyMax * 0.6);

  // weapons: hold spinners always, otherwise fire a key when something on it can reach
  for (const q of bot.parts) {
    if (!q.alive || q.key === 'auto') continue;
    const t = q.t;
    if (q.def.cat === 'weapon') {
      if (t === 'spinner' || t === 'drum' || t === 'disc') { inp[q.key] = true; if (q.anim < 0.45 && d < 3.8 && sim.arena.walls) inp.thr = -0.5; }
      else if (t === 'saw') inp[q.key] = inp[q.key] || d < 4;
      else if (t === 'crusher') inp[q.key] = inp[q.key] || !!q.grab || !!sim.inZone(bot, q, tgt, f, 1.2);
      else if (t === 'flipper' || t === 'lifter') inp[q.key] = inp[q.key] || !!sim.inZone(bot, q, tgt, f, 0.6); // wait until the plate is under them
      else inp[q.key] = inp[q.key] || !!sim.inZone(bot, q, tgt, f, 1.25);
    } else if (q.def.cat === 'gadget') {
      const facing = err < 0.35;
      let use = false;
      if (t === 'flame') use = d < 4.2 && facing;
      else if (t === 'tesla') use = d < 4.2;
      else if (t === 'bolts') use = facing && d < 18 && Math.random() < 0.15;
      else if (t === 'flail') use = d < 3.5;
      else if (t === 'magnet') use = d > 2.8 && d < 7.5 && facing;
      else if (t === 'oil' || t === 'mines') {
        const chaser = enemies.find(o => { const q2 = o.body.translation(), dx = q2.x - p.x, dz = q2.z - p.z; return Math.hypot(dx, dz) < 6 && (dx * f.fwd.x + dz * f.fwd.z) < 0; });
        use = !!chaser && Math.random() < 0.05;
      }
      inp[q.key] = inp[q.key] || use;
    }
  }
  return inp;
}

const dist = (a, b) => { const p = a.body.translation(), q = b.body.translation(); return Math.hypot(p.x - q.x, p.z - q.z); };
const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
