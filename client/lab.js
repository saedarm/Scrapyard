// Bot Lab: drag parts from the palette onto any face of the chassis, click to select,
// drag to move, R to rotate, Del to delete, Ctrl+Z to undo. Mirror mode places pairs.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { PARTS, CATEGORIES, CLASSES, ARMOR, KEYS, CHASSIS_LIMITS, faceInfo, clampToFace, outline, sanitizeShape, partFrame, overlaps, mirrorOf, isSelfMirror, designStats, sanitizeDesign, chassisMass, partMass, partHp } from '../shared/parts.js';
import { COLORS } from '../shared/config.js';
import { chassisGeometry, buildRobot, buildPart, placePart, animateRobot, demoState, makeMaterials } from './models.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const snap = (x, g = 0.05) => Math.round(x / g) * g;

export function createLab({ canvas, onChange, onTestDrive, onDone }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x14171c);
  scene.fog = new THREE.Fog(0x14171c, 14, 30);
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.7;
  scene.add(new THREE.HemisphereLight(0xbfd2ff, 0x2a2018, 0.8));
  const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(4, 8, 5); key.castShadow = true; key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4 }); scene.add(key);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(9, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x23272e, roughness: 0.8, metalness: 0.2 }));
  floor.receiveShadow = true; scene.add(floor);
  const grid = new THREE.GridHelper(18, 36, 0x3a4250, 0x2a3038); grid.position.y = 0.002; scene.add(grid);
  const ring = new THREE.Mesh(new THREE.RingGeometry(3.4, 3.5, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xf2b705 })); ring.position.y = 0.004; scene.add(ring);

  const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 100);
  const orbit = { theta: 0.7, phi: 1.0, r: 6, target: new THREE.Vector3(0, 0.5, 0) };

  let design = null, view = null, holder = new THREE.Group(); scene.add(holder);
  let pick = null, faceGrid = null, selBox = null;
  let selected = -1, mirror = true, cat = 'drive';
  const undo = [], redo = [];

  // ghost for dragging
  const ghostMat = new THREE.MeshBasicMaterial({ color: 0x40ff80, transparent: true, opacity: 0.45, depthWrite: false });
  let ghost = null, ghostMirror = null, drag = null;

  // ---------- design changes ----------
  function commit(next, keepSel = true) {
    undo.push(JSON.stringify(design)); if (undo.length > 80) undo.shift(); redo.length = 0;
    design = sanitizeDesign(next);
    if (!keepSel || selected >= design.parts.length) selected = -1;
    rebuild(); onChange?.(design);
  }
  function rebuild() {
    holder.clear();
    view = buildRobot(design);
    view.parts.forEach((pv, i) => pv.obj.traverse(o => { o.userData.part = i; }));
    holder.add(view.group);
    const ch = design.chassis;
    pick = new THREE.Mesh(chassisGeometry(ch, false), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
    pick.userData.chassis = true; view.group.add(pick);
    // sit the robot on the floor
    view.group.position.y = 0; view.group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(view.group);
    view.group.position.y = -box.min.y;
    orbit.target.set(0, -box.min.y * 0.6 + 0.2, 0);
    updateSelectionBox(); renderPanels();
  }
  function updateSelectionBox() {
    if (selBox) { selBox.parent?.remove(selBox); selBox = null; }
    if (selected < 0 || !view?.parts[selected]) return;
    selBox = new THREE.BoxHelper(view.parts[selected].obj, 0xf2b705); scene.add(selBox);
  }

  function findMirror(i, parts = design.parts) {
    const p = parts[i]; if (!p || isSelfMirror(p)) return -1;
    const m = mirrorOf(p);
    return parts.findIndex((q, j) => j !== i && q.t === p.t && q.face === m.face && Math.abs(q.u - m.u) < 0.03 && Math.abs(q.v - m.v) < 0.03);
  }

  // ---------- face hit -> placement ----------
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function setRay(e) { const r = canvas.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera); }
  function faceAt(e) {
    setRay(e);
    const hit = ray.intersectObject(pick, false)[0]; if (!hit) return null;
    const lp = view.group.worldToLocal(hit.point.clone()), n = hit.face.normal;
    // a sloped nose still counts as the front, so only truly flat surfaces are top or bottom
    const ax = Math.abs(n.y) > 0.99 ? 'y' : Math.abs(n.x) > Math.abs(n.z) ? 'x' : 'z';
    const face = ax === 'x' ? (n.x > 0 ? 'left' : 'right') : ax === 'y' ? (n.y > 0 ? 'top' : 'bottom') : (n.z > 0 ? 'front' : 'back');
    let u, v;
    switch (face) { case 'front': u = lp.x; v = lp.y; break; case 'back': u = -lp.x; v = lp.y; break; case 'left': u = -lp.z; v = lp.y; break; case 'right': u = lp.z; v = lp.y; break; default: u = lp.x; v = lp.z; }
    return { face, u: snap(u), v: snap(v) };
  }
  function candidate(base, at) {
    const def = PARTS[base.t];
    const [u, v] = clampToFace(design.chassis, at.face, at.u, at.v), c = { ...base, face: at.face, u, v };
    let why = '';
    if (!def.faces.includes(at.face)) why = `${def.name} mounts on: ${def.faces.join(', ')}`;
    return { c, why };
  }
  function validAt(parts, idx, c, ignore = []) {
    const tmp = parts.filter((_, j) => !ignore.includes(j));
    const j = overlaps(design.chassis, [...tmp, c], tmp.length);
    return j < 0;
  }

  function showGhost(c, ok, c2, ok2) {
    if (ghost) holder.remove(ghost.obj), ghost = null;
    if (ghostMirror) holder.remove(ghostMirror.obj), ghostMirror = null;
    if (!c) return;
    const mk = (cc, good) => {
      const pv = buildPart(cc, ghostMaterials(good), cc.face); placePart(pv, design.chassis, cc);
      pv.obj.position.y += view.group.position.y; holder.add(pv.obj); return pv;
    };
    ghost = mk(c, ok);
    if (c2) ghostMirror = mk(c2, ok2);
    showFaceGrid(c.face);
  }
  function ghostMaterials(good) {
    ghostMat.color.setHex(good ? 0x40ff80 : 0xff4040);
    return new Proxy({}, { get: () => ghostMat });
  }
  function showFaceGrid(face) {
    if (faceGrid) { faceGrid.parent?.remove(faceGrid); faceGrid = null; }
    if (!face) return;
    const f = faceInfo(design.chassis, face), pts = [], step = 0.1, N = 16;
    const line = (at) => { for (let i = 0; i < N; i++) for (const k of [i, i + 1]) pts.push(f.at(...clampToFace(design.chassis, face, ...at(k / N * 2 - 1)))); };
    for (let a = -f.ur; a <= f.ur + 1e-6; a += step) line(k => [a, k * f.vr]);
    for (let b = -f.vr; b <= f.vr + 1e-6; b += step) line(k => [k * f.ur, b]);
    const g = new THREE.BufferGeometry().setFromPoints(pts.map(p => new THREE.Vector3(p[0] + f.n[0] * 0.004, p[1] + f.n[1] * 0.004, p[2] + f.n[2] * 0.004)));
    faceGrid = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xf2b705, transparent: true, opacity: 0.5 }));
    view.group.add(faceGrid);
  }

  // ---------- pointer handling ----------
  let down = null;
  function partAt(e) {
    setRay(e);
    const objs = view.parts.map(p => p.obj);
    const hit = ray.intersectObjects(objs, true)[0];
    return hit ? hit.object.userData.part : -1;
  }
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    const i = e.button === 0 ? partAt(e) : -1;
    down = { x: e.clientX, y: e.clientY, part: i, orbit: i < 0 || e.button !== 0, moved: false, th: orbit.theta, ph: orbit.phi };
  });
  canvas.addEventListener('pointermove', (e) => {
    if (drag) return dragMove(e);
    if (!down) return;
    const dx = e.clientX - down.x, dy = e.clientY - down.y;
    if (Math.hypot(dx, dy) > 4) down.moved = true;
    if (down.orbit) { orbit.theta = down.th - dx * 0.008; orbit.phi = Math.max(0.15, Math.min(1.5, down.ph - dy * 0.006)); }
    else if (down.moved) { // start moving an existing part
      const i = down.part; selected = i;
      const mi = mirror ? findMirror(i) : -1;
      drag = { type: design.parts[i].t, move: i, mirrorIdx: mi, base: { ...design.parts[i] } };
      view.parts[i].obj.visible = false; if (mi >= 0) view.parts[mi].obj.visible = false;
      down = null; dragMove(e);
    }
  });
  canvas.addEventListener('pointerup', (e) => {
    if (drag) return;
    if (down && !down.moved && e.button === 0) { selected = down.part; updateSelectionBox(); renderPanels(); }
    down = null;
  });
  canvas.addEventListener('wheel', (e) => { orbit.r = Math.max(2.5, Math.min(14, orbit.r + e.deltaY * 0.005)); e.preventDefault(); }, { passive: false });

  // dragging new parts from the palette uses window events so it works across panels
  function startNew(type, e) {
    const def = PARTS[type];
    drag = { type, move: -1, mirrorIdx: -1, base: { t: type, face: def.faces[0], u: 0, v: 0, rot: 0, s: 1, key: def.key || 'auto' } };
    document.body.classList.add('dragging');
    dragMove(e);
  }
  function dragMove(e) {
    const at = faceAt(e);
    if (!at) { showGhost(null); drag.place = null; setHint(drag.move >= 0 ? 'Drop on the chassis to move it' : 'Drop it on the chassis'); return; }
    const { c, why } = candidate(drag.base, at);
    const ignore = [drag.move, drag.mirrorIdx].filter(i => i >= 0);
    let ok = !why && validAt(design.parts, -1, c, ignore);
    let c2 = null, ok2 = true;
    if (mirror && !isSelfMirror(c)) {
      c2 = mirrorOf(c);
      ok2 = PARTS[c2.t].faces.includes(c2.face) && validAt([...design.parts, c], -1, c2, ignore);
    }
    drag.place = { c, c2, ok: ok && ok2 };
    showGhost(c, ok && ok2, c2, ok && ok2);
    setHint(why || (!ok ? 'Overlaps another part' : !ok2 ? 'Mirror copy would overlap. Press M to turn mirroring off' : `${PARTS[c.t].name} on ${c.face}. Release to place${c2 ? ' (mirrored)' : ''}`));
  }
  function endDrag() {
    if (!drag) return;
    const d = drag; drag = null; document.body.classList.remove('dragging');
    showGhost(null); showFaceGrid(null);
    if (!d.place || !d.place.ok) { if (d.move >= 0) rebuild(); setHint(''); return; }
    let parts = design.parts.slice();
    if (d.move >= 0) {
      const rm = [d.move, d.mirrorIdx].filter(i => i >= 0).sort((a, b) => b - a);
      for (const i of rm) parts.splice(i, 1);
    }
    parts.push(d.place.c); selected = parts.length - 1;
    if (d.place.c2) parts.push(d.place.c2);
    commit({ ...design, parts });
    setHint('');
  }
  addEventListener('pointermove', (e) => { if (drag && drag.move < 0) dragMove(e); });
  addEventListener('pointerup', () => endDrag());

  addEventListener('keydown', (e) => {
    if (!isOpen() || e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') { e.preventDefault(); (e.shiftKey ? doRedo : doUndo)(); }
    else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') { e.preventDefault(); doRedo(); }
    else if (e.code === 'Delete' || e.code === 'Backspace') deleteSelected();
    else if (e.code === 'KeyR') { if (drag) { drag.base.rot = ((drag.base.rot || 0) + 1) & 3; } else rotateSelected(); }
    else if (e.code === 'KeyM') { mirror = !mirror; renderPanels(); }
    else if (e.code === 'Escape') { selected = -1; updateSelectionBox(); renderPanels(); }
  });
  function doUndo() { if (!undo.length) return; redo.push(JSON.stringify(design)); design = JSON.parse(undo.pop()); selected = -1; rebuild(); onChange?.(design); }
  function doRedo() { if (!redo.length) return; undo.push(JSON.stringify(design)); design = JSON.parse(redo.pop()); selected = -1; rebuild(); onChange?.(design); }
  function editSelected(fn) {
    if (selected < 0) return;
    const parts = design.parts.map(p => ({ ...p }));
    const mi = mirror ? findMirror(selected) : -1;
    fn(parts[selected], false);
    if (mi >= 0) { const m = mirrorOf(parts[selected]); parts[mi] = { ...parts[mi], ...m, face: parts[mi].face, u: m.u }; }
    commit({ ...design, parts });
  }
  function deleteSelected() {
    if (selected < 0) return;
    const mi = mirror ? findMirror(selected) : -1;
    const parts = design.parts.filter((_, j) => j !== selected && j !== mi);
    selected = -1; commit({ ...design, parts }, false);
  }
  function rotateSelected() {
    const p = design.parts[selected]; if (!p || (p.face !== 'top' && p.face !== 'bottom') || PARTS[p.t].orient !== 'yaw') return;
    editSelected((q) => { q.rot = ((q.rot || 0) + 1) & 3; });
  }

  // ---------- panels ----------
  function setHint(t) { $('labHint').textContent = t || 'Drag parts onto the robot · Click a part to select it · Drag it to move · R rotate · Del delete · M mirror · Ctrl+Z undo · Drag empty space to orbit'; }

  function renderPalette() {
    $('labCats').innerHTML = CATEGORIES.map(([k, n]) => `<button class="tab ${k === cat ? 'on' : ''}" data-cat="${k}">${n}</button>`).join('');
    $('labParts').innerHTML = Object.entries(PARTS).filter(([, d]) => d.cat === cat).map(([k, d]) =>
      `<div class="pcard" data-part="${k}"><canvas data-icon="${k}" width="96" height="72"></canvas><b>${d.name}</b><small>${d.mass} kg · ${d.faces.length === 6 ? 'any face' : d.faces.join('/')}</small><i>${d.desc}</i></div>`).join('');
    drawIcons();
  }
  $('labCats').addEventListener('click', (e) => { const b = e.target.closest('[data-cat]'); if (b) { cat = b.dataset.cat; renderPalette(); } });
  $('labParts').addEventListener('pointerdown', (e) => { const c = e.target.closest('[data-part]'); if (c) { e.preventDefault(); startNew(c.dataset.part, e); } });

  // small rendered icon for every part (one offscreen render each)
  const iconCache = {};
  function drawIcons() {
    for (const cv of document.querySelectorAll('canvas[data-icon]')) {
      const t = cv.dataset.icon;
      if (!iconCache[t]) iconCache[t] = renderIcon(t);
      cv.getContext('2d').drawImage(iconCache[t], 0, 0, cv.width, cv.height);
    }
  }
  const iconScene = new THREE.Scene(); iconScene.environment = scene.environment;
  iconScene.add(new THREE.HemisphereLight(0xffffff, 0x555555, 2.2)); const il = new THREE.DirectionalLight(0xffffff, 3); il.position.set(2, 3, 2); iconScene.add(il);
  const iconCam = new THREE.PerspectiveCamera(35, 4 / 3, 0.01, 50);
  const iconTarget = new THREE.WebGLRenderTarget(192, 144, { samples: 4 }); iconTarget.texture.colorSpace = THREE.SRGBColorSpace;
  function renderIcon(t) {
    const d = PARTS[t];
    const pv = buildPart({ t, face: d.faces[0] === 'bottom' ? 'bottom' : d.faces.includes('front') ? 'front' : d.faces[0], s: 1 }, makeMaterials({ color: '#e8402a', chassis: { armor: 'titanium' } }), d.faces.includes('front') ? 'front' : d.faces[0]);
    if (d.orient === 'normal') pv.obj.rotation.y = 0;
    iconScene.add(pv.obj);
    const box = new THREE.Box3().setFromObject(pv.obj), c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3()).length();
    iconCam.position.copy(c).add(new THREE.Vector3(1.1, 0.8, 1.3).normalize().multiplyScalar(size * 1.5 + 0.2)); iconCam.lookAt(c);
    renderer.setRenderTarget(iconTarget); renderer.setClearColor(0x1a1d22, 1); renderer.clear(); renderer.render(iconScene, iconCam); renderer.setClearColor(0x000000, 0);
    const px = new Uint8Array(192 * 144 * 4); renderer.readRenderTargetPixels(iconTarget, 0, 0, 192, 144, px);
    renderer.setRenderTarget(null); iconScene.remove(pv.obj);
    const cv = document.createElement('canvas'); cv.width = 192; cv.height = 144; const ctx = cv.getContext('2d'), img = ctx.createImageData(192, 144);
    for (let y = 0; y < 144; y++) img.data.set(px.subarray((143 - y) * 192 * 4, (144 - y) * 192 * 4), y * 192 * 4);
    ctx.putImageData(img, 0, 0); return cv;
  }

  function renderPanels() {
    if (!design) return;
    const st = designStats(design), ch = design.chassis, cm = chassisMass(ch);
    $('lName').value = design.name;
    $('lColors').innerHTML = COLORS.map(c => `<div class="sw ${c === design.color ? 'sel' : ''}" style="background:${c}" data-c="${c}"></div>`).join('');
    $('lClass').innerHTML = Object.entries(CLASSES).map(([k, c]) => `<div class="card ${k === design.cls ? 'sel' : ''}" data-cls="${k}">${c.name.replace('weight', '')}<small>${c.limit} kg</small></div>`).join('');
    $('lArmor').innerHTML = Object.entries(ARMOR).map(([k, a]) => `<div class="card ${k === ch.armor ? 'sel' : ''}" data-armor="${k}">${a.name}<small>${Math.round((1 - a.mult) * 100)}% less dmg</small></div>`).join('');
    for (const k of ['w', 'h', 'l']) { $('l' + k.toUpperCase()).value = ch[k]; $('l' + k.toUpperCase() + 'v').textContent = ch[k].toFixed(2) + ' m'; }
    $('lNose').max = (ch.l * 0.5).toFixed(2); $('lNose').value = ch.nose || 0; $('lNosev').textContent = ch.nose ? ch.nose.toFixed(2) + ' m' : 'none';
    drawOutline();
    $('lChassisInfo').textContent = `Chassis ${cm.mass} kg · ${cm.hp} hp`;
    $('lMirror').checked = mirror;
    // stats
    const pct = Math.min(100, st.mass / st.limit * 100);
    $('lWeight').innerHTML = `<div class="wbar ${st.ok ? '' : 'over'}"><i style="width:${pct}%"></i></div><div class="stats2"><span>${st.mass} / ${st.limit} kg</span><span>${design.parts.length} parts</span></div>`;
    const rows = [['Top speed', st.wheels ? `${st.speed.toFixed(1)} m/s` : '-'], ['Drive power', st.power.toFixed(1)], ['Armor (control board)', `${st.chassisHp} hp`], ['Power cells', st.energy.toFixed(1)]];
    if (st.rotors) rows.push(['Rotor lift', `${Math.round(st.lift)} kg ${st.canFly ? '(can fly)' : '(too heavy)'}`]);
    if (st.pads) rows.push(['Hover lift', `${Math.round(st.hover)} kg ${st.canHover ? '(hovers)' : ''}`]);
    $('lStats').innerHTML = rows.map(([a, b]) => `<span>${a}</span><b>${b}</b>`).join('');
    $('lWarn').innerHTML = st.warn.map(w => `<div>⚠ ${esc(w)}</div>`).join('') || '<div class="ok">Ready to fight</div>';
    // controls summary
    const keys = {};
    for (const p of design.parts) { const d = PARTS[p.t]; if ((d.cat === 'weapon' || d.cat === 'gadget') && p.key) (keys[p.key] ||= new Set()).add(d.name); }
    if (st.rotors) (keys.space ||= new Set()).add('Climb (rotors)');
    if (st.jets) (keys.shift ||= new Set()).add('Jets');
    $('lKeys').innerHTML = Object.entries(keys).map(([k, v]) => `<span>${KEYS[k] || k.toUpperCase()}</span><b>${[...v].join(', ')}</b>`).join('') || '<span>No weapons bound</span>';
    // selected part
    const p = design.parts[selected];
    if (!p) { $('lSel').innerHTML = '<p class="dim">Click a part on the robot to edit it.</p>'; }
    else {
      const d = PARTS[p.t], active = d.cat === 'weapon' || d.cat === 'gadget';
      const canRot = (p.face === 'top' || p.face === 'bottom') && d.orient === 'yaw';
      $('lSel').innerHTML = `<h3>${d.name}</h3><p class="dim">${d.desc}</p>
        <div class="stats2"><span>${Math.round(partMass(p))} kg</span><span>${Math.round(partHp(p))} hp</span><span>on ${p.face}</span></div>
        <div class="label">Size <b id="lSizeV">${Math.round(p.s * 100)}%</b></div><input type="range" id="lSize" min="0.7" max="1.4" step="0.05" value="${p.s}">
        ${active ? `<div class="label">Fires with</div><select id="lKey">${Object.entries(KEYS).map(([k, n]) => `<option value="${k}" ${k === p.key ? 'selected' : ''}>${n}</option>`).join('')}</select>` : ''}
        <div class="row" style="margin-top:10px">${canRot ? '<button class="ghost" id="lRot">Rotate (R)</button>' : ''}<button class="ghost danger" id="lDel">Delete (Del)</button></div>`;
      $('lSize').oninput = (e) => { $('lSizeV').textContent = Math.round(e.target.value * 100) + '%'; };
      $('lSize').onchange = (e) => editSelected(q => { q.s = +e.target.value; });
      if ($('lKey')) $('lKey').onchange = (e) => editSelected(q => { q.key = e.target.value; });
      if ($('lRot')) $('lRot').onclick = rotateSelected;
      $('lDel').onclick = deleteSelected;
    }
    $('lUndo').disabled = !undo.length; $('lRedo').disabled = !redo.length;
    updateSelectionBox();
  }
  $('lName').addEventListener('change', () => commit({ ...design, name: $('lName').value || 'Bot' }));
  $('lColors').addEventListener('click', (e) => { const s = e.target.closest('[data-c]'); if (s) commit({ ...design, color: s.dataset.c }); });
  $('lClass').addEventListener('click', (e) => { const s = e.target.closest('[data-cls]'); if (s) commit({ ...design, cls: s.dataset.cls }); });
  $('lArmor').addEventListener('click', (e) => { const s = e.target.closest('[data-armor]'); if (s) commit({ ...design, chassis: { ...design.chassis, armor: s.dataset.armor } }); });
  for (const k of ['w', 'h', 'l']) {
    const el = $('l' + k.toUpperCase());
    el.min = CHASSIS_LIMITS[k][0]; el.max = CHASSIS_LIMITS[k][1]; el.step = 0.05;
    el.addEventListener('input', () => { $('l' + k.toUpperCase() + 'v').textContent = (+el.value).toFixed(2) + ' m'; });
    el.addEventListener('change', () => commit({ ...design, chassis: { ...design.chassis, [k]: +el.value } }));
  }
  $('lNose').addEventListener('input', () => { $('lNosev').textContent = +$('lNose').value ? (+$('lNose').value).toFixed(2) + ' m' : 'none'; });
  $('lNose').addEventListener('change', () => commit({ ...design, chassis: { ...design.chassis, nose: +$('lNose').value } }));

  // ---------- chassis outline editor ----------
  // Top view, front up. You drag the right half; the left half mirrors it.
  const SHAPES = {
    Box: null,
    Arrow: [[1, -1], [1, 0], [0.3, 1]],
    Hex: [[0.55, -1], [1, 0], [0.55, 1]],
    Taper: [[1, -1], [0.55, 1]],
    Fantail: [[0.5, -1], [1, 0.5], [1, 1]],
    Dart: [[0.6, -1], [1, -0.4], [0.05, 1]],
  };
  const BOX_SHAPE = [[1, -1], [1, 1]];
  const svg = $('lOutline');
  let shapeEdit = null; // { pts, i } while a corner is being dragged
  const setShape = (shape) => commit({ ...design, chassis: { ...design.chassis, shape: shape || undefined } });
  // drawing units: 1 m = 60, with the longer side of the biggest chassis just fitting
  const toSvg = ([x, z]) => [x * design.chassis.w * 30, -z * design.chassis.l * 30];
  const fromSvg = (e) => {
    const m = svg.getScreenCTM().inverse(), x = m.a * e.clientX + m.e, y = m.d * e.clientY + m.f, g = 0.1; // snaps to a tenth of the size
    return [Math.max(0, Math.min(1, snap(x / (design.chassis.w * 30), g))), Math.max(-1, Math.min(1, snap(-y / (design.chassis.l * 30), g)))];
  };
  function drawOutline() {
    const half = shapeEdit ? shapeEdit.pts : design.chassis.shape || BOX_SHAPE, ch = { ...design.chassis, shape: half };
    const poly = outline(ch).map(([x, z]) => `${x * 60},${-z * 60}`).join(' ');
    let grid = '';
    for (let i = -5; i <= 5; i++) { const a = i * ch.w * 6, b = i * ch.l * 6; grid += `<path d="M${a} ${-ch.l * 30}V${ch.l * 30}M${-ch.w * 30} ${b}H${ch.w * 30}"/>`; }
    svg.innerHTML = `<g class="grid">${grid}</g><polygon points="${poly}"/><path class="mid" d="M0 -88V88"/>`
      + half.map((p, i) => { const [x, y] = toSvg(p); return `<circle data-i="${i}" cx="${x}" cy="${y}" r="5.5"/>`; }).join('');
    const cur = JSON.stringify(design.chassis.shape ?? null);
    $('lShapes').innerHTML = Object.entries(SHAPES).map(([k, v]) => `<div class="card ${JSON.stringify(sanitizeShape(v) ?? null) === cur ? 'sel' : ''}" data-shape="${k}">${k}</div>`).join('');
  }
  svg.addEventListener('pointerdown', (e) => {
    const pts = (design.chassis.shape || BOX_SHAPE).map(p => [...p]);
    let i = e.target.dataset.i != null ? +e.target.dataset.i : -1;
    if (i < 0) { if (pts.length >= 8) return; pts.push(fromSvg(e)); i = pts.length - 1; } // click anywhere else: new corner
    shapeEdit = { pts, i }; svg.setPointerCapture(e.pointerId); drawOutline();
  });
  svg.addEventListener('pointermove', (e) => { if (shapeEdit) { shapeEdit.pts[shapeEdit.i] = fromSvg(e); drawOutline(); } });
  svg.addEventListener('pointerup', () => { if (!shapeEdit) return; const s = sanitizeShape(shapeEdit.pts); shapeEdit = null; setShape(s); });
  svg.addEventListener('pointercancel', () => { shapeEdit = null; drawOutline(); });
  $('lShapes').addEventListener('click', (e) => { const c = e.target.closest('[data-shape]'); if (c) setShape(SHAPES[c.dataset.shape]); });
  $('lMirror').addEventListener('change', () => { mirror = $('lMirror').checked; });
  $('lUndo').onclick = doUndo; $('lRedo').onclick = doRedo;
  $('lTest').onclick = () => onTestDrive?.(design);
  $('lDone').onclick = () => onDone?.(design);

  // ---------- loop ----------
  let open = false, t0 = performance.now();
  const isOpen = () => open;
  function resize() { const w = canvas.clientWidth, h = canvas.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  addEventListener('resize', resize);
  function frame() {
    if (!open) return;
    requestAnimationFrame(frame);
    const now = performance.now(), dt = Math.min(0.05, (now - t0) / 1000); t0 = now;
    camera.position.set(orbit.target.x + orbit.r * Math.sin(orbit.phi) * Math.sin(orbit.theta), orbit.target.y + orbit.r * Math.cos(orbit.phi), orbit.target.z + orbit.r * Math.sin(orbit.phi) * Math.cos(orbit.theta));
    camera.lookAt(orbit.target);
    if (view && $('lAnimate').checked) animateRobot(view, demoState(design, now / 1000), dt);
    else if (view) animateRobot(view, { pt: design.parts.map(() => 0), ty: 0, sp: 0, demo: true }, dt);
    if (selBox) selBox.update();
    renderer.render(scene, camera);
  }

  return {
    open(d) { design = sanitizeDesign(d); undo.length = redo.length = 0; selected = -1; open = true; resize(); rebuild(); renderPalette(); setHint(''); t0 = performance.now(); frame(); },
    close() { open = false; },
    get design() { return design; },
    _screen(x, y, z) { const v = new THREE.Vector3(x, y + view.group.position.y, z).project(camera), r = canvas.getBoundingClientRect(); return [r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height]; },
    isOpen,
  };
}

// share codes: base64 of the design JSON
export function encodeDesign(d) { return 'SCRAP1:' + btoa(unescape(encodeURIComponent(JSON.stringify(d)))); }
export function decodeDesign(s) {
  try { const raw = String(s).trim().replace(/^SCRAP1:/, ''); return sanitizeDesign(JSON.parse(decodeURIComponent(escape(atob(raw))))); } catch { return null; }
}
