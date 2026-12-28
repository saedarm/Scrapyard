import assert from 'node:assert/strict';
import { PRESETS, designStats, overlaps, partFrame, mirrorOf, sanitizeDesign, sanitizeShape, chassisMass, outline } from '../shared/parts.js';
for (const d of PRESETS) {
  const st = designStats(d);
  const ov = d.parts.map((p, i) => overlaps(d.chassis, d.parts, i)).map((j, i) => j >= 0 ? `${d.parts[i].t}@${d.parts[i].face}x${d.parts[j].t}` : null).filter(Boolean);
  console.log(d.name.padEnd(16), `${st.mass}/${st.limit}kg`, 'spd', st.speed.toFixed(1), 'lift', Math.round(st.lift), 'hover', Math.round(st.hover), st.warn.join('; ') || 'ok', ov.length ? 'OVERLAP ' + ov.join(',') : '');
  assert.ok(st.ok && !st.warn.length, `${d.name} is legal`); assert.equal(ov.length, 0, `${d.name} has no overlapping parts`);
  assert.deepEqual(sanitizeDesign(JSON.parse(JSON.stringify(d))), d, `${d.name} survives a round trip`);
}
const near = (a, b, msg) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < 1e-6, `${msg}: ${a} vs ${b}`));

// mirrored parts land opposite each other, on boxes and on drawn shapes
const box = { w: 2, h: 0.5, l: 2, armor: 'titanium' }, arrow = { ...box, shape: sanitizeShape([[1, -1], [1, 0], [0.3, 1]]), nose: 0.5 };
for (const ch of [box, arrow]) for (const p of [{ t: 'wheel_m', face: 'left', u: 0.5, v: 0 }, { t: 'saw', face: 'front', u: 0.6, v: 0 }, { t: 'armor', face: 'left', u: -0.6, v: -0.1 }]) {
  const a = partFrame(ch, p), b = partFrame(ch, mirrorOf(p)); near(a.pos, [-b.pos[0], b.pos[1], b.pos[2]], 'mirror');
  if (p.t !== 'wheel_m') near(a.aim, [-b.aim[0], 0, b.aim[2]], 'mirror aim');
}
// a weapon on a slanted edge points straight out of it
assert.ok(partFrame(arrow, { t: 'saw', face: 'front', u: 0.6, v: 0 }).aim[0] > 0.5);

// outlines: dents are smoothed out, plain boxes stay plain, junk is ignored
assert.equal(sanitizeShape([[1, -1], [1, 1]]), undefined);
assert.deepEqual(sanitizeShape([[1, -1], [0.2, 0], [0.5, 1]]), [[1, -1], [0.5, 1]]);
for (const junk of [null, 'x', [], [[0, 0]], [[NaN, 1], [1, 'a']], [[0, -1], [0, 1]], [[1, 0], [0.5, 0]]]) assert.equal(sanitizeShape(junk), undefined);
assert.equal(outline(arrow).length, 6);
assert.ok(chassisMass(arrow).mass < chassisMass(box).mass);
console.log('shapes ok');
