// Synthesized sound: no audio files. Motor hum, weapon whine, impacts, explosions, announcer voice.
let ctx = null, master = null, muted = false;
let motor = null, whine = null, noiseBuf = null;

export function initAudio() {
  if (ctx) return;
  try { ctx = new AudioContext(); } catch { return; }
  master = ctx.createGain(); master.gain.value = 0.5; master.connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  motor = loop('sawtooth', 60, 0, 400); whine = loop('triangle', 200, 0, 3000);
}
function loop(type, f, g, lp) {
  const o = ctx.createOscillator(); o.type = type; o.frequency.value = f;
  const fl = ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = lp;
  const gain = ctx.createGain(); gain.gain.value = g;
  o.connect(fl).connect(gain).connect(master); o.start();
  return { o, gain, fl };
}
export function setMuted(m) { muted = m; if (master) master.gain.value = m ? 0 : 0.5; }
export const isMuted = () => muted;

// called every frame with my bot's state
export function engine(speed, spin, weapon) {
  if (!ctx) return;
  const t = ctx.currentTime;
  motor.o.frequency.setTargetAtTime(45 + speed * 9, t, 0.05);
  motor.gain.gain.setTargetAtTime(0.03 + Math.min(0.08, speed * 0.01), t, 0.1);
  const w = weapon === 'spinner' || weapon === 'saw' ? spin : 0;
  whine.o.frequency.setTargetAtTime(120 + w * (weapon === 'saw' ? 1400 : 700), t, 0.05);
  whine.gain.gain.setTargetAtTime(w * 0.06, t, 0.08);
}

function noise(dur, freq, q, vol, when = 0) {
  const s = ctx.createBufferSource(); s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain(); const t = ctx.currentTime + when;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(f).connect(g).connect(master); s.start(t, Math.random() * 0.5); s.stop(t + dur);
}
function tone(freq, dur, vol, type = 'sine', slide = 1) {
  const o = ctx.createOscillator(); o.type = type; const g = ctx.createGain(); const t = ctx.currentTime;
  o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(master); o.start(); o.stop(t + dur);
}

export function sfx(name, amt = 1, dist = 0) {
  if (!ctx || muted) return;
  const v = Math.max(0.05, 1 - dist / 40) * Math.min(1.5, amt);
  switch (name) {
    case 'clang': noise(0.25, 2500, 4, 0.5 * v); [523, 1187, 1873].forEach((f, i) => tone(f * (0.9 + Math.random() * 0.2), 0.4 - i * 0.1, 0.08 * v, 'triangle')); break;
    case 'thud': noise(0.3, 160, 1, 0.9 * v); tone(80, 0.25, 0.3 * v, 'sine', 0.5); break;
    case 'grind': noise(0.08, 4000, 2, 0.15 * v); break;
    case 'boom': noise(1.2, 120, 0.7, 1.4 * v); noise(0.6, 900, 1, 0.5 * v); tone(60, 0.8, 0.5 * v, 'sine', 0.3); break;
    case 'pneumatic': noise(0.25, 1800, 0.8, 0.5 * v); tone(200, 0.12, 0.15 * v, 'square', 0.5); break;
    case 'whoosh': noise(0.3, 700, 0.6, 0.25 * v); break;
    case 'beep': tone(880, 0.12, 0.15); break;
    case 'go': tone(1320, 0.4, 0.2); break;
    case 'zap': tone(90, 0.35, 0.25 * v, 'square', 3); noise(0.3, 5000, 1, 0.3 * v); break;
    case 'shot': noise(0.12, 1500, 1, 0.5 * v); tone(300, 0.08, 0.15 * v, 'square', 0.4); break;
    case 'drop': tone(220, 0.15, 0.15, 'triangle', 0.6); noise(0.2, 600, 1, 0.2); break;
    case 'hiss': noise(0.15, 900, 0.5, 0.18); break;
    case 'hum': tone(60, 0.3, 0.12, 'sawtooth'); break;
    case 'crowd': noise(1.8, 1100, 0.4, 0.25 * v); break;
  }
}

// Announcer via the browser's speech engine (optional, cheesy on purpose)
export function announce(text) {
  if (muted || !('speechSynthesis' in window)) return;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text); u.rate = 1.05; u.pitch = 0.7; u.volume = 0.9;
    speechSynthesis.speak(u);
  } catch {}
}
