# Scrapyard: Robot Arena

A browser remake of Robot Arena 2. Build robots part by part in the Bot Lab, then fight house bots offline or friends online in three arenas. Three.js for graphics, Rapier for physics, and the same simulation code runs in the browser and on a Node server.

## Run it

**Windows:** double-click `start.bat`. It installs packages the first time, starts the server and opens http://localhost:8080.

**Anywhere else:**

```
npm install
npm start
```

Then open http://localhost:8080. Friends on your network can join at `http://<your-ip>:8080`. Type the same room code and the first person in is the host.

Offline mode needs no server. The page runs the whole match in the browser.

## The Bot Lab

Your robots live in a library on the main menu. Pick one and hit **Open Bot Lab**, or start a new one from a blank chassis or any of the 11 templates.

**Building:**

- **Drag a part** from the palette on the left onto any face of the chassis: front, back, left, right, top or bottom. It snaps to a 5 cm grid. The ghost turns red if the part overlaps another one or can't mount on that face, and the hint bar says why.
- **Mirror** (on by default, M to toggle) places, moves, resizes and deletes parts in left/right pairs.
- **Click** a part to select it. **Drag** it to move it. **R** rotates top-mounted parts, **Del** deletes, **Ctrl+Z / Ctrl+Y** undo and redo.
- **Selected part panel:** size (70% to 140%; bigger means heavier, tougher and harder-hitting) and which key fires it.
- **Chassis:** width, length and height sliders, armor type (aluminum, titanium, steel) and weight class (light 150 kg, middle 250 kg, heavy 350 kg). Changing the chassis keeps your parts.
- **Outline:** pick a shape (arrow, hex, taper, fantail, dart) or draw your own in the top-view editor. Drag a corner to move it, click to add one, push it inside the outline to remove it. Left and right always match, and dents get smoothed out because the physics needs a convex shape. Parts on an angled side point straight out from it.
- **Wedge nose:** slopes the top of the front end back.
- **Stats** update live: weight against the class limit, top speed, armor, power, rotor and hover lift. Warnings tell you if the robot can't move, can't fly, only drives on one side, or is overweight.
- **Test drive** drops you into the arena alone to try it. Esc brings you back to the lab.
- **Share code** gives you a text code for the robot. A friend pastes it into **Import**.

**Parts (30):**

| Category | Parts |
|---|---|
| Drive | Small, standard, big and spiked wheels; tank treads; hover pads |
| Flight | Rotors (75 kg lift each, Space to climb), jet thrusters (Shift, push away from the nozzle) |
| Weapons | Bar spinner (top-mount it and it becomes a long bar that hits all around), drum, vertical disc, buzz saw, hammer, hatchet, flipper, forklift, crusher jaws, pneumatic lance |
| Gadgets | Flamethrower, tesla coil, bolt launcher, electromagnet (turrets that aim where you look), top flail, oil dumper, mine dropper |
| Armor | Armor plates, wedge plates, ram spikes |
| Power | Batteries (more energy for gadgets, rotors, hover pads and jets) |

**What placement changes:**

- Every part is its own physical piece with its own weight and health.
- **Wheels:** each one pushes from where you mount it. Lose the wheels on one side and you drive in circles. Wheels bigger than half the chassis height let you drive upside down.
- **Rotors:** only lift what their capacity allows. Their position decides how the robot balances in the air.
- **Hover pads:** you need three or more to float.
- **Jet thrusters:** push opposite to where the nozzle points. On the back they push you forward; on the bottom they make you jump.
- **Spinners, drums and discs:** each hit spends the blade's speed and kicks you back too. Give it a moment to spin up again.
- **Flippers and forklifts:** the plate has to be under the other robot, so mount it low and drive in before you fire. A flipper launch also gets you credit for the landing. The forklift stays up while you hold the key.
- **Wedges and spikes:** make rams from that side hit harder.
- **Armor plates:** soak hits on their side.
- **Damage:** a hit lands on the nearest part and the chassis (the control board) takes the rest. Parts break off when their health runs out. Chassis at zero means destroyed.

## Controls

| Key | Action |
|---|---|
| W / S | Throttle |
| Mouse | Aim. The robot turns toward where the camera faces (turn off in the pause menu for tank steering) |
| A / D | Turn manually |
| Left click, Right click, Q, E | Whatever parts you bound to them in the lab ("Always on" parts run by themselves) |
| Space | Climb (robots with rotors) or self-right (everyone else) |
| X | Self-right |
| Shift | Jets if you have thrusters, otherwise motor boost |
| C | Chase cam / TV cam |
| V | Free look |
| Mouse wheel | Camera distance |
| M | Mute |
| Esc | Pause menu |

The HUD lists your robot's own bindings in the bottom-right corner.

## The arenas

You win by destroying the others, getting them out of the arena, or leaving them unable to move for 10 seconds (flipped, wheels gone, out of power in the air). If time runs out (3 minutes), the judges pick the robot with the most damage dealt plus remaining health.

- **Scrapyard:** the center pit opens at 0:45. Four floor saws pop up on a cycle, two wall hammers slam the pads on the east and west walls, and spike strips line the north and south walls.
- **Tabletop:** a small platform with no walls and no hazards. Shove them off the edge. Flyers get 4 seconds past the edge before they're out.
- **King of the Hill:** hold the ramped platform in the middle, alone, for 45 seconds in total. If nobody gets there, the longest time on the hill wins. Floor saws in the corners.

All three have a ceiling to keep flyers in. Online, the host picks the arena.

## How it's built

```
shared/   parts.js (parts catalog, chassis shapes, joints, placement math, stats, validation, templates)
          sim.js (match simulation), ai.js (house bots), config.js (match rules, arenas), net.js (binary snapshots)
client/   index.html (UI), main.js (menus, game loop, input, HUD, netcode), predict.js (online prediction)
          lab.js (Bot Lab editor), models.js (3D model for every part), render.js (arenas, effects, camera), audio.js (synthesized sound)
server/   server.js (static files + WebSocket rooms, authoritative 60 Hz sim, 30 Hz snapshots)
test/     parts-test.js (templates, mirroring, chassis shapes), sim-test.js (driving, every jointed weapon, arena rules, matches)
          net-test.js (snapshot round trips, prediction under lag, two clients against a real server)
```

Run the tests with `npm test`. They start their own server on a free port.

- **Shared placement math:** the lab, the physics and the 3D models all use `partFrame()` in `shared/parts.js` to turn "part X on face Y at (u, v)" into a position and rotation. What you see in the lab is exactly what collides in the arena.
- **Physics:** each robot is a Rapier rigid body with the chassis and every part attached as colliders with real mass, so the center of mass follows your build.
  - Wheels push wherever they touch the ground. Rotors push up at each rotor.
  - A gyro keeps flyers and hovercraft level.
  - Spinners, drums, discs, hammers, hatchets, flippers and forklifts are separate bodies on motorized joints (`JOINTS` in `shared/parts.js`). Hits come from what they actually touch.
  - Hammers and flippers push with their motors. A spinner hit hands the blade's momentum to the target and the same kick back to you, with a cap so nothing launches into orbit.
  - Blades have more inertia than their weight suggests, and they pass through the floor and walls. Both are there to keep fights fun.
  - Saws, crushers and lances still use reach zones.
- **Netcode:** the server owns the simulation. Designs are validated there too (weight limit, part count, mount faces).
  - **Prediction:** your own robot runs in a local copy of the sim, so it responds right away. Each snapshot says which of your inputs it includes; the client jumps to that state, replays the rest and blends out any difference. Only driving is predicted. Weapons, damage and self-righting wait for the server.
  - **Everyone else** is drawn about 110 ms behind, interpolated between snapshots.
  - **Snapshots** are packed binary, about a fifth of the size of the same data as JSON. If you change the layout in `shared/net.js`, bump `PROTOCOL` so old pages get told to reload.
- **Graphics:**
  - PBR materials with an environment map, ACES tone mapping, shadows, MSAA and bloom.
  - Particles for sparks, smoke, flames, lightning arcs and debris, plus screen shake.
  - An instanced crowd.
  - Everything is procedural: no texture or model files.

Debug: in the browser console during an offline match, `scrapyard.ff(600)` fast-forwards 10 seconds with your robot on autopilot.

## Deploy to Fly.io

```
fly launch --no-deploy     # pick a unique app name; it reads fly.toml and the Dockerfile
fly deploy
```

Then open `https://<app>.fly.dev`. The page connects to the server it was loaded from. If you play from a different page (like the hosted Claude artifact), type `<app>.fly.dev` into the server box.

The machine suspends when nobody is connected and wakes in under a second. A shared-cpu-1x 512 MB machine is about $3.69/month while running.

## Next steps

1. **Jointed saw arms, crushers and lances**, the last weapons on reach zones.
2. **Weapon prediction** online, so firing feels as quick as driving.
3. **Broken weapons that stay in the arena** as physical debris.
