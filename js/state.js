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

// Turns are months: turn 1 is January of START_YEAR. e.g. dateText(14) = "Feb 2501".
// The game's goal as text, e.g. "hold 75 of 150 worlds, or eliminate every rival".
function goalText() {
  const v = VICTORY.find(x => x.k == (G.cfg && G.cfg.win)) || VICTORY[0];
  const all = G.P.length > 2 ? 'every rival' : 'your rival';
  if (v.share) return `hold ${WIN} of ${NPL} worlds, or eliminate ${all}`;
  if (v.year) return `have the highest score in January ${v.year}, or eliminate ${all}`;
  return `eliminate ${all}`;
}

// Month-by-month figures for the Empire History charts (G.hist): yours exactly, and each
// rival's worlds as far as you know them (fog of war applies to the past too).
const HIST_MAX = 1200;
function recordHistory() {
  const own = G.pl.filter(p => p.o == 0);
  const war = G.fl.filter(f => f.o == 0).reduce((a, f) => a + fs(f).atk, 0);
  const rivals = {};
  G.P.forEach((P, o) => o > 0 && (rivals[o] = G.pl.filter(p => p.k && p.k.o == o).length));
  G.hist = G.hist || [];
  G.hist.push({ t: G.turn, w: own.length, pop: Math.round(own.reduce((a, p) => a + p.pop, 0)), goods: own.reduce((a, p) => a + res(p), 0), atk: Math.round(war), rivals });
  if (G.hist.length > HIST_MAX) G.hist.splice(0, G.hist.length - HIST_MAX);
}

// A player's score (for the score victory): 10 per world, 1 per 10k people, 5 per tech level,
// and 1 per 5 attack of its warships.
function score(o) {
  const P = G.P[o];
  const worlds = G.pl.filter(p => p.o == o);
  const pop = worlds.reduce((a, p) => a + p.pop, 0);
  const tech = Object.values(P.t).reduce((a, v) => a + v, 0);
  const atk = G.fl.filter(f => f.o == o).reduce((a, f) => a + fs(f).atk, 0);
  return Math.round(worlds.length * 10 + pop / 10 + tech * 5 + atk / 5);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dateText = t => MONTHS[(t - 1) % 12] + ' ' + (START_YEAR + Math.floor((t - 1) / 12));

// Add a line to the game log (newest first, max 60).
const log = m => {
  G.log.unshift(dateText(G.turn) + ': ' + m);
  G.log.length = Math.min(G.log.length, 60);
};

// Record a turn-report event: k = kind (see EVK in ui.js), t = text (may contain HTML),
// pid = related planet id, fid = related fleet id, bid = battle id (each gets a button).
// go = 'prod' makes the world button open that world's production queue instead.
const evt = (k, t, pid, fid, bid, go) => {
  G.ev.push({ k, t, pid, fid, bid, go });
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
// The share of world p's scanner range that identifies (see SCN and SCAN_ID_PER_TECH).
const scanShare = p => Math.min(SCAN_ID_MAX, SCN[p.sc || 1].fr * (1 + SCAN_ID_PER_TECH * G.P[p.o].t.s));

const psr = p => {
  const P = G.P[p.o];
  return SCN[p.sc || 1].r * (1 + 0.05 * P.t.s) * P.r.scanR;
};

// Habitability (0-100) of planet p for player o. Races with low tolerance (tol) suffer less.
const hab = (o, p) => {
  const P = G.P[o];
  return Math.max(0, Math.round(100 - (Math.abs(p.temp - P.temp) + Math.abs(p.grav - P.grav)) * P.r.tol));
};

const slots = p => Math.floor(p.pop / 10); // factories and mines the population can run

// Factories and mines beyond what the population can run (e.g. after colonists left or people
// were killed) stand idle until the population grows back.
const workingFac = p => Math.min(p.fac, slots(p));
const workingMines = p => Math.min(p.mn, slots(p));

// Most defenses a world can build and man: 1 per DEF_PER_POP k people plus 1 per DEF_PER_FAC
// working factories (at least 1).
const defCap = p => Math.max(1, Math.floor(p.pop / DEF_PER_POP + workingFac(p) / DEF_PER_FAC));
const cap = p => hab(p.o, p) * 10; // max population

// Refining: factories turn surplus minerals (above REFINE_RESERVE of a kind) into goods.
// Returns the goods made and the minerals used, [transition, noble, light]. s = stockpile.
function refine(p, s = stockOf(p)) {
  const need = queueNeed(p);
  const spare = s.map((v, k) => Math.max(0, v - Math.max(REFINE_RESERVE, need[k])));
  const tot = spare.reduce((a, b) => a + b, 0);
  const units = Math.min(tot, workingFac(p) * REFINE_PER_FAC);
  return { goods: units * REFINE_GOODS, take: spare.map(v => (tot ? (units * v) / tot : 0)) };
}

// Goods made per turn: from population and factories, plus refined minerals.
const baseGoods = p => {
  const P = G.P[p.o];
  return (p.pop / 25 + workingFac(p) * 0.8) * P.r.econ * (1 + 0.08 * P.t.e);
};
// Goods world p makes a month (computer players' scaled by the difficulty).
const res = p => Math.floor((baseGoods(p) + refine(p).goods) * (p.o > 0 && G.P[p.o].ai ? difficulty().goods : 1));

// ---------- Minerals: stockpiles and starport pools ----------
// A world's minerals are its own stockpile (p.s), unless it's in a pool (p.pool, an index into
// G.pools): then they're the pool's, shared by every member.
const stockOf = p => (p.pool != null && G.pools && G.pools[p.pool] ? G.pools[p.pool].s : p.s);
// Minerals still owed by the items in world p's queue (or, in a pool, all its members' queues,
// as worked out when the pools were last built).
function queueNeed(p) {
  if (p.pool != null && G.pools && G.pools[p.pool]) return G.pools[p.pool].need;
  const n = [0, 0, 0];
  for (const it of p.q) for (let k = 0; k < 3; k++) n[k] += it.rem[k + 1];
  return n;
}
// q under another name, for code that has its own q.
const queueItem = (p, t, d) => q(p, t, d);

// Is queue item `it` at world p held up for minerals (more owed than the stock has)?
const mineralShort = (p, it) => it.rem.slice(1).some((v, k) => v > stockOf(p)[k] + 1e-9);
// Items in world p's queue that can go ahead now (not held up for minerals).
const readyItems = p => p.q.filter(it => !mineralShort(p, it)).length;
// Most items a queue holds while topping it up (so items waiting on minerals can't pile up).
const QUEUE_MAX = 5;
// Minerals that world p's stock has left over after what its queue still owes.
const freeMinerals = p => {
  const need = queueNeed(p);
  return stockOf(p).map((v, k) => v - need[k]);
};
// Mineral cost of a queue item of type t (d as for q) for player P.
function itemCost(P, t, d) {
  if (t == 'fac') return FAC_COST;
  if (t == 'mine') return MINE_COST;
  if (t == 'def') return DEF_COST;
  if (t == 'scan') return SCN[d].c;
  if (t == 'port') return PORT_COST;
  return ds(P, P.ds[d]).cost;
}

// Player o's minerals in all: its worlds' own stockpiles plus its pools.
function empireMinerals(o) {
  const t = [0, 0, 0];
  G.pl.forEach(p => p.o == o && p.pool == null && p.s.forEach((v, k) => (t[k] += v)));
  (G.pools || []).forEach(L => L.o == o && L.s.forEach((v, k) => (t[k] += v)));
  return t;
}
// Rebuild the mineral pools for the month: break up the old ones (each member still held takes
// an equal share back into its own stockpile), then pool every group of starport worlds that
// share a patch of their owner's real territory. Run at the start of each month.
function rebuildPools() {
  (G.pools || []).forEach(L => {
    const members = L.ids.map(i => G.pl[i]).filter(p => p.o == L.o);
    members.forEach(p => p.s.forEach((_, k) => (p.s[k] += L.s[k] / members.length)));
  });
  G.pl.forEach(p => (p.pool = null));
  G.pools = [];
  const T = trueTerritory();
  G.P.forEach((P, o) => {
    const groups = {};
    G.pl.forEach(p => {
      if (p.o != o || !p.port) return;
      const id = patchAt(T, o, p.x, p.y);
      if (id) (groups[id] = groups[id] || []).push(p);
    });
    Object.values(groups).forEach(ws => {
      if (ws.length < 2) return;
      const L = { o, ids: ws.map(p => p.id), s: [0, 0, 0], need: [0, 0, 0] };
      ws.forEach(p => {
        p.s.forEach((v, k) => (L.s[k] += v));
        p.s = [0, 0, 0];
        p.pool = G.pools.length;
        p.q.forEach(it => {
          for (let k = 0; k < 3; k++) L.need[k] += it.rem[k + 1];
        });
      });
      G.pools.push(L);
    });
  });
}

// Roll world p's type (from its temperature and gravity; see WORLD_TYPES) and its mineral
// concentrations for that type.
function rollMinerals(p) {
  const W = worldType(p.temp, p.grav);
  p.wt = WORLD_TYPES.indexOf(W);
  p.c = W.c.map(([lo, hi], k) => (k == 1 && R() < W.rich ? rr(RICH_NOBLE[0], RICH_NOBLE[1] + 1) : rr(lo, hi + 1)));
}

// Minerals mined per turn at world p, [transition, noble, light].
const mined = p => p.c.map(c => (workingMines(p) * c * G.P[p.o].r.mine) / 100);

// How player P's research is split between fields: focus% to the focus field, the rest equally.
// ---------- Research tree (see TECHS) ----------
// A tech is named by field and level, e.g. 'w3'. Level i of field k needs level i-1 of k, plus
// any "pre" levels in other fields. Past TECH_ROW come refinements, which need nothing else.
const techId = (k, i) => k + i;
const techOf = id => ({ k: id[0], i: +id.slice(1) });
const techPre = (k, i) => (i <= TECH_ROW && TECHS[k][i - 1][1]) || {};
const techName = (k, i) => (i <= TECH_ROW ? TECHS[k][i - 1][0] : `${FLD[k]} refinement ${i - TECH_ROW}`);
// Field k's next tech can be researched now (its other-field needs are met).
const techOpen = (P, k) => Object.entries(techPre(k, P.t[k] + 1)).every(([f, l]) => P.t[f] >= l);
// The field whose next tech is the first step towards tech (k, i), or null if it's done.
function techStep(P, k, i) {
  if (P.t[k] >= i) return null;
  const j = P.t[k] + 1;
  for (const [f, l] of Object.entries(techPre(k, j))) {
    if (P.t[f] < l) return techStep(P, f, l);
  }
  return k;
}
// Every tech not yet researched on the way to tech (k, i), including it, as ids.
function techPath(P, k, i, out = new Set()) {
  for (let j = P.t[k] + 1; j <= i; j++) {
    if (out.has(techId(k, j))) continue;
    out.add(techId(k, j));
    for (const [f, l] of Object.entries(techPre(k, j))) techPath(P, f, l, out);
  }
  return out;
}
// Player P's research goal (moved on to the next tech of its field once reached).
function researchGoal(P) {
  let g = techOf(P.goal || 'w1');
  if (P.t[g.k] >= g.i) P.goal = techId(g.k, P.t[g.k] + 1);
  return techOf(P.goal);
}
// The field getting the focus share: the next step towards the goal.
const focusField = P => {
  const g = researchGoal(P);
  return techStep(P, g.k, g.i) || g.k;
};
// Share of research for each field: the focus step gets P.focus %, and the rest is shared
// equally by every other field whose next tech is open. Fields waiting on another field get none.
function researchShare(P) {
  const ks = Object.keys(FLD);
  const fk = focusField(P);
  const f = (P.focus != null ? P.focus : FOCUS_DEFAULT) / 100;
  const others = ks.filter(k => k != fk && techOpen(P, k));
  const share = Object.fromEntries(ks.map(k => [k, 0]));
  share[fk] = others.length ? f : 1;
  others.forEach(k => (share[k] = (1 - f) / others.length));
  return share;
}

// Centre of fleet f's auto-intercept range: the fleet itself ('fleet' mode) or its post ('area').
const icCentre = f => (f.ic.mode == 'fleet' ? f : f.ic);

// Research cost to go from level l to l+1.
const rc = l => Math.round(25 * Math.pow(l + 1, 1.5));

// The best defense type player P can build, and the strength of one such defense.
const defTier = P => DEFS.filter(D => ok(P, D.req)).pop();
const defStr = P => {
  const D = defTier(P);
  return { atk: D.atk * (1 + 0.12 * P.t.w) * P.r.def, hp: D.hp * (1 + 0.12 * P.t.a) * P.r.def };
};

// ---------- Ships and fleets ----------

// Stats of design d for player P. Parts are summed from their stats in PARTS.
// Ship stats are needed hundreds of thousands of times a month (every detection check sums a
// fleet's ships), so each design's stats are cached, and worked out again only when the design,
// its owner's tech or race, or the game pace changes. The cached object is shared: don't change it.
const DS_CACHE = new WeakMap();
function ds(P, d) {
  const key = d.h + ':' + d.s.join(',') + ':' + [P.t.w, P.t.p, P.t.a, P.t.c, P.t.s, P.t.l].join('-') + ':' + P.r.n + ':' + pace('ship');
  const c = DS_CACHE.get(d);
  if (c && c.key == key) return c.v;
  const v = designStats(P, d);
  DS_CACHE.set(d, { key, v });
  return v;
}
function designStats(P, d) {
  const H = HULLS[d.h];
  const sum = k => d.s.reduce((a, x) => a + ((PARTS[x] || {})[k] || 0), 0);
  const cost = [...H.c];
  d.s.forEach(k => partCost(k, d.h).forEach((v, i) => (cost[i] += v)));

  const m = (1 + 0.12 * P.t.w) * P.r.atk * (H.weaponX || 1); // weapon multiplier
  const dmg = kind => d.s.reduce((a, x) => a + (PARTS[x].kind == kind ? PARTS[x].dmg : 0), 0) * m;
  const b = dmg('b');
  const mi = dmg('mi');
  const ra = dmg('ra');
  const sh = sum('sh');
  const jm = sum('jm');
  const ns = sum('ns');

  const mass = H.m + d.s.reduce((a, k) => a + partMass(k, d.h), 0);
  // Fuel: what the ship carries and burns a month (less with a drive regulator and Logistics).
  const fuelCap = H.fuel * (FUEL_MONTHS + sum('fuelX'));
  const fuelUse = H.fuel * (1 - Math.min(FUEL_REGULATOR, sum('regX'))) * (1 - Math.min(FUEL_TECH_MAX, FUEL_PER_LEVEL * (P.t.l || 0)));
  const th = sum('th') * (1 + 0.1 * P.t.p);
  // Stealth 0..CLOAK_MAX: the share of enemy scanner range this ship hides from.
  const cloak = Math.min(CLOAK_MAX, sum('ck') * (CLOAK_BASE + CLOAK_PER_TECH * P.t.c) + P.r.cloak);

  return {
    cost,
    mass,
    th,
    // Speed in ly per turn, scaled by the game pace (see SLOW and G.speed).
    spd: Math.max(1, Math.round(Math.min(220, 10 + 50 * Math.pow(th / mass, 0.75)) * P.r.spd * pace('ship'))),
    cp: H.cp, // command points
    b,
    mi,
    ra,
    atk: b + mi + ra,
    sh,
    jm,
    hp: (H.hp + sum('hp')) * (1 + 0.12 * P.t.a) * (H.armorX || 1),
    col: sum('col'),
    // Scanner range: stacking more scanners helps less and less (strength ^ SCAN_STACK).
    scan: ns ? Math.round((SCAN_BASE + SCAN_PER_TECH * P.t.s) * Math.pow(ns, SCAN_STACK)) : 0,
    ns,
    cloak,
    // Evasion (before the fleet's scanner mode): small ships dodge more.
    ev: Math.min(EVADE_MAX, EVADE_K / Math.sqrt(mass) + EVADE_PER_JAMMER * jm + EVADE_PER_STEALTH * cloak),
    fuelCap,
    fuelUse,
    boom: sum('boom'), // refuelling booms
    skim: H.fuel * sum('skimX'), // fuel made a month parked at any world
    scoop: sum('scoop'), // fuel made a month while moving
  };
}

// Game pace multiplier for 'ship' speed, population 'growth' or 'research' (see SLOW).
const pace = k => ((G && G.speed && G.speed[k]) || 1) / SLOW;

// Command points: player o's ships in service (colony hulls are exempt), and its limit.
const cpUsed = o =>
  G.fl.filter(f => f.o == o).reduce((a, f) => a + Object.entries(f.sh).reduce((b, [d, n]) => b + shipCP(G.P[o], G.P[o].ds[d]) * n, 0), 0);

// Command points one ship of design d uses: its hull's, except that an armed colony ship is a
// troop ship and uses ARMED_COLONY_CP even on a colony hull.
function shipCP(P, d) {
  const t = ds(P, d);
  return t.col > 0 && t.atk > 0 ? Math.max(ARMED_COLONY_CP, HULLS[d.h].cp) : HULLS[d.h].cp;
}

// Colony ships player o has in service (ships carrying colonists, counted one by one).
const colonyShips = o =>
  G.fl.filter(f => f.o == o).reduce((a, f) => a + Object.entries(f.sh).reduce((b, [d, n]) => b + (ds(G.P[o], G.P[o].ds[d]).col > 0 ? n : 0), 0), 0);
// The limit: CP_BASE, plus CP_PER_WORLD per world held, plus 1 per CP_FACTORIES factories across
// all worlds, plus CP_PER_LEVEL per Logistics level.
const cpCap = o => {
  const own = G.pl.filter(p => p.o == o);
  const fac = own.reduce((a, p) => a + p.fac, 0);
  return CP_BASE + CP_PER_WORLD * own.length + Math.floor(fac / CP_FACTORIES) + CP_PER_LEVEL * (G.P[o].t.l || 0);
};

// Damage fleet f's ships of design d carry (armor points lost, shared among them).
const dmgOf = (f, d) => (f.dmg && f.dmg[d]) || 0;

// Combined stats of fleet f. Speed is that of the slowest ship; scan is the best.
// hp is the armor left after damage; hpMax is undamaged armor.
// Stealth and evasion are averaged by mass, so one big ship gives the whole fleet away.
// Noise (from jammers) is how much closer enemies must be to identify the fleet.
function fs(f) {
  const P = G.P[f.o];
  const s = { spd: 1e9, b: 0, mi: 0, ra: 0, atk: 0, hp: 0, col: 0, sh: 0, jm: 0, scan: 0, n: 0, mass: 0, cloak: 0, ev: 0, fuelCap: 0, fuelUse: 0, boom: 0, skim: 0, scoop: 0 };
  let cloakMass = 0;
  let evMass = 0;
  for (const d in f.sh) {
    const n = f.sh[d];
    if (n <= 0) continue;
    const t = ds(P, P.ds[d]);
    s.spd = Math.min(s.spd, t.spd);
    for (const k of ['b', 'mi', 'ra', 'atk', 'hp', 'col', 'sh', 'jm', 'fuelCap', 'fuelUse', 'boom', 'skim', 'scoop']) s[k] += t[k] * n;
    s.scan = Math.max(s.scan, t.scan);
    s.n += n;
    s.mass += t.mass * n;
    cloakMass += t.cloak * t.mass * n;
    evMass += evasion(t, f) * t.mass * n;
  }
  s.hpMax = s.hp;
  for (const d in f.sh) s.hp -= dmgOf(f, d);
  s.cloak = s.mass ? cloakMass / s.mass : 0;
  s.ev = s.mass ? evMass / s.mass : 0;
  s.noise = s.n ? Math.min(NOISE_MAX, (NOISE_PER_JAMMER * s.jm) / s.n) : 0;
  // Fuel: f.fuel is the share of the fleet's tanks that's full (missing = full).
  s.fuel = s.fuelCap * fuelShare(f);
  s.months = s.fuelUse ? s.fuel / s.fuelUse : Infinity; // months of fuel left
  return s;
}

// ---------- Fuel ----------
// A fleet's fuel is kept as the share of its tanks that's full (f.fuel, 0..1; missing = full),
// so it stays right when ships are lost. New ships join full; merged fleets pool their fuel.
const fuelShare = f => (f.fuel == null ? 1 : f.fuel);
const outOfFuel = f => fuelShare(f) <= 1e-6;
// Fuel capacity of ships sh ({design: count}) of player o.
const fuelCapOf = (o, sh) => Object.entries(sh).reduce((a, [d, n]) => a + ds(G.P[o], G.P[o].ds[d]).fuelCap * n, 0);
// Pool fuel when ships sh (holding share `share` of their tanks) join fleet f. Call before adding them.
function poolFuel(f, sh, share = 1) {
  const a = fuelCapOf(f.o, f.sh);
  const b = fuelCapOf(f.o, sh);
  if (a + b > 0) f.fuel = (fuelShare(f) * a + share * b) / (a + b);
}
// Months of fuel fleet f needs to reach p (and with back = true, to get home from there too: to
// its owner's world nearest p). Each month it ends away from home costs a month's fuel, and it
// needs some fuel left to move at all, so the month it arrives at one of its worlds is free but
// it must still have a little in the tank (FUEL_EPS) to set off on it.
const FUEL_EPS = 0.01;
function fuelMonths(f, p, back) {
  const spd = fs(f).spd;
  const out = Math.ceil(dist(f, p) / spd - 1e-9);
  if (!back) return p.o == f.o && p.n ? out - 1 + FUEL_EPS : out;
  const home = nearestOwn(f.o, p);
  return out + (home ? Math.ceil(dist(p, home) / spd - 1e-9) : Infinity) - 1 + FUEL_EPS;
}
// Player o's world nearest point p (or null).
function nearestOwn(o, p) {
  let best = null;
  let bd = Infinity;
  for (const q of G.pl) {
    if (q.o != o) continue;
    const d = dist(p, q);
    if (d < bd) [best, bd] = [q, d];
  }
  return best;
}
// Can fleet f fly to p with the fuel it has (and get home again, if back)? Fleets at one of
// their owner's worlds count as full, as they refuel before leaving.
function fuelReach(f, p, back) {
  const s = fs(f);
  if (!isFinite(s.months)) return true;
  const home = f.at != null && G.pl[f.at].o == f.o;
  const months = home ? s.fuelCap / s.fuelUse : s.months;
  return fuelMonths(f, p, back) <= months + 1e-9;
}

// Evasion of a ship with stats t in fleet f: passive scanning makes it a little harder to target,
// and unarmed ships do nothing but dodge.
const evasion = (t, f) =>
  Math.min(EVADE_MAX, t.ev + (f && f.scan != 'active' ? EVADE_PASSIVE : 0) + (t.atk == 0 ? EVADE_UNARMED : 0));

// Extra evasion (may be negative) for a ship of speed spd under fire from ships averaging speed vs.
const speedEvasion = (spd, vs) =>
  EVADE_PER_SPEED * Math.max(EVADE_SPEED_MIN, Math.min(EVADE_SPEED_MAX, spd / vs - 1));

// How far fleet f's scanners see: fleets without a scanner module still see SCAN_NONE ly.
// Passive scanning cuts the range (but keeps the fleet harder to spot).
const fleetScan = f => (fs(f).scan || SCAN_NONE) * (f.scan == 'active' ? 1 : PASSIVE_SCAN);

// The share of a fleet scanner's range that gives full detail, for player P.
const detailShare = P => Math.min(FLEET_DETAIL_MAX, FLEET_DETAIL + FLEET_DETAIL_PER_TECH * P.t.s);

// New fleets scan passively; auto-scouting switches a fleet to active (see setAuto).
const defaultScanMode = () => 'passive';

// Turn auto-scouting on (from world id `from`) or off (null). The fleet flies to `from`
// scanning passively (so it doesn't give away where it came from), then scans actively while
// it explores (f.autoLive). Turning it off goes back to passive.
function setAuto(f, from) {
  const was = f.auto != null;
  f.auto = from;
  f.autoLive = false;
  if (was || from != null) f.scan = 'passive';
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
  poolFuel(f, sh);
  for (const d in sh) f.sh[d] = (f.sh[d] || 0) + sh[d];
  return f;
}

// Are fleets a and b in the same place (same world, or close together in deep space), both idle?
const samePlace = (a, b) =>
  !moving(a) && !moving(b) && (a.at != null ? a.at == b.at : b.at == null && dist(a, b) <= SAME_PLACE);

// Move all of fleet `from`'s ships into fleet `into`.
function mergeFleets(into, from) {
  poolFuel(into, from.sh, fuelShare(from));
  into.dmg = into.dmg || {};
  for (const d in from.sh) {
    into.sh[d] = (into.sh[d] || 0) + from.sh[d];
    if (dmgOf(from, d)) into.dmg[d] = dmgOf(into, d) + dmgOf(from, d);
  }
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
  const g = newFleet(f.o, f.at, f.x, f.y, sh);
  g.fuel = f.fuel; // both parts keep the same share of their tanks
  // Damage moves with the ships, in proportion.
  g.dmg = {};
  for (const d in sh) {
    const moved = (dmgOf(f, d) * sh[d]) / f.sh[d];
    if (moved) {
      g.dmg[d] = moved;
      f.dmg[d] -= moved;
    }
    f.sh[d] -= sh[d];
  }
  tidy();
  return g;
}

// What scrapping fleet f returns: SCRAP_RETURN of its ships' cost, [goods, transition, noble, light].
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
    for (const d in f.dmg || {}) if (!f.sh[d] || f.dmg[d] <= 0.01) delete f.dmg[d];
  });
  G.fl = G.fl.filter(f => Object.keys(f.sh).length);
  if (!G.fl.some(f => f.id == G.fsel)) G.fsel = null;
  G.fl.forEach(f => {
    if (f.tgt != null && !G.fl.some(g => g.id == f.tgt)) f.tgt = null;
  });
}

// Queue an item at planet p: 'fac', 'mine', 'def', 'scan' (d = level), 'port' (starport) or
// 'ship' (d = design index).
function q(p, t, d) {
  const P = G.P[p.o];
  let item;
  if (t == 'fac') item = { t, l: 'Factory', rem: [...FAC_COST] };
  else if (t == 'mine') item = { t, l: 'Mine', rem: [...MINE_COST] };
  else if (t == 'def') item = { t, l: 'Defense', rem: [...DEF_COST] };
  else if (t == 'scan') item = { t, lv: d, l: 'Scanner: ' + SCN[d].n, rem: [...SCN[d].c] };
  else if (t == 'port') item = { t, l: 'Starport', rem: [...PORT_COST] };
  else item = { t, d, l: P.ds[d].n, rem: [...ds(P, P.ds[d]).cost] };
  item.full = [...item.rem]; // full cost, to work out what's been paid
  p.q.push(item);
}

// " (surveys worlds from a distance)" for planetary scanners that can.
const scanNote = S => (SCN.indexOf(S) >= SURVEY_SCANNER ? ' (surveys worlds from a distance)' : '');

// Everything player P's tech currently allows (part ids, scanner levels, defense types), as
// readable names. Used to spot what a research breakthrough just unlocked.
function unlocked(P) {
  return [
    ...HULLS.filter(H => H.req && ok(P, H.req)).map(H => H.n + ' (hull)'),
    ...Object.values(PARTS).filter(x => x.req && ok(P, x.req)).map(x => x.n + ' (ship part)'),
    ...SCN.filter((S, i) => i > 1 && ok(P, { s: S.req })).map((S, i) => S.n + ' scanner' + scanNote(S)),
    ...DEFS.filter((D, i) => i > 0 && ok(P, D.req)).map(D => D.n + ' (defense)'),
  ];
}

// Things that need level lv in field k (with any other requirements they have), for the Research tab.
function unlocksAt(k, lv) {
  const other = r => {
    const rest = Object.entries(r).filter(([f]) => f != k);
    return rest.length ? ' (also needs ' + reqt(Object.fromEntries(rest)) + ')' : '';
  };
  const out = [];
  HULLS.forEach(H => H.req && H.req[k] == lv && out.push(H.n + ' hull' + other(H.req)));
  Object.values(PARTS).forEach(x => {
    if (x.req && x.req[k] == lv) out.push(x.n + ' ship part' + other(x.req));
  });
  if (k == 's') SCN.forEach((S, i) => i > 1 && S.req == lv && out.push(S.n + ' scanner' + scanNote(S)));
  DEFS.forEach(D => D.req[k] == lv && out.push(D.n + ' defense' + other(D.req)));
  return out;
}

// ---------- New game ----------

// Galaxy shape, rolled once per game in newGame (see makeGal): the shape (see GALAXY_SHAPES),
// how far spiral arms wind, a random rotation so each game's galaxy faces a different way, and
// whatever else the shape needs (arms, bar, arm segments, clumps, companion, cluster centres).
let GAL = { shape: 'spiral', arms: 2, turns: 1.1, rot: 0 };

// Shapes drawn with spiral arms (see armCurve), and shapes that look the same at any rotation.
const ARMED_SHAPES = ['spiral', 'spiral3', 'spiral4', 'barred', 'flocculent', 'interacting'];
const ROUND_SHAPES = ['ring', 'elliptical', 'clusters'];

// A galaxy of the given shape, rolled with rnd (R in a game, Math.random for the title screen).
// Shapes from before build 92 roll only turns and rot, so their seeded galaxies stay the same.
function makeGal(shape, rnd) {
  const turns = 0.6 + rnd() * 0.25;
  const M = { shape, arms: 2, turns, rot: rnd() * 2 * Math.PI };
  const noise = () => rnd() + rnd() + rnd() - 1.5;
  if (shape == 'spiral3') Object.assign(M, { arms: 3, turns: turns * 0.75 });
  if (shape == 'spiral4') Object.assign(M, { arms: 4, turns: turns * 0.6 });
  // Barred: the bar's half-length (share of the radius); the arms start at its ends and wind less.
  if (shape == 'barred') Object.assign(M, { bar: 0.26 + rnd() * 0.08, turns: 0.42 + rnd() * 0.18 });
  // Flocculent: many short arm segments, all winding the same way.
  if (shape == 'flocculent') {
    M.turns = 0.45 + rnd() * 0.2;
    M.segs = [...Array(11 + Math.floor(rnd() * 5))].map(() => ({ a0: rnd() * 2 * Math.PI, r0: 0.15 + rnd() * 0.65, len: 0.15 + rnd() * 0.25 }));
  }
  // Irregular: clumps laid out along a wandering path, then centred and scaled to fit.
  if (shape == 'irregular') {
    let x = 0, y = 0, dir = rnd() * 2 * Math.PI;
    const cl = [];
    const n = 3 + Math.floor(rnd() * 3);
    for (let i = 0; i < n; i++) {
      cl.push({ x, y, r: 0.18 + rnd() * 0.17, w: 0.5 + rnd() });
      dir += (rnd() - 0.5) * 1.6;
      x += 0.35 * Math.cos(dir) + noise() * 0.05;
      y += 0.35 * Math.sin(dir) + noise() * 0.05;
    }
    const W = cl.reduce((a, c) => a + c.w, 0);
    const cx = cl.reduce((a, c) => a + c.x * c.w, 0) / W;
    const cy = cl.reduce((a, c) => a + c.y * c.w, 0) / W;
    const k = 1 / Math.max(1, ...cl.map(c => Math.hypot(c.x - cx, c.y - cy) + c.r * 1.3));
    M.clumps = cl.map(c => ({ x: (c.x - cx) * k, y: (c.y - cy) * k, r: c.r * k, w: c.w }));
    M.wsum = W;
  }
  // Interacting pair: a two-arm spiral (main = its radius) with a small companion beyond the tip
  // of one arm; shift moves the pair so it sits in the middle.
  if (shape == 'interacting') {
    M.turns = 0.55 + rnd() * 0.15;
    M.main = 0.7;
    const ae = M.turns * 2 * Math.PI;
    const cx = M.main * 1.25 * Math.cos(ae);
    const cy = M.main * 1.25 * Math.sin(ae);
    Object.assign(M, { comp: { x: cx, y: cy, r: 0.16 }, shift: { x: -cx * 0.3, y: -cy * 0.3 } });
  }
  return M;
}

// Number of arms (or arm segments) in galaxy M, for drawing along them.
const armCount = M => (!ARMED_SHAPES.includes(M.shape) ? 0 : M.segs ? M.segs.length : M.arms);

// The middle of arm i of galaxy M at t (0 = inner end, 1 = tip), as [radius, angle], before
// any shift or rotation. Radii are shares of the galaxy's radius.
function armCurve(M, i, t) {
  const TAU = 2 * Math.PI;
  if (M.segs) {
    const s = M.segs[i];
    const r = Math.min(1, s.r0 + s.len * t);
    return [r, s.a0 + r * M.turns * TAU];
  }
  const r0 = M.bar || 0.14;
  const r = (r0 + (1 - r0) * t) * (M.main || 1);
  return [r, (i / M.arms) * TAU + t * M.turns * TAU];
}

// Point on arm i of galaxy M at t, offset by dr (radius) and da (angle), as [x, y] with the
// shift applied (unit radius, not rotated).
function armXY(M, i, t, dr = 0, da = 0) {
  const [r, a] = armCurve(M, i, t);
  const S = M.shift || { x: 0, y: 0 };
  return [(r + dr) * Math.cos(a + da) + S.x, (r + dr) * Math.sin(a + da) + S.y];
}

// A random star position in galaxy M (not clusters), face-on with radius 1 and not rotated:
// {x, y, r: distance from the middle, part: bulge, arm, bar, disc, ring, clump or companion}.
function shapePoint(M, rnd) {
  const TAU = 2 * Math.PI;
  const noise = () => rnd() + rnd() + rnd() - 1.5; // roughly bell-shaped, in -1.5..1.5
  const pol = (r, a, part) => ({ x: r * Math.cos(a), y: r * Math.sin(a), r: Math.abs(r), part });
  const xy = (x, y, part) => ({ x, y, r: Math.hypot(x, y), part });
  // A spiral: about 1 in 6 stars in the central bulge, the rest along the arms, scattered more
  // near the core and less toward the tips.
  const spiral = (scale = 1) => {
    if (rnd() < 0.16) return pol(0.17 * scale * Math.sqrt(rnd()), rnd() * TAU, 'bulge');
    const t = Math.pow(rnd(), 0.85);
    const [r, a] = armCurve(M, Math.floor(rnd() * M.arms), t);
    return pol(r + noise() * 0.04 * scale, a + noise() * (0.24 - 0.12 * t), 'arm');
  };
  switch (M.shape) {
    case 'ring':
      // A broad ring from about half to the full radius, plus a few stars in the middle.
      if (rnd() < 0.06) return pol(0.18 * Math.sqrt(rnd()), rnd() * TAU, 'bulge');
      return pol(0.72 + noise() * 0.13, rnd() * TAU, 'ring');
    case 'elliptical':
      // Densest in the middle, thinning out toward the edge.
      return pol(Math.min(1, Math.abs(noise()) / 1.3), rnd() * TAU, 'bulge');
    case 'lenticular':
      // A large bulge in a smooth, even disc with a fairly sharp edge, and no arms (an
      // elliptical instead fades gradually).
      if (rnd() < 0.3) return pol(0.26 * Math.min(1, Math.abs(noise()) / 1.5), rnd() * TAU, 'bulge');
      return pol(0.92 * Math.pow(rnd(), 0.6), rnd() * TAU, 'disc');
    case 'irregular': {
      if (rnd() < 0.12) return pol(0.85 * Math.sqrt(rnd()), rnd() * TAU, 'disc');
      let w = rnd() * M.wsum;
      const c = M.clumps.find(c => (w -= c.w) < 0) || M.clumps[M.clumps.length - 1];
      return xy(c.x + noise() * c.r * 0.7, c.y + noise() * c.r * 0.7, 'clump');
    }
    case 'flocculent': {
      const u = rnd();
      if (u < 0.14) return pol(0.15 * Math.sqrt(rnd()), rnd() * TAU, 'bulge');
      if (u < 0.34) return pol(Math.pow(rnd(), 0.6), rnd() * TAU, 'disc');
      const [r, a] = armCurve(M, Math.floor(rnd() * M.segs.length), rnd());
      return pol(Math.min(1, r + noise() * 0.03), a + noise() * 0.1, 'arm');
    }
    case 'barred': {
      const u = rnd();
      if (u < 0.1) return pol(0.12 * Math.sqrt(rnd()), rnd() * TAU, 'bulge');
      if (u < 0.3) return xy((rnd() * 2 - 1) * M.bar, noise() * 0.03, 'bar');
      const t = Math.pow(rnd(), 0.85);
      const [r, a] = armCurve(M, Math.floor(rnd() * 2), t);
      return pol(r + noise() * 0.04, a + noise() * (0.2 - 0.1 * t), 'arm');
    }
    case 'interacting': {
      const S = M.shift;
      const K = M.comp;
      const u = rnd();
      let p;
      if (u < 0.15) {
        // The companion: a small, dense ball of stars.
        const r = K.r * Math.min(1, Math.abs(noise()) / 1.4);
        const a = rnd() * TAU;
        p = xy(K.x + r * Math.cos(a), K.y + r * Math.sin(a), 'companion');
      } else if (u < 0.22) {
        // The tidal bridge from the arm's tip to the companion.
        const [r, a] = armCurve(M, 0, 1);
        const f = rnd();
        p = xy(r * Math.cos(a) + (K.x - r * Math.cos(a)) * f + noise() * 0.03, r * Math.sin(a) + (K.y - r * Math.sin(a)) * f + noise() * 0.03, 'arm');
      } else p = spiral(M.main);
      return xy(p.x + S.x, p.y + S.y, p.part);
    }
  }
  return spiral();
}

// Map position of galaxy point (x, y) (radius 1 = the galaxy's radius), rotated by GAL.rot
// unless the shape looks the same at any angle, and viewed at the map's slight tilt.
function galToMap(x, y) {
  const rMax = GW / 2 - 40; // the galaxy reaches near the left and right edges
  const tilt = (GH / 2 - 30) / rMax; // vertical squash so the galaxy fills the map height
  const rot = ROUND_SHAPES.includes(GAL.shape) ? 0 : GAL.rot;
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const clamp = (v, max) => Math.max(20, Math.min(max - 20, Math.round(v)));
  return [clamp(GW / 2 + (x * c - y * s) * rMax, GW), clamp(GH / 2 + (x * s + y * c) * rMax * tilt, GH)];
}

// A random point in this game's galaxy, by its shape.
function galaxyPoint() {
  if (GAL.shape == 'clusters') {
    // Round clumps around the cluster centres, a few stars scattered between them.
    const rMax = GW / 2 - 40;
    const tilt = (GH / 2 - 30) / rMax;
    const clamp = (v, max) => Math.max(20, Math.min(max - 20, Math.round(v)));
    if (R() < 0.08) {
      const r = Math.sqrt(R());
      const a = R() * 2 * Math.PI;
      return galToMap(r * Math.cos(a), r * Math.sin(a));
    }
    const c = GAL.clusters[rr(0, GAL.clusters.length)];
    const r = c.r * Math.sqrt(R());
    const a = R() * 2 * Math.PI;
    return [clamp(c.x + r * Math.cos(a), GW), clamp(c.y + r * Math.sin(a) * tilt, GH)];
  }
  const p = shapePoint(GAL, R);
  return galToMap(p.x, p.y);
}

// Cluster centres for a clusters galaxy: 4 to 7 clumps spread around the map.
function makeClusters() {
  const rMax = GW / 2 - 40;
  const tilt = (GH / 2 - 30) / rMax;
  const n = 4 + rr(0, 4);
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 2 * Math.PI + GAL.rot + (R() - 0.5) * 0.6;
    const d = i == 0 && n > 5 ? 0 : rMax * (0.45 + R() * 0.35);
    out.push({ x: GW / 2 + d * Math.cos(a), y: GH / 2 + d * Math.sin(a) * tilt, r: rMax * (0.2 + R() * 0.08) });
  }
  return out;
}

// A class name no ship design of player P uses yet (for the computer players' designs).
function className(P) {
  const free = CLASS_NAMES.filter(n => !P.ds.some(d => d.n == n));
  return free.length ? free[rr(0, free.length)] : 'Class ' + (P.ds.length + 1);
}

// Start a new game as race ri. speed = pace multipliers {ship, growth, research} (see SLOW);
// name = your empire's name; opts = {rivals, shape, win, seed} from the setup screen.
// Everything that builds the galaxy (the rivals' races, stars, worlds and homeworlds) uses
// random numbers from the seed, so the same seed and settings make the same galaxy.
function newGame(ri, speed, name, opts = {}) {
  const cfg = {
    n: NPL,
    rivals: Math.max(1, Math.min(MAX_RIVALS, opts.rivals || DEFAULT_RIVALS)),
    shape: opts.shape || 'spiral',
    win: opts.win || 'half',
    seed: (opts.seed || '').trim().toUpperCase() || newSeed(),
    diff: opts.diff || 'normal',
  };
  setVictory(cfg.win);
  const v = VICTORY.find(x => x.k == cfg.win);
  if (v && v.year) cfg.endTurn = (v.year - START_YEAR) * 12 + 1;
  RNG = seededRNG(cfg.seed + '|' + cfg.n + '|' + cfg.rivals + '|' + cfg.shape);
  const mk = (r, ai) => ({
    r: RACES[r],
    ai,
    temp: rr(30, 70),
    grav: rr(30, 70),
    t: { w: 0, p: 0, a: 0, e: 0, s: 0, c: 0, l: 0, ...RACES[r].t0 }, // tech levels
    rp: { w: 0, p: 0, a: 0, e: 0, s: 0, c: 0, l: 0 }, // research points banked in each field
    pct: 15, // % of resources spent on research
    goal: 'p2', // research goal tech (see researchGoal)
    focus: FOCUS_DEFAULT, // % of research going to the focus field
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
    speed: { ...SPEED_DEFAULT, ...(speed || {}) }, // game pace multipliers
    empire: esc(name || DEFAULT_EMPIRE), // your empire's name
    cfg, // galaxy size, rivals, shape, victory rule, seed
    pl: [], // planets
    fl: [], // fleets
    log: [],
    ev: [], // this turn's events
    reps: [], // recent turn reports
    met: {}, // rivals contacted
    ly: { scan: 1, fleets: 1, routes: 1, labels: 1, hab: 1, terr: 1 }, // map layers
    z: 1, // zoom
    cx: null, // map centre (null = default)
    cy: null,
    sw: {}, // enemy worlds already seen
    sf: {}, // enemy fleets already seen
    fc: {}, // fleets named after each world so far, by planet id
    bat: [], // recent battles you took part in or saw (see fight in combat.js)
    ctab: { planet: 'over', fleet: 'orders' }, // context panel tab for worlds and fleets
    drawer: null, // open drawer (see DRAWERS in panels.js)
    pools: [], // starport mineral pools (see rebuildPools)
    groups: {}, // fleet number keys: {digit: fleet id}
    bview: null, // id of the battle whose summary is open
    pi: {}, // intelligence on enemy worlds, by planet id: {fact: {v, t}}
    fi: {}, // intelligence on enemy fleets, by fleet id: {fact: {v, t}}
    rt: {}, // rivals' tech levels you've learned, by rival: {field: {v, t}}
    rd: {}, // rivals' ship designs you've learned, by rival: {name: {v, t}}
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
    P: [mk(ri, 0), ...[...Array(cfg.rivals)].map(() => mk(rr(0, RACES.length), 1))],
  };
  for (let o = 1; o <= cfg.rivals; o++) {
    G.rt[o] = {};
    G.rd[o] = {};
  }
  // Ship styles (how each empire's ship icons are drawn): yours as chosen, each rival a
  // different one at random.
  G.P[0].style = SHIP_STYLES.some(s => s[0] == opts.style) ? opts.style : DEFAULT_SHIP_STYLE;
  const freeStyles = SHIP_STYLES.map(s => s[0]).filter(k => k != G.P[0].style);
  G.P.slice(1).forEach(P => (P.style = freeStyles.splice(rr(0, freeStyles.length), 1)[0] || DEFAULT_SHIP_STYLE));

  GAL = makeGal(cfg.shape, R);
  if (cfg.shape == 'clusters') GAL.clusters = makeClusters();

  // Races that start with better tech get it in their starting designs: the best engine,
  // weapon, armor and scanner they can build replace the basic ones, and scouts fill their
  // spare slot with a cloak if the race starts with cloaks.
  G.P.forEach(P => {
    const best = {
      eng: bestPart(P, ['eng', 'ion', 'fus', 'warp'], 'th'),
      beam: bestPart(P, ['beam', 'mis', 'rail', 'las', 'tor', 'plas'], 'dmg'),
      arm: bestPart(P, ['arm', 'tri', 'neu'], 'hp'),
      scan: bestPart(P, ['scan', 'scan2'], 'ns'),
    };
    P.ds.forEach(d => (d.s = d.s.map(k => best[k] || k)));
    if (ok(P, PARTS.cloak.req)) P.ds[0].s.push('cloak');
  });

  // The computer players' designs get class names, so intelligence on a class tells you more
  // than its hull. (Keys identify the AI's standard designs.)
  G.P.forEach(P => {
    if (!P.ai) return;
    P.ds.forEach((d, i) => {
      d.key = 'std' + i;
      d.n = className(P);
    });
  });

  // Place NPL stars in the galaxy's shape, keeping them a minimum distance apart.
  // If placement gets stuck, the minimum distance is relaxed a little.
  let minGap = 42;
  let tries = 0;
  const names = makeStarNames(NPL);
  while (G.pl.length < NPL) {
    const [x, y] = galaxyPoint();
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
        c: [0, 0, 0], // mineral concentrations (see rollMinerals)
        s: [0, 0, 0], // mineral stockpile
        o: -1, // owner (-1 = none)
        pop: 0,
        fac: 0,
        mn: 0,
        def: 0, // defenses
        credit: 0, // goods from scrapped ships, spent on next turn's production
        sc: 1, // scanner level
        q: [], // production queue
        k: null, // what you know about it
      });
    }
  }
  G.pl.forEach(rollMinerals);

  // Homeworlds: yours on a random outer star (not in the crowded core), then each next one as
  // far as possible from the others. Each starts with a scout fleet and colony ship fleets.
  // A race with homeHab < 100 starts on a world that suits it only that well.
  // "Outer" by rank, so it works for any shape: worlds 40-85% of the way out from the centre
  // (not in the crowded middle, nor alone at the very edge).
  // Fuel limits early expansion, so a homeworld needs at least HOME_NEIGHBOURS other stars
  // within HOME_REACH ly (when enough stars have them).
  const byDist = G.pl.slice().sort((a, b) => Math.hypot((a.x - GW / 2) / GW, (a.y - GH / 2) / GH) - Math.hypot((b.x - GW / 2) / GW, (b.y - GH / 2) / GH));
  const neighbours = p => G.pl.filter(q => q != p && dist(p, q) <= HOME_REACH).length;
  const roomy = list => {
    const ok = list.filter(p => neighbours(p) >= HOME_NEIGHBOURS);
    return ok.length >= G.P.length * 2 ? ok : list;
  };
  const outer = roomy(byDist.slice(Math.floor(byDist.length * 0.4), Math.ceil(byDist.length * 0.85)));
  const hs = [outer[rr(0, outer.length)]];
  const pool = roomy(byDist.slice(Math.floor(byDist.length * 0.2), Math.ceil(byDist.length * 0.9))); // not the outermost stars
  for (let i = 1; i < G.P.length; i++) {
    hs.push(
      pool.reduce((b, p) =>
        Math.min(...hs.map(h => dist(h, p))) > Math.min(...hs.map(h => dist(h, b))) ? p : b
      )
    );
  }
  hs.forEach((p, i) => {
    const P = G.P[i];
    // Habitability penalty split between temperature and gravity, pushed away from the edges.
    const off = Math.round((100 - P.r.homeHab) / P.r.tol);
    const dt = Math.ceil(off / 2);
    const shift = (v, d) => (v + d <= 100 ? v + d : v - d);
    Object.assign(p, {
      o: i, pop: P.r.pop0, fac: 10, mn: 10, def: P.r.startDef,
      temp: shift(P.temp, dt), grav: shift(P.grav, off - dt), s: [60, 60, 60], port: true,
    });
    rollMinerals(p); // for its type after the shift
    p.c = p.c.map((v, k) => Math.max(v, HOME_MINERALS[k]));
    const f = addFleet(i, p.id, { 0: 1 });
    for (let c = 0; c < P.r.colShips; c++) addFleet(i, p.id, { 1: 1 }, true);
    if (i == 0) {
      G.home = p.id; // your homeworld (its name is highlighted on the map)
      G.sel = p.id;
      G.fsel = f.id;
    }
  });

  RNG = Math.random; // the galaxy is built; play itself isn't seeded
  log(`Goal: ${goalText()}.`);
  scan();
  G.P.forEach((P, o) => P.ai && aiScan(o));
  G.ev = [];
  $('#ov').style.display = 'none';
  render();
}

// ---------- Scanning and fog of war ----------
// Every player, AI included, sees only what its own worlds' and fleets' scanners show.
// Scanners show presence out to their full range, but full detail only within part of it
// (fr), and intelligence chances fall off with distance.

// Every scanner player o has: position, range r, full-detail share fr, intel chance per turn,
// and who/how it is (for "spotted by" text).
// While nothing moves (the AI deciding, the screen being drawn), each player's scanner list can be
// built once and reused: withScanners(fn) turns that on for the length of fn. Outside it the list
// is built afresh every time, since fleets move, fight and change during the month.
let SCANNERS_CACHE = null;
function withScanners(fn) {
  if (SCANNERS_CACHE) return fn(); // already inside one
  SCANNERS_CACHE = {};
  try {
    return fn();
  } finally {
    SCANNERS_CACHE = null;
  }
}
function scanners(o) {
  if (SCANNERS_CACHE) return SCANNERS_CACHE[o] || (SCANNERS_CACHE[o] = buildScanners(o));
  return buildScanners(o);
}
function buildScanners(o) {
  const out = [];
  G.pl.forEach(p => {
    if (p.o == o) out.push({ x: p.x, y: p.y, r: psr(p), fr: scanShare(p), intel: INTEL_PLANET, who: p.n, how: SCN[p.sc || 1].n + ' planetary scanner' });
  });
  const fr = detailShare(G.P[o]);
  G.fl.forEach(f => {
    if (f.o == o) {
      const how = (fs(f).scan ? '' : 'basic sensors, ') + (f.scan == 'active' ? 'active scan' : 'passive scan');
      out.push({ x: f.x, y: f.y, r: fleetScan(f), fr, intel: f.scan == 'active' ? INTEL_ACTIVE : INTEL_PASSIVE, who: fname(f), how });
    }
  });
  return out;
}

// Rival scanners as far as your intelligence goes, for the scan coverage layer: every world you
// know a rival holds, assumed to have the best planetary scanner their known Scanners tech allows
// (level 0 if you've no intelligence on it), and every rival fleet you can see now, with its
// real sensors if you can identify it, otherwise basic sensors.
function knownEnemyScanners() {
  const src = scanners(0);
  const out = [];
  G.pl.forEach(p => {
    const o = p.o > 0 && det(p.x, p.y) == 2 ? p.o : p.k && p.k.o > 0 ? p.k.o : 0;
    if (!o) return;
    const lv = G.rt[o] && G.rt[o].s ? G.rt[o].s.v : 0;
    const best = SCN.filter((s, i) => i && (s.req || 0) <= lv).pop();
    out.push({ x: p.x, y: p.y, r: best.r * (1 + 0.05 * lv) });
  });
  G.fl.forEach(f => {
    if (f.o <= 0) return;
    const d = detFleet(f, 0, src);
    if (d) out.push({ x: f.x, y: f.y, r: d == 2 ? fleetScan(f) : SCAN_NONE * PASSIVE_SCAN });
  });
  return out;
}

// How well player o can see point (x, y): 0 = not at all, 1 = presence only, 2 = full detail.
function detAt(o, x, y, src = scanners(o)) {
  let d = 0;
  src.forEach(s => {
    const dd = Math.hypot(s.x - x, s.y - y);
    if (dd <= s.r) d = Math.max(d, dd <= s.r * s.fr ? 2 : 1);
  });
  return d;
}
const det = (x, y) => detAt(0, x, y);

// How clearly player o sees point (x, y) in full detail: 1 = right on top of a scanner, falling
// to 0 at the edge of the full-detail zone (and 0 outside it). Used for population estimates.
function clarity(o, x, y, src = scanners(o)) {
  let c = 0;
  src.forEach(s => {
    const dd = Math.hypot(s.x - x, s.y - y);
    if (dd <= s.r * s.fr) c = Math.max(c, 1 - dd / (s.r * s.fr));
  });
  return c;
}

// How well player o (default you) can see fleet f: 0 = not at all, 1 = presence, 2 = full detail.
// Cloaks shrink the range scanners see it from (the viewer's Scanners tech counters this);
// scanning actively makes a fleet easier to spot. Jammers make it harder to identify (you must
// be closer for full detail), but their noise gives it away to nearby worlds and fleets.
// detFleetInfo also says which of o's scanners gives the best view (the closest one, among
// those giving the best level): {d, by: scanner, dd: distance, heard: true if only jammer noise}.
function detFleetInfo(f, o = 0, src) {
  if (f.o == o) return { d: 2 };
  const s = fs(f);
  const cloak = Math.max(0, s.cloak - CLOAK_SCAN_COUNTER * G.P[o].t.s);
  const expose = f.scan == 'active' ? ACTIVE_EXPOSURE : 1;
  let best = { d: 0, dd: 1e9 };
  (src || scanners(o)).forEach(sc => {
    const range = sc.r * (1 - cloak) * expose;
    const dd = dist(sc, f);
    if (dd > range) return;
    const d = dd <= range * sc.fr * (1 - s.noise) ? 2 : 1;
    if (d > best.d || (d == best.d && dd < best.dd)) best = { d, by: sc, dd };
  });
  if (!best.d && s.jm > 0) {
    const heard = NOISE_RANGE + NOISE_RANGE_PER_JAMMER * Math.sqrt(s.jm);
    const ears = [...G.pl.filter(p => p.o == o).map(p => ({ x: p.x, y: p.y, who: p.n })), ...G.fl.filter(g => g.o == o).map(g => ({ x: g.x, y: g.y, who: fname(g) }))];
    const near = ears.map(e => [dist(e, f), e]).filter(([dd]) => dd <= heard).sort((a, b) => a[0] - b[0])[0];
    if (near) best = { d: 1, by: near[1], dd: near[0], heard: true };
  }
  return best;
}
const detFleet = (f, o = 0, src) => detFleetInfo(f, o, src).d;

// How you're seeing enemy fleet f, e.g. "Spotted by Vela Fleet 2 (active scan) at 40 ly: full detail."
function spottedText(f) {
  const i = detFleetInfo(f);
  if (!i.d || !i.by) return '';
  const what = i.d == 2 ? 'full detail' : 'presence only';
  if (i.heard) return `Heard by ${i.by.who} at ${Math.round(i.dd)} ly: its jammers\u2019 noise gives it away (${what}).`;
  return `Spotted by ${i.by.who} (${i.by.how}) at ${Math.round(i.dd)} ly: ${what}.`;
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
    `${(WORLD_TYPES[p.wt] || { n: '' }).n.toLowerCase()} world, minerals (${MINERALS}) ${cf(p.c, 1, Math.round)}`
  );
}

// What player o (default you) can learn of planet p's habitability and minerals:
//   2 = surveyed: exact habitability and minerals. Needs one of o's fleets in orbit (parked at
//       the world at the end of a turn), or a Penetrating+ planetary scanner's full-detail zone.
//   1 = scanned from a distance (within any of o's scanner ranges, e.g. a flyby): only a rough
//       habitability band (see habBand), no minerals.
//   0 = nothing.
function habDet(p, o = 0, src) {
  if (p.o == o) return 2;
  if (G.fl.some(f => f.o == o && f.at == p.id && !moving(f))) return 2;
  if (G.pl.some(q => q.o == o && (q.sc || 1) >= SURVEY_SCANNER && dist(q, p) <= psr(q) * scanShare(q))) return 2;
  return detAt(o, p.x, p.y, src) ? 1 : 0;
}
const surveyed = p => p.o == 0 || (p.k && p.k.h >= 2);

// Rough habitability band from a distant scan: [label, colour var].
function habBand(h) {
  if (h == 0) return ['hostile', '--bad'];
  if (h < 34) return ['poor', '--p1'];
  if (h < 67) return ['fair', '--ok'];
  return ['good', '--ok'];
}

// Population as you see it: exact for worlds you have a fleet orbiting, else a rough estimate (to 25k).
const popSeen = (p, orbit) => (orbit ? { pop: Math.round(p.pop), approx: false } : { pop: Math.max(25, Math.round(p.pop / 25) * 25), approx: true });

// Update what you know about planets, and report surveys, first sightings and intelligence.
function scan() {
  const src = scanners(0);
  G.pl.forEach(p => {
    const d = detAt(0, p.x, p.y, src);
    if (!d) return;
    if (p.o > 0 && !G.sw[p.id]) {
      G.sw[p.id] = 1;
      G.met[p.o] = 1;
      evt('detect', 'First contact: ' + NAMEP[p.o] + ' world ' + p.n + ' detected.', p.id);
    }
    const knewHab = (p.k && p.k.h) || 0;
    const orbit = G.fl.some(f => f.o == 0 && f.at == p.id && !moving(f));
    const seen = d == 2 ? popSeen(p, orbit) : { pop: null, approx: false };
    p.k = { o: p.o, pop: seen.pop, approx: seen.approx, t: G.turn, h: Math.max(knewHab, habDet(p, 0, src)) };
    // First survey of a world that isn't yours: report what's there.
    if (knewHab < 2 && p.k.h == 2 && p.o != 0) evt('scout', p.n + ' surveyed: ' + surveyText(p) + '.', p.id);
  });

  G.fl.forEach(f => {
    if (f.o > 0 && !G.sf[f.id] && detFleet(f, 0, src)) {
      G.sf[f.id] = 1;
      G.met[f.o] = 1;
      const n = nearestPlanet(f);
      evt('detect', NAMEP[f.o] + ' fleet (' + shipCountText(f) + ') detected near ' + n.n + '.', n.id, f.id);
    }
  });
  gatherIntel(src);
}

// Intelligence: every enemy world and fleet you can see has a chance each turn to give away one
// fact, chosen at random. The chance comes from the best scanner in range (active fleet scanners
// are best, planetary scanners worst) and falls off with distance; stealth hides fleets from it.
function gatherIntel(src) {
  const chance = (x, y, hide = 0) => {
    let c = 0;
    src.forEach(s => {
      const r = s.r * (1 - hide);
      const dd = Math.hypot(s.x - x, s.y - y);
      if (dd <= r) c = Math.max(c, s.intel * (1 - (0.6 * dd) / r));
    });
    return c;
  };
  const note = (store, id, key, v) => ((store[id] = store[id] || {})[key] = { v, t: G.turn });
  const techFact = o => {
    const k = Object.keys(FLD)[rr(0, Object.keys(FLD).length)];
    G.rt[o][k] = { v: G.P[o].t[k], t: G.turn };
    return `their ${FLD[k]} tech is level ${G.P[o].t[k]}`;
  };

  G.pl.forEach(p => {
    if (p.o <= 0 || !detAt(0, p.x, p.y, src) || R() >= chance(p.x, p.y)) return;
    const P = G.P[p.o];
    const facts = {
      pop: () => `population ${Math.round(p.pop)}k`,
      def: () => `${p.def || 0} defenses (${defTier(P).n})`,
      ind: () => `${p.fac} factories and ${p.mn} mines`,
      build: () => (p.q.length ? `currently building ${p.q[0].l}` : 'nothing in production'),
      tech: () => techFact(p.o),
    };
    const key = Object.keys(facts)[rr(0, 5)];
    const v = facts[key]();
    if (key != 'tech') note(G.pi, p.id, key, v);
    evt('intel', `Intelligence on ${NAMEP[p.o]} world ${p.n}: ${v}.`, p.id);
  });

  G.fl.forEach(f => {
    if (f.o <= 0 || !detFleet(f, 0, src)) return;
    const hide = Math.max(0, fs(f).cloak - CLOAK_SCAN_COUNTER * G.P[0].t.s);
    if (R() >= chance(f.x, f.y, hide)) return;
    const P = G.P[f.o];
    const facts = {
      comp: () => `it has ${desc(f)}`,
      dest: () => (moving(f) ? `it is heading for ${f.tgt != null ? 'one of your fleets' : f.dest != null ? G.pl[f.dest].n : 'a point near ' + nearestPlanet(f.wp).n}` : 'it is holding position'),
      design: () => {
        const ids = Object.keys(f.sh);
        const d = P.ds[ids[rr(0, ids.length)]];
        const t = ds(P, d);
        const v = `${HULLS[d.h].n.replace(/ hull$/i, '')} hull, attack ${Math.round(t.atk)}, armor ${Math.round(t.hp)}, speed ${t.spd}${t.cloak ? ', cloaked' : ''}${t.jm ? ', jammers' : ''}`;
        G.rd[f.o][d.n] = { v, t: G.turn };
        return `its ${d.n} class: ${v}`;
      },
      tech: () => techFact(f.o),
    };
    const key = Object.keys(facts)[rr(0, 4)];
    const v = facts[key]();
    if (key == 'comp' || key == 'dest') note(G.fi, f.id, key, v);
    const n = nearestPlanet(f);
    evt('intel', `Intelligence on a ${NAMEP[f.o]} fleet near ${n.n}: ${v}.`, n.id, f.id);
  });
}

// The same for AI player o: it remembers each planet's owner and, once surveyed, that it can
// judge habitability there. The AI makes decisions only from this memory.
function aiScan(o) {
  const P = G.P[o];
  const src = scanners(o);
  G.pl.forEach(p => {
    if (p.o != o && !detAt(o, p.x, p.y, src)) return;
    const old = P.know[p.id];
    P.know[p.id] = { o: p.o, t: G.turn, h: Math.max((old && old.h) || 0, habDet(p, o, src)) };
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

// Invasion: colony ships land their colonists on an enemy world as troops. They can only land
// once the world has no defenses and no armed ships guarding it. The troops then fight the
// population over several turns (see groundWar), which gives the defender time to respond.
// Why fleet f can't invade where it is, or '' if it can.
function invadeProblem(f) {
  if (f.at == null) return 'It is in deep space, not at a world.';
  const p = G.pl[f.at];
  if (p.o < 0) return 'Nobody holds this world: colonize it instead.';
  if (p.o == f.o) return 'This world is already yours.';
  if (!fs(f).col) return 'No colonists in this fleet.';
  if (G.fl.some(g => g.at == p.id && g.o == p.o && !moving(g) && fs(g).atk > 0)) {
    return 'Armed ships still guard this world: defeat them first.';
  }
  if (p.def > 0) return `Its ${p.def} defenses would shoot down the landing craft: destroy them with warships first.`;
  if (p.siege && p.siege.o != f.o) return 'Another empire is already fighting for this world.';
  return '';
}

const whose = o => (o == 0 ? 'Your' : NAMEP[o] + "'s");
const turnsText = n => n + (n == 1 ? ' month' : ' months'); // a turn is one month

// Change world p's owner to o (-1 = abandoned). If you lose a world you always know it.
function setOwner(p, o, fields) {
  const was = p.o;
  Object.assign(p, { o, q: [], sc: 1, plan: o == 0 ? defaultPlan() : null, siege: null }, fields);
  if (o < 0) p.port = false; // an abandoned world's starport falls into ruin
  if (was == 0 && o != 0) p.k = { ...(p.k || {}), o, t: G.turn, pop: o < 0 ? 0 : null, approx: true, h: 2 };
  if (o == 0) applyPlan(p);
}

// Land fleet f's colonists on the enemy world it's at, starting (or reinforcing) a ground war.
// Returns '' if they landed, or the reason they couldn't.
function invade(f) {
  if (!f) return 'No fleet.';
  const why = invadeProblem(f);
  if (why) return why;
  const p = G.pl[f.at];
  const col = unloadColonists(f);
  if (p.siege) p.siege.troops += col;
  else p.siege = { o: f.o, troops: col, t: G.turn };
  const fc = groundForecast(p.siege.troops, p.pop, p.def);
  const text =
    `${whose(f.o)} troops landed on ${p.n}: ${Math.round(p.siege.troops)}k against ${Math.round(p.pop)}k defenders. ` +
    (fc.win ? `At this rate the world falls in about ${turnsText(fc.turns)}.` : `At this rate the defenders win in about ${turnsText(fc.turns)}.`);
  if (f.o == 0 || p.o == 0) evt(p.o == 0 ? 'alert' : 'combat', text, p.id);
  else log(text);
  tidy();
  return '';
}

// One turn of fighting between troops and population (and any defenses since built).
function groundStep(troops, pop, def) {
  const killTroops = pop * GROUND_DEF + def * GROUND_PER_DEF;
  const killPop = troops * GROUND_ATK;
  return [Math.max(0, troops - killTroops), Math.max(0, pop - killPop)];
}

// How a ground war would go if nothing changed: {win: troops take the world, turns}.
function groundForecast(troops, pop, def = 0) {
  for (let t = 1; t <= 60; t++) {
    [troops, pop] = groundStep(troops, pop, def);
    if (pop < 1) return { win: true, turns: t };
    if (troops < 0.5) return { win: false, turns: t };
  }
  return { win: false, turns: 60 };
}

// Each turn, every world with troops on it fights. Reported (highlighted) if you're either side.
function groundWar(p) {
  const s = p.siege;
  if (!s) return;
  if (p.o < 0 || p.o == s.o) return (p.siege = null);
  const pop0 = p.pop;
  const tr0 = s.troops;
  [s.troops, p.pop] = groundStep(s.troops, p.pop, p.def || 0);
  const tell = (t, kind) => (s.o == 0 || p.o == 0 ? evt(kind, t, p.id) : log(t));
  if (p.pop < 1) {
    const left = Math.max(5, Math.round(s.troops));
    tell(
      `${whose(s.o)} invasion of ${p.n} succeeded: the last defenders fell. The world changes hands with ` +
        `${Math.floor(p.fac / 2)} factories and ${Math.floor(p.mn / 2)} mines; ${left}k troops settle there.`,
      s.o == 0 ? 'colony' : 'alert'
    );
    setOwner(p, s.o, { pop: left, fac: Math.floor(p.fac / 2), mn: Math.floor(p.mn / 2), def: 0 });
  } else if (s.troops < 0.5) {
    tell(`${whose(s.o)} invasion of ${p.n} was defeated: all troops are dead. ${Math.round(p.pop)}k defenders survive.`, s.o == 0 ? 'combat' : 'alert');
    p.siege = null;
  } else {
    const fc = groundForecast(s.troops, p.pop, p.def || 0);
    tell(
      `Ground war on ${p.n} (${whose(s.o).toLowerCase() == 'your' ? 'your troops' : NAMEP[s.o] + ' troops'} vs ${p.o == 0 ? 'your people' : NAMEP[p.o]}): ` +
        `troops ${Math.round(tr0)}k → ${Math.round(s.troops)}k, defenders ${Math.round(pop0)}k → ${Math.round(p.pop)}k. ` +
        (fc.win ? `The world falls in about ${turnsText(fc.turns)} unless stopped.` : `The invaders are beaten in about ${turnsText(fc.turns)}.`),
      'alert'
    );
  }
}

// What an invasion by your fleet f at an enemy world would face, as text for the Fleets tab.
function invadeOdds(f) {
  const p = G.pl[f.at];
  const col = fs(f).col + (p.siege && p.siege.o == 0 ? p.siege.troops : 0);
  const k = p.k;
  const known = k && k.pop != null && k.t >= G.turn - 1;
  const est = known ? `${k.approx ? 'about ' : ''}${k.pop}k` : 'an unknown number of';
  let verdict = '<span class=mu>odds unknown (get a closer scan)</span>';
  if (known) {
    const fc = groundForecast(col, k.pop, p.def || 0);
    verdict = fc.win
      ? `<b style="color:var(--ok)">likely to win in about ${turnsText(fc.turns)}</b>`
      : `<span class=bd>likely to lose</span> (bombard the population first, or bring more colony ships)`;
  }
  return `Invasion: your ${Math.round(col)}k troops against ${est} defenders, fighting over several months: ${verdict}.`;
}

// A world whose population has been wiped out is abandoned: everything on it is lost.
function abandonIfEmpty(p) {
  if (p.o < 0 || p.pop >= 1) return;
  const o = p.o;
  if (o == 0 || det(p.x, p.y)) evt(o == 0 ? 'alert' : 'combat', `${p.n} ${o == 0 ? '(yours)' : '(' + NAMEP[o] + ')'} has lost its entire population and is now abandoned.`, p.id);
  setOwner(p, -1, { pop: 0, fac: 0, mn: 0, def: 0 });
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
//   mf: keep building mines and factories, in equal numbers (a mine first), up to what the population can run
//   scan: keep upgrading to the best planetary scanner your tech allows
//   port: build a starport once the first mines and factories are up (off only if set false)
//   guards: number of armed ships to keep stationed at the world, of design guardDesign
//   defs: number of defenses to build
const defaultPlan = () => ({ on: true, mf: true, scan: true, port: true, guards: 2, guardDesign: 2, defs: 2 });

// The best planetary scanner level player P's tech allows.
const bestScanner = P => SCN.reduce((b, S, l) => (l > 1 && ok(P, { s: S.req }) ? l : b), 1);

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
    return (m <= f && m < room) || f >= room ? 'mine' : 'fac';
  };
  const guardDesign = P.ds[pl.guardDesign] && !P.ds[pl.guardDesign].arch ? pl.guardDesign : 2;
  const guardsHere = G.fl
    .filter(f => f.o == 0 && f.at == p.id && !moving(f))
    .reduce((a, f) => a + Object.entries(f.sh).filter(([d]) => ds(P, P.ds[d]).atk > 0).reduce((b, e) => b + e[1], 0), 0);
  const guardsQueued = () => p.q.filter(i => i.t == 'ship' && ds(P, P.ds[i.d]).atk > 0).length;

  let tries = 0;
  while (readyItems(p) < 2 && p.q.length < QUEUE_MAX && tries++ < 5) {
    const early = p.fac + p.mn + queued('fac') + queued('mine') < 4;
    const mf = nextMF();
    const wantScan = pl.scan && bestScanner(P) > (p.sc || 1) && !queued('scan');
    const wantPort = pl.port !== false && !p.port && !queued('port');
    const defs = p.def + queued('def');
    const wantDef = defs < (pl.defs == -1 ? Infinity : pl.defs || 0) && defs < defCap(p); // -1: fill every slot
    const wantGuard = guardsHere + guardsQueued() < pl.guards;
    if (mf && early) q(p, mf);
    else if (wantPort) q(p, 'port');
    else if (wantScan) q(p, 'scan', bestScanner(P));
    else if (wantDef) q(p, 'def');
    else if (wantGuard) q(p, 'ship', guardDesign);
    else if (mf) q(p, mf);
    else break;
  }
}

// Would world p's plan queue anything once its current queue has finished? Checked on a copy
// that counts queued items as built.
function planWants(p) {
  if (!p.plan || !p.plan.on) return false;
  const n = t => p.q.filter(i => i.t == t).length;
  const scanQ = p.q.filter(i => i.t == 'scan').map(i => i.lv);
  const copy = { ...p, q: [], fac: p.fac + n('fac'), mn: p.mn + n('mine'), def: (p.def || 0) + n('def'), sc: Math.max(p.sc || 1, ...scanQ) };
  applyPlan(copy);
  return copy.q.length > 0;
}

// ---------- Production forecast ----------

// Simulate planet p's queue for up to 80 turns. For each item returns
// t = turn it completes (null if never), lim = turns spent waiting on each resource,
// and pop = true if it's a colony ship the world lacks the colonists for right now.
function qsim(p) {
  const P = G.P[p.o];
  const a = res(p) * (1 - P.pct / 100);
  // In a starport pool: the pool's stock and all its members' mining (other members' queues draw
  // on it too, so this is on the hopeful side).
  const L = p.pool != null && G.pools && G.pools[p.pool];
  const s = [...stockOf(p)];
  const gain = L ? L.ids.map(i => mined(G.pl[i])).reduce((x, y) => x.map((v, k) => v + y[k])) : mined(p);
  const take = refine(p).take;
  const rem = p.q.map(it => [...it.rem]);
  const out = p.q.map(it => ({
    t: null,
    lim: [0, 0, 0, 0],
    pop: it.t == 'ship' && p.pop - ds(P, P.ds[it.d]).col < MIN_POP_LEFT && ds(P, P.ds[it.d]).col > 0,
  }));
  // As in endTurn: an item waiting on minerals lets the ones behind it go ahead.
  let left = rem.length;
  for (let t = 1; t <= 80 && left; t++) {
    for (let k = 0; k < 3; k++) s[k] = Math.max(0, s[k] + gain[k] - take[k]);
    let av = a + (t == 1 ? p.credit || 0 : 0);
    for (let i = 0; i < rem.length; i++) {
      if (out[i].t != null) continue;
      const r = rem[i];
      let short = false;
      for (let k = 1; k < 4; k++) {
        const pay = Math.min(r[k], s[k - 1]);
        r[k] -= pay;
        s[k - 1] -= pay;
        if (r[k] > 1e-9) {
          short = true;
          out[i].lim[k]++;
        }
      }
      if (short) continue; // waiting on minerals: takes no goods
      const pay = Math.min(r[0], av);
      r[0] -= pay;
      av -= pay;
      if (r[0] > 1e-9) {
        out[i].lim[0]++;
        break; // out of goods this month
      }
      out[i].t = t;
      left--;
    }
  }
  return out;
}
