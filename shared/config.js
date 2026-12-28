// Match rules + misc. The parts catalog and robot designs live in parts.js.
export const COLORS = ['#e8402a', '#2a8be8', '#f2c230', '#36c46b', '#b04ae8', '#f08a24', '#e8e8e8', '#2ad6d0', '#ff6a00', '#9aa0a8'];
export const MATCH_TIME = 180;      // seconds
export const PIT_OPEN_AT = 45;      // seconds into match
export const FLIP_KO_TIME = 10;     // seconds unable to move = immobilized
export const HILL_WIN = 45;         // seconds of sole control that win King of the Hill

// half: half-width of the floor. walls: false means robots can fall off the edge.
export const ARENAS = {
  scrapyard: { name: 'Scrapyard', desc: 'Pit, floor saws, wall hammers and spikes', half: 20, spawn: 13, walls: true, pit: 3.2, spikes: true,
    saws: [[0, -10], [10, 0], [0, 10], [-10, 0]], hammers: [{ x: -17.8, z: 0 }, { x: 17.8, z: 0 }] },
  tabletop: { name: 'Tabletop', desc: 'No walls. Shove them off the edge', half: 11, spawn: 7.5, walls: false, pit: 0, spikes: false, saws: [], hammers: [] },
  hill: { name: 'King of the Hill', desc: `Hold the hill alone for ${HILL_WIN} seconds`, half: 20, spawn: 13, walls: true, pit: 0, spikes: false,
    saws: [[-11, -11], [11, -11], [11, 11], [-11, 11]], hammers: [], hill: { half: 3, h: 0.5, ramp: 3 } },
};
export const BOT_NAMES = ['Gearbox Gary', 'Toaster Supreme', 'Mr. Clanky', 'Rust Bucket', 'Sir Sparks', 'Dent Maker', 'The Accountant', 'Lugnut Larry', 'Wobblebot', 'Big Lou', 'Hot Pocket', 'Forklift Phil'];
