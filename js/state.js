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

// Record a turn-report event: k = kind, t = text, pid = related planet id.
const evt = (k, t, pid) => {
  G.ev.push({ k, t, pid });
  log(t);
};

const esc = s =>
  s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const fname = f => f.name || 'Fleet ' + f.id;

// Format a cost/stock array as coloured "a/b/c/d". off shifts the colour index.
const cf = (a, off = 0, fn = Math.ceil) =>
  a.map((v, i) => `<span class="r${i + off}">${fn(v)}</span>`).join('/');

// ---------- Planet economy ----------

// Planetary scanner range, boosted 5% per Scanners level.
const psr = p => SCN[p.sc || 1].r * (1 + 0.05 * G.P[p.o].t.s);

// Habitability (0-100) of planet p for player o.
const hab = (o, p) => {
  const P = G.P[o];
  return Math.max(0, Math.round(100 - (Math.abs(p.temp - P.temp) + Math.abs(p.grav - P.grav))));
};

const slots = p => Math.floor(p.pop / 10); // max factories, and max mines
const cap = p => hab(p.o, p) * 10; // max population

// Resources produced per turn.
const res = p => {
  const P = G.P[p.o];
  return Math.floor((p.pop / 25 + p.fac * 0.8) * P.r.econ * (1 + 0.08 * P.t.e));
};

// Research cost to go from level l to l+1.
const rc = l => Math.round(25 * Math.pow(l + 1, 1.5));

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
    spd: Math.min(160, Math.round(10 + 50 * Math.pow(th / mass, 0.75))),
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
  };
}

// Combined stats of fleet f. Speed is that of the slowest ship; scan is the best.
function fs(f) {
  const P = G.P[f.o];
  const s = { spd: 1e9, b: 0, mi: 0, ra: 0, atk: 0, hp: 0, col: 0, sh: 0, jm: 0, scan: 0, n: 0 };
  for (const d in f.sh) {
    const n = f.sh[d];
    if (n <= 0) continue;
    const t = ds(P, P.ds[d]);
    s.spd = Math.min(s.spd, t.spd);
    for (const k of ['b', 'mi', 'ra', 'atk', 'hp', 'col', 'sh', 'jm']) s[k] += t[k] * n;
    s.scan = Math.max(s.scan, t.scan);
    s.n += n;
  }
  return s;
}

// Add ships (sh = {designIndex: count}) to player o's idle fleet at planet `at`, creating one if needed.
function addFleet(o, at, sh) {
  const p = G.pl[at];
  let f = G.fl.find(f => f.o == o && f.at == at && f.dest == null);
  if (!f) {
    f = { id: G.nid++, o, at, x: p.x, y: p.y, dest: null, sh: {} };
    G.fl.push(f);
  }
  for (const d in sh) f.sh[d] = (f.sh[d] || 0) + sh[d];
  return f;
}

// Remove empty ship entries and empty fleets.
function tidy() {
  G.fl.forEach(f => {
    for (const d in f.sh) if (f.sh[d] <= 0) delete f.sh[d];
  });
  G.fl = G.fl.filter(f => Object.keys(f.sh).length);
  if (!G.fl.some(f => f.id == G.fsel)) G.fsel = null;
}

// Queue an item at planet p: 'fac', 'mine', 'scan' (d = level) or 'ship' (d = design index).
function q(p, t, d) {
  const P = G.P[p.o];
  let item;
  if (t == 'fac') item = { t, l: 'Factory', rem: [8, 0, 0, 0] };
  else if (t == 'mine') item = { t, l: 'Mine', rem: [5, 0, 0, 0] };
  else if (t == 'scan') item = { t, lv: d, l: 'Scanner: ' + SCN[d].n, rem: [...SCN[d].c] };
  else item = { t, d, l: P.ds[d].n, rem: [...ds(P, P.ds[d]).cost] };
  p.q.push(item);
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
    t: { w: 0, p: 0, a: 0, e: 0, s: 0 }, // tech levels
    pts: 0, // research points banked
    pct: 15, // % of resources spent on research
    fld: 'w', // current research field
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
    rp: false,
    tab: 'planet',
    sel: null, // selected planet id
    fsel: null, // selected fleet id
    arm: false, // waiting for a destination tap
    nid: 1, // next fleet id
    over: false,
    dr: { h: 1, s: ['eng', 'beam', 'arm', 'none'] }, // design in progress
    P: [mk(ri, 0), mk(rr(0, 3), 1), mk(rr(0, 3), 1)],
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
        sc: 1, // scanner level
        q: [], // production queue
        k: null, // what you know about it
      });
    }
  }

  // Homeworlds: yours on a random outer star (not in the crowded core), then each next one as
  // far as possible from the others.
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
    Object.assign(p, { o: i, pop: 250, fac: 10, mn: 10, temp: P.temp, grav: P.grav, s: [60, 60, 60] });
    p.c = p.c.map(v => Math.max(v, 60));
    const f = addFleet(i, p.id, { 0: 1, 1: 1 });
    if (i == 0) {
      G.home = p.id; // your homeworld (its name is highlighted on the map)
      G.sel = p.id;
      G.fsel = f.id;
    }
  });

  log(`Goal: hold ${WIN} of ${NPL} worlds, or eliminate both rivals.`);
  scan();
  G.ev = [];
  $('#ov').style.display = 'none';
  render();
}

// ---------- Scanning and fog of war ----------

// How well you can see point (x, y): 0 = not at all, 1 = presence only, 2 = full detail.
function det(x, y) {
  let d = 0;
  const t = (r, dd, fr) => {
    if (dd <= r) d = Math.max(d, dd <= r * fr ? 2 : 1);
  };
  G.pl.forEach(p => {
    if (p.o == 0) t(psr(p), Math.hypot(p.x - x, p.y - y), SF[p.sc || 1]);
  });
  G.fl.forEach(f => {
    if (f.o == 0) {
      t(fs(f).scan || 55, Math.hypot(f.x - x, f.y - y), Math.min(1, 0.4 + 0.1 * G.P[0].t.s));
    }
  });
  return d;
}

// Can you see planet p's habitability and minerals?
function habDet(p) {
  const P = G.P[0];
  return (
    p.o == 0 ||
    G.fl.some(
      f =>
        f.o == 0 &&
        (f.at == p.id || (P.t.s >= 3 && fs(f).scan && dist(f, p) <= fs(f).scan / 2))
    ) ||
    G.pl.some(q => q.o == 0 && (q.sc || 1) >= 3 && dist(q, p) <= psr(q))
  );
}

// Update what you know about planets, and report first sightings of enemies.
function scan() {
  G.pl.forEach(p => {
    const d = det(p.x, p.y);
    if (!d) return;
    if (p.o > 0 && !G.sw[p.id]) {
      G.sw[p.id] = 1;
      G.met[p.o] = 1;
      evt('detect', 'First contact: ' + NAMEP[p.o] + ' world ' + p.n + ' detected.', p.id);
    }
    p.k = {
      o: p.o,
      pop: d == 2 ? Math.round(p.pop) : null,
      t: G.turn,
      h: (p.k && p.k.h) || habDet(p),
    };
  });

  G.fl.forEach(f => {
    if (f.o > 0 && !G.sf[f.id] && det(f.x, f.y)) {
      G.sf[f.id] = 1;
      G.met[f.o] = 1;
      const n = G.pl.reduce((b, p) => (dist(p, f) < dist(b, f) ? p : b));
      evt('detect', NAMEP[f.o] + ' fleet (' + fs(f).n + ' ships) detected near ' + n.n + '.', n.id);
    }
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
  const p = G.pl[f.at];
  if (p.o >= 0) return 'That world is already owned.';
  if (!hab(f.o, p)) return 'This world is uninhabitable for your race.';
  if (!fs(f).col) return 'No colonists in this fleet.';
  return '';
}

// Colonize the world fleet f is at. New colonies start with 1 factory and 1 mine.
// Returns '' on success, or the reason it failed.
function colonize(f) {
  if (!f) return 'No fleet.';
  const why = colonizeProblem(f);
  if (why) {
    log(why);
    return why;
  }
  const p = G.pl[f.at];
  const col = unloadColonists(f);
  Object.assign(p, { o: f.o, pop: col, fac: 1, mn: 1, q: [], sc: 1 });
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
      q: [],
      sc: 1,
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
  if (f.o) return f.at != null ? 'At ' + G.pl[f.at].n : 'In deep space';
  if (f.dest != null) {
    return (f.at != null ? 'At ' + G.pl[f.at].n + ', bound for ' : 'En route to ') + G.pl[f.dest].n;
  }
  return 'At ' + G.pl[f.at].n;
};

// e.g. "2x Scout, 1x Frigate"
const desc = f =>
  Object.entries(f.sh)
    .filter(e => e[1] > 0)
    .map(([d, n]) => n + 'x ' + G.P[f.o].ds[d].n)
    .join(', ');

// ---------- Production forecast ----------

// Simulate planet p's queue for up to 80 turns. For each item returns
// t = turn it completes (null if never) and lim = turns spent waiting on each resource.
function qsim(p) {
  const P = G.P[p.o];
  const a = res(p) * (1 - P.pct / 100);
  const s = [...p.s];
  const rem = p.q.map(it => [...it.rem]);
  const out = p.q.map(() => ({ t: null, lim: [0, 0, 0, 0] }));
  let i0 = 0;

  for (let t = 1; t <= 80 && i0 < rem.length; t++) {
    for (let k = 0; k < 3; k++) s[k] += (p.mn * p.c[k]) / 100;
    let av = a;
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
