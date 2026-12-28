// Binary match snapshots. Robots are sent in roster order, so ids and names never go over the wire.
// Everything else (lobby, inputs, events) is still JSON text.
export const PROTOCOL = 2; // bump when the layout changes; the server turns away clients that don't match

const PHASES = ['countdown', 'fight', 'over'];
const KO = [0, 'DESTROYED', 'PITTED', 'IMMOBILIZED', 'PUSHED OFF', 'OUT OF BOUNDS'];
const WHY = ['', 'KNOCKOUT', "JUDGES' DECISION", 'KING OF THE HILL'];
const NONE = 255;

const buf = new ArrayBuffer(8192), dv = new DataView(buf);
const cl = (x, a, b) => Math.max(a, Math.min(b, Math.round(x)));

// ids: robot ids in roster order. Returns a Uint8Array view that is only valid until the next call.
export function encodeSnapshot(s, ids) {
  let o = 0;
  const u8 = (x) => { dv.setUint8(o, cl(x, 0, 255)); o += 1; };
  const u16 = (x) => { dv.setUint16(o, cl(x, 0, 65535)); o += 2; };
  const i16 = (x) => { dv.setInt16(o, cl(x, -32768, 32767)); o += 2; };
  const u32 = (x) => { dv.setUint32(o, Math.max(0, x)); o += 4; };
  const slot = (id) => { const i = ids.indexOf(id); return i < 0 ? NONE : i; };
  u16(s.t * 100); u8(PHASES.indexOf(s.ph)); u8(Math.max(0, s.cd) * 50); u8(s.pit);
  u8(s.saw.length); s.saw.forEach(x => u8(x * 200)); u8(s.ham.length); s.ham.forEach(x => u8(x * 200));
  u8(slot(s.w)); u8(WHY.indexOf(s.why)); u8(slot(s.king));
  u8(s.bots.length);
  for (const b of s.bots) {
    u8(slot(b.id));
    b.p.forEach(x => i16(x * 1000)); b.q.forEach(x => i16(x * 32767));
    b.lv.forEach(x => i16(x * 200)); b.av.forEach(x => i16(x * 200));
    u16(b.hp * 10); u16(b.mh * 10); u8(b.be * 200); u8(b.en * 200); u8(b.ft * 20); i16(b.ty * 10000);
    u8(b.st | b.bu << 1 | b.oi << 2 | KO.indexOf(b.ko) << 3);
    u16(b.d); u16(b.hl * 10); u32(b.ak);
    u8(b.pt.length); b.pt.forEach(x => u8(x < 0 ? NONE : x * 200));
  }
  u8(s.pr.length); s.pr.forEach(p => p.forEach(x => i16(x * 100)));
  u8(s.dr.length); s.dr.forEach(d => { u8(d[0] | d[3] << 1); i16(d[1] * 100); i16(d[2] * 100); u8(d[4] * 4); });
  return new Uint8Array(buf, 0, o);
}

export function decodeSnapshot(ab, ids) {
  const d = new DataView(ab); let o = 0;
  const u8 = () => d.getUint8(o++), u16 = () => { o += 2; return d.getUint16(o - 2); }, i16 = () => { o += 2; return d.getInt16(o - 2); }, u32 = () => { o += 4; return d.getUint32(o - 4); };
  const list = (n, f) => Array.from({ length: n }, f), id = () => ids[u8()] ?? null;
  const s = { t: u16() / 100, ph: PHASES[u8()], cd: u8() / 50, pit: u8() };
  s.saw = list(u8(), () => u8() / 200); s.ham = list(u8(), () => u8() / 200);
  s.w = id(); s.why = WHY[u8()]; s.king = id();
  s.bots = list(u8(), () => {
    const b = { id: id(), p: list(3, () => i16() / 1000), q: list(4, () => i16() / 32767), lv: list(3, () => i16() / 200), av: list(3, () => i16() / 200),
      hp: u16() / 10, mh: u16() / 10, be: u8() / 200, en: u8() / 200, ft: u8() / 20, ty: i16() / 10000 };
    const f = u8(); b.st = f & 1; b.bu = f >> 1 & 1; b.oi = f >> 2 & 1; b.ko = KO[f >> 3];
    b.d = u16(); b.hl = u16() / 10; b.ak = u32(); b.sp = Math.hypot(...b.lv);
    b.pt = list(u8(), () => { const x = u8(); return x === NONE ? -1 : x / 200; });
    return b;
  });
  s.pr = list(u8(), () => list(3, () => i16() / 100));
  s.dr = list(u8(), () => { const f = u8(); return [f & 1, i16() / 100, i16() / 100, f >> 1, u8() / 4]; });
  return s;
}
