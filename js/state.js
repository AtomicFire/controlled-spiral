// Game state, core rules, derived stats, fleets, scanning, colonizing and invading.

// The whole game lives in G (created by newGame). Players: G.P[0] is you, 1 and 2 are AIs.
let G;

// ---------- Small helpers ----------

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Does player P meet tech requirements r (e.g. {w: 3})?
const ok = (P, r) => !r || Object.entries(r).every(([k, v]) => P.t[k] >= v);

// Requirements as readable text, e.g. "Weapons 3".
const reqt = r =>
  Object.entries(r)
    .map(([k, v]) => FLD[k] + ' ' + v)
    .join(', ');

// Add a line to the game log (newest first, max 60).
const log = m => {
  G.log.unshift('T' + G.turn + ': ' + m);
  G.log.length = Math.min(G.log.length, 60);
};

// Record a turn-report event: k = kind (see EVK in ui.js), t = text (may contain HTML),
// pid = related planet id, fid = related fleet id (each gets a "View" button).
const evt = (k, t, pid, fid) => {
  G.ev.push({ k, t, pid, fid });
  log(t);
};

const esc = s =>
  s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const fname = f => f.name || 'Fleet ' + f.id;

// Format a cost/stock array as coloured "a/b/c/d". off shifts the colour index.
const cf = (a, off = 0, fn = Math.ceil) =>
  a.map((v, i) => `<span class="r${i + off}">${fn(v)}</span>`).join('/');

// ---------- Planet economy ----------

// Planetary scanner range: +5% per Scanners level, times the owner's race bonus.
const psr = p => {
  const P = G.P[p.o];
  return SCN[p.sc || 1].r * (1 + 0.05 * P.t.s) * P.r.scanR;
};

// Habitability (0-100) of planet p for player o. Races with low tolerance (tol) suffer less.
const hab = (o, p) => {
  const P = G.P[o];
  return Math.max(0, Math.round(100 - (Math.abs(p.temp - P.temp) + Math.abs(p.grav - P.grav)) * P.r.tol));
};

const slots = p => Math.floor(p.pop / 10); // max factories, mines, and defenses
const cap = p => hab(p.o, p) * 10; // max population

// Resources produced per turn.
const res = p => {
  const P = G.P[p.o];
  return Math.floor((p.pop / 25 + p.fac * 0.8) * P.r.econ * (1 + 0.08 * P.t.e));
};

// Research cost to go from level l to l+1.
const rc = l => Math.round(25 * Math.pow(l + 1, 1.5));

// The best defense type player P can build, and the strength of one such defense.
const defTier = P => DEFS.filter(D => ok(P, D.req)).pop();
const defStr = P => {
  const D = defTier(P);
  return { atk: D.atk * (1 + 0.12 * P.t.w) * P.r.def, hp: D.hp * (1 + 0.12 * P.t.a) * P.r.def };
};

// ---------- Ships and fleets ----------

// Stats of design d for player P.
function ds(P, d) {
  const H = HULLS[d.h];
  const c = k => d.s.filter(x => x == k).length; // count of a part
  const cost = [...H.c];
  d.s.forEach(k => PARTS[k].c.forEach((v, i) => (cost[i] += v)));

  const m = (1 + 0.12 * P.t.w) * P.r.atk; // weapon multiplier
  const b = c('beam') * 10 * m;
  const mi = c('mis') * 14 * m;
  const ra = c('rail') * 22 * m;
  const sh = c('shd');
  const jm = c('jam');

  const mass = H.m + d.s.reduce((a, k) => a + (PM[k] || 0), 0);
  const th = (c('eng') * TH.eng + c('ion') * TH.ion) * (1 + 0.1 * P.t.p);
  const ns = c('scan');

  return {
    cost,
    mass,
    th,
    spd: Math.round(Math.min(160, 10 + 50 * Math.pow(th / mass, 0.75)) * P.r.spd),
    b,
    mi,
    ra,
    atk: b + mi + ra,
    sh,
    jm,
    hp: (H.hp + c('arm') * 25 + sh * 10) * (1 + 0.12 * P.t.a),
    col: c('col') * 25,
    scan: ns ? Math.round((100 + 25 * P.t.s) * (1 + 0.6 * (ns - 1))) : 0,
    ns,
    // Stealth 0..CLOAK_MAX: the share of enemy scanner range this ship hides from.
    cloak: Math.min(CLOAK_MAX, c('cloak') * (CLOAK_BASE + CLOAK_PER_TECH * P.t.c) + P.r.cloak),
  };
}

// Combined stats of fleet f. Speed is that of the slowest ship; scan is the best.
// Stealth is averaged by mass, so one big uncloaked ship gives the whole fleet away.
// Noise (from jammers) is how much closer enemies must be to identify the fleet.
function fs(f) {
  const P = G.P[f.o];
  const s = { spd: 1e9, b: 0, mi: 0, ra: 0, atk: 0, hp: 0, col: 0, sh: 0, jm: 0, scan: 0, n: 0, mass: 0, cloak: 0 };
  let cloakMass = 0;
  for (const d in f.sh) {
    const n = f.sh[d];
    if (n <= 0) continue;
    const t = ds(P, P.ds[d]);
    s.spd = Math.min(s.spd, t.spd);
    for (const k of ['b', 'mi', 'ra', 'atk', 'hp', 'col', 'sh', 'jm']) s[k] += t[k] * n;
    s.scan = Math.max(s.scan, t.scan);
    s.n += n;
    s.mass += t.mass * n;
    cloakMass += t.cloak * t.mass * n;
  }
  s.cloak = s.mass ? cloakMass / s.mass : 0;
  s.noise = s.n ? Math.min(NOISE_MAX, (NOISE_PER_JAMMER * s.jm) / s.n) : 0;
  return s;
}

// How far fleet f's scanners see: fleets without a scanner module still see 55 ly.
// Passive scanning cuts the range (but keeps the fleet harder to spot).
const fleetScan = f => (fs(f).scan || 55) * (f.scan == 'active' ? 1 : PASSIVE_SCAN);

// New fleets scan actively if they're scouts (a scanner module and no weapons), else passively.
function defaultScanMode(o, sh) {
  const P = G.P[o];
  return Object.keys(sh).some(d => P.ds[d].s.includes('scan') && ds(P, P.ds[d]).atk == 0) ? 'active' : 'passive';
}

// Where fleet f is heading: an enemy fleet it's intercepting (f.tgt = fleet id), a planet
// (f.dest = planet id) or a point in space (f.wp = {x, y}). Null if it has no orders to move.
const target = f => {
  if (f.tgt != null) return G.fl.find(g => g.id == f.tgt) || null;
  return f.dest != null ? G.pl[f.dest] : f.wp || null;
};
const moving = f => target(f) != null;

// Nearest planet to a point, e.g. for "deep space near Vela".
const nearestPlanet = pt => G.pl.reduce((b, p) => (dist(p, pt) < dist(b, pt) ? p : b));

// Name of where fleet f is heading.
const targetName = f => {
  if (f.tgt != null) return 'intercept ' + NAMEP[target(f).o] + ' fleet';
  return f.dest != null ? G.pl[f.dest].n : 'deep space near ' + nearestPlanet(f.wp).n;
};

// Create a fleet named after the world it's at (or nearest to): "Vela Fleet 3".
function newFleet(o, at, x, y, sh, scanMode) {
  const w = at != null ? G.pl[at] : nearestPlanet({ x, y });
  G.fc[w.id] = (G.fc[w.id] || 0) + 1;
  const f = {
    id: G.nid++,
    o,
    at,
    x,
    y,
    dest: null,
    wp: null,
    sh: { ...sh },
    name: w.n + ' Fleet ' + G.fc[w.id],
    scan: scanMode || defaultScanMode(o, sh),
  };
  G.fl.push(f);
  return f;
}

// Add ships (sh = {designIndex: count}) to player o's idle fleet at planet `at`, creating one
// if needed (or always, if `separate`).
function addFleet(o, at, sh, separate) {
  const p = G.pl[at];
  const f = !separate && G.fl.find(f => f.o == o && f.at == at && !moving(f) && !f.scrap && !f.ic);
  if (!f) return newFleet(o, at, p.x, p.y, sh);
  for (const d in sh) f.sh[d] = (f.sh[d] || 0) + sh[d];
  return f;
}

// Are fleets a and b in the same place (same world, or close together in deep space), both idle?
const samePlace = (a, b) =>
  !moving(a) && !moving(b) && (a.at != null ? a.at == b.at : b.at == null && dist(a, b) <= SAME_PLACE);

// Move all of fleet `from`'s ships into fleet `into`.
function mergeFleets(into, from) {
  for (const d in from.sh) into.sh[d] = (into.sh[d] || 0) + from.sh[d];
  from.sh = {};
  tidy();
}

// Split ships (counts = {designIndex: n}) off fleet f into a new fleet in the same place.
function splitFleet(f, counts) {
  const sh = {};
  for (const d in counts) {
    const n = Math.min(counts[d], f.sh[d] || 0);
    if (n > 0) sh[d] = n;
  }
  if (!Object.keys(sh).length) return null;
  for (const d in sh) f.sh[d] -= sh[d];
  const g = newFleet(f.o, f.at, f.x, f.y, sh);
  tidy();
  return g;
}

// What scrapping fleet f returns: SCRAP_RETURN of its ships' cost, [industry, iron, boron, germanium].
function scrapValue(f) {
  const P = G.P[f.o];
  const v = [0, 0, 0, 0];
  for (const d in f.sh) ds(P, P.ds[d]).cost.forEach((c, i) => (v[i] += c * f.sh[d] * SCRAP_RETURN));
  return v;
}

// Order fleet f to fly to its owner's nearest world and be dismantled there.
// Returns false if its owner has no worlds.
function orderScrap(f) {
  const own = G.pl.filter(p => p.o == f.o);
  if (!own.length) return false;
  const home = own.reduce((b, p) => (dist(p, f) < dist(b, f) ? p : b));
  Object.assign(f, { scrap: true, auto: null, ac: false, ic: null, tgt: null, wp: null });
  f.dest = f.at == home.id ? null : home.id;
  return true;
}

// Remove empty ship entries and empty fleets.
function tidy() {
  G.fl.forEach(f => {
    for (const d in f.sh) if (f.sh[d] <= 0) delete f.sh[d];
  });
  G.fl = G.fl.filter(f => Object.keys(f.sh).length);
  if (!G.fl.some(f => f.id == G.fsel)) G.fsel = null;
  G.fl.forEach(f => {
    if (f.tgt != null && !G.fl.some(g => g.id == f.tgt)) f.tgt = null;
  });
}

// Queue an item at planet p: 'fac', 'mine', 'def', 'scan' (d = level) or 'ship' (d = design index).
function q(p, t, d) {
  const P = G.P[p.o];
  let item;
  if (t == 'fac') item = { t, l: 'Factory', rem: [8, 0, 0, 0] };
  else if (t == 'mine') item = { t, l: 'Mine', rem: [5, 0, 0, 0] };
  else if (t == 'def') item = { t, l: 'Defense', rem: [...DEF_COST] };
  else if (t == 'scan') item = { t, lv: d, l: 'Scanner: ' + SCN[d].n, rem: [...SCN[d].c] };
  else item = { t, d, l: P.ds[d].n, rem: [...ds(P, P.ds[d]).cost] };
  p.q.push(item);
}

// Everything player P's tech currently allows (part ids, scanner levels, defense types), as
// readable names. Used to spot what a research breakthrough just unlocked.
function unlocked(P) {
  return [
    ...Object.values(PARTS).filter(x => x.req && ok(P, x.req)).map(x => x.n.split(' (')[0] + ' (ship part)'),
    ...SCN.filter((S, i) => i > 1 && ok(P, { s: S.req })).map(S => S.n + ' scanner'),
    ...DEFS.filter((D, i) => i > 0 && ok(P, D.req)).map(D => D.n + ' (defense)'),
    ...(P.t.s >= 3 ? ['Distant surveys by fleet scanners'] : []),
  ];
}

// Things that need level lv in field k (with any other requirements they have), for the Research tab.
function unlocksAt(k, lv) {
  const other = r => {
    const rest = Object.entries(r).filter(([f]) => f != k);
    return rest.length ? ' (also needs ' + reqt(Object.fromEntries(rest)) + ')' : '';
  };
  const out = [];
  Object.values(PARTS).forEach(x => {
    if (x.req && x.req[k] == lv) out.push(x.n.split(' (')[0] + ' ship part' + other(x.req));
  });
  if (k == 's') SCN.forEach((S, i) => i > 1 && S.req == lv && out.push(S.n + ' scanner'));
  DEFS.forEach(D => D.req[k] == lv && out.push(D.n + ' defense' + other(D.req)));
  if (k == 's' && lv == 3) out.push('distant surveys by fleet scanners');
  return out;
}

// ---------- New game ----------

// Galaxy shape, rolled once per game in newGame: number of arms (2 reads best),
// how far they wind, and a random rotation so each game's galaxy faces a different way.
let GAL = { arms: 2, turns: 1.1, rot: 0 };

// A random point in a spiral galaxy centred on the map, viewed at a slight tilt (squashed
// vertically). About 1 in 6 stars go in the central bulge; the rest go along the arms,
// scattered more near the core and less toward the tips.
function spiralPoint() {
  const rMax = GW / 2 - 40; // arm tips reach near the left and right edges
  const tilt = (GH / 2 - 30) / rMax; // vertical squash so the galaxy fills the map height
  const noise = () => R() + R() + R() - 1.5; // roughly bell-shaped, in -1.5..1.5
  let r, a;
  if (R() < 0.16) {
    r = rMax * 0.17 * Math.sqrt(R());
    a = R() * 2 * Math.PI;
  } else {
    const t = Math.pow(R(), 0.85); // 0 = core end of the arm, 1 = tip
    const arm = rr(0, GAL.arms);
    r = rMax * (0.14 + 0.86 * t) + noise() * rMax * 0.04;
    a = (arm / GAL.arms) * 2 * Math.PI + t * GAL.turns * 2 * Math.PI + noise() * (0.24 - 0.12 * t);
  }
  a += GAL.rot;
  const clamp = (v, max) => Math.max(20, Math.min(max - 20, Math.round(v)));
  return [clamp(GW / 2 + r * Math.cos(a), GW), clamp(GH / 2 + r * Math.sin(a) * tilt, GH)];
}

function newGame(ri) {
  const mk = (r, ai) => ({
    r: RACES[r],
    ai,
    temp: rr(30, 70),
    grav: rr(30, 70),
    t: { w: 0, p: 0, a: 0, e: 0, s: 0, c: 0, ...RACES[r].t0 }, // tech levels
    pts: 0, // research points banked
    pct: 15, // % of resources spent on research
    fld: 'w', // current research field
    war: [2, 3], // design indexes the AI builds as warships
    know: {}, // AI only: what it has seen of each planet, by id ({o, h, t})
    ds: [
      { n: 'Scout', h: 0, s: ['eng', 'scan'] },
      { n: 'Colony ship', h: 3, s: ['eng', 'col', 'col'] },
      { n: 'Frigate', h: 1, s: ['eng', 'beam', 'beam', 'arm'] },
      { n: 'Cruiser', h: 2, s: ['eng', 'eng', 'beam', 'beam', 'beam', 'arm'] },
    ],
  });

  G = {
    turn: 1,
    pl: [], // planets
    fl: [], // fleets
    log: [],
    ev: [], // this turn's events
    reps: [], // recent turn reports
    met: {}, // rivals contacted
    ly: { scan: 1, fleets: 1, routes: 1, labels: 1, hab: 1 }, // map layers
    z: 1, // zoom
    cx: null, // map centre (null = default)
    cy: null,
    sw: {}, // enemy worlds already seen
    sf: {}, // enemy fleets already seen
    fc: {}, // fleets named after each world so far, by planet id
    sub: {}, // selected sub-tab of each tab
    repShow: { automove: false }, // report filters (kinds not listed are shown)
    rp: false,
    tab: 'planet',
    sel: null, // selected planet id
    fsel: null, // selected fleet id
    arm: false, // waiting for a destination tap
    nid: 1, // next fleet id
    over: false,
    dr: { h: 1, s: ['eng', 'beam', 'arm', 'none'] }, // design in progress
    P: [mk(ri, 0), mk(rr(0, RACES.length), 1), mk(rr(0, RACES.length), 1)],
  };

  GAL = { arms: 2, turns: 0.6 + R() * 0.25, rot: R() * 2 * Math.PI };

  // Place NPL stars in a spiral galaxy, keeping them a minimum distance apart.
  // If placement gets stuck, the minimum distance is relaxed a little.
  let minGap = 42;
  let tries = 0;
  const names = makeStarNames(NPL);
  while (G.pl.length < NPL) {
    const [x, y] = spiralPoint();
    if (++tries > 4000) {
      minGap *= 0.9;
      tries = 0;
    }
    if (G.pl.every(p => Math.hypot(p.x - x, p.y - y) > minGap)) {
      G.pl.push({
        id: G.pl.length,
        n: names[G.pl.length],
        x,
        y,
        temp: rr(0, 100),
        grav: rr(0, 100),
        c: [rr(15, 100), rr(15, 100), rr(15, 100)], // mineral concentrations
        s: [0, 0, 0], // mineral stockpile
        o: -1, // owner (-1 = none)
        pop: 0,
        fac: 0,
        mn: 0,
        def: 0, // defenses
        credit: 0, // industry from scrapped ships, spent on next turn's production
        sc: 1, // scanner level
        q: [], // production queue
        k: null, // what you know about it
      });
    }
  }

  // Homeworlds: yours on a random outer star (not in the crowded core), then each next one as
  // far as possible from the others. Each starts with a scout fleet and a colony ship fleet.
  const outer = G.pl.filter(p => Math.hypot((p.x - GW / 2) / GW, (p.y - GH / 2) / GH) > 0.3);
  const hs = [outer[rr(0, outer.length)]];
  for (let i = 1; i < 3; i++) {
    hs.push(
      G.pl.reduce((b, p) =>
        Math.min(...hs.map(h => dist(h, p))) > Math.min(...hs.map(h => dist(h, b))) ? p : b
      )
    );
  }
  hs.forEach((p, i) => {
    const P = G.P[i];
    Object.assign(p, {
      o: i, pop: 250, fac: 10, mn: 10, def: P.r.startDef, temp: P.temp, grav: P.grav, s: [60, 60, 60],
    });
    p.c = p.c.map(v => Math.max(v, 60));
    const f = addFleet(i, p.id, { 0: 1 });
    addFleet(i, p.id, { 1: 1 }, true);
    if (i == 0) {
      G.home = p.id; // your homeworld (its name is highlighted on the map)
      G.sel = p.id;
      G.fsel = f.id;
    }
  });

  log(`Goal: hold ${WIN} of ${NPL} worlds, or eliminate both rivals.`);
  scan();
  aiScan(1);
  aiScan(2);
  G.ev = [];
  $('#ov').style.display = 'none';
  render();
}

// ---------- Scanning and fog of war ----------
// Every player, AI included, sees only what its own worlds' and fleets' scanners show.

// How well player o can see point (x, y): 0 = not at all, 1 = presence only, 2 = full detail.
function detAt(o, x, y) {
  let d = 0;
  const t = (r, dd, fr) => {
    if (dd <= r) d = Math.max(d, dd <= r * fr ? 2 : 1);
  };
  G.pl.forEach(p => {
    if (p.o == o) t(psr(p), Math.hypot(p.x - x, p.y - y), SF[p.sc || 1]);
  });
  const fr = Math.min(1, 0.4 + 0.1 * G.P[o].t.s);
  G.fl.forEach(f => {
    if (f.o == o) t(fleetScan(f), Math.hypot(f.x - x, f.y - y), fr);
  });
  return d;
}
const det = (x, y) => detAt(0, x, y);

// How well player o (default you) can see fleet f: 0 = not at all, 1 = presence, 2 = full detail.
// Cloaks shrink the range scanners see it from (the viewer's Scanners tech counters this);
// scanning actively makes a fleet easier to spot. Jammers make it harder to identify (you must
// be closer for full detail), but their noise gives it away to nearby worlds and fleets.
function detFleet(f, o = 0) {
  if (f.o == o) return 2;
  const s = fs(f);
  const cloak = Math.max(0, s.cloak - CLOAK_SCAN_COUNTER * G.P[o].t.s);
  const expose = f.scan == 'active' ? ACTIVE_EXPOSURE : 1;
  let d = 0;
  const look = (r, dd, fr) => {
    const range = r * (1 - cloak) * expose;
    if (dd <= range) d = Math.max(d, dd <= range * fr * (1 - s.noise) ? 2 : 1);
  };
  G.pl.forEach(p => {
    if (p.o == o) look(psr(p), dist(p, f), SF[p.sc || 1]);
  });
  const fr = Math.min(1, 0.4 + 0.1 * G.P[o].t.s);
  G.fl.forEach(g => {
    if (g.o == o) look(fleetScan(g), dist(g, f), fr);
  });
  if (!d && s.jm > 0) {
    const heard = NOISE_RANGE + NOISE_RANGE_PER_JAMMER * Math.sqrt(s.jm);
    if (G.pl.some(p => p.o == o && dist(p, f) <= heard) || G.fl.some(g => g.o == o && dist(g, f) <= heard)) d = 1;
  }
  return d;
}

// How many ships you can tell enemy fleet f has, e.g. "3 ships" or "size unknown (jamming)".
function shipCountText(f) {
  const s = fs(f);
  if (f.o == 0 || detFleet(f) == 2 || !s.noise) return s.n + ' ships';
  return 'size unknown (jamming)';
}

// Habitability and minerals of planet p as report text, with colours.
function surveyText(p) {
  const h = hab(0, p);
  return (
    `<b style="color:var(${h ? '--ok' : '--bad'})">${h}% habitable</b>, ` +
    `minerals (iron/boron/germanium) ${cf(p.c, 1, Math.round)}`
  );
}

// Can player o (default you) see planet p's habitability and minerals? Needs a fleet there,
// or (Scanners 3+) a fleet scanner within half range, or a Deep-space+ planetary scanner in range.
function habDet(p, o = 0) {
  const T = G.P[o].t.s;
  return (
    p.o == o ||
    G.fl.some(f => f.o == o && (f.at == p.id || (T >= 3 && fs(f).scan && dist(f, p) <= fleetScan(f) / 2))) ||
    G.pl.some(q => q.o == o && (q.sc || 1) >= 3 && dist(q, p) <= psr(q))
  );
}

// Update what you know about planets, and report surveys and first sightings of enemies.
function scan() {
  G.pl.forEach(p => {
    const d = det(p.x, p.y);
    if (!d) return;
    if (p.o > 0 && !G.sw[p.id]) {
      G.sw[p.id] = 1;
      G.met[p.o] = 1;
      evt('detect', 'First contact: ' + NAMEP[p.o] + ' world ' + p.n + ' detected.', p.id);
    }
    const knewHab = p.k && p.k.h;
    p.k = {
      o: p.o,
      pop: d == 2 ? Math.round(p.pop) : null,
      t: G.turn,
      h: knewHab || habDet(p),
    };
    // First survey of a world that isn't yours: report what's there.
    if (!knewHab && p.k.h && p.o != 0) evt('scout', p.n + ' surveyed: ' + surveyText(p) + '.', p.id);
  });

  G.fl.forEach(f => {
    if (f.o > 0 && !G.sf[f.id] && detFleet(f)) {
      G.sf[f.id] = 1;
      G.met[f.o] = 1;
      const n = nearestPlanet(f);
      evt('detect', NAMEP[f.o] + ' fleet (' + shipCountText(f) + ') detected near ' + n.n + '.', n.id, f.id);
    }
  });
}

// The same for AI player o: it remembers each planet's owner and, once surveyed, that it can
// judge habitability there. The AI makes decisions only from this memory.
function aiScan(o) {
  const P = G.P[o];
  G.pl.forEach(p => {
    if (p.o != o && !detAt(o, p.x, p.y)) return;
    const old = P.know[p.id];
    P.know[p.id] = { o: p.o, t: G.turn, h: (old && old.h) || habDet(p, o) };
  });
}

// ---------- Colonizing and invading ----------

// Unload every colonist ship in fleet f; returns total colonists (thousands).
function unloadColonists(f) {
  const P = G.P[f.o];
  let col = 0;
  for (const d in f.sh) {
    const t = ds(P, P.ds[d]);
    if (t.col && f.sh[d] > 0) {
      col += t.col * f.sh[d];
      f.sh[d] = 0;
    }
  }
  return col;
}

// Why fleet f can't colonize where it is, or '' if it can.
function colonizeProblem(f) {
  if (f.at == null) return 'It is in deep space, not at a world.';
  const p = G.pl[f.at];
  if (p.o >= 0) return 'That world is already owned.';
  if (!hab(f.o, p)) return 'This world is uninhabitable for your race.';
  if (!fs(f).col) return 'No colonists in this fleet.';
  return '';
}

// Colonize the world fleet f is at. New colonies start with 1 factory and 1 mine, and (yours)
// a production plan. Returns '' on success, or the reason it failed.
function colonize(f) {
  if (!f) return 'No fleet.';
  const why = colonizeProblem(f);
  if (why) {
    log(why);
    return why;
  }
  const p = G.pl[f.at];
  const col = unloadColonists(f);
  Object.assign(p, { o: f.o, pop: col, fac: 1, mn: 1, def: 0, q: [], sc: 1, plan: f.o == 0 ? defaultPlan() : null });
  if (f.o == 0) applyPlan(p);
  tidy();
  log(NAMEP[f.o] + ' colonized ' + p.n + '.');
  return '';
}

// Id of your most populous world, or null if you have none.
function biggestWorld() {
  const own = G.pl.filter(p => p.o == 0);
  if (!own.length) return null;
  return own.reduce((b, p) => (p.pop > b.pop ? p : b)).id;
}

function invade(f) {
  if (!f) return;
  const p = G.pl[f.at];
  if (p.o < 0 || p.o == f.o) return log('Nothing to invade here.');
  if (G.fl.some(g => g.at == p.id && g.o == p.o && fs(g).atk > 0)) {
    return log('Enemy ships still defend this world.');
  }
  const col = unloadColonists(f);
  if (!col) return log('No colonists in this fleet.');
  if (col * 1.2 > p.pop) {
    log(NAMEP[f.o] + ' captured ' + p.n + '.');
    Object.assign(p, {
      o: f.o,
      pop: Math.max(10, col - p.pop),
      fac: Math.floor(p.fac / 2),
      mn: Math.floor(p.mn / 2),
      def: 0,
      q: [],
      sc: 1,
      plan: f.o == 0 ? defaultPlan() : null,
    });
  } else {
    p.pop -= col / 2;
    log('Invasion of ' + p.n + ' failed.');
  }
  tidy();
}

// ---------- Fleet descriptions ----------

// Your currently selected fleet (or undefined).
const fl = () => G.fl.find(f => f.id == G.fsel && f.o == 0);

const where = f => {
  const here = f.at != null ? 'At ' + G.pl[f.at].n : 'In deep space near ' + nearestPlanet(f).n;
  if (f.o || !moving(f)) return here;
  return (f.at != null ? here + ', bound for ' : 'En route to ') + targetName(f);
};

// e.g. "2x Scout, 1x Frigate"
const desc = f =>
  Object.entries(f.sh)
    .filter(e => e[1] > 0)
    .map(([d, n]) => n + 'x ' + G.P[f.o].ds[d].n)
    .join(', ');

// ---------- Colony production plans ----------

// Each of your worlds can have a plan that keeps its production queue topped up automatically.
// New colonies get defaultPlan(); edit it on the Planet tab.
//   on: plan active
//   mf: keep building mines and factories, in equal numbers, up to what the population can run
//   scan: scanner level to build (0 = none); waits until you have the tech
//   guards: number of armed ships to keep stationed at the world, of design guardDesign
//   defs: number of defenses to build
const defaultPlan = () => ({ on: true, mf: true, scan: 2, guards: 2, guardDesign: 2, defs: 2 });

// Queue the plan's next items at world p, keeping at most 2 items queued (manual items count).
// Order: the first few mines/factories, then the scanner, defenses, guards, then more mines/factories.
function applyPlan(p) {
  const pl = p.plan;
  if (!pl || !pl.on || p.o != 0) return;
  const P = G.P[0];
  const queued = t => p.q.filter(i => i.t == t).length;
  const room = slots(p);
  const nextMF = () => {
    if (!pl.mf) return null;
    const f = p.fac + queued('fac');
    const m = p.mn + queued('mine');
    if (f >= room && m >= room) return null;
    return (m < f && m < room) || f >= room ? 'mine' : 'fac';
  };
  const guardDesign = P.ds[pl.guardDesign] && !P.ds[pl.guardDesign].arch ? pl.guardDesign : 2;
  const guardsHere = G.fl
    .filter(f => f.o == 0 && f.at == p.id && !moving(f))
    .reduce((a, f) => a + Object.entries(f.sh).filter(([d]) => ds(P, P.ds[d]).atk > 0).reduce((b, e) => b + e[1], 0), 0);
  const guardsQueued = () => p.q.filter(i => i.t == 'ship' && ds(P, P.ds[i.d]).atk > 0).length;

  let tries = 0;
  while (p.q.length < 2 && tries++ < 5) {
    const early = p.fac + p.mn + queued('fac') + queued('mine') < 4;
    const mf = nextMF();
    const wantScan = pl.scan > (p.sc || 1) && !queued('scan') && ok(P, { s: SCN[pl.scan].req || 0 });
    const defs = p.def + queued('def');
    const wantDef = defs < (pl.defs || 0) && defs < room;
    const wantGuard = guardsHere + guardsQueued() < pl.guards;
    if (mf && early) q(p, mf);
    else if (wantScan) q(p, 'scan', pl.scan);
    else if (wantDef) q(p, 'def');
    else if (wantGuard) q(p, 'ship', guardDesign);
    else if (mf) q(p, mf);
    else break;
  }
}

// ---------- Production forecast ----------

// Simulate planet p's queue for up to 80 turns. For each item returns
// t = turn it completes (null if never), lim = turns spent waiting on each resource,
// and pop = true if it's a colony ship the world lacks the colonists for right now.
function qsim(p) {
  const P = G.P[p.o];
  const a = res(p) * (1 - P.pct / 100);
  const s = [...p.s];
  const rem = p.q.map(it => [...it.rem]);
  const out = p.q.map(it => ({
    t: null,
    lim: [0, 0, 0, 0],
    pop: it.t == 'ship' && p.pop - ds(P, P.ds[it.d]).col < MIN_POP_LEFT && ds(P, P.ds[it.d]).col > 0,
  }));
  let i0 = 0;

  for (let t = 1; t <= 80 && i0 < rem.length; t++) {
    for (let k = 0; k < 3; k++) s[k] += (p.mn * p.c[k] * P.r.mine) / 100;
    let av = a + (t == 1 ? p.credit || 0 : 0);
    while (i0 < rem.length) {
      const r = rem[i0];
      let done = true;
      for (let k = 0; k < 4; k++) {
        const pay = Math.min(r[k], k ? s[k - 1] : av);
        r[k] -= pay;
        if (k) s[k - 1] -= pay;
        else av -= pay;
        if (r[k] > 1e-9) {
          done = false;
          out[i0].lim[k]++;
        }
      }
      if (!done) break;
      out[i0].t = t;
      i0++;
    }
  }
  return out;
}
