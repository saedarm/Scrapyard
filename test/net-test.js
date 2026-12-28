// Online play: binary snapshots, prediction under lag, then two fake clients against a real server.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import RAPIER from '@dimforge/rapier3d-compat';
import { createSim } from '../shared/sim.js';
import { aiInput } from '../shared/ai.js';
import { ARENAS } from '../shared/config.js';
import { PRESETS } from '../shared/parts.js';
import { PROTOCOL, encodeSnapshot, decodeSnapshot } from '../shared/net.js';
import { createPredictor } from '../client/predict.js';
await RAPIER.init();

// 1) what goes in comes out, in every arena, through whole matches
let bin = 0, json = 0;
for (const arena in ARENAS) {
  const sim = createSim(RAPIER, { seed: 5, arena }), memo = {}, ids = ['a', 'b', 'c', 'd'];
  ids.forEach((id, i) => sim.addBot(id, PRESETS[(i * 2 + 5) % PRESETS.length], true));
  for (let n = 0; n < 5000 && sim.state.phase !== 'over'; n++) {
    for (const b of sim.bots.values()) sim.setInput(b.id, aiInput(sim, b, memo[b.id] ??= {}));
    sim.step(); sim.drainEvents();
    if (n % 7 && sim.state.phase !== 'over') continue;
    const s = sim.snapshot(), u = encodeSnapshot(s, ids).slice(), d = decodeSnapshot(u.buffer, ids);
    bin += u.length; json += JSON.stringify({ t: 's', s }).length;
    const near = (a, b, e, path) => {
      if (Array.isArray(a)) { assert.equal(a.length, b.length, path); a.forEach((x, i) => near(x, b[i], e, `${path}.${i}`)); }
      else if (typeof a === 'number') assert.ok(Math.abs(a - b) <= e, `${arena} ${path}: ${a} came back as ${b}`);
      else assert.equal(a, b, path);
    };
    for (const k of ['t', 'ph', 'pit', 'saw', 'ham', 'w', 'why', 'king', 'pr']) near(s[k], d[k], 0.011, k);
    s.bots.forEach((b, i) => { for (const k of Object.keys(b)) near(b[k], d.bots[i][k], { ft: 0.06, sp: 0.1, d: 0.5 }[k] ?? 0.011, `bot.${k}`); });
  }
}
console.log(`snapshots: ${Math.round(bin / json * 100)}% of the JSON size`);

// 2) prediction: drive around with 100 ms of lag each way and compare what we draw with where the server ends up
{
  const roster = [{ id: 'me', design: PRESETS[0] }, { id: 'x', design: PRESETS[4] }], ids = ['me', 'x'], LAG = 6;
  const server = createSim(RAPIER, { arena: 'tabletop' }); roster.forEach(r => server.addBot(r.id, r.design)); server.state.practice = true;
  const pred = createPredictor(RAPIER, { roster, myId: 'me', arena: 'tabletop' });
  const up = [], down = [], truth = [], drawn = [];
  let seq = 0, since = 0;
  for (let n = 1; n <= 900; n++) {
    const inp = { thr: n > 200 ? [1, 1, -1, 0.5][Math.floor(n / 60) % 4] : 0, turn: 0, aimYaw: -2.3 + Math.sin(n / 40), lmb: false, rmb: false, q: false, e: false, lift: false, boost: n % 300 > 200, srim: false };
    pred.step(inp); if (n % 2 === 0) up.push({ at: n + LAG, n, inp });
    while (up.length && up[0].at <= n) { const m = up.shift(); server.setInput('me', m.inp); seq = m.n; since = 0; }
    server.step(); since++;
    const b = server.bots.get('me'); b.ack = seq ? seq + since - 1 : 0;
    if (n % 2 === 0) down.push({ at: n + LAG, s: decodeSnapshot(encodeSnapshot(server.snapshot(), ids).slice().buffer, ids) });
    while (down.length && down[0].at <= n) pred.reconcile(down.shift().s);
    truth.push({ ...b.body.translation(), ack: b.ack }); drawn[n] = pred.pose(1 / 60).p;
  }
  let sum = 0, worst = 0, lagSum = 0, count = 0;
  const at = new Map(truth.map(t => [t.ack, t]));
  for (let n = 260; n < 880; n++) {
    const t = at.get(n), old = at.get(n - 2 * LAG - 7); if (!t || !old) continue; // without prediction you'd see the round trip plus 110 ms
    const e = Math.hypot(drawn[n][0] - t.x, drawn[n][2] - t.z); sum += e; worst = Math.max(worst, e); lagSum += Math.hypot(old.x - t.x, old.z - t.z); count++;
  }
  console.log(`prediction at 200 ms ping: off by ${(sum / count).toFixed(2)} m on average, ${worst.toFixed(2)} m at worst (without it: ${(lagSum / count).toFixed(2)} m)`);
  assert.ok(count > 200 && sum / count < 0.25 && sum < lagSum / 3, 'prediction should track the server closely');
}

// 3) two clients against the real server, on a free port
const srv = spawn(process.execPath, [fileURLToPath(new URL('../server/server.js', import.meta.url))], { env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit'] });
process.on('exit', () => srv.kill());
const url = await new Promise((res, rej) => { srv.on('exit', () => rej(new Error('server stopped'))); srv.stdout.on('data', d => { const m = /:(\d+)/.exec(d); if (m) res(`ws://localhost:${m[1]}`); }); });
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const connect = (name, v = PROTOCOL) => new Promise(res => {
  const ws = new WebSocket(url), st = { ws, snaps: 0, msgs: {} }; ws.binaryType = 'arraybuffer';
  ws.on('open', () => { ws.send(JSON.stringify({ t: 'join', v, code: 'TEST', design: { ...PRESETS[2], name } })); res(st); });
  ws.on('message', (d, isBinary) => { if (isBinary) { st.snaps++; st.last = decodeSnapshot(d, st.ids); return; } const m = JSON.parse(d); st.msgs[m.t] = m; if (m.t === 'start') st.ids = m.roster.map(r => r.id); });
});
const a = await connect('Alice'), b = await connect('Bob'), old = await connect('Old', 1); await wait(300);
assert.ok(old.msgs.err && !old.msgs.welcome, 'an old client is turned away'); old.ws.close();
b.ws.send(JSON.stringify({ t: 'arena', id: 'tabletop' })); // not the host: ignored
a.ws.send(JSON.stringify({ t: 'arena', id: 'hill' })); a.ws.send(JSON.stringify({ t: 'bots', n: 2 })); a.ws.send(JSON.stringify({ t: 'start' }));
let n = 0; const iv = setInterval(() => { n += 2; for (const c of [a, b]) c.ws.send(JSON.stringify({ t: 'input', n, i: { thr: 1, aimYaw: 0, lmb: true, lift: true } })); }, 33);
await wait(4500); clearInterval(iv);
assert.equal(a.msgs.start.arena, 'hill'); assert.equal(a.last.bots.length, 4); assert.equal(a.last.ph, 'fight');
assert.ok(a.snaps > 100 && b.snaps > 100, `snapshots: ${a.snaps}, ${b.snaps}`);
assert.ok(a.last.bots[0].ak > 100, 'the server echoes our ticks');
console.log(`server: ${a.snaps} and ${b.snaps} snapshots in 4.5 s, arena ${a.msgs.start.arena}, phase ${a.last.ph}`);
process.exit(0);
