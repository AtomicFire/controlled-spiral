// Game data: hulls, parts, scanners, races, names and other constants.
// Costs are always [industry, iron, boron, germanium].

const $ = s => document.querySelector(s);
const R = Math.random;
const rr = (a, b) => a + Math.floor(R() * (b - a)); // random integer in [a, b)

// Hulls: n = name, s = slots, c = cost, hp = base armor. Mass (m) is added below.
const HULLS = [
  { n: 'Scout', s: 2, c: [3, 2, 0, 1], hp: 15 },
  { n: 'Frigate', s: 4, c: [8, 6, 2, 2], hp: 40 },
  { n: 'Cruiser', s: 6, c: [15, 12, 5, 4], hp: 90 },
  { n: 'Colony hull', s: 3, c: [10, 4, 0, 6], hp: 25 },
];
HULLS.forEach((h, i) => (h.m = [10, 30, 70, 25][i]));

// Ship parts. req = minimum tech levels needed (w/p/a/e/s, see FLD).
const PARTS = {
  none: { n: 'Empty', c: [0, 0, 0, 0] },
  eng: { n: 'Engine (thrust 40, mass 5)', c: [2, 1, 0, 0] },
  ion: { n: 'Ion drive (thrust 100, mass 8)', c: [6, 2, 0, 2], req: { p: 2 } },
  beam: { n: 'Beam (10 dmg)', c: [3, 0, 1, 0] },
  mis: { n: 'Missile (14 dmg)', c: [4, 0, 3, 0], req: { w: 1 } },
  rail: { n: 'Railgun (22 dmg)', c: [8, 3, 4, 2], req: { w: 3 } },
  arm: { n: 'Armor (+25 hp)', c: [2, 2, 0, 0] },
  shd: { n: 'Shield (-10% beam dmg)', c: [4, 0, 0, 3], req: { a: 2 } },
  jam: { n: 'Jammer (-12% missile dmg, hides fleet details, but noisy)', c: [4, 0, 0, 4], req: { c: 1 } },
  cloak: { n: 'Cloak (stealth, mass 3)', c: [3, 0, 1, 3], req: { c: 2 } },
  col: { n: 'Colonists (25k)', c: [4, 1, 0, 2] },
  scan: { n: 'Scanner (stacks range, mass 2)', c: [2, 0, 0, 1] },
};

// Part masses, engine thrust, and the "full detail" fraction of each planetary scanner level.
const PM = { eng: 5, ion: 8, beam: 4, mis: 4, rail: 9, arm: 8, shd: 5, jam: 3, cloak: 3, col: 6, scan: 2 };
const TH = { eng: 40, ion: 100 };
const SF = [0, 0.4, 0.5, 1, 1];

const KEY =
  '<span class=mu>Key: </span><span class=r0>industry</span>/<span class=r1>iron</span>/' +
  '<span class=r2>boron</span>/<span class=r3>germanium</span>';

// 8x8 pixel silhouettes for each hull, used by icon() in ui.js.
const SHAPES = [
  ['...##...', '...##...', '..####..', '..####..', '.######.', '.######.', '..#..#..', '........'],
  ['..####..', '.######.', '########', '########', '########', '.######.', '..#..#..', '........'],
  ['...##...', '..####..', '.######.', '########', '########', '########', '##.##.##', '#......#'],
  ['..####..', '.######.', '########', '########', '########', '########', '.######.', '..####..'],
];

// Icon colour for each part.
const PCOL = {
  eng: '#f6ad55', ion: '#fc6f8f', beam: '#e5604d', mis: '#ff9f43', rail: '#d63031',
  arm: '#b2bec3', shd: '#74b9ff', jam: '#a29bfe', cloak: '#e84393', col: '#58d68d', scan: '#4fd1c5',
};

// Stealth and jamming tuning (see shipStealth / detFleet in state.js).
const CLOAK_BASE = 0.3; // stealth per cloak module at Electronic warfare level 0...
const CLOAK_PER_TECH = 0.04; // ...plus this much per level
const CLOAK_MAX = 0.85; // a ship's stealth can't exceed this
const CLOAK_SCAN_COUNTER = 0.05; // each of the viewer's Scanners levels cuts enemy stealth by this
const NOISE_PER_JAMMER = 0.25; // average jammers per ship x this = how much closer you must be to identify
const NOISE_MAX = 0.8;
const NOISE_RANGE = 120; // jamming fleets are heard this far (ly) from any of your worlds or fleets...
const NOISE_RANGE_PER_JAMMER = 60; // ...plus this x sqrt(total jammers), scanners or not

// Planetary scanners by level (index 0 unused). r = range in ly, req = Scanners tech needed.
const SCN = [
  0,
  { n: 'Basic', r: 90, c: [0, 0, 0, 0] },
  { n: 'Long-range', r: 150, c: [20, 0, 0, 5], req: 1 },
  { n: 'Deep-space', r: 240, c: [40, 0, 0, 10], req: 3 },
  { n: 'Penetrating', r: 330, c: [70, 0, 5, 20], req: 5 },
];

// Races: rate = population growth, econ = resource multiplier, atk = weapon multiplier.
const RACES = [
  { n: 'Hyper Expander', rate: 0.2, econ: 1, atk: 1, note: 'Fastest population growth' },
  { n: 'War Monger', rate: 0.1, econ: 1, atk: 1.25, note: 'Weapons hit 25% harder' },
  { n: 'Jack of All Trades', rate: 0.13, econ: 1.15, atk: 1, note: '15% more resources' },
];

// Player names and colours (player 0 is you), and research field names.
const NAMEP = ['You', 'Crimson League', 'Amber Pact'];
const COL = ['--p0', '--p1', '--p2'];
const FLD = { w: 'Weapons', p: 'Propulsion', a: 'Armor', e: 'Economy', s: 'Scanners', c: 'Electronic warfare' };

// Star counts the player can choose from on the start screen. Raise MAX_STARS freely:
// the galaxy grows to fit, and star names are generated (see names.js).
const MIN_STARS = 24;
const MAX_STARS = 100;
const DEFAULT_STARS = 72;

// Per-game galaxy settings, set by setGalaxySize: number of stars, map size in ly (scaled
// so star density stays the same whatever the count), and worlds needed to win (half).
let NPL, GW, GH, WIN;
function setGalaxySize(n) {
  const k = Math.sqrt(n / 72); // 72 stars = 1600 x 1060 ly
  NPL = n;
  GW = Math.round(1600 * k);
  GH = Math.round(1060 * k);
  WIN = Math.ceil(n / 2);
}
setGalaxySize(DEFAULT_STARS);
