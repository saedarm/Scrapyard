# Scrapyard: Robot Arena

A browser remake of Robot Arena 2. Build robots part by part in the Bot Lab, then fight house bots offline or friends online in a hazard arena. Three.js for graphics, Rapier for physics, and the same simulation code runs in the browser and on a Node server.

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

Your robots live in a library on the main menu. Pick one and hit **Open Bot Lab**, or start a new one from a blank chassis or any of the 10 templates.

**Building:**

- **Drag a part** from the palette on the left onto any face of the chassis: front, back, left, right, top or bottom. It snaps to a 5 cm grid. The ghost turns red if the part overlaps another one or can't mount on that face, and the hint bar says why.
- **Mirror** (on by default, M to toggle) places, moves, resizes and deletes parts in left/right pairs.
- **Click** a part to select it. **Drag** it to move it. **R** rotates top-mounted parts, **Del** deletes, **Ctrl+Z / Ctrl+Y** undo and redo.
- **Selected part panel:** size (70% to 140%; bigger means heavier, tougher and harder-hitting) and which key fires it.
- **Chassis:** width, length and height sliders, armor type (aluminum, titanium, steel) and weight class (light 150 kg, middle 250 kg, heavy 350 kg). Changing the chassis keeps your parts.
- **Stats** update live: weight against the class limit, top speed, armor, power, rotor and hover lift. Warnings tell you if the robot can't move, can't fly, only drives on one side, or is overweight.
- **Test drive** drops you into the arena alone to try it. Esc brings you back to the lab.
- **Share code** gives you a text code for the robot. A friend pastes it into **Import**.

**Parts (30):**

| Category | Parts |
|---|---|
| Drive | Small, standard, big and spiked wheels; tank treads; hover pads |
| Flight | Rotors (75 kg lift each, Space to climb), jet thrusters (Shift, push away from the nozzle) |
| Weapons | Bar spinner (top-mount it to hit all around), drum, vertical disc, buzz saw, hammer, hatchet, flipper, forklift, crusher jaws, pneumatic lance |
| Gadgets | Flamethrower, tesla coil, bolt launcher, electromagnet (turrets that aim where you look), top flail, oil dumper, mine dropper |
| Armor | Armor plates, wedge plates, ram spikes |
| Power | Batteries (more energy for gadgets, rotors, hover pads and jets) |

**What placement changes:**

- Every part is its own physical piece with its own weight and health.
- **Wheels:** each one pushes from where you mount it. Lose the wheels on one side and you drive in circles. Wheels bigger than half the chassis height let you drive upside down.
- **Rotors:** only lift what their capacity allows. Their position decides how the robot balances in the air.
- **Hover pads:** you need three or more to float.
- **Jet thrusters:** push opposite to where the nozzle points. On the back they push you forward; on the bottom they make you jump.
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

## The arena

You win by destroying them, pushing them into the pit, or leaving them unable to move for 10 seconds (flipped, wheels gone, out of power in the air). If time runs out (3 minutes), the judges pick the robot with the most damage dealt plus remaining health.

**Hazards:**
- The center pit opens at 0:45.
- Four floor saws pop up on a cycle.
- Two wall hammers slam the pads on the east and west walls.
- Spike strips line the north and south walls.
- A ceiling keeps flyers in the box.

## How it's built

```
shared/   parts.js (parts catalog, design format, placement math, stats, validation, templates)
          sim.js (match simulation), ai.js (house bots), config.js (match rules)
client/   index.html (UI), main.js (menus, game loop, input, HUD, netcode), lab.js (Bot Lab editor)
          models.js (3D model for every part), render.js (arena, effects, camera), audio.js (synthesized sound)
server/   server.js (static files + WebSocket rooms, authoritative 60 Hz sim, 30 Hz snapshots)
test/     parts-test.js (templates: weight, overlaps), sim-test.js (drive/fly/hover checks + matches), net-test.js (two fake clients)
```

- **Shared placement math:** the lab, the physics and the 3D models all use `partFrame()` in `shared/parts.js` to turn "part X on face Y at (u, v)" into a position and rotation. What you see in the lab is exactly what collides in the arena.
- **Physics:** each robot is one Rapier rigid body. The chassis and every part are attached to it as colliders with real mass, so the center of mass follows your build.
  - Wheels push wherever they touch the ground. Rotors push up at each rotor.
  - A gyro keeps flyers and hovercraft level.
  - Weapon hits use reach zones in front of each weapon, with capped impulses so nothing launches into orbit.
- **Netcode:** the server owns the simulation. Clients send inputs 30 times a second and draw everything about 110 ms behind the server, interpolating between snapshots. Designs are validated on the server (weight limit, part count, mount faces). There's no client-side prediction yet, so your own robot lags by your ping online. Offline has no lag.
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

1. **Client-side prediction** for your own robot online.
2. **Real jointed weapons:** hammers, flippers and spinners on motorized joints instead of reach zones.
3. **Free chassis shapes:** draw the outline on a grid like RA2 (wedge noses, angled sides).
4. **More arenas:** tabletop (push them off the edge), King of the Hill.
5. **Binary snapshots** instead of JSON.
