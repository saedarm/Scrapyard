// Three.js renderer: arena, robots, hazards, particles, camera.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ARENAS } from '../shared/config.js';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { buildRobot, animateRobot, demoState, sawGeometry } from './models.js';

const HALL = 20; // the building around the arena is always this size

export function createRenderer(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x07080c);
  scene.fog = new THREE.Fog(0x07080c, 45, 110);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;

  const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 300);
  camera.position.set(0, 18, 30);

  const target = new THREE.WebGLRenderTarget(1, 1, { samples: 4, type: THREE.HalfFloatType });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.45, 0.45, 0.92);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  // ---------- lighting ----------
  scene.add(new THREE.HemisphereLight(0x9fb4ff, 0x20160e, 0.55));
  const sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
  sun.position.set(12, 30, 8); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 5, far: 70 });
  sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.03;
  scene.add(sun);
  const rimColors = [0xff5a2a, 0x2a9bff, 0xff5a2a, 0x2a9bff];
  [[-HALL, -HALL], [HALL, -HALL], [HALL, HALL], [-HALL, HALL]].forEach(([x, z], i) => {
    const l = new THREE.PointLight(rimColors[i], 60, 32, 1.8); l.position.set(x * 0.9, 7, z * 0.9); scene.add(l);
  });

  // ---------- arena ----------
  // outside floor (stands area)
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ color: 0x0c0d11, roughness: 0.9 }));
  outer.rotation.x = -Math.PI / 2; outer.position.y = -0.02; outer.receiveShadow = true; scene.add(outer);

  const stripe = stripeTexture(); stripe.colorSpace = THREE.SRGBColorSpace;
  const floorTex = plateTexture();
  floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping; floorTex.repeat.set(8, 8);
  floorTex.colorSpace = THREE.SRGBColorSpace; floorTex.anisotropy = 8;
  const floorMat = new THREE.MeshStandardMaterial({ map: floorTex, metalness: 0.75, roughness: 0.42, color: 0x9aa0a8 });
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
  function buildArena(cfg) {
    const H = cfg.half, P = cfg.pit, arena = new THREE.Group();
    // floor with a square hole for the pit
    const shape = new THREE.Shape([new THREE.Vector2(-H, -H), new THREE.Vector2(H, -H), new THREE.Vector2(H, H), new THREE.Vector2(-H, H)]);
    if (P) shape.holes.push(new THREE.Path([new THREE.Vector2(-P, -P), new THREE.Vector2(-P, P), new THREE.Vector2(P, P), new THREE.Vector2(P, -P)]));
    const floorGeo = new THREE.ShapeGeometry(shape); floorGeo.rotateX(-Math.PI / 2);
    // planar UVs
    const uv = floorGeo.attributes.uv, pos = floorGeo.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / (2 * H) + 0.5, pos.getZ(i) / (2 * H) + 0.5);
    const floor = new THREE.Mesh(floorGeo, floorMat); floor.receiveShadow = true; arena.add(floor);
    let pit = null;
    if (P) {
      // pit: glowing interior + sliding doors
      const pitWallMat = new THREE.MeshStandardMaterial({ color: 0x1a0d08, emissive: 0xff3300, emissiveIntensity: 0.0, roughness: 0.8, side: THREE.BackSide });
      const pitBox = new THREE.Mesh(new THREE.BoxGeometry(P * 2, 8, P * 2), pitWallMat); pitBox.position.y = -4; arena.add(pitBox);
      const pitLight = new THREE.PointLight(0xff4400, 0, 14, 2); pitLight.position.set(0, -2, 0); arena.add(pitLight);
      const doorMat = new THREE.MeshStandardMaterial({ map: stripe, color: 0x777777, metalness: 0.5, roughness: 0.5 });
      const doors = [-1, 1].map(s => { const d = new THREE.Mesh(new THREE.BoxGeometry(P, 0.12, P * 2), doorMat); d.position.set(s * P / 2, -0.06, 0); d.receiveShadow = true; arena.add(d); return d; });
      // hazard border ring around pit
      const ring = new THREE.Mesh(new THREE.RingGeometry(P * 1.414, P * 1.414 + 0.35, 4, 1, Math.PI / 4), new THREE.MeshStandardMaterial({ color: 0xffb000, emissive: 0xff8800, emissiveIntensity: 0.25 }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.01; arena.add(ring);
      pit = { doors, pitWallMat, pitLight };
    }
    // walls: steel kick-plate with stripe + glass above
    const wallMat = new THREE.MeshStandardMaterial({ map: stripe, metalness: 0.6, roughness: 0.45 });
    const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x99ccff, metalness: 0, roughness: 0.05, transmission: 0, transparent: true, opacity: 0.12, side: THREE.DoubleSide });
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x2a2d33, metalness: 0.9, roughness: 0.35 });
    if (cfg.walls) for (const [x, z, ry] of [[0, -H, 0], [0, H, 0], [-H, 0, Math.PI / 2], [H, 0, Math.PI / 2]]) {
      const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; arena.add(g);
      const w = new THREE.Mesh(new THREE.BoxGeometry(2 * H + 1, 1.2, 0.5), wallMat); w.position.y = 0.6; w.castShadow = w.receiveShadow = true; g.add(w);
      const gl = new THREE.Mesh(new THREE.PlaneGeometry(2 * H, 6), glassMat); gl.position.y = 4.2; g.add(gl);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(2 * H + 1, 0.25, 0.3), frameMat); rail.position.y = 7.2; g.add(rail);
      for (let i = -4; i <= 4; i++) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.25, 6.2, 0.3), frameMat); post.position.set(i * H / 4, 4.2, 0); post.castShadow = true; g.add(post); }
      const strip = new THREE.Mesh(new THREE.BoxGeometry(2 * H, 0.08, 0.08), new THREE.MeshBasicMaterial({ color: 0x55ccff })); strip.position.set(0, 1.25, 0); g.add(strip);
    }
    // tabletop: a thick slab with a lit edge, hanging over nothing
    if (!cfg.walls) {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(2 * H, 1, 2 * H), frameMat); slab.position.y = -0.51; arena.add(slab);
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 3.5, 9, 24), frameMat); leg.position.y = -5.4; arena.add(leg);
      const edgeMat = new THREE.MeshBasicMaterial({ color: 0xff5a2a });
      for (const [x, z, ry] of [[0, -H, 0], [0, H, 0], [-H, 0, Math.PI / 2], [H, 0, Math.PI / 2]]) {
        const e = new THREE.Mesh(new THREE.BoxGeometry(2 * H + 0.1, 0.1, 0.1), edgeMat); e.position.set(x, -0.06, z); e.rotation.y = ry; arena.add(e);
        const st = new THREE.Mesh(new THREE.PlaneGeometry(2 * H, 0.9), new THREE.MeshStandardMaterial({ map: stripe, metalness: 0.4, roughness: 0.6 }));
        st.rotation.set(-Math.PI / 2, 0, ry); st.position.set(x - Math.sign(x) * 0.45, 0.008, z - Math.sign(z) * 0.45); arena.add(st);
      }
    }
    // king of the hill: ramped platform that takes the leader's color
    let hill = null;
    if (cfg.hill) {
      const { half: a, h, ramp } = cfg.hill, pts = [];
      for (const x of [-1, 1]) for (const z of [-1, 1]) pts.push(new THREE.Vector3(x * a, h, z * a), new THREE.Vector3(x * (a + ramp), 0, z * (a + ramp)));
      const m = new THREE.Mesh(new ConvexGeometry(pts), new THREE.MeshStandardMaterial({ color: 0x5d636c, metalness: 0.7, roughness: 0.5 })); m.receiveShadow = true; arena.add(m);
      const glow = new THREE.MeshBasicMaterial({ color: 0xf2b705 });
      const ringT = new THREE.Mesh(new THREE.RingGeometry(a * 1.414 - 0.22, a * 1.414 - 0.05, 4, 1, Math.PI / 4), glow); ringT.rotation.x = -Math.PI / 2; ringT.position.y = h + 0.012; arena.add(ringT);
      hill = { glow };
    }
    if (cfg.spikes) {
      // spike strips (north/south)
      const spikeGeo = new THREE.ConeGeometry(0.16, 0.7, 6); spikeGeo.rotateX(Math.PI / 2);
      const spikes = new THREE.InstancedMesh(spikeGeo, new THREE.MeshStandardMaterial({ color: 0xcfd3d8, metalness: 1, roughness: 0.25 }), 2 * 2 * 38);
      let si = 0;
      for (const s of [-1, 1]) for (let row = 0; row < 2; row++) for (let i = 0; i < 38; i++) {
        q.setFromEuler(new THREE.Euler(0, s > 0 ? Math.PI : 0, 0));
        m4.compose(new THREE.Vector3(-H + 1 + i * (2 * H - 2) / 37, 0.3 + row * 0.5, s * (H - 0.55)), q, new THREE.Vector3(1, 1, 1));
        spikes.setMatrixAt(si++, m4);
      }
      spikes.castShadow = true; arena.add(spikes);
    }
    // floor saws
    const sawMat = new THREE.MeshStandardMaterial({ color: 0xd8dde3, metalness: 1, roughness: 0.2 });
    const saws = cfg.saws.map(([x, z]) => {
      const g = new THREE.Group(); g.position.set(x, -1, z);
      const disc = new THREE.Mesh(sawGeometry(1.0, 24), sawMat); disc.rotation.x = Math.PI / 2; disc.castShadow = true; g.add(disc);
      const slot = new THREE.Mesh(new THREE.CircleGeometry(1.25, 32), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xff2200, emissiveIntensity: 0.3 }));
      slot.rotation.x = -Math.PI / 2; slot.position.set(x, 0.012, z); arena.add(slot);
      arena.add(g); return { g, disc, slot };
    });
    // wall hammers
    const hammers = cfg.hammers.map((h) => {
      const pivot = new THREE.Group(); pivot.position.set(Math.sign(h.x) * (H - 0.3), 2.6, h.z); arena.add(pivot);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.3, 0.3), frameMat); arm.position.x = -Math.sign(h.x) * 1.25; pivot.add(arm);
      const head = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.9, 1.8), new THREE.MeshStandardMaterial({ color: 0x3a3f46, metalness: 0.9, roughness: 0.3 }));
      head.position.x = -Math.sign(h.x) * 2.4; head.castShadow = true; pivot.add(head);
      const pad = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 3), new THREE.MeshStandardMaterial({ map: stripe, transparent: true, opacity: 0.55 }));
      pad.rotation.x = -Math.PI / 2; pad.position.set(h.x, 0.013, h.z); arena.add(pad);
      return { pivot, side: Math.sign(h.x) };
    });

    return { cfg, arena, pit, saws, hammers, hill };
  }

  let A = null;
  function setArena(id) {
    const cfg = ARENAS[id] || ARENAS.scrapyard; if (A?.cfg === cfg) return;
    if (A) { scene.remove(A.arena); A.arena.traverse(o => o.geometry?.dispose()); }
    A = buildArena(cfg); scene.add(A.arena);
    outer.position.y = cfg.walls ? -0.02 : -9;
  }
  setArena('scrapyard');

  // crowd + stands (instanced)
  const crowdN = 900;
  const crowd = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.28, 0.6, 2, 6), new THREE.MeshStandardMaterial({ roughness: 0.8 }), crowdN);
  const crowdBase = [];
  for (let i = 0; i < crowdN; i++) {
    const side = i % 4, row = Math.floor(i / 4) % 6, k = Math.floor(i / 24);
    const along = -HALL - 2 + (k / (crowdN / 24)) * (2 * HALL + 4) + Math.random() * 0.4;
    const dist = HALL + 3.5 + row * 1.4, y = 1 + row * 0.9;
    const p = side === 0 ? [along, y, -dist] : side === 1 ? [along, y, dist] : side === 2 ? [-dist, y, along] : [dist, y, along];
    crowdBase.push(p);
    m4.makeTranslation(p[0], p[1], p[2]); crowd.setMatrixAt(i, m4);
    crowd.setColorAt(i, new THREE.Color().setHSL(Math.random(), 0.45, 0.25 + Math.random() * 0.3));
  }
  scene.add(crowd);
  const stands = new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.85 });
  for (const [x, z, ry] of [[0, -1, 0], [0, 1, 0], [-1, 0, 1], [1, 0, 1]]) {
    for (let row = 0; row < 6; row++) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(2 * HALL + 8, 0.9 * (row + 1), 1.4), stands);
      const d = HALL + 3.5 + row * 1.4; s.position.set(x * d, 0.45 * (row + 1) - 0.1, z * d); s.rotation.y = ry * Math.PI / 2; s.receiveShadow = true; scene.add(s);
    }
  }
  // overhead truss lights (emissive, bloom)
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff6e0 });
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.1, 1.4), lampMat); lamp.position.set(i * 12, 16, j * 12); scene.add(lamp);
  }

  // ---------- particles ----------
  const fx = createFX(scene);

  // projectile + dropped-item pools
  const boltGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.45, 6); boltGeo.rotateX(Math.PI / 2);
  const boltMat = new THREE.MeshBasicMaterial({ color: 0xffd27a });
  const bolts = [];
  const oilMat = new THREE.MeshPhysicalMaterial({ color: 0x050505, metalness: 0.2, roughness: 0.05, clearcoat: 1, transparent: true, opacity: 0.92 });
  const oilGeo = new THREE.CircleGeometry(1.9, 28); oilGeo.rotateX(-Math.PI / 2);
  const mineGeo = new THREE.CylinderGeometry(0.32, 0.38, 0.14, 16);
  const mineMat = new THREE.MeshStandardMaterial({ color: 0x3d4a24, metalness: 0.6, roughness: 0.5 });
  const dropViews = [];
  function syncDrops(list) {
    while (dropViews.length < list.length) {
      const g = new THREE.Group();
      const oil = new THREE.Mesh(oilGeo, oilMat); oil.position.y = 0.015; oil.receiveShadow = true; g.add(oil);
      const mine = new THREE.Mesh(mineGeo, mineMat); mine.position.y = 0.07; mine.castShadow = true; g.add(mine);
      const led = new THREE.Mesh(new THREE.SphereGeometry(0.06), new THREE.MeshBasicMaterial({ color: 0xff0000 })); led.position.y = 0.16; g.add(led);
      scene.add(g); dropViews.push({ g, oil, mine, led });
    }
    dropViews.forEach((d, i) => {
      const x = list[i]; d.g.visible = !!x; if (!x) return;
      d.g.position.set(x[1], 0, x[2]);
      d.oil.visible = x[0] === 0; d.mine.visible = d.led.visible = x[0] === 1;
      if (x[0] === 0) d.oil.scale.setScalar(Math.min(1, x[4] / 2) * Math.min(1, (14 - x[4]) * 4 + 0.2));
      d.led.material.color.setHex(x[3] && Math.floor(cam.t * 4) % 2 ? 0xff2200 : 0x330000);
    });
  }
  function syncBolts(list) {
    while (bolts.length < list.length) { const m = new THREE.Mesh(boltGeo, boltMat); scene.add(m); bolts.push({ m, last: new THREE.Vector3() }); }
    bolts.forEach((b, i) => {
      const x = list[i]; b.m.visible = !!x; if (!x) return;
      const p = new THREE.Vector3(...x);
      if (b.last.distanceToSquared(p) > 0.0001 && b.last.distanceTo(p) < 5) b.m.lookAt(b.last.clone().lerp(p, 2)); // point along travel
      b.m.position.copy(p); b.last.copy(p);
      if (Math.random() < 0.5) fx.sparks(p, 1, 0xffaa44);
    });
  }

  // ---------- bots ----------
  const botViews = new Map();
  function setRoster(roster) {
    for (const v of botViews.values()) scene.remove(v.group);
    botViews.clear();
    for (const r of roster) { const v = buildRobot(r.design); v.id = r.id; v.name = r.design.name; scene.add(v.group); botViews.set(r.id, v); }
  }

  // ---------- camera ----------
  const cam = { yaw: 0, pitch: 0.32, dist: 7.5, mode: 'chase', focus: new THREE.Vector3(), shake: 0, t: 0 };

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    renderer.setSize(w, h, false); composer.setSize(w, h); bloom.setSize(w, h);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize); resize();

  const tmpQ = new THREE.Quaternion(), tmpV = new THREE.Vector3();
  let lastHp = new Map();

  // apply a (possibly interpolated) snapshot
  function update(snap, dt, myId, events) {
    cam.t += dt;
    if (snap) {
      // hazards
      if (A.pit) {
        const { doors, pitWallMat, pitLight } = A.pit, P = A.cfg.pit;
        doors[0].position.x = THREE.MathUtils.lerp(doors[0].position.x, snap.pit ? -P * 1.5 : -P / 2, 0.05);
        doors[1].position.x = THREE.MathUtils.lerp(doors[1].position.x, snap.pit ? P * 1.5 : P / 2, 0.05);
        doors.forEach(d => d.position.y = snap.pit ? -0.3 : -0.06);
        pitWallMat.emissiveIntensity = snap.pit ? 0.6 + Math.sin(cam.t * 4) * 0.15 : 0; pitLight.intensity = snap.pit ? 40 : 0;
      }
      if (A.hill) { const k = snap.king && botViews.get(snap.king); A.hill.glow.color.setHex(k ? k.color : 0xf2b705).multiplyScalar(k ? 1.6 + Math.sin(cam.t * 6) * 0.4 : 0.8); }
      A.saws.forEach((s, i) => { s.g.position.y = -0.9 + snap.saw[i] * 1.25; s.disc.rotation.z += dt * 30 * snap.saw[i]; s.slot.material.emissiveIntensity = 0.2 + snap.saw[i] * 1.5; });
      A.hammers.forEach((h, i) => { h.pivot.rotation.z = h.side * (-0.15 + snap.ham[i] * 1.3) * -1; });

      for (const b of snap.bots) {
        const v = botViews.get(b.id); if (!v) continue;
        v.group.position.set(b.p[0], b.p[1], b.p[2]);
        v.group.quaternion.set(b.q[0], b.q[1], b.q[2], b.q[3]);
        animateRobot(v, b, dt);
        // damage smoke / fire
        const frac = b.hp / b.mh;
        if (!b.ko && frac < 0.5 && Math.random() < (0.5 - frac) * 0.6) fx.smoke(v.group.position.clone().add(new THREE.Vector3(0, 0.8, 0)), frac < 0.2);
        if (b.ko === 'DESTROYED' && Math.random() < 0.2) fx.smoke(v.group.position.clone().add(new THREE.Vector3(0, 0.6, 0)), true);
        if (b.bu && !b.ko) fx.fire(v.group.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.8, 0.7, (Math.random() - 0.5) * 0.8)));
        if (b.st && Math.random() < 0.5) fx.sparks(v.group.position.clone().add(new THREE.Vector3(0, 0.8, 0)), 2, 0x66ccff);
        partFX(v, b);
        const prev = lastHp.get(b.id); lastHp.set(b.id, b.hp);
        if (prev != null && b.hp < prev - 0.01) v.hitFlash = 1;
      }
    }
    if (snap) { syncBolts(snap.pr || []); syncDrops(snap.dr || []); }
    for (const e of events || []) handleEvent(e, myId);
    fx.update(dt);
    // crowd bounce
    if (Math.floor(cam.t * 20) % 2 === 0) {
      const excite = 0.08 + cam.shake * 0.5;
      for (let i = 0; i < crowdN; i += 3) { const p = crowdBase[i]; m4.makeTranslation(p[0], p[1] + Math.abs(Math.sin(cam.t * 9 + i)) * excite, p[2]); crowd.setMatrixAt(i, m4); }
      crowd.instanceMatrix.needsUpdate = true;
    }
  }

  const _o = new THREE.Vector3(), _q = new THREE.Quaternion();
  function partFX(v, b) {
    v.parts.forEach((pv, i) => {
      const a = (b.pt || [])[i]; if (!(a > 0) || !pv.obj.visible) return;
      const t = v.design.parts[i].t;
      if ((t === 'flame' || t === 'thruster') && pv.muzzle) {
        pv.muzzle.getWorldPosition(_o);
        const d = new THREE.Vector3(0, 0, 1).applyQuaternion(pv.muzzle.getWorldQuaternion(_q));
        for (let k = 0; k < (t === 'flame' ? 4 : 2); k++) fx.flame(_o, t === 'thruster' ? d.clone().multiplyScalar(0.6) : d);
      } else if (t === 'magnet' && pv.turret && Math.random() < 0.3) {
        const o = new THREE.Vector3(0, 0.28, 1.2 + Math.random() * 4); pv.turret.localToWorld(o); fx.sparks(o, 1, 0xff4050);
      } else if (t === 'saw' && a > 0.6 && Math.random() < 0.1) {
        pv.obj.localToWorld(_o.set(0, 0, 1.1)); fx.sparks(_o, 1, 0xffc070);
      }
    });
  }

  function handleEvent(e, myId) {
    if (e.e === 'hit') {
      const p = new THREE.Vector3(...e.p);
      const big = e.a > 25;
      fx.sparks(p, Math.min(60, 8 + e.a * 1.2), e.k === 'spin' || e.k === 'hammer' ? 0xffd38a : 0xffaa55);
      if (big) { fx.flash(p, 0xffc070, 3); fx.debris(p, 4, 0x666a70); }
      shakeAt(p, Math.min(1, e.a / 60));
    } else if (e.e === 'spark') fx.sparks(new THREE.Vector3(...e.p), 4, 0xffb060);
    else if (e.e === 'zap') { const a = new THREE.Vector3(...e.a), b = new THREE.Vector3(...e.b); fx.lightning(a, b); fx.flash(b, 0x66ccff, 3); fx.sparks(b, 25, 0x88ddff); }
    else if (e.e === 'boom') { const p = new THREE.Vector3(...e.p); fx.explosion(p); shakeAt(p, 1); }
    else if (e.e === 'shot') { const p = new THREE.Vector3(...e.p); fx.flash(p, 0xffcc66, 1); fx.sparks(p, 6, 0xffdd88); }
    else if (e.e === 'slam') { const p = new THREE.Vector3(...e.p); fx.dust(p, 30); shakeAt(p, 0.8); }
    else if (e.e === 'ko') {
      const v = botViews.get(e.id); if (!v) return;
      if (e.reason === 'DESTROYED') { const p = new THREE.Vector3(...e.p); fx.explosion(p); fx.debris(p, 18, v.color); shakeAt(p, 1.4); v.paint.color.multiplyScalar(0.25); v.paint.emissive?.setHex(0x000000); }
    } else if (e.e === 'break') {
      const v = botViews.get(e.id); if (!v || !v.parts[e.i]) return;
      const pv = v.parts[e.i], p = new THREE.Vector3(); pv.obj.getWorldPosition(p);
      fx.debris(p, 8, 0x555555); fx.sparks(p, 30, 0xffcc66); pv.obj.visible = false;
    }
  }

  function shakeAt(p, amt) { const d = camera.position.distanceTo(p); cam.shake = Math.min(1.5, cam.shake + amt * Math.max(0, 1 - d / 30)); }

  // camera follows bot `focusId` (chase) or frames the action (tv)
  function updateCamera(snap, focusId, dt, showroom) {
    if (showroom) {
      cam.t += 0; const a = performance.now() / 6000;
      camera.position.set(6 + Math.sin(a) * 5.5, 2.2, 6 + Math.cos(a) * 5.5); camera.lookAt(6, 0.5, 6); return;
    }
    const me = snap?.bots.find(b => b.id === focusId);
    if (cam.mode === 'tv' || !me || me.ko) {
      const alive = (snap?.bots || []).filter(b => !b.ko);
      const c = new THREE.Vector3(); alive.forEach(b => c.add(new THREE.Vector3(...b.p))); if (alive.length) c.divideScalar(alive.length);
      cam.focus.lerp(c, 0.04);
      const a = performance.now() / 14000;
      camera.position.lerp(new THREE.Vector3(cam.focus.x + Math.sin(a) * 22, 17, cam.focus.z + Math.cos(a) * 22), 0.03);
      camera.lookAt(cam.focus);
    } else {
      cam.focus.lerp(tmpV.set(me.p[0], me.p[1] + 0.6, me.p[2]), 1 - Math.pow(0.0001, dt));
      const cp = Math.cos(cam.pitch);
      const want = new THREE.Vector3(cam.focus.x - Math.sin(cam.yaw) * cam.dist * cp, cam.focus.y + Math.sin(cam.pitch) * cam.dist, cam.focus.z - Math.cos(cam.yaw) * cam.dist * cp);
      want.y = Math.max(0.6, want.y);
      // keep camera inside the glass box
      want.x = THREE.MathUtils.clamp(want.x, -HALL + 0.8, HALL - 0.8); want.z = THREE.MathUtils.clamp(want.z, -HALL + 0.8, HALL - 0.8);
      camera.position.copy(want);
      camera.lookAt(cam.focus.x, cam.focus.y + 0.4, cam.focus.z);
    }
    if (cam.shake > 0.01) {
      camera.position.add(new THREE.Vector3((Math.random() - 0.5), (Math.random() - 0.5), (Math.random() - 0.5)).multiplyScalar(cam.shake * 0.35));
      cam.shake *= Math.pow(0.02, dt);
    }
  }

  // showroom: one bot on the turntable for the builder
  let showBot = null;
  function showroom(design) {
    if (showBot) scene.remove(showBot.group);
    if (!design) { showBot = null; return; }
    showBot = buildRobot(design); showBot.group.position.set(6, 0, 6); scene.add(showBot.group);
    showBot.group.updateMatrixWorld(true); showBot.group.position.y = 0.02 - new THREE.Box3().setFromObject(showBot.group).min.y;
  }
  function animateShowroom(dt) {
    if (!showBot) return;
    showBot.group.rotation.y += dt * 0.4;
    const demo = demoState(showBot.design, performance.now() / 1000);
    animateRobot(showBot, demo, dt);
  }

  function render() { composer.render(); }

  return { renderer, scene, camera, cam, setRoster, setArena, update, updateCamera, render, showroom, animateShowroom, botViews, fx, bloom };
}

// ================= procedural textures & geometry =================
function plateTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d');
  g.fillStyle = '#6c7178'; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 2500; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${Math.random() * 0.06})`; g.fillRect(Math.random() * 512, Math.random() * 512, Math.random() * 40, 1); }
  // diamond tread
  g.strokeStyle = 'rgba(255,255,255,0.10)'; g.lineWidth = 3;
  for (let y = 0; y < 512; y += 32) for (let x = (y / 32) % 2 * 16; x < 512; x += 32) { g.beginPath(); g.moveTo(x - 6, y + 6); g.lineTo(x + 6, y - 6); g.stroke(); }
  g.strokeStyle = 'rgba(0,0,0,0.6)'; g.lineWidth = 4; g.strokeRect(2, 2, 508, 508);
  g.fillStyle = 'rgba(0,0,0,0.5)'; for (const [x, y] of [[14, 14], [498, 14], [14, 498], [498, 498], [256, 14], [256, 498], [14, 256], [498, 256]]) { g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill(); }
  // scorch marks
  for (let i = 0; i < 3; i++) { const x = Math.random() * 512, y = Math.random() * 512; const gr = g.createRadialGradient(x, y, 0, x, y, 70); gr.addColorStop(0, 'rgba(0,0,0,0.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 512, 512); }
  return new THREE.CanvasTexture(c);
}
function stripeTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d');
  g.fillStyle = '#f2b705'; g.fillRect(0, 0, 256, 64); g.fillStyle = '#141414';
  for (let x = -64; x < 256; x += 48) { g.beginPath(); g.moveTo(x, 64); g.lineTo(x + 24, 64); g.lineTo(x + 88, 0); g.lineTo(x + 64, 0); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.repeat.set(10, 1); return t;
}
// ================= particle FX =================
function createFX(scene) {
  const MAX = 1500;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(MAX * 3), col = new Float32Array(MAX * 3);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const sparkTex = dotTexture(true);
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.12, map: sparkTex, vertexColors: true, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  pts.frustumCulled = false; scene.add(pts);
  const sp = []; // {p,v,c,life,max}

  const SMAX = 300;
  const sgeo = new THREE.BufferGeometry(); const spos = new Float32Array(SMAX * 3), scol = new Float32Array(SMAX * 3);
  sgeo.setAttribute('position', new THREE.BufferAttribute(spos, 3)); sgeo.setAttribute('color', new THREE.BufferAttribute(scol, 3));
  const smokePts = new THREE.Points(sgeo, new THREE.PointsMaterial({ size: 1.4, map: dotTexture(false), vertexColors: true, transparent: true, depthWrite: false, opacity: 0.55 }));
  smokePts.frustumCulled = false; scene.add(smokePts);
  const sm = [];

  // fire: soft additive blobs (flamethrower, burning robots)
  const FMAX = 600;
  const fgeo = new THREE.BufferGeometry(); const fpos = new Float32Array(FMAX * 3), fcol = new Float32Array(FMAX * 3);
  fgeo.setAttribute('position', new THREE.BufferAttribute(fpos, 3)); fgeo.setAttribute('color', new THREE.BufferAttribute(fcol, 3));
  const firePts = new THREE.Points(fgeo, new THREE.PointsMaterial({ size: 0.55, map: dotTexture(false), vertexColors: true, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  firePts.frustumCulled = false; scene.add(firePts);
  const fl = [];
  // lightning bolts
  const arcs = [];
  const arcMat = new THREE.LineBasicMaterial({ color: 0xaaddff, blending: THREE.AdditiveBlending, transparent: true });

  const lights = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xffaa55, 0, 12, 2); scene.add(l); return { l, life: 0 }; });
  const debrisList = [];
  const debrisGeo = new THREE.BoxGeometry(0.16, 0.06, 0.12);

  const api = {
    sparks(p, n, color = 0xffaa55) {
      const c = new THREE.Color(color);
      for (let i = 0; i < n && sp.length < MAX; i++) {
        const v = new THREE.Vector3((Math.random() - 0.5) * 2, Math.random() * 1.4, (Math.random() - 0.5) * 2).normalize().multiplyScalar(4 + Math.random() * 9);
        sp.push({ p: p.clone(), v, c: c.clone().multiplyScalar(1.5 + Math.random() * 2), life: 0, max: 0.25 + Math.random() * 0.5 });
      }
    },
    smoke(p, fire) {
      if (sm.length >= SMAX) return;
      sm.push({ p: p.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.4, 0, (Math.random() - 0.5) * 0.4)), v: new THREE.Vector3((Math.random() - 0.5) * 0.3, 1.2 + Math.random(), (Math.random() - 0.5) * 0.3), life: 0, max: 1.6 + Math.random(), fire });
    },
    dust(p, n) { for (let i = 0; i < n; i++) api.smoke(p.clone().add(new THREE.Vector3((Math.random() - 0.5) * 3, 0, (Math.random() - 0.5) * 3)), false); },
    flash(p, color, intensity) { const L = lights.sort((a, b) => a.life - b.life)[0]; L.l.position.copy(p).y += 0.6; L.l.color.setHex(color); L.l.intensity = 80 * intensity; L.life = 0.15; },
    flame(o, dir) {
      if (fl.length >= FMAX) return;
      const v = dir.clone().multiplyScalar(7 + Math.random() * 3).add(new THREE.Vector3((Math.random() - 0.5) * 1.6, (Math.random() - 0.2) * 1.2, (Math.random() - 0.5) * 1.6));
      fl.push({ p: o.clone(), v, life: 0, max: 0.4 + Math.random() * 0.25 });
    },
    fire(p) {
      if (fl.length >= FMAX) return;
      fl.push({ p: p.clone(), v: new THREE.Vector3((Math.random() - 0.5) * 0.5, 1.5 + Math.random(), (Math.random() - 0.5) * 0.5), life: 0, max: 0.5 + Math.random() * 0.3 });
    },
    lightning(a, b) {
      const pts = [];
      for (let i = 0; i <= 12; i++) { const t = i / 12; const p = a.clone().lerp(b, t); if (i > 0 && i < 12) p.add(new THREE.Vector3((Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5)); pts.push(p); }
      for (let k = 0; k < 2; k++) {
        const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts.map(p => p.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.15, (Math.random() - 0.5) * 0.15, 0)))), arcMat);
        scene.add(line); arcs.push({ line, life: 0.22 });
      }
    },
    explosion(p) {
      api.flash(p, 0xff7722, 6); api.sparks(p, 140, 0xff9933);
      for (let i = 0; i < 25; i++) api.smoke(p, i % 3 === 0);
    },
    debris(p, n, color) {
      const mat = new THREE.MeshStandardMaterial({ color, metalness: 0.8, roughness: 0.4 });
      for (let i = 0; i < n; i++) {
        const m = new THREE.Mesh(debrisGeo, mat); m.position.copy(p); m.castShadow = true; scene.add(m);
        debrisList.push({ m, v: new THREE.Vector3((Math.random() - 0.5) * 8, 3 + Math.random() * 6, (Math.random() - 0.5) * 8), w: new THREE.Vector3(Math.random() * 10, Math.random() * 10, 0), life: 0 });
      }
      while (debrisList.length > 120) scene.remove(debrisList.shift().m);
    },
    update(dt) {
      let n = 0;
      for (let i = sp.length - 1; i >= 0; i--) {
        const s = sp[i]; s.life += dt; if (s.life > s.max) { sp.splice(i, 1); continue; }
        s.v.y -= 18 * dt; s.p.addScaledVector(s.v, dt); if (s.p.y < 0.02 && s.v.y < 0) { s.p.y = 0.02; s.v.y *= -0.35; s.v.x *= 0.6; s.v.z *= 0.6; }
      }
      for (const s of sp) { const k = 1 - s.life / s.max; pos.set([s.p.x, s.p.y, s.p.z], n * 3); col.set([s.c.r * k, s.c.g * k * k, s.c.b * k * k * k], n * 3); n++; }
      geo.setDrawRange(0, n); geo.attributes.position.needsUpdate = geo.attributes.color.needsUpdate = true;

      let m = 0;
      for (let i = sm.length - 1; i >= 0; i--) { const s = sm[i]; s.life += dt; if (s.life > s.max) { sm.splice(i, 1); continue; } s.p.addScaledVector(s.v, dt); s.v.multiplyScalar(0.985); }
      for (const s of sm) {
        const k = s.life / s.max; spos.set([s.p.x, s.p.y, s.p.z], m * 3);
        if (s.fire && k < 0.3) scol.set([1.0, 0.45, 0.1], m * 3); else { const g = 0.12 + 0.18 * (1 - k); scol.set([g, g, g], m * 3); }
        m++;
      }
      sgeo.setDrawRange(0, m); sgeo.attributes.position.needsUpdate = sgeo.attributes.color.needsUpdate = true;

      let fn = 0;
      for (let i = fl.length - 1; i >= 0; i--) { const q = fl[i]; q.life += dt; if (q.life > q.max) { fl.splice(i, 1); continue; } q.p.addScaledVector(q.v, dt); q.v.multiplyScalar(0.93); q.v.y += 3 * dt; }
      for (const q of fl) { const k = q.life / q.max; fpos.set([q.p.x, q.p.y, q.p.z], fn * 3); fcol.set([1.6 * (1 - k * 0.5), 0.75 * (1 - k), 0.25 * (1 - k) * (1 - k)], fn * 3); fn++; }
      fgeo.setDrawRange(0, fn); fgeo.attributes.position.needsUpdate = fgeo.attributes.color.needsUpdate = true;
      for (let i = arcs.length - 1; i >= 0; i--) { const a = arcs[i]; a.life -= dt; if (a.life <= 0) { scene.remove(a.line); a.line.geometry.dispose(); arcs.splice(i, 1); } }
      for (const L of lights) { L.life -= dt; L.l.intensity = L.life > 0 ? L.l.intensity * 0.8 : 0; }
      for (const d of debrisList) {
        d.life += dt; if (d.m.position.y > 0.03 || d.v.y > 0) { d.v.y -= 20 * dt; d.m.position.addScaledVector(d.v, dt); d.m.rotation.x += d.w.x * dt; d.m.rotation.y += d.w.y * dt; }
        if (d.m.position.y < 0.03) { d.m.position.y = 0.03; d.v.multiplyScalar(0.4); d.v.y = Math.abs(d.v.y) > 1 ? -d.v.y * 0.3 : 0; }
      }
    },
  };
  return api;
}
function dotTexture(hard) {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(hard ? 0.25 : 0.4, `rgba(255,255,255,${hard ? 0.8 : 0.5})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
}
