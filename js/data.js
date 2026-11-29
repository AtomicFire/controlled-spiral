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

// Races. Any trait left out takes the value in RACE_DEFAULTS:
//   rate = population growth, econ = resources, atk = weapon damage, mine = mineral output,
//   spd = ship speed, cloak = extra stealth per ship, scanR = planetary scanner range,
//   def = defense strength, tol = habitability penalty (lower = more worlds suit you),
//   t0 = starting tech levels, startDef = defenses on the homeworld at the start.
const RACE_DEFAULTS = { rate: 0.13, econ: 1, atk: 1, mine: 1, spd: 1, cloak: 0, scanR: 1, def: 1, tol: 1, t0: {}, startDef: 0 };
const RACES = [
  { n: 'Hyper Expander', rate: 0.2, note: 'Population grows much faster.' },
  { n: 'War Monger', rate: 0.1, atk: 1.25, t0: { w: 1 }, note: 'Weapons hit 25% harder; starts at Weapons 1. Slower growth.' },
  { n: 'Jack of All Trades', econ: 1.15, note: '15% more resources from every world.' },
  { n: 'Shadow Syndicate', cloak: 0.1, t0: { c: 2 }, note: 'Starts at Electronic warfare 2 (cloaks and jammers); every ship +10% stealth.' },
  { n: 'Far Seers', scanR: 1.25, t0: { s: 3 }, note: 'Starts at Scanners 3 (Deep-space scanners); planetary scanners reach 25% further.' },
  { n: 'Void Nomads', spd: 1.2, t0: { p: 2 }, note: 'Starts at Propulsion 2 (ion drives); ships 20% faster.' },
  { n: 'Iron Bastion', def: 1.5, t0: { a: 2 }, startDef: 4, note: 'Starts at Armor 2 with 4 defenses; defenses 50% stronger.' },
  { n: 'Deep Miners', mine: 1.4, note: 'Mines extract 40% more minerals.' },
  { n: 'Adaptives', tol: 0.5, rate: 0.1, note: 'Habitability penalties halved, so many more worlds suit you. Slower growth.' },
].map(r => ({ ...RACE_DEFAULTS, ...r }));

// Planetary defenses. A world's defenses all use the best type your tech allows, so they
// upgrade as you research. Strength also grows with Weapons (attack) and Armor (hp) levels.
const DEFS = [
  { n: 'Flak battery', req: {}, atk: 5, hp: 25 },
  { n: 'Missile silo', req: { w: 2 }, atk: 10, hp: 35 },
  { n: 'Shielded battery', req: { w: 3, a: 2 }, atk: 14, hp: 60 },
  { n: 'Plasma fortress', req: { w: 5, a: 4 }, atk: 24, hp: 90 },
];
const DEF_COST = [10, 4, 2, 1];

// Research field descriptions, shown on the Research tab.
const FLD_INFO = {
  w: 'Weapon damage +12% per level, for ships and defenses. Unlocks missiles, railguns and stronger defenses.',
  p: 'Engine thrust +10% per level, so ships are faster. Unlocks the ion drive.',
  a: 'Ship and defense armor +12% per level. Unlocks shields and tougher defenses.',
  e: 'Resource output +8% per level on every world.',
  s: 'Planetary scanner range +5% and fleet scanner range +25 ly per level, and each level cuts enemy stealth by 5%. Unlocks better planetary scanners; from level 3, fleets with scanners survey worlds from a distance.',
  c: 'Cloak modules give +4% more stealth per level. Unlocks jammers (level 1) and cloaks (level 2).',
};

// Fleet scanner modes. Passive scanning sees less far but doesn't give the fleet away;
// active scanning sees further but makes the fleet easier for enemies to spot.
const PASSIVE_SCAN = 0.6; // passive range = this x active range
const ACTIVE_EXPOSURE = 1.5; // enemies spot an actively scanning fleet from this much further

// Scrapping returns this share of a ship's cost to the world that dismantles it.
const SCRAP_RETURN = 0.8;
// Colony ships take their colonists from the building world, which must keep at least this many (k).
const MIN_POP_LEFT = 20;
// Fleets in deep space this close together (ly) are in the same place: they can merge, or fight.
const SAME_PLACE = 15;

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
