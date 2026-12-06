// Game data: resources, hulls, parts, scanners, races, defenses and other constants.
// Costs are always [goods, transition metals, noble metals, light elements].

const $ = s => document.querySelector(s);
// Random numbers. Normally Math.random; while a new game builds its galaxy, a generator seeded
// from the game's seed instead (see newGame), so the same seed always makes the same galaxy.
let RNG = Math.random;
const R = () => RNG();
const rr = (a, b) => a + Math.floor(R() * (b - a)); // random integer in [a, b)
// A seeded generator (mulberry32) from a seed string.
function seededRNG(seed) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// A short random seed for a new game, e.g. "K7Q2MX" (no easily confused letters).
const SEED_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newSeed = () => [...Array(6)].map(() => SEED_CHARS[Math.floor(Math.random() * SEED_CHARS.length)]).join('');

// Resources. Goods are made each turn by population and factories (and factories refine surplus
// minerals into more goods); the three minerals are mined into each world's stockpile.
const RES = ['Manufactured goods', 'Transition metals', 'Noble metals', 'Light elements'];
const RES_SHORT = ['goods', 'transition', 'noble', 'light'];
const MINERALS = 'transition/noble/light';

// World types, from a world's temperature and gravity (the first match wins), each with its own
// spread of mineral concentrations [lo, hi] for transition metals, noble metals and light
// elements. Noble metals are scarce everywhere, but `rich` is the chance of a rich deposit
// (RICH_NOBLE). Minerals never run out.
const WORLD_TYPES = [
  { n: 'Volcanic', test: (t, g) => t >= 66 && g >= 50, c: [[55, 90], [10, 25], [10, 30]], rich: 0.25, d: 'hot and dense: rich in metals, poor in light elements' },
  { n: 'Desert', test: t => t >= 66, c: [[45, 80], [5, 20], [5, 25]], rich: 0.1, d: 'hot and dry: metals, little else' },
  { n: 'Ice giant', test: (t, g) => t < 34 && g >= 50, c: [[10, 30], [5, 15], [75, 100]], rich: 0.05, d: 'cold and massive: a store of light elements' },
  { n: 'Ice', test: t => t < 34, c: [[15, 40], [5, 15], [60, 95]], rich: 0.05, d: 'frozen: plenty of light elements, few metals' },
  { n: 'Iron', test: (t, g) => g >= 60, c: [[70, 100], [10, 25], [15, 35]], rich: 0.2, d: 'dense metal core: the best metals' },
  { n: 'Terran', test: () => true, c: [[35, 65], [5, 20], [35, 65]], rich: 0.08, d: 'temperate: a balanced mix' },
];
const RICH_NOBLE = [55, 95];
// Homeworlds get at least this much of each mineral, so no race starts crippled.
const HOME_MINERALS = [50, 30, 50];
const worldType = (t, g) => WORLD_TYPES.find(W => W.test(t, g));

// Starports: a world with one shares a mineral pool with every other starport world in the same
// continuous patch of its owner's territory (see rebuildPools). Minerals only; goods stay put.
const PORT_COST = [45, 0, 0, 0]; // goods only, so even a new colony with no minerals can build one
// Light elements used per unit of fuel when a fleet refuels at one of your worlds (a unit is what
// a Scout burns in a month). Fleets refuel only as far as the world's light elements allow.
const FUEL_LIGHT = 0.4;

// Refining: each factory turns up to REFINE_PER_FAC minerals a turn into REFINE_GOODS goods each,
// taken only from stockpiles above REFINE_RESERVE and above what the queues need (so
// construction isn't starved).
const REFINE_PER_FAC = 0.4;
const REFINE_GOODS = 1.5;
const REFINE_RESERVE = 50;

// Hulls: n = name, s = slots, c = cost, hp = base armor, m = mass, req = tech needed.
// The colony hull is sturdy (armor x1.5) but a poor gun platform (weapons x0.5).
// cp = command points each ship uses (colony hulls are exempt); see CP_BASE below.
// fuel = units of fuel the hull burns a month away from your worlds (it carries FUEL_MONTHS of it).
const HULLS = [
  { n: 'Scout', s: 3, c: [4, 4, 0, 1], hp: 15, m: 10, cp: 1, fuel: 1 },
  { n: 'Frigate', s: 5, c: [9, 9, 1, 2], hp: 40, m: 30, cp: 2, fuel: 2 },
  { n: 'Cruiser', s: 7, c: [18, 17, 1, 4], hp: 90, m: 70, cp: 4, fuel: 4 },
  { n: 'Colony hull', s: 4, c: [11, 7, 0, 4], hp: 25, m: 25, armorX: 1.5, weaponX: 0.5, cp: 0, fuel: 1 },
  { n: 'Battleship', s: 10, c: [32, 30, 2, 7], hp: 200, m: 140, req: { a: 4 }, cp: 8, fuel: 8 },
  { n: 'Dreadnought', s: 13, c: [56, 54, 3, 12], hp: 380, m: 230, req: { a: 7, p: 5 }, cp: 14, fuel: 14 },
];
// Hull indexes from smallest to largest, for listing designs.
const HULL_ORDER = [0, 3, 1, 2, 4, 5];

// Fleet command: a player's ships may use at most CP_BASE command points, plus CP_PER_WORLD per
// world held, plus 1 per CP_FACTORIES factories, plus CP_PER_LEVEL per Logistics level (see
// cpCap in state.js). A ship that would go over the limit waits in the queue.
const CP_BASE = 20;
const CP_PER_WORLD = 3;
const CP_FACTORIES = 20; // factories (across all your worlds) per extra command point
const CP_PER_LEVEL = 10;

// Game pace. The base pace is slow: ship speed, population growth and research are divided by
// SLOW. The start screen has a multiplier for each (G.speed), e.g. to test at a fast pace.
const SLOW = 4;
const SPEED_DEFAULT = { ship: 1, growth: 1, research: 1 };

// Damage: ships keep damage after a battle until they are idle at one of their owner's worlds,
// where REPAIR_RATE of their full armor is repaired each turn.
const REPAIR_RATE = 0.25;

// Ground invasion: landed colonists fight the population over several turns. Each turn the
// defenders kill GROUND_DEF x their population of troops (k), the troops kill GROUND_ATK x
// troops of the population, and each defense kills GROUND_PER_DEF troops.
const GROUND_DEF = 0.12;
const GROUND_ATK = 0.25;
const GROUND_PER_DEF = 4;

// Research: FOCUS_DEFAULT % of research goes to the chosen field, the rest is shared equally.
const FOCUS_DEFAULT = 70;

// Class names for the computer players' ship designs (so intelligence on a class tells you what
// it is, rather than just the hull).
const CLASS_NAMES = [
  'Hornet', 'Lance', 'Warden', 'Viper', 'Talon', 'Bastion', 'Corsair', 'Halberd', 'Wraith', 'Sabre',
  'Aegis', 'Marauder', 'Sentinel', 'Harrier', 'Basilisk', 'Tempest', 'Paladin', 'Reaver', 'Kestrel', 'Onslaught',
  'Vanguard', 'Spectre', 'Cyclone', 'Gorgon', 'Pike', 'Mantis', 'Rampart', 'Scythe', 'Drake', 'Nomad',
];

// Fuel. Every ship carries FUEL_MONTHS of fuel for its hull (see HULLS fuel) and a fleet shares
// its ships' fuel. A fleet burns a month's worth for every month it ends away from your worlds,
// and refuels completely at one of them; with none left it can't move until refuelled (a
// Refuelling boom in the same place can do that). Logistics research cuts fuel use.
const FUEL_MONTHS = 9;
const FUEL_PER_LEVEL = 0.05; // fuel use -5% per Logistics level...
const FUEL_TECH_MAX = 0.4; // ...up to -40%
const FUEL_REGULATOR = 0.25; // Drive regulator: that ship burns this much less (only one counts)
const FUEL_SKIM = 1.5; // Gas skimmer: makes this x its hull's fuel use a month, parked at any world
const FUEL_SCOOP = 1; // Ramscoop: makes this much fuel a month while moving (a scout's whole use)
const FUEL_BOOM_RESERVE = 2; // a refuelling fleet keeps enough fuel to get home, and at least this many months
const FUEL_LOW = 2; // warn when a fleet away from your worlds has this many months left
const HOME_REACH = 100; // ly: homeworlds are placed with at least HOME_NEIGHBOURS stars this close
const HOME_NEIGHBOURS = 2;
const STRANDED_EVADE = 0.25; // a fleet out of fuel keeps this share of its evasion in battle

// Ship parts. m = mass; req = tech needed (see FLD); ic = icon colour; cat = icon placement
// (eng near the tail, wpn near the nose, the rest in the middle). Stats:
//   th = engine thrust; dmg + kind = weapon damage ('b' beam, 'mi' missile, 'ra' railgun-type:
//   shields blunt beams, jammers blunt missiles, railgun-types ignore both); hp = armor;
//   sh = shield strength; jm = jammer strength; ck = cloak strength; col = colonists (k);
//   ns = scanner strength; fuel parts: see the end of the list.
const PARTS = {
  none: { n: 'Empty', c: [0, 0, 0, 0] },
  eng: { n: 'Engine', th: 40, m: 5, c: [2, 1, 0, 2], ic: '#f6ad55', cat: 'eng' },
  ion: { n: 'Ion drive', th: 100, m: 8, c: [5, 3, 1, 4], req: { p: 2 }, ic: '#fc6f8f', cat: 'eng' },
  fus: { n: 'Fusion drive', th: 180, m: 10, c: [9, 5, 1, 7], req: { p: 4 }, ic: '#ff7675', cat: 'eng' },
  warp: { n: 'Warp drive', th: 300, m: 12, c: [15, 9, 2, 11], req: { p: 7 }, ic: '#fd79a8', cat: 'eng' },
  beam: { n: 'Beam', dmg: 10, kind: 'b', m: 4, c: [2, 1, 2, 0], ic: '#e5604d', cat: 'wpn' },
  mis: { n: 'Missile', dmg: 14, kind: 'mi', m: 4, c: [4, 2, 2, 2], req: { w: 1 }, ic: '#ff9f43', cat: 'wpn' },
  rail: { n: 'Railgun', dmg: 22, kind: 'ra', m: 9, c: [8, 7, 4, 1], req: { w: 3 }, ic: '#d63031', cat: 'wpn' },
  las: { n: 'Heavy laser', dmg: 34, kind: 'b', m: 6, c: [10, 4, 9, 2], req: { w: 5 }, ic: '#ff4757', cat: 'wpn' },
  tor: { n: 'Torpedo', dmg: 46, kind: 'mi', m: 7, c: [12, 5, 7, 5], req: { w: 6 }, ic: '#ffa502', cat: 'wpn' },
  plas: { n: 'Plasma cannon', dmg: 60, kind: 'ra', m: 11, c: [19, 17, 9, 3], req: { w: 8 }, ic: '#c0392b', cat: 'wpn' },
  arm: { n: 'Armor', hp: 25, m: 8, c: [2, 3, 0, 0], ic: '#b2bec3' },
  tri: { n: 'Tritanium armor', hp: 55, m: 9, c: [5, 7, 0, 1], req: { a: 3 }, ic: '#dfe6e9' },
  neu: { n: 'Neutronium armor', hp: 110, m: 11, c: [12, 16, 0, 2], req: { a: 6 }, ic: '#ffffff' },
  shd: { n: 'Shield', sh: 1, hp: 10, m: 5, c: [4, 2, 3, 1], req: { a: 2 }, ic: '#74b9ff' },
  dfl: { n: 'Deflector', sh: 2, hp: 20, m: 6, c: [8, 4, 6, 2], req: { a: 5 }, ic: '#0984e3' },
  jam: { n: 'Jammer', jm: 1, m: 3, c: [4, 1, 4, 1], req: { c: 1 }, ic: '#a29bfe' },
  jam2: { n: 'Blackout jammer', jm: 2, m: 4, c: [8, 1, 10, 1], req: { c: 4 }, ic: '#6c5ce7' },
  cloak: { n: 'Cloak', ck: 1, m: 3, c: [4, 1, 4, 1], req: { c: 2 }, ic: '#e84393' },
  cloak2: { n: 'Phase cloak', ck: 2, m: 4, c: [8, 1, 10, 1], req: { c: 5 }, ic: '#b53471' },
  col: { n: 'Colonists', col: 25, m: 6, c: [5, 2, 0, 3], ic: '#58d68d' },
  hab: { n: 'Habitat module', col: 50, m: 10, c: [9, 3, 0, 5], req: { e: 3 }, ic: '#2ecc71' },
  scan: { n: 'Scanner', ns: 1, m: 2, c: [2, 0, 2, 0], ic: '#4fd1c5' },
  scan2: { n: 'Advanced scanner', ns: 2, m: 3, c: [4, 1, 5, 1], req: { s: 4 }, ic: '#00cec9' },
  // Fuel parts (Logistics). Tanks are built to fit the hull: their mass (mX x the hull's mass),
  // cost (c x hull mass / 30) and capacity (fuelX months of the hull's fuel use) scale with it.
  tank: { n: 'Fuel tank', fuelX: 2, mX: 0.08, c: [2, 1, 0, 1], req: { l: 1 }, ic: '#fdcb6e' },
  tank2: { n: 'Large fuel tank', fuelX: 5, mX: 0.15, c: [4, 2, 1, 3], req: { l: 4 }, ic: '#e1b12c' },
  reg: { n: 'Drive regulator', regX: FUEL_REGULATOR, m: 3, c: [4, 2, 1, 3], req: { l: 2 }, ic: '#81ecec' },
  boom: { n: 'Refuelling boom', boom: 1, m: 6, c: [6, 4, 1, 5], req: { l: 3 }, ic: '#ffeaa7' },
  skim: { n: 'Gas skimmer', skimX: FUEL_SKIM, m: 5, c: [8, 4, 1, 6], req: { l: 6 }, ic: '#55efc4' },
  scoop: { n: 'Ramscoop', scoop: FUEL_SCOOP, m: 4, c: [12, 7, 2, 9], req: { l: 8 }, ic: '#fab1a0' },
};

// Mass and cost of part k fitted to hull h (most parts are the same on any hull; fuel tanks scale).
const partMass = (k, h) => {
  const x = PARTS[k];
  return x.mX ? Math.max(1, Math.round(HULLS[h].m * x.mX)) : x.m || 0;
};
const partCost = (k, h) => {
  const x = PARTS[k];
  return x.mX ? x.c.map(v => Math.round(v * Math.max(1, HULLS[h].m / 30) * 10) / 10) : x.c;
};

// What a part does on hull h, e.g. "Railgun (22 dmg, ignores shields and jammers, mass 9)".
function partLabel(k, h = 0) {
  const x = PARTS[k];
  if (k == 'none') return x.n;
  const bits = [];
  if (x.th) bits.push('thrust ' + x.th);
  if (x.dmg) bits.push(x.dmg + ' dmg' + { b: ', blunted by shields', mi: ', blunted by jammers', ra: ', ignores shields and jammers' }[x.kind]);
  if (x.sh) bits.push(`beams -${10 * x.sh}%`);
  if (x.hp) bits.push('+' + x.hp + ' armor');
  if (x.jm) bits.push(`missiles -${12 * x.jm}%, hides details, noisy`);
  if (x.ck) bits.push('stealth' + (x.ck > 1 ? ' x' + x.ck : ''));
  if (x.col) bits.push(x.col + 'k colonists');
  if (x.ns) bits.push('scanner strength ' + x.ns + ', stacking gives diminishing range');
  if (x.fuelX) bits.push(`+${x.fuelX * HULLS[h].fuel} fuel, ${x.fuelX} months for this hull`);
  if (x.regX) bits.push(`this ship burns ${Math.round(x.regX * 100)}% less fuel, one per ship`);
  if (x.boom) bits.push('refuels your other fleets in the same place');
  if (x.skimX) bits.push(`makes ${x.skimX * HULLS[h].fuel} fuel a month while parked at any world`);
  if (x.scoop) bits.push(`makes ${x.scoop} fuel a month while moving`);
  bits.push('mass ' + partMass(k, h));
  return `${x.n} (${bits.join(', ')})`;
}

// Planetary scanners by level (index 0 unused). r = detection range in ly, req = Scanners tech
// needed, fr = the share of that range that identifies (full detail; beyond it, presence only).
// The share rises with each better scanner, so identify range grows faster than detection:
// base identify ranges are 14, 33, 68, 115 and 180 ly. Scanners research widens the share too
// (SCAN_ID_PER_TECH), on top of the +5% per level both ranges get.
const SCN = [
  0,
  { n: 'Basic', r: 70, c: [0, 0, 0, 0], fr: 0.2 },
  { n: 'Long-range', r: 110, c: [14, 4, 13, 4], req: 1, fr: 0.3 },
  { n: 'Deep-space', r: 170, c: [28, 8, 25, 8], req: 3, fr: 0.4 },
  { n: 'Penetrating', r: 230, c: [48, 14, 43, 14], req: 5, fr: 0.5 },
  { n: 'Hyper-wave', r: 300, c: [66, 20, 60, 20], req: 7, fr: 0.6 },
];
// Planetary scanners from this level survey worlds (exact habitability and minerals) within
// their full-detail zone; otherwise only a fleet in orbit can.
const SURVEY_SCANNER = 4;
// Each Scanners level widens a planetary scanner's identify share by this much (relative), up to SCAN_ID_MAX.
const SCAN_ID_PER_TECH = 0.03;
const SCAN_ID_MAX = 0.8;
// Ship scanners: range (SCAN_BASE + SCAN_PER_TECH x Scanners level) x strength ^ SCAN_STACK,
// where strength is the total of the ship's scanner modules (an Advanced scanner counts 2).
// So 2 scanners see 27% further than 1, and 6 only 87% further. Ships with none see SCAN_NONE.
const SCAN_BASE = 70;
const SCAN_PER_TECH = 15;
const SCAN_STACK = 0.35;
const SCAN_NONE = 40;
// Fleet scanners: full detail within this share of their range (+ per Scanners level, capped).
const FLEET_DETAIL = 0.25;
const FLEET_DETAIL_PER_TECH = 0.02;
const FLEET_DETAIL_MAX = 0.4;

// Stealth and jamming tuning (see detFleet in state.js).
const CLOAK_BASE = 0.3; // stealth per cloak strength at Electronic warfare level 0...
const CLOAK_PER_TECH = 0.04; // ...plus this much per level
const CLOAK_MAX = 0.85; // a ship's stealth can't exceed this
const CLOAK_SCAN_COUNTER = 0.05; // each of the viewer's Scanners levels cuts enemy stealth by this
const NOISE_PER_JAMMER = 0.25; // average jammer strength per ship x this = how much closer you must be to identify
const NOISE_MAX = 0.8;
const NOISE_RANGE = 120; // jamming fleets are heard this far (ly) from any of your worlds or fleets...
const NOISE_RANGE_PER_JAMMER = 60; // ...plus this x sqrt(total jammer strength), scanners or not

// Evasion: the share of incoming fire a ship dodges. Small ships dodge more (EVADE_K / sqrt(mass));
// jammers and cloaks add to it, and so does scanning passively or carrying no weapons. Big ships also draw more fire.
const EVADE_K = 1.6;
const EVADE_PER_JAMMER = 0.04;
const EVADE_PER_STEALTH = 0.25;
const EVADE_PASSIVE = 0.05;
const EVADE_UNARMED = 0.15; // unarmed ships only try to get away
const EVADE_MAX = 0.75;
// Speed in battle: ships faster than the side shooting at them dodge more, slower ones less.
// Each attacking side's speed is the mass-weighted average of its ships (defenses don't move).
const EVADE_PER_SPEED = 0.2; // evasion per 100% faster than the attackers
const EVADE_SPEED_MIN = -0.5; // speed ratio counted from 0.5x (at most -10%)...
const EVADE_SPEED_MAX = 1; // ...up to 2x (at most +20%)

// Planetary assaults. Fleets attack ships and defenses; the population only suffers collateral
// damage, unless a fleet is ordered to bombard it. Bombarding while defenders remain diverts
// some fire from them, and the defenders fight harder to protect their people.
const COLLATERAL_POP = 0.08; // share of population lost when all defenders are destroyed
const BOMB_SPLIT = 0.4; // share of a bombarding fleet's fire aimed at the population while defenders remain
const BOMB_DEFENDER_BONUS = 1.15; // defenders' attack while their population is being bombarded
const BOMB_KILL = 0.03; // population (k) killed per point of bombardment damage

// Races. Any trait left out takes the value in RACE_DEFAULTS:
//   rate = population growth, econ = resources, atk = weapon damage, mine = mineral output,
//   spd = ship speed, cloak = extra stealth per ship, scanR = planetary scanner range,
//   def = defense strength, tol = habitability penalty (lower = more worlds suit you),
//   t0 = starting tech levels, startDef = defenses on the homeworld at the start,
//   pop0 = starting population (k), homeHab = homeworld habitability (%), colShips = colony ships at the start.
const RACE_DEFAULTS = {
  rate: 0.13, econ: 1, atk: 1, mine: 1, spd: 1, cloak: 0, scanR: 1, def: 1, tol: 1, t0: {}, startDef: 2, pop0: 250, homeHab: 100, colShips: 1,
};
const RACES = [
  { n: 'Hyper Expander', rate: 0.2, note: 'Restless settlers who fill every world they reach and keep moving outward.' },
  { n: 'War Monger', rate: 0.1, atk: 1.25, t0: { w: 1 }, note: 'A martial culture that builds its economy around the fleet.' },
  { n: 'Jack of All Trades', econ: 1.15, note: 'Practical generalists with no great weakness and a knack for industry.' },
  { n: 'Shadow Syndicate', cloak: 0.1, t0: { c: 2 }, note: 'Smugglers and spies who prefer not to be seen until it is too late.' },
  { n: 'Far Seers', scanR: 1.25, t0: { s: 3 }, note: 'Watchful astronomers whose listening posts reach deep into space.' },
  { n: 'Void Nomads', spd: 1.2, t0: { p: 2 }, note: 'Born between the stars, they treat the gulfs of space as home ground.' },
  { n: 'Iron Bastion', def: 1.5, t0: { a: 2 }, startDef: 6, note: 'Fortress builders whose worlds are hard to crack.' },
  { n: 'Deep Miners', mine: 1.4, note: 'Tunnelling clans who pull riches from rock others would pass by.' },
  { n: 'Adaptives', tol: 0.5, rate: 0.1, note: 'Hardy and flexible, they can make a home almost anywhere, though slowly.' },
  {
    n: 'Survivors', atk: 1.1, pop0: 120, homeHab: 45, colShips: 2,
    note: 'Refugees clinging to a harsh world, with the ships and grit to escape it.',
  },
].map(r => ({ ...RACE_DEFAULTS, ...r }));

// Planetary defenses. A world's defenses all use the best type your tech allows, so they
// upgrade as you research. Strength also grows with Weapons (attack) and Armor (hp) levels.
const DEFS = [
  { n: 'Flak battery', req: {}, atk: 5, hp: 25 },
  { n: 'Missile silo', req: { w: 2 }, atk: 10, hp: 35 },
  { n: 'Shielded battery', req: { w: 3, a: 2 }, atk: 14, hp: 60 },
  { n: 'Plasma fortress', req: { w: 5, a: 4 }, atk: 24, hp: 90 },
  { n: 'Graviton citadel', req: { w: 7, a: 6 }, atk: 36, hp: 140 },
  { n: 'Nova bastion', req: { w: 9, a: 8 }, atk: 50, hp: 200 },
];
const DEF_COST = [9, 8, 3, 3];
// Defense limit per world (see defCap in state.js): 1 per DEF_PER_POP k people + 1 per DEF_PER_FAC factories.
const DEF_PER_POP = 30;
const DEF_PER_FAC = 10;
const FAC_COST = [8, 1, 0, 0];
const MINE_COST = [5, 0, 0, 0];

// Research field descriptions, shown on the Research tab.
const FLD_INFO = {
  w: 'Weapon damage +12% per level, for ships and defenses. Unlocks missiles, railguns, heavy lasers, torpedoes, plasma cannons and stronger defenses.',
  p: 'Engine thrust +10% per level, so ships are faster. Unlocks ion, fusion and warp drives, and (with Armor) the Dreadnought hull.',
  a: 'Ship and defense armor +12% per level. Unlocks better armor, shields and deflectors, tougher defenses, and the Battleship and Dreadnought hulls.',
  e: 'Goods output +8% per level on every world. Unlocks the Habitat module (50k colonists).',
  s: 'Planetary scanner range +5% and fleet scanner range +15 ly per level; each level cuts enemy stealth by 5% and widens fleet scanners’ full-detail zone. Unlocks better scanners; from Penetrating scanners (level 5), worlds can be surveyed from a distance.',
  l: `Fleet command and fuel: each level raises your command point limit by ${CP_PER_LEVEL}, so you can field more and bigger ships (the limit starts at ${CP_BASE}, plus ${CP_PER_WORLD} per world you hold and 1 per ${CP_FACTORIES} factories), and cuts fuel use by ${FUEL_PER_LEVEL * 100}% (up to ${FUEL_TECH_MAX * 100}%). Unlocks fuel tanks (1), drive regulators (2), refuelling booms (3), large fuel tanks (4), gas skimmers (6) and ramscoops (8).`,
  c: 'Cloaks give +4% more stealth per level. Unlocks jammers (1), cloaks (2), blackout jammers (4) and phase cloaks (5).',
};

// Research tree: each field is a row of TECH_ROW techs, researched in order (tech i of a field is
// that field's level i, so item requirements like {w: 3} still read as levels). Some techs also
// need a level in another field ("pre"); a pre always names a lower level than the tech itself,
// so the tree has no loops. After the last tech, each field goes on with endless refinements.
const TECH_ROW = 10;
const TECHS = {
  w: [
    ['Guided missiles'], ['Silo engineering', { e: 1 }], ['Mass drivers', { a: 1 }], ['Targeting computers', { s: 2 }],
    ['Heavy lasers', { e: 3 }], ['Torpedoes', { p: 3 }], ['Graviton lenses', { s: 5 }], ['Plasma cannons', { e: 5 }],
    ['Nova charges', { a: 7 }], ['Antimatter warheads', { e: 7 }],
  ],
  p: [
    ['Improved thrusters'], ['Ion drives', { e: 1 }], ['Inertial dampers', { a: 2 }], ['Fusion drives', { e: 3 }],
    ['Hyperspace theory', { s: 3 }], ['Gravity sails', { l: 4 }], ['Warp drives', { e: 5 }], ['Warp field tuning', { s: 5 }],
    ['Slipstream navigation', { c: 5 }], ['Transwarp', { e: 7 }],
  ],
  a: [
    ['Reinforced hulls'], ['Shield projectors', { e: 1 }], ['Tritanium plate', { e: 2 }], ['Capital ship framing', { p: 3 }],
    ['Deflector fields', { s: 3 }], ['Neutronium plate', { e: 5 }], ['Superstructures', { l: 5 }], ['Ablative coatings', { w: 6 }],
    ['Adaptive armor', { c: 6 }], ['Hardened lattices', { e: 8 }],
  ],
  e: [
    ['Automated mining'], ['Orbital freight', { l: 1 }], ['Arcology habitats', { a: 2 }], ['Fusion power', { p: 3 }],
    ['Nanofabrication', { s: 3 }], ['Terraforming', { l: 4 }], ['Asteroid refineries', { p: 5 }], ['Matter replicators', { s: 6 }],
    ['Planetary engineering', { a: 7 }], ['Stellar harvesting', { p: 8 }],
  ],
  s: [
    ['Long-range sensors'], ['Signal processing', { e: 1 }], ['Deep-space arrays', { p: 2 }], ['Fleet sensor suites', { c: 2 }],
    ['Penetrating scanners', { c: 4 }], ['Tachyon detectors', { p: 4 }], ['Hyper-wave scanners', { e: 6 }], ['Gravimetric mapping', { p: 7 }],
    ['Quantum sensors', { e: 8 }], ['Omniscient grid', { c: 8 }],
  ],
  c: [
    ['Radar jamming'], ['Stealth coatings', { s: 1 }], ['Decoy drones', { p: 2 }], ['Blackout jamming', { s: 3 }],
    ['Phase cloaking', { a: 4 }], ['Signal spoofing', { s: 5 }], ['ECM saturation', { w: 6 }], ['Ghost hulls', { p: 7 }],
    ['Sensor shadows', { s: 8 }], ['Total blackout', { e: 8 }],
  ],
  l: [
    ['Fuel tanks'], ['Drive regulators', { p: 1 }], ['Refuelling booms', { p: 2 }], ['Bulk tankage', { a: 3 }],
    ['Fleet command networks', { s: 4 }], ['Gas skimmers', { p: 5 }], ['Forward depots', { e: 6 }], ['Ramscoops', { p: 7 }],
    ['Mobile shipyards', { e: 8 }], ['Grand fleet doctrine', { c: 8 }],
  ],
};

// What one level of each field does (shown with every tech in the research tree).
const FLD_BONUS = {
  w: 'weapon damage +12%',
  p: 'engine thrust +10%',
  a: 'armor +12%',
  e: 'goods output +8%',
  s: 'scanner range up, enemy stealth down 5%',
  c: 'cloak stealth +4%',
  l: `command points +${CP_PER_LEVEL}, fuel use −${FUEL_PER_LEVEL * 100}% (to ${FUEL_TECH_MAX * 100}%)`,
};

// Fleet scanner modes. Passive scanning sees less far but doesn't give the fleet away;
// active scanning sees further but makes the fleet easier for enemies to spot.
const PASSIVE_SCAN = 0.6; // passive range = this x active range
const ACTIVE_EXPOSURE = 1.5; // enemies spot an actively scanning fleet from this much further

// Intelligence: each turn, every enemy world or fleet you can see has a chance to give away one
// fact. The chance depends on the best scanner in range, falling off with distance.
const INTEL_PLANET = 0.08; // from a planetary scanner
const INTEL_ACTIVE = 0.25; // from a fleet scanning actively
const INTEL_PASSIVE = 0.1; // from a fleet scanning passively

// Territory borders (map layer): see TERR_REACH and TERR_LEVEL in map.js.

// Colony ships: you can have at most COLONY_LIMIT in service (more wait in the queue). A
// colony ship armed with weapons is a troop ship and uses ARMED_COLONY_CP command points
// whatever its hull.
const COLONY_LIMIT = 3;
const ARMED_COLONY_CP = 2;

// Scrapping returns this share of a ship's cost to the world that dismantles it.
const SCRAP_RETURN = 0.8;
// Colony ships take their colonists from the building world, which must keep at least this many (k).
const MIN_POP_LEFT = 20;
// Fleets in deep space this close together (ly) are in the same place: they can merge, or fight.
const SAME_PLACE = 15;

// Player names and colours (player 0 is you), and research field names.
const NAMEP = ['You', 'Crimson League', 'Amber Pact', 'Violet Concord', 'Verdant Host'];
const MAX_RIVALS = 4; // computer rivals a game can have (NAMEP and COL have one entry each)
const DEFAULT_RIVALS = 2;
// Galaxy shapes for the setup screen (see galaxyPoint in state.js).
const GALAXY_SHAPES = [
  ['spiral', 'Two-arm spiral', 'A grand-design spiral: two long arms around a bright core'],
  ['spiral3', 'Three-arm spiral', 'Three spiral arms around a bright core'],
  ['spiral4', 'Four-arm spiral', 'Four closer-packed spiral arms around a bright core'],
  ['barred', 'Barred spiral', 'A straight bar of stars through the core, with an arm trailing from each end, like the Milky Way'],
  ['flocculent', 'Flocculent spiral', 'Patchy, broken arm segments instead of long arms'],
  ['lenticular', 'Lenticular', 'A big bright core in a smooth disc, with no arms'],
  ['elliptical', 'Elliptical', 'A dense oval swarm, thickest in the middle'],
  ['ring', 'Ring', 'A wide ring of stars around an empty middle'],
  ['irregular', 'Irregular', 'Lopsided clumps of stars with no clear centre'],
  ['interacting', 'Interacting pair', 'A spiral with a small companion galaxy pulled in at the tip of one arm'],
  ['clusters', 'Clusters', 'Separate star clusters with gaps between them'],
];
// Computer difficulty: goods = the AI's production multiplier; attackAt = how strong (attack)
// a fleet must be before it goes on the offensive, and from which month.
const DIFFICULTY = [
  { k: 'easy', n: 'Easy', goods: 0.7, attackAt: 70, from: 24 },
  { k: 'normal', n: 'Normal', goods: 1, attackAt: 45, from: 12 },
  { k: 'hard', n: 'Hard', goods: 1.4, attackAt: 30, from: 8 },
];
const difficulty = () => DIFFICULTY.find(d => d.k == ((G && G.cfg && G.cfg.diff) || 'normal')) || DIFFICULTY[1];

// Ways to win (eliminating every rival always wins too). share = share of worlds to hold;
// year = the score victory's deadline (the highest score in January of that year wins).
const VICTORY = [
  { k: 'half', n: 'Hold half the worlds', share: 1 / 2 },
  { k: 'third', n: 'Hold a third of the worlds', share: 1 / 3 },
  { k: 'twothirds', n: 'Hold two thirds of the worlds', share: 2 / 3 },
  { k: 'last', n: 'Last empire standing' },
  { k: 'score2525', n: 'Highest score in 2525', year: 2525 },
  { k: 'score2550', n: 'Highest score in 2550', year: 2550 },
];
// The year the game starts in; each turn is a month (see dateText in state.js).
// Build number shown on the title screen: the number of commits in the published version.
// Raise it with each release.
const BUILD = 98;
const START_YEAR = 2500;
// Your empire's name if you don't choose one on the setup screen.
const DEFAULT_EMPIRE = 'Terran Accord';
const COL = ['--p0', '--p1', '--p2', '--p3', '--p4'];
const FLD = { w: 'Weapons', p: 'Propulsion', a: 'Armor', e: 'Economy', s: 'Scanners', c: 'Electronic warfare', l: 'Logistics' };

// Star counts the player can choose from on the start screen. Raise MAX_STARS freely:
// the galaxy grows to fit, and star names are generated (see names.js).
const MIN_STARS = 24;
const MAX_STARS = 500;
const DEFAULT_STARS = 150;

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
// Worlds needed to win under victory rule k (Infinity when holding worlds doesn't win).
function setVictory(k) {
  const v = VICTORY.find(x => x.k == k) || VICTORY[0];
  WIN = v.share ? Math.ceil(NPL * v.share) : Infinity;
}
setGalaxySize(DEFAULT_STARS);
