import * as THREE from 'three';
import RAPIER from 'rapier';
import { createSim, DT } from '../shared/sim.js';
import { aiInput } from '../shared/ai.js';
import { COLORS, MATCH_TIME, FLIP_KO_TIME, HILL_WIN, ARENAS } from '../shared/config.js';
import { PRESETS, PARTS, KEYS, CLASSES, designStats, sanitizeDesign } from '../shared/parts.js';
import { PROTOCOL, decodeSnapshot } from '../shared/net.js';
import { createPredictor } from './predict.js';
import { createRenderer } from './render.js';
import { createLab, encodeDesign, decodeDesign } from './lab.js';
import { initAudio, engine, sfx, announce, setMuted } from './audio.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem('scrapyard.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('scrapyard.' + k, JSON.stringify(v)); } catch {} },
};
const clone = (d) => JSON.parse(JSON.stringify(d));

// ---------------- robot library ----------------
let designs = (store.get('designs', null) || []).map(sanitizeDesign).filter(Boolean);
if (!designs.length) designs = [clone(PRESETS[0]), clone(PRESETS[2]), clone(PRESETS[3])];
let active = Math.min(store.get('active', 0), designs.length - 1);
const saveLib = () => { store.set('designs', designs); store.set('active', active); };
const myDesign = () => designs[active];

const opts = { mouseSteer: true, sens: 1, sound: true, voice: true, ...store.get('opts', {}) };
let nBots = store.get('nBots', 3);
let arena = ARENAS[store.get('arena', '')] ? store.get('arena') : 'scrapyard'; // what you've picked
let playing = arena;                                                          // what the current match uses
let mode = 'menu'; // menu | lab | offline | practice | online-lobby | online
let sim = null, memos = {}, myId = 'me', roster = [];
let paused = false, overShown = false;
let predictor = null;
let ws = null, netBuf = [], netEvents = [], lobbyState = null, ping = 0;

await RAPIER.init();
const R = createRenderer($('view'));
const lab = createLab({
  canvas: $('labView'),
  onChange: (d) => { designs[active] = d; saveLib(); },
  onTestDrive: (d) => { designs[active] = d; saveLib(); startOffline(true); },
  onDone: (d) => { designs[active] = d; saveLib(); toMenu(); },
});
$('loading').remove();

function show(...ids) {
  for (const s of document.querySelectorAll('.screen')) s.classList.toggle('on', ids.includes(s.id));
  const inLab = ids.includes('lab');
  $('labView').style.display = inLab ? 'block' : 'none';
  $('view').style.display = inLab ? 'none' : 'block';
}

// ---------------- main menu ----------------
const arenaCards = (sel) => Object.entries(ARENAS).map(([k, a]) => `<div class="card ${k === sel ? 'sel' : ''}" data-arena="${k}">${a.name}</div>`).join('');
function renderMenu() {
  $('robotList').innerHTML = designs.map((d, i) => {
    const st = designStats(d);
    const tags = [CLASSES[d.cls].name, `${st.mass} kg`, `${d.parts.length} parts`, st.canFly ? 'flies' : st.canHover ? 'hovers' : ''].filter(Boolean).join(' · ');
    return `<div class="rb ${i === active ? 'sel' : ''}" data-i="${i}"><span style="width:14px;height:14px;background:${d.color}"></span><div><b>${esc(d.name)}</b><small>${tags}</small>${st.ok ? '' : '<small class="warn">Overweight. Fix it in the Bot Lab</small>'}</div></div>`;
  }).join('');
  $('newFrom').innerHTML = '<option value="">+ New robot from…</option><option value="blank">Blank chassis</option>' + PRESETS.map((p, i) => `<option value="${i}">${esc(p.name)} (template)</option>`).join('');
  $('nBots').innerHTML = [1, 2, 3, 4, 5].map(n => `<div class="card ${n === nBots ? 'sel' : ''}" data-n="${n}">${n}</div>`).join('');
  $('arenas').innerHTML = arenaCards(arena); $('arenaDesc').textContent = ARENAS[arena].desc;
  const ok = designStats(myDesign()).ok;
  $('btnOffline').disabled = $('btnOnline').disabled = !ok;
  $('btnDelete').disabled = designs.length < 2;
  R.showroom(myDesign());
}
$('robotList').addEventListener('click', (e) => { const r = e.target.closest('[data-i]'); if (r) { active = +r.dataset.i; saveLib(); renderMenu(); } });
$('robotList').addEventListener('dblclick', () => openLab());
$('newFrom').addEventListener('change', () => {
  const v = $('newFrom').value; if (!v) return;
  const d = v === 'blank'
    ? sanitizeDesign({ name: 'New Bot', color: COLORS[designs.length % COLORS.length], cls: 'middle', chassis: { w: 1.8, h: 0.5, l: 2.0, armor: 'titanium' }, parts: [] })
    : { ...clone(PRESETS[+v]), name: PRESETS[+v].name + ' Mk2' };
  designs.push(d); active = designs.length - 1; saveLib(); openLab();
});
$('btnCopy').onclick = () => { designs.push({ ...clone(myDesign()), name: (myDesign().name + ' copy').slice(0, 16) }); active = designs.length - 1; saveLib(); renderMenu(); };
$('btnDelete').onclick = () => { if (designs.length < 2) return; designs.splice(active, 1); active = Math.max(0, active - 1); saveLib(); renderMenu(); };
$('bigLab').onclick = () => openLab();
$('nBots').addEventListener('click', (e) => { const c = e.target.closest('.card'); if (c) { nBots = +c.dataset.n; store.set('nBots', nBots); renderMenu(); } });

$('arenas').addEventListener('click', (e) => { const c = e.target.closest('.card'); if (c) { arena = c.dataset.arena; store.set('arena', arena); renderMenu(); } });

// share / import codes
function modal(title, text, code, okLabel, onOk) {
  $('mTitle').textContent = title; $('mText').textContent = text; $('mCode').value = code; $('mErr').textContent = ''; $('mOk').textContent = okLabel;
  $('mOk').onclick = onOk; $('modal').classList.add('on');
}
$('mClose').onclick = () => $('modal').classList.remove('on');
$('btnShare').onclick = () => modal('Share code', 'Send this to a friend. They paste it into Import.', encodeDesign(myDesign()), 'Copy', async () => {
  try { await navigator.clipboard.writeText($('mCode').value); $('mErr').textContent = 'Copied.'; } catch { $('mCode').select(); $('mErr').textContent = 'Press Ctrl+C to copy.'; }
});
$('btnImport').onclick = () => modal('Import a robot', 'Paste a share code (starts with SCRAP1:).', '', 'Import', () => {
  const d = decodeDesign($('mCode').value);
  if (!d) { $('mErr').textContent = "That code didn't work."; return; }
  designs.push(d); active = designs.length - 1; saveLib(); $('modal').classList.remove('on'); renderMenu();
});

function openLab() { mode = 'lab'; R.showroom(null); show('lab'); lab.open(myDesign()); }
function toMenu() {
  if (lab.isOpen()) lab.close();
  mode = 'menu'; sim = null; roster = []; endPrediction(); R.setRoster([]); R.setArena('scrapyard'); document.exitPointerLock?.();
  show('menu'); renderMenu();
}

// ---------------- offline + practice ----------------
function startOffline(practice = false) {
  initAudio();
  if (lab.isOpen()) lab.close();
  playing = arena;
  sim = createSim(RAPIER, { seed: (Math.random() * 1e9) | 0, arena: playing }); memos = {}; myId = 'me';
  sim.state.practice = practice;
  const me = myDesign();
  roster = [{ id: 'me', design: me }];
  sim.addBot('me', me);
  if (!practice) {
    const pool = PRESETS.map((p, i) => i).filter(i => PRESETS[i].name !== me.name).sort(() => Math.random() - 0.5);
    for (let i = 0; i < nBots; i++) {
      const d = { ...clone(PRESETS[pool[i % pool.length]]) };
      if (d.color === me.color) d.color = COLORS[(COLORS.indexOf(me.color) + 3 + i) % COLORS.length];
      sim.addBot('ai' + i, d, true); roster.push({ id: 'ai' + i, design: d });
    }
  }
  enterMatch(practice ? 'practice' : 'offline');
}

let camInit = false;
function enterMatch(m) {
  mode = m; overShown = false; paused = false; lastSnap = null; lastInput = null; acc = 0; camInit = false;
  R.showroom(null); R.setArena(playing); R.setRoster(roster); R.cam.mode = 'chase'; R.cam.yaw = 0;
  const me = roster.find(r => r.id === myId);
  $('myName').textContent = me ? me.design.name : 'SPECTATING';
  $('status').style.display = me ? '' : 'none';
  $('feed').innerHTML = '';
  $('ctl').innerHTML = me ? controlsLegend(me.design) : '';
  if (m === 'practice') { $('pQuit').textContent = 'Back to Bot Lab'; banner('TEST DRIVE', 2); } else $('pQuit').textContent = 'Quit';
  show('hud'); requestLock();
  if (m !== 'practice') sfx('crowd', 1.5);
  if (m !== 'practice' && playing === 'hill') feed(`Hold the hill alone for ${HILL_WIN} seconds to win`);
}

function controlsLegend(d) {
  const st = designStats(d), keys = {};
  for (const p of d.parts) { const def = PARTS[p.t]; if ((def.cat === 'weapon' || def.cat === 'gadget') && p.key) (keys[p.key] ||= new Set()).add(def.name); }
  const label = { lmb: 'LMB', rmb: 'RMB', q: 'Q', e: 'E', auto: 'Auto' };
  const lines = ['<b>W</b><b>A</b><b>S</b><b>D</b> drive · <b>Mouse</b> aim · <b>C</b> TV cam · <b>V</b> free look · <b>Esc</b> menu'];
  lines.push(Object.entries(keys).map(([k, v]) => `<b>${label[k]}</b> ${[...v].join(', ')}`).join(' · ') || 'No weapons: ram them!');
  const move = [st.rotors ? '<b>Space</b> climb' : '', st.jets ? '<b>Shift</b> jets' : '<b>Shift</b> boost', `<b>${st.rotors ? 'X' : 'Space'}</b> self-right`].filter(Boolean);
  lines.push(move.join(' · '));
  return lines.join('<br>');
}

// ---------------- online ----------------
$('server').value = store.get('server', location.hostname.includes('claude') || location.protocol === 'file:' ? '' : location.host);
$('room').value = store.get('room', 'ARENA');
function joinOnline() {
  initAudio();
  const host = $('server').value.trim().replace(/^(https?|wss?):\/\//, '').replace(/\/+$/, '');
  const code = ($('room').value.trim() || 'ARENA').toUpperCase();
  if (!host) { $('netErr').textContent = 'Enter the server address (where server.js runs).'; return; }
  store.set('server', host); store.set('room', code);
  const secure = location.protocol === 'https:' || !/^(localhost|127\.|192\.168\.|10\.)/.test(host);
  $('netErr').textContent = 'Connecting…';
  try { ws = new WebSocket(`${secure ? 'wss' : 'ws'}://${host}`); } catch { $('netErr').textContent = 'Bad address'; return; }
  ws.binaryType = 'arraybuffer';
  ws.onopen = () => { $('netErr').textContent = ''; ws.send(JSON.stringify({ t: 'join', v: PROTOCOL, code, design: myDesign() })); };
  ws.onerror = () => { $('netErr').textContent = `Couldn't reach ${host}`; };
  ws.onclose = () => { if (mode !== 'menu') { toMenu(); $('netErr').textContent = 'Disconnected from server'; } ws = null; };
  ws.onmessage = (ev) => typeof ev.data === 'string' ? onNet(JSON.parse(ev.data)) : onSnapshot(ev.data);
}
function onSnapshot(data) {
  if (mode !== 'online') return;
  const s = decodeSnapshot(data, roster.map(r => r.id));
  netBuf.push({ at: performance.now(), s }); if (netBuf.length > 40) netBuf.shift();
  predictor?.reconcile(s);
}
function endPrediction() { predictor?.free(); predictor = null; }
function onNet(m) {
  if (m.t === 'welcome') { myId = m.id; mode = 'online-lobby'; }
  else if (m.t === 'err') $('netErr').textContent = m.msg;
  else if (m.t === 'lobby') { lobbyState = m; if (mode === 'online-lobby') renderLobby(); }
  else if (m.t === 'start') {
    roster = m.roster; playing = m.arena; netBuf = []; netEvents = []; endPrediction();
    if (roster.some(r => r.id === myId)) predictor = createPredictor(RAPIER, { roster, myId, arena: playing });
    enterMatch('online'); $('results').classList.remove('on');
  } else if (m.t === 'e') { const now = performance.now(); for (const e of m.e) netEvents.push({ at: now, e }); }
  else if (m.t === 'end') { mode = 'online-lobby'; endPrediction(); R.setRoster([]); R.setArena('scrapyard'); renderLobby(); }
  else if (m.t === 'pong') ping = performance.now() - m.c;
}
function renderLobby() {
  show('lobby'); R.showroom(myDesign()); document.exitPointerLock?.();
  const L = lobbyState; if (!L) return;
  $('lCode').textContent = L.code;
  $('lobbyList').innerHTML = L.players.map(p => { const st = designStats(p.design); return `<div><span class="dot" style="background:${p.design.color}"></span><b>${esc(p.name)}</b><span class="dim">${CLASSES[p.design.cls].name} · ${st.mass} kg · ${p.design.parts.length} parts</span>${p.id === L.host ? '<span style="color:var(--hazard)">HOST</span>' : ''}${p.id === myId ? '<span>(you)</span>' : ''}</div>`; }).join('');
  const host = L.host === myId;
  $('lBots').innerHTML = [0, 1, 2, 3, 4, 5].map(n => `<div class="card ${n === L.bots ? 'sel' : ''}" data-n="${n}">${n}</div>`).join('');
  $('lBots').style.pointerEvents = host ? '' : 'none';
  $('lArenas').innerHTML = arenaCards(L.arena); $('lArenas').style.pointerEvents = host ? '' : 'none';
  $('lStart').style.display = host ? '' : 'none';
  $('lHint').textContent = L.inMatch ? 'Match in progress, you will join the next one.' : host ? 'Share the room code with friends, then start.' : 'Waiting for the host to start…';
}
$('lBots').addEventListener('click', (e) => { const c = e.target.closest('.card'); if (c && ws) ws.send(JSON.stringify({ t: 'bots', n: +c.dataset.n })); });
$('lArenas').addEventListener('click', (e) => { const c = e.target.closest('.card'); if (c && ws) ws.send(JSON.stringify({ t: 'arena', id: c.dataset.arena })); });
$('lStart').onclick = () => ws?.send(JSON.stringify({ t: 'start' }));
$('lLeave').onclick = () => { ws?.close(); toMenu(); };
$('btnOnline').onclick = joinOnline;
$('btnOffline').onclick = () => startOffline(false);
setInterval(() => { if (ws?.readyState === 1) ws.send(JSON.stringify({ t: 'ping', c: performance.now() })); }, 2000);

// ---------------- input ----------------
const keys = new Set(); let mouseL = false, mouseR = false;
const inMatch = () => mode === 'offline' || mode === 'online' || mode === 'practice';
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
  keys.add(e.code);
  if (e.code === 'KeyC' && inMatch()) R.cam.mode = R.cam.mode === 'tv' ? 'chase' : 'tv';
  if (e.code === 'KeyM' && inMatch()) { opts.sound = !opts.sound; setMuted(!opts.sound); store.set('opts', opts); }
  if ((e.code === 'Tab' || e.code === 'Space') && inMatch()) e.preventDefault();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); mouseL = mouseR = false; });
const canvas = $('view');
addEventListener('mousedown', (e) => { if (!document.pointerLockElement) return; if (e.button === 0) mouseL = true; if (e.button === 2) mouseR = true; });
addEventListener('mouseup', (e) => { if (e.button === 0) mouseL = false; if (e.button === 2) mouseR = false; });
addEventListener('mousemove', (e) => {
  if (!document.pointerLockElement) return;
  R.cam.yaw -= e.movementX * 0.0025 * opts.sens;
  R.cam.pitch = Math.max(-0.1, Math.min(1.25, R.cam.pitch + e.movementY * 0.002 * opts.sens));
});
addEventListener('wheel', (e) => { if (inMatch()) R.cam.dist = Math.max(3.5, Math.min(18, R.cam.dist + e.deltaY * 0.008)); }, { passive: true });
addEventListener('contextmenu', (e) => { if (mode !== 'menu') e.preventDefault(); });

async function requestLock() { try { await canvas.requestPointerLock({ unadjustedMovement: true }); } catch { try { await canvas.requestPointerLock(); } catch {} } }
$('clickToPlay').onclick = () => { paused = false; requestLock(); };
document.addEventListener('pointerlockchange', () => {
  const locked = !!document.pointerLockElement;
  $('clickToPlay').style.display = 'none';
  if (!locked && inMatch() && !$('results').classList.contains('on')) { paused = true; $('pause').classList.add('on'); loadOpts(); }
  if (locked) { paused = false; $('pause').classList.remove('on'); }
});
function loadOpts() { $('optMouse').checked = opts.mouseSteer; $('optSens').value = opts.sens; $('optSound').checked = opts.sound; $('optVoice').checked = opts.voice; }
for (const id of ['optMouse', 'optSens', 'optSound', 'optVoice']) $(id).addEventListener('input', () => {
  opts.mouseSteer = $('optMouse').checked; opts.sens = +$('optSens').value; opts.sound = $('optSound').checked; opts.voice = $('optVoice').checked;
  setMuted(!opts.sound); store.set('opts', opts);
});
$('pResume').onclick = () => { $('pause').classList.remove('on'); requestLock(); };
$('pQuit').onclick = () => {
  $('pause').classList.remove('on');
  if (mode === 'practice') { sim = null; R.setRoster([]); openLab(); return; }
  if (ws) ws.close(); toMenu();
};

function readInput() {
  const none = { thr: 0, turn: 0, aimYaw: null, lmb: false, rmb: false, q: false, e: false, lift: false, boost: false, srim: false };
  if (paused || !document.pointerLockElement) return none;
  const k = (c) => keys.has(c);
  const flyer = myDesign().parts.some(p => p.t === 'rotor');
  const freeLook = k('KeyV');
  return {
    thr: (k('KeyW') || k('ArrowUp') ? 1 : 0) - (k('KeyS') || k('ArrowDown') ? 1 : 0),
    turn: (k('KeyA') || k('ArrowLeft') ? 1 : 0) - (k('KeyD') || k('ArrowRight') ? 1 : 0),
    aimYaw: opts.mouseSteer && !freeLook && R.cam.mode === 'chase' ? R.cam.yaw : null,
    lmb: mouseL || k('KeyF'), rmb: mouseR, q: k('KeyQ'), e: k('KeyE'),
    lift: flyer && k('Space'), boost: k('ShiftLeft') || k('ShiftRight'),
    srim: k('KeyX') || (!flyer && k('Space')),
  };
}

// ---------------- events → sound, banner, feed ----------------
const nameOf = (id) => roster.find(r => r.id === id)?.design.name || '???';
let bannerT = 0;
function banner(text, secs = 1.6) { $('banner').textContent = text; $('banner').classList.add('on'); bannerT = secs; }
function feed(html) { const d = document.createElement('div'); d.innerHTML = html; $('feed').prepend(d); while ($('feed').children.length > 5) $('feed').lastChild.remove(); }
const say = (t) => opts.voice && announce(t);
function handleEvents(events, snap) {
  const camPos = R.camera.position;
  const distTo = (p) => p ? camPos.distanceTo(new THREE.Vector3(...p)) : 0;
  for (const e of events) {
    if (e.e === 'hit') {
      if (e.k === 'saw') { if (Math.random() < 0.3) sfx('grind', 1, distTo(e.p)); }
      else if (e.k === 'ram' || e.k === 'spike') sfx('thud', e.a / 20, distTo(e.p));
      else if (e.k === 'flame' || e.k === 'burn' || e.k === 'crush') { if (Math.random() < 0.05) sfx('grind', 0.6, distTo(e.p)); }
      else sfx('clang', e.a / 30, distTo(e.p));
      if (e.a > 45) sfx('crowd', 1);
    } else if (e.e === 'slam') sfx('thud', 1.4, distTo(e.p));
    else if (e.e === 'flip') sfx('pneumatic', 1);
    else if (e.e === 'swing') sfx('whoosh', 1);
    else if (e.e === 'srim') sfx('pneumatic', 0.6);
    else if (e.e === 'lance') sfx('pneumatic', 1.2);
    else if (e.e === 'clamp') sfx('thud', 0.8);
    else if (e.e === 'zap') sfx('zap', 1, distTo(e.b));
    else if (e.e === 'shot') sfx('shot', 1, distTo(e.p));
    else if (e.e === 'boom') sfx('boom', 0.8, distTo(e.p));
    else if (e.e === 'drop') sfx('drop', 1);
    else if (e.e === 'say') { if (mode === 'practice' && e.text === 'FIGHT!') continue; banner(e.text); say(e.text.toLowerCase()); if (e.text === 'FIGHT!') sfx('go'); }
    else if (e.e === 'ko') {
      if (e.reason === 'DESTROYED') sfx('boom', 1, distTo(e.p));
      sfx('crowd', 1.5);
      const by = e.by ? ` by <span style="color:var(--hazard)">${esc(nameOf(e.by))}</span>` : '';
      feed(`${esc(nameOf(e.id))} ${e.reason.toLowerCase()}${by}`);
      if (e.id === myId) banner(e.reason, 2.5);
      say(`${nameOf(e.id)} has been ${e.reason.toLowerCase()}`);
    } else if (e.e === 'break') {
      const r = roster.find(x => x.id === e.id), p = r?.design.parts[e.i];
      if (p) feed(`${esc(nameOf(e.id))} lost its ${PARTS[p.t].name.toLowerCase()}`);
      sfx('clang', 1.2, distTo(e.p));
    } else if (e.e === 'over') {
      const w = e.winner ? nameOf(e.winner) : 'Nobody';
      banner(e.winner === myId ? 'YOU WIN!' : `${w.toUpperCase()} WINS`, 3);
      say(`The winner, by ${e.reason.toLowerCase()}: ${w}`);
      setTimeout(() => showResults(e), 2600);
    }
  }
}

function showResults(e) {
  if (!inMatch() || overShown) return; overShown = true;
  document.exitPointerLock?.();
  $('rWhy').textContent = e.reason; $('rWinner').textContent = e.winner ? nameOf(e.winner) : 'No winner';
  const rows = [...(lastSnap?.bots || [])].sort((a, b) => b.d - a.d);
  const onHill = playing === 'hill';
  $('rTable').innerHTML = `<tr class="dim"><td>Robot</td><td>Damage dealt</td>${onHill ? '<td>Hill</td>' : ''}<td>Status</td></tr>` +
    rows.map(b => `<tr><td>${esc(nameOf(b.id))}</td><td>${b.d}</td>${onHill ? `<td>${Math.floor(b.hl)} s</td>` : ''}<td>${b.ko || Math.round(b.hp) + ' hp'}</td></tr>`).join('');
  const online = mode === 'online';
  $('rButtons').style.display = online ? 'none' : ''; $('rWait').textContent = online ? 'Back to the lobby in a moment…' : '';
  $('results').classList.add('on'); $('banner').classList.remove('on'); bannerT = 0;
}
$('rGarage').onclick = () => { $('results').classList.remove('on'); toMenu(); };
$('rAgain').onclick = () => { $('results').classList.remove('on'); startOffline(false); };

// ---------------- HUD ----------------
const hpColor = (f) => f <= 0 ? '#333' : f > 0.6 ? '#36c46b' : f > 0.3 ? '#f2b705' : '#ff4a2a';
function updateHud(snap) {
  const remain = Math.max(0, MATCH_TIME - snap.t);
  $('timer').textContent = mode === 'practice' ? 'TEST DRIVE' : snap.ph === 'countdown' ? Math.ceil(snap.cd) : `${Math.floor(remain / 60)}:${String(Math.floor(remain % 60)).padStart(2, '0')}`;
  $('phase').textContent = mode === 'practice' ? 'ESC TO RETURN TO THE BOT LAB' : snap.ph === 'countdown' ? 'GET READY' : snap.pit ? 'PIT OPEN' : snap.king ? `${nameOf(snap.king).toUpperCase()} HOLDS THE HILL` : '';
  $('roster').innerHTML = mode === 'practice' ? '' : snap.bots.map(b => {
    const r = roster.find(x => x.id === b.id); if (!r) return '';
    const f = Math.max(0, b.hp / b.mh);
    return `<div class="r ${b.id === myId ? 'me' : ''} ${b.ko ? 'ko' : ''}"><span style="width:10px;height:10px;background:${r.design.color}"></span><span>${esc(r.design.name)}</span><span class="d">${playing === 'hill' ? `${Math.floor(b.hl)}/${HILL_WIN}` : b.d}</span><div class="hpb"><i style="width:${f * 100}%;background:${hpColor(f)}"></i></div></div>`;
  }).join('');
  const me = snap.bots.find(b => b.id === myId);
  if (me) {
    const f = Math.max(0, me.hp / me.mh);
    $('hpMeter').style.width = f * 100 + '%'; $('hpMeter').style.background = hpColor(f);
    $('enMeter').style.width = me.en * 100 + '%';
    $('bMeter').style.width = me.be * 100 + '%';
    const alive = me.pt.filter(x => x >= 0).length;
    $('myParts').textContent = `${alive}/${me.pt.length} parts`;
    $('warn').textContent = me.ko ? '' : me.st ? 'STUNNED!' : me.ft > 0.6 ? `IMMOBILE! KO IN ${Math.ceil(FLIP_KO_TIME - me.ft)} · ${myDesign().parts.some(p => p.t === 'rotor') ? 'X' : 'SPACE'} TO SELF-RIGHT` : '';
    const spin = Math.max(0, ...me.pt.filter((x, i) => ['spinner', 'drum', 'disc', 'saw'].includes(roster.find(r => r.id === myId)?.design.parts[i]?.t)));
    engine(me.sp, spin, spin ? 'spinner' : '');
  } else { $('warn').textContent = ''; engine(0, 0, ''); }
  $('net').textContent = mode === 'online' ? `ping ${Math.round(ping)} ms` : '';
}

// ---------------- online view: others interpolated, you predicted ----------------
const INTERP_MS = 110;
const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
function interpolated(now) {
  if (!netBuf.length) return null;
  const rt = now - INTERP_MS;
  let i = netBuf.length - 1;
  while (i > 0 && netBuf[i - 1].at > rt) i--;
  const b = netBuf[i], a = netBuf[i - 1];
  if (!a || rt >= b.at) return b.s;
  const t = Math.max(0, Math.min(1, (rt - a.at) / (b.at - a.at)));
  return { ...b.s, bots: b.s.bots.map(bb => {
    const ab = a.s.bots.find(x => x.id === bb.id); if (!ab) return bb;
    qa.set(...ab.q); qb.set(...bb.q); qa.slerp(qb, t);
    return { ...bb, p: ab.p.map((v, k) => v + (bb.p[k] - v) * t), q: [qa.x, qa.y, qa.z, qa.w] };
  }) };
}

// Swap our robot's delayed pose for the predicted one. Its weapons show the newest state the server sent.
function withPrediction(snap, dt) {
  if (!snap || !predictor?.ready) return snap;
  const pose = predictor.pose(dt), latest = netBuf[netBuf.length - 1].s.bots.find(b => b.id === myId);
  return { ...snap, bots: snap.bots.map(b => {
    if (b.id !== myId || !latest) return b;
    const q = pose.q, heading = Math.atan2(2 * (q[0] * q[2] + q[3] * q[1]), 1 - 2 * (q[0] * q[0] + q[1] * q[1]));
    return { ...b, ...pose, pt: latest.pt, ty: lastInput?.aimYaw != null ? lastInput.aimYaw - heading : 0 };
  }) };
}

// ---------------- main loop ----------------
let last = performance.now(), acc = 0, lastSnap = null, lastInput = null;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (mode === 'lab') return; // the lab renders itself
  let snap = null, events = [];
  if ((mode === 'offline' || mode === 'practice') && sim) {
    if (!paused) {
      acc += dt;
      const inp = readInput();
      while (acc >= DT) {
        sim.setInput('me', inp);
        for (const b of sim.bots.values()) if (b.isAI) sim.setInput(b.id, aiInput(sim, b, (memos[b.id] ??= {})));
        sim.step(); acc -= DT;
      }
      events = sim.drainEvents();
    }
    snap = sim.snapshot();
  } else if (mode === 'online') {
    acc += dt;
    while (acc >= DT) { // same 60 Hz ticks as the server; every other one goes over the wire
      acc -= DT;
      if (!predictor) continue;
      if (predictor.tick % 2 === 1 || !lastInput) lastInput = readInput();
      predictor.step(lastInput);
      if (predictor.tick % 2 === 0 && ws?.readyState === 1) ws.send(JSON.stringify({ t: 'input', n: predictor.tick, i: lastInput }));
    }
    snap = withPrediction(interpolated(now), dt);
    const rt = now - INTERP_MS;
    while (netEvents.length && netEvents[0].at <= rt) events.push(netEvents.shift().e);
  }
  if (snap) {
    lastSnap = snap;
    if (!camInit) { const me = snap.bots.find(b => b.id === myId); if (me) { const q = new THREE.Quaternion(...me.q), f = new THREE.Vector3(0, 0, 1).applyQuaternion(q); R.cam.yaw = Math.atan2(f.x, f.z); } camInit = true; }
    R.update(snap, paused ? 0 : dt, myId, events);
    handleEvents(events, snap);
    updateHud(snap);
    R.updateCamera(snap, myId, dt, false);
    $('clickToPlay').style.display = !document.pointerLockElement && !paused && !$('results').classList.contains('on') && inMatch() ? 'flex' : 'none';
  } else { R.update(null, dt, null, []); R.animateShowroom(dt); R.updateCamera(null, null, dt, true); }
  if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) $('banner').classList.remove('on'); }
  R.render();
}

show('menu'); renderMenu(); loadOpts(); setMuted(!opts.sound);
requestAnimationFrame(frame);

// debug hook (console): scrapyard.ff(600) fast-forwards an offline match with your robot on autopilot
window.scrapyard = {
  ff(n = 600) { if (!sim) return; for (let i = 0; i < n; i++) { for (const b of sim.bots.values()) sim.setInput(b.id, aiInput(sim, b, (memos[b.id] ??= {}))); sim.step(); sim.drainEvents(); } },
  lab: () => lab, R: () => R,
};
