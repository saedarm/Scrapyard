import { PRESETS, designStats, overlaps, partFrame, mirrorOf } from '../shared/parts.js';
for (const d of PRESETS) {
  const st = designStats(d);
  const ov = d.parts.map((p, i) => overlaps(d.chassis, d.parts, i)).map((j, i) => j >= 0 ? `${d.parts[i].t}@${d.parts[i].face}x${d.parts[j].t}` : null).filter(Boolean);
  console.log(d.name.padEnd(16), `${st.mass}/${st.limit}kg`, 'spd', st.speed.toFixed(1), 'lift', Math.round(st.lift), 'hover', Math.round(st.hover), st.warn.join('; ') || 'ok', ov.length ? 'OVERLAP ' + ov.join(',') : '');
}
// mirror sanity: left wheel at u=0.5 -> right wheel same z
const ch = { w: 2, h: 0.5, l: 2 }; const a = { t: 'wheel_m', face: 'left', u: 0.5, v: 0 }, b = mirrorOf(a);
console.log('mirror wheel z', partFrame(ch, a).pos, partFrame(ch, b).pos);
