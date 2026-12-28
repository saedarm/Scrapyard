// Scrapyard game server: serves the client and runs authoritative matches over WebSocket.
// Rooms by code. Host starts the match; empty slots fill with house bots.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import RAPIER from '@dimforge/rapier3d-compat';
import { createSim, DT } from '../shared/sim.js';
import { aiInput } from '../shared/ai.js';
import { validDesign, PRESETS } from '../shared/parts.js';
import { ARENAS } from '../shared/config.js';
import { PROTOCOL, encodeSnapshot } from '../shared/net.js';

await RAPIER.init();
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = process.env.PORT || 8080;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };

const server = http.createServer((req, res) => {
  let url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/' || url === '/client') { res.writeHead(302, { Location: '/client/' }); return res.end(); }
  if (url === '/client/') url = '/client/index.html';
  if (!url.startsWith('/client/') && !url.startsWith('/shared/')) { res.writeHead(404); return res.end(); }
  const file = path.join(ROOT, path.normalize(url));
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server });
const rooms = new Map();
let nextId = 1;

function room(code) {
  if (!rooms.has(code)) rooms.set(code, { code, clients: new Map(), host: null, sim: null, roster: [], loop: null, memos: {}, bots: 2, arena: 'scrapyard' });
  return rooms.get(code);
}
const send = (ws, msg) => { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); };
const broadcast = (r, msg) => { const s = msg instanceof Uint8Array ? msg : JSON.stringify(msg); for (const c of r.clients.values()) if (c.ws.readyState === 1) c.ws.send(s); };

function lobby(r) {
  broadcast(r, { t: 'lobby', code: r.code, host: r.host, bots: r.bots, arena: r.arena, inMatch: !!r.sim,
    players: [...r.clients.values()].map(c => ({ id: c.id, name: c.design.name, design: c.design })) });
}

function startMatch(r) {
  if (r.sim) return;
  const sim = createSim(RAPIER, { seed: Date.now() & 0xffff, arena: r.arena });
  r.roster = []; r.memos = {};
  for (const c of r.clients.values()) { sim.addBot(c.id, c.design); r.roster.push({ id: c.id, design: c.design, ai: false }); }
  const slots = Math.min(6, r.clients.size + r.bots) - r.clients.size;
  for (let i = 0; i < slots; i++) {
    const id = 'ai' + i, design = JSON.parse(JSON.stringify(PRESETS[Math.floor(Math.random() * PRESETS.length)]));
    sim.addBot(id, design, true); r.roster.push({ id, design, ai: true });
  }
  r.sim = sim;
  r.playing = r.arena;
  broadcast(r, { t: 'start', roster: r.roster, arena: r.playing });
  const ids = r.roster.map(x => x.id);
  for (const c of r.clients.values()) c.seq = c.since = 0;
  let tick = 0, last = performance.now(), acc = 0, overAt = null;
  r.loop = setInterval(() => {
    const now = performance.now(); acc += Math.min(0.25, (now - last) / 1000); last = now;
    while (acc >= DT) {
      for (const b of sim.bots.values()) if (b.isAI) sim.setInput(b.id, aiInput(sim, b, (r.memos[b.id] ??= {})));
      sim.step(); acc -= DT; tick++;
      for (const c of r.clients.values()) c.since++;
      if (tick % 2) continue;
      for (const c of r.clients.values()) { const b = sim.bots.get(c.id); if (b) b.ack = c.seq ? c.seq + c.since - 1 : 0; }
      broadcast(r, encodeSnapshot(sim.snapshot(), ids).slice()); // 30 Hz, binary
      const e = sim.drainEvents(); if (e.length) broadcast(r, { t: 'e', e });
    }
    if (sim.state.phase === 'over') {
      overAt ??= now;
      if (now - overAt > 6000) endMatch(r);
    }
  }, 1000 / 120);
}

function endMatch(r) {
  clearInterval(r.loop); r.loop = null; r.sim = null;
  broadcast(r, { t: 'end' }); lobby(r);
}

wss.on('connection', (ws) => {
  let me = null, r = null;
  ws.on('message', (raw) => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'join') {
      if (me) return;
      if (m.v !== PROTOCOL) return send(ws, { t: 'err', msg: 'This page and the server are different versions. Reload the page, or update the server.' });
      const code = String(m.code || 'ARENA').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'ARENA';
      const design = validDesign(m.design) || JSON.parse(JSON.stringify(PRESETS[0]));
      r = room(code);
      if (r.clients.size >= 6) return send(ws, { t: 'err', msg: 'Room is full (6 max)' });
      me = { id: 'p' + nextId++, ws, design, seq: 0, since: 0 };
      r.clients.set(me.id, me); r.host ??= me.id;
      send(ws, { t: 'welcome', id: me.id, code });
      lobby(r);
      if (r.sim) send(ws, { t: 'start', roster: r.roster, arena: r.playing, spectate: true });
    } else if (!me) return;
    else if (m.t === 'input' && r.sim) { // n: the client's own tick counter, echoed back in snapshots so it can predict
      r.sim.setInput(me.id, sanitize(m.i));
      if (Number.isInteger(m.n) && m.n > me.seq && m.n < 1e9) { me.seq = m.n; me.since = 0; }
    }
    else if (m.t === 'design' && validDesign(m.design) && !r.sim) { me.design = validDesign(m.design); lobby(r); }
    else if (m.t === 'bots' && me.id === r.host) { r.bots = Math.max(0, Math.min(5, m.n | 0)); lobby(r); }
    else if (m.t === 'arena' && me.id === r.host && Object.hasOwn(ARENAS, m.id)) { r.arena = m.id; lobby(r); }
    else if (m.t === 'start' && me.id === r.host) startMatch(r);
    else if (m.t === 'ping') send(ws, { t: 'pong', c: m.c });
  });
  ws.on('close', () => {
    if (!r || !me) return;
    r.clients.delete(me.id);
    if (r.sim) r.sim.setInput(me.id, sanitize({}));
    if (r.host === me.id) r.host = r.clients.keys().next().value ?? null;
    if (!r.clients.size) { if (r.loop) clearInterval(r.loop); rooms.delete(r.code); } else lobby(r);
  });
});

function sanitize(i = {}) {
  const n = (x, a = -1, b = 1) => Math.max(a, Math.min(b, Number(x) || 0));
  return { thr: n(i.thr), turn: n(i.turn), aimYaw: i.aimYaw == null ? null : n(i.aimYaw, -10, 10), lmb: !!i.lmb, rmb: !!i.rmb, q: !!i.q, e: !!i.e, lift: !!i.lift, boost: !!i.boost, srim: !!i.srim };
}

server.listen(PORT, () => console.log(`Scrapyard running on http://localhost:${server.address().port}`));
