// Computer opponents. They play by the same rules as you: they only know what their own
// scanners have shown them (P.know, updated by aiScan), build the same items, and colony
// ships cost them colonists too.

// Best unlocked part of a kind for player P, by a stat (e.g. the strongest weapon).
const bestPart = (P, keys, stat) =>
  keys.filter(k => ok(P, PARTS[k].req)).sort((a, b) => PARTS[b][stat] - PARTS[a][stat])[0];

// Design a warship from the best hull and parts player P has: about a quarter engines, half
// weapons, the rest armor (and a shield on big hulls). Added to the AI's build list if new.
function aiDesign(o) {
  const P = G.P[o];
  const h = [5, 4, 2, 1].find(i => ok(P, HULLS[i].req));
  const n = HULLS[h].s;
  const eng = bestPart(P, ['eng', 'ion', 'fus', 'warp'], 'th');
  const wpn = bestPart(P, ['beam', 'mis', 'rail', 'las', 'tor', 'plas'], 'dmg');
  const arm = bestPart(P, ['arm', 'tri', 'neu'], 'hp');
  const shd = bestPart(P, ['shd', 'dfl'], 'sh');
  const ne = Math.ceil(n / 4);
  const nw = Math.floor(n / 2);
  const s = [...Array(ne).fill(eng), ...Array(nw).fill(wpn)];
  if (shd && n >= 7) s.push(shd);
  // Longer reach for big hulls once it has fuel tanks.
  const tank = bestPart(P, ['tank', 'tank2'], 'fuelX');
  if (tank && n >= 7) s.push(tank);
  while (s.length < n) s.push(arm);
  const key = h + ':' + s.join(',');
  if (P.ds.some(d => d.key == key)) return;
  P.ds.push({ n: className(P), h, s, key });
  P.war = [...P.war, P.ds.length - 1].slice(-2); // build the two newest warship designs
}

// ---------- Defence ----------
// The AI watches for enemy fleets its scanners show near its worlds. Where it can gather enough
// strength it sends warfleets to guard the world with auto-intercept; where it can't, it pulls
// its ships out so they aren't destroyed for nothing, and rushes defenses. Attack fleets call
// off an attack when they see a much stronger force waiting at the target.
const THREAT_RANGE = 110; // ly from a world at which an enemy fleet counts as a threat
const RESPOND_RANGE = 260; // ly a warfleet will travel to defend a world
const GUARD_RANGE = 90; // intercept radius around a defended world
const DEFEND_MARGIN = 1.3; // gather this much more strength than the threat
const WITHDRAW_RATIO = 0.7; // pull out when it can only reach this share of the threat's strength
const ABORT_RATIO = 1.5; // call off an attack into this much more strength than the fleet has
const GUARD_TURNS = 4; // quiet months before a guard goes back to normal duties

// Strength as [attack, armor]; combined strength is attack x armor, so it grows with both.
const power = ([a, h]) => a * h;
const addPow = (x, y) => [x[0] + y[0], x[1] + y[1]];

// How strong enemy fleet f looks to player o: exact if o can identify it, otherwise a guess
// of each ship being as strong as o's own newest warship (unseen ships are assumed armed).
function seenStrength(f, o) {
  const d = detFleet(f, o);
  if (!d) return [0, 0];
  const s = fs(f);
  if (d == 2) return [s.atk, s.hp];
  const P = G.P[o];
  const w = P.ds[P.war[P.war.length - 1]];
  const g = w ? ds(P, w) : { atk: 15, hp: 60 };
  return [g.atk * s.n, g.hp * s.n];
}

function aiDefend(o) {
  const P = G.P[o];
  const mine = G.pl.filter(p => p.o == o);
  const foes = G.fl.filter(e => e.o != o && detFleet(e, o) > 0);
  const warfleets = G.fl.filter(f => f.o == o && fs(f).atk > 0 && !fs(f).col && !f.scrap);
  const fleetPow = f => [fs(f).atk, fs(f).hp];
  const D = defStr(P);
  const threatAt = p => foes.filter(e => dist(e, p) <= THREAT_RANGE).map(e => seenStrength(e, o)).reduce(addPow, [0, 0]);
  const threats = mine
    .map(p => ({ p, pow: threatAt(p) }))
    .filter(t => power(t.pow) > 0 && t.pow[0] > 0)
    .sort((a, b) => b.p.pop - a.p.pop); // most valuable worlds first
  const threatened = new Set(threats.map(t => t.p.id));
  const used = new Set();
  const safeWorld = from =>
    mine.filter(q => !threatened.has(q.id) && q.id != from.id).sort((a, b) => dist(from, a) - dist(from, b))[0];

  threats.forEach(({ p, pow }) => {
    // Strength already there: the world's defenses and fleets in orbit; then nearby warfleets.
    let have = [(p.def || 0) * D.atk, (p.def || 0) * D.hp];
    const ownDefensesHold = power(have) >= power(pow) * DEFEND_MARGIN;
    const here = warfleets.filter(f => !used.has(f.id) && f.at == p.id && !moving(f));
    here.forEach(f => (have = addPow(have, fleetPow(f))));
    const callable = warfleets
      .filter(f => !used.has(f.id) && !here.includes(f) && !f.bomb && dist(f, p) <= RESPOND_RANGE && fuelReach(f, p))
      .sort((a, b) => dist(a, p) - dist(b, p));
    const sent = [];
    for (const f of callable) {
      if (power(have) >= power(pow) * DEFEND_MARGIN) break;
      have = addPow(have, fleetPow(f));
      sent.push(f);
    }
    if (power(have) >= power(pow) * WITHDRAW_RATIO) {
      // Defend: everyone gathered guards the world, intercepting what comes in range.
      [...here, ...sent].forEach(f => {
        used.add(f.id);
        if (f.at != p.id) Object.assign(f, { dest: p.id, wp: null });
        f.ic = { mode: 'area', r: GUARD_RANGE, x: p.x, y: p.y, pid: p.id };
        f.guard = { pid: p.id, t: G.turn };
      });
    } else {
      // Outmatched: get the ships out (to the nearest world not under threat), keep the
      // colonists, and put a defense at the front of the queue to make taking it costlier.
      const to = safeWorld(p);
      G.fl
        .filter(f => f.o == o && f.at == p.id && !moving(f) && !f.inv)
        .forEach(f => {
          used.add(f.id);
          f.ic = null;
          f.guard = null;
          f.bomb = false;
          if (to) Object.assign(f, { dest: to.id, wp: null, tgt: null });
        });
    }
    // Rush a defense where the world's own defenses aren't enough.
    if (!ownDefensesHold && (p.def || 0) + p.q.filter(it => it.t == 'def').length < defCap(p) && !(p.q[0] && p.q[0].t == 'def')) {
      q(p, 'def');
      p.q.unshift(p.q.pop());
    }
  });

  // Guards go back to normal duties once their world has been quiet for a while.
  warfleets.forEach(f => {
    if (!f.guard) return;
    if (threatened.has(f.guard.pid)) f.guard.t = G.turn;
    else if (G.turn - f.guard.t >= GUARD_TURNS || !G.pl[f.guard.pid] || G.pl[f.guard.pid].o != o) {
      f.guard = null;
      f.ic = null;
      f.tgt = null;
    }
  });

  // Attack fleets on their way: call it off if a much stronger force is waiting at the target.
  warfleets
    .filter(f => !used.has(f.id) && !f.guard && f.dest != null && G.pl[f.dest].o != o && moving(f))
    .forEach(f => {
      const t = G.pl[f.dest];
      let waiting = foes.filter(e => dist(e, t) <= 40).map(e => seenStrength(e, o)).reduce(addPow, [0, 0]);
      if (detAt(o, t.x, t.y) == 2 && t.o >= 0) {
        const TD = defStr(G.P[t.o]);
        waiting = addPow(waiting, [(t.def || 0) * TD.atk, (t.def || 0) * TD.hp]);
      }
      if (power(waiting) > power(fleetPow(f)) * ABORT_RATIO) {
        const back = mine.slice().sort((a, b) => dist(f, a) - dist(f, b))[0];
        if (back) Object.assign(f, { dest: back.id, wp: null });
        f.hold = G.turn; // wait before trying again
      }
    });
}

function aiPlay(o) {
  const P = G.P[o];
  const K = P.know;
  const known = p => K[p.id];
  const targeted = p => G.fl.some(g => g.o == o && g.dest == p.id);

  // Pick a new research goal every 10 turns, a few techs along a field (often Logistics when
  // fuel keeps its scouts and colony ships at home); refresh warship designs every 8.
  if (G.turn % 10 == 1) {
    const k = P.stalled && P.t.l < 6 && R() < 0.5 ? 'l' : 'wpaescl'[rr(0, 7)];
    P.goal = techId(k, P.t[k] + rr(2, 5));
  }
  if (G.turn % 8 == 0) aiDesign(o);

  // New warship designs as Electronic warfare tech allows: jamming frigates, then cloaked raiders.
  const addWarship = (key, h, s) => {
    if (P.ds.some(d => d.key == key)) return;
    P.ds.push({ n: className(P), h, s, key });
    P.war.push(P.ds.length - 1);
  };
  if (P.t.c >= 1) addWarship('jammer', 1, ['eng', 'beam', 'jam', 'arm', 'arm']);
  if (P.t.c >= 2) addWarship('raider', 1, ['eng', 'beam', 'beam', 'cloak', 'arm']);
  aiTenderDesign(o);

  // What it still needs to explore: worlds it has never surveyed.
  const unsurveyed = G.pl.filter(p => !(known(p) && known(p).h >= 2));
  const scouts = G.fl.filter(f => f.o == o && fs(f).atk == 0 && !fs(f).col && !fs(f).boom).length;
  // Tenders wanted: one, plus one for every two warfleets (up to TENDER_MAX), counting those
  // travelling inside warfleets.
  const isTenderDesign = d => d.key && d.key.startsWith('tender');
  const tenderShips = G.fl.filter(f => f.o == o).reduce((a, f) => a + Object.entries(f.sh).reduce((b, [d, n]) => b + (isTenderDesign(P.ds[d]) ? n : 0), 0), 0);
  const warfleetCount = G.fl.filter(f => f.o == o && fs(f).atk > 0 && !fs(f).col).length;
  const tendersWanted = Math.min(TENDER_MAX, 1 + Math.floor(warfleetCount / 2));
  const colonyFleets = G.fl.filter(f => f.o == o && fs(f).col > 0).length;
  const goodTargets = G.pl.filter(p => known(p) && known(p).h >= 2 && known(p).o < 0 && hab(o, p) > 25);
  // Enemy worlds its own warships are bombarding, that its scanners show are weak enough to invade.
  const sieges = G.pl.filter(
    p => p.o >= 0 && p.o != o && !p.def && G.fl.some(f => f.o == o && f.at == p.id && f.bomb) && detAt(o, p.x, p.y) == 2
  );

  // Keep each world's queue topped up.
  const maxScan = SCN.length - 1;
  G.pl
    .filter(p => p.o == o)
    .forEach(p => {
      if (readyItems(p) >= 2 || p.q.length >= QUEUE_MAX) return;
      const r = R();
      // Queue it only if the minerals are there (beyond what the queue already owes).
      const free = freeMinerals(p);
      const can = (t, d) => itemCost(P, t, d).slice(1).every((v, k) => v <= free[k] + 1e-9);
      const q = (w, t, d) => (can(t, d) ? (queueItem(w, t, d), true) : false);
      const nextScan = [...Array(maxScan - 1)].map((_, i) => i + 2).find(l => l > (p.sc || 1) && ok(P, { s: SCN[l].req }));
      const ownCount = G.pl.filter(w => w.o == o).length;
      // A starport once the world has a few mines and factories (and another world to pool with).
      // Each choice falls through to the next when its minerals aren't there; mines and
      // factories (goods only) and then any affordable warship are the fallbacks.
      const tenderQueued = G.pl.some(w => w.o == o && w.q.some(it => it.t == 'ship' && isTenderDesign(P.ds[it.d])));
      void (
        (!p.port && ownCount > 1 && p.fac + p.mn >= 6 && !p.q.some(it => it.t == 'port') && r < 0.5 && q(p, 'port')) ||
        (p.mn <= p.fac && p.mn < slots(p) && r < 0.4 && q(p, 'mine')) ||
        (p.fac < slots(p) && r < 0.6 && q(p, 'fac')) ||
        (scouts < 1 && unsurveyed.length && r < 0.7 && q(p, 'ship', 0)) ||
        (G.turn > 2 && r < 0.8 && colonyFleets < 2 && (goodTargets.length || sieges.length) && p.pop > 100 && q(p, 'ship', 1)) ||
        (nextScan && r < 0.85 && q(p, 'scan', nextScan)) ||
        (P.tender != null && tenderShips < tendersWanted && !tenderQueued && r < 0.88 && q(p, 'ship', P.tender)) ||
        (p.def < Math.min(3 + Math.floor(G.turn / 30), defCap(p)) && r < 0.9 && q(p, 'def')) ||
        (G.turn > 6 && q(p, 'ship', P.war[rr(0, P.war.length)])) ||
        (p.mn + p.q.filter(it => it.t == 'mine').length < slots(p) && q(p, 'mine')) ||
        (p.fac + p.q.filter(it => it.t == 'fac').length < slots(p) && q(p, 'fac')) ||
        (G.turn > 6 && P.war.some(d => can('ship', d)) && q(p, 'ship', P.war.filter(d => can('ship', d))[0]))
      );
    });

  aiDefend(o);

  // Give orders to idle fleets parked at a planet (or waiting in deep space).
  G.fl
    .filter(f => f.o == o && !moving(f))
    .forEach(f => {
      const s = fs(f);
      const from = f.at != null ? G.pl[f.at] : nearestPlanet(f);
      const nearest = list => list.sort((a, b) => dist(f, a) - dist(f, b))[0];
      // Fuel: away from its worlds and only just able to get back, it goes home to refuel.
      // New targets must be in reach (warships and scouts must be able to get home again too).
      const refuel = () => {
        if (f.at != null && from.o == o) return false;
        const home = nearestOwn(o, f);
        if (!home || s.months > fuelMonths(f, home) + 1) return false; // still a month to spare
        Object.assign(f, { dest: home.id, wp: null, bomb: false });
        return true;
      };
      const reach = (p, back) => fuelReach(f, p, back);
      if (s.col > 0) {
        // Colony fleet: settle or invade where it is, else head for a besieged enemy world it
        // can take, or the nearest known good world.
        if (f.at != null && from.o < 0 && hab(o, from) > 0) return colonize(f);
        const canTake = p => groundForecast(s.col, p.pop, p.def).win;
        if (f.at != null && from.o >= 0 && from.o != o && !invadeProblem(f) && canTake(from)) return invade(f);
        if (refuel()) return;
        const t = nearest(sieges.filter(p => canTake(p) && reach(p))) || nearest(goodTargets.filter(p => !targeted(p) && reach(p)));
        if (t && t.id != f.at) f.dest = t.id;
      } else if (s.atk > 0) {
        if (f.guard) return; // guarding a world (see aiDefend)
        if (refuel()) return;
        // Warfleet at a rival world whose defenses are gone: bombard the population, but stop
        // while there are still people to conquer.
        f.bomb = f.at != null && from.o >= 0 && from.o != o && !from.def && from.pop > 60;
        if (f.bomb) return;
        // Otherwise, once strong enough (see DIFFICULTY), attack the nearest rival world it
        // knows of; if it knows of none, go looking.
        // A fleet that called off an attack waits a few months (and for reinforcements).
        if (s.atk >= difficulty().attackAt && G.turn > difficulty().from && !(f.hold && G.turn - f.hold < 5)) {
          const t = nearest(G.pl.filter(p => known(p) && known(p).o >= 0 && known(p).o != o && reach(p, true)));
          const look = nearest(unsurveyed.filter(p => !targeted(p) && reach(p, true)));
          if (t) f.dest = t.id;
          else if (look) f.dest = look.id;
        }
      } else if (s.boom) {
        aiTender(o, f, from);
      } else {
        // Scout (scanning actively): survey the nearest unsurveyed world nobody else is heading
        // for that it has the fuel to reach and get back from.
        f.scan = 'active';
        if (refuel()) return;
        const t = nearest(unsurveyed.filter(p => !targeted(p) && p.id != f.at && reach(p, true)));
        P.stalled = !t && unsurveyed.length > 0; // nothing left in fuel range (see research)
        if (t) f.dest = t.id;
        else if (!(f.at != null && from.o == o)) {
          const home = nearestOwn(o, f);
          if (home) f.dest = home.id; // nothing left in reach from here: refuel and look again
        }
      }
    });
}

// ---------- Tenders ----------
// Once it has refuelling booms, the AI designs tenders: its biggest hull, a third engines, a
// boom and the rest fuel tanks. Idle tenders rescue its stranded fleets (flying out to them,
// refuelling them with the boom, then going home), or else join a warfleet waiting at the same
// world, so the warfleet carries the extra fuel and can strike further.
const TENDER_MAX = 4;

function aiTenderDesign(o) {
  const P = G.P[o];
  if (!ok(P, PARTS.boom.req)) return;
  const h = [5, 4, 2, 1].find(i => ok(P, HULLS[i].req));
  const n = HULLS[h].s;
  const eng = bestPart(P, ['eng', 'ion', 'fus', 'warp'], 'th');
  const tank = bestPart(P, ['tank', 'tank2'], 'fuelX');
  const s = [...Array(Math.ceil(n / 3)).fill(eng), 'boom'];
  while (s.length < n) s.push(tank);
  const key = 'tender:' + h + ':' + s.join(',');
  const i = P.ds.findIndex(d => d.key == key);
  if (i >= 0) return;
  P.ds.push({ n: className(P), h, s, key });
  P.tender = P.ds.length - 1;
}

// Does fleet g need fuel brought to it? Out of fuel, or nearly, away from its worlds.
const needsTender = g => {
  if (g.at != null && G.pl[g.at].o == g.o) return false;
  const s = fs(g);
  return outOfFuel(g) || s.months < 1;
};

// Is fleet f a tender on auto-rescue? Unarmed fleets with a refuelling boom are, unless their
// owner turned it off (f.noRescue).
const autoRescue = f => {
  const s = fs(f);
  return s.boom > 0 && !s.atk && !s.col && !f.noRescue;
};

// Rescue orders for idle tender f (the AI's tenders, and yours on auto-rescue): fly out from
// home to the nearest of its owner's stranded fleets that it can reach and get back from, refuel
// it (the boom does that at the end of the month it arrives), then go home. Returns true if it
// gave f an order or f is busy with a rescue.
function tenderRescue(f) {
  const o = f.o;
  const atHome = f.at != null && G.pl[f.at].o == o;
  const here = g => (f.at != null ? g.at == f.at : g.at == null && dist(g, f) <= SAME_PLACE);
  const goTo = g => {
    if (g.at != null) Object.assign(f, { dest: g.at, wp: null });
    else Object.assign(f, { dest: null, wp: { x: g.x, y: g.y } });
  };
  if (f.rescue != null) {
    const job = G.fl.find(g => g.id == f.rescue);
    if (job && needsTender(job) && !here(job)) {
      goTo(job); // on its way (or held up): keep going
      return true;
    }
    f.rescue = null;
    if (!atHome) {
      const home = nearestOwn(o, f);
      if (home) {
        Object.assign(f, { dest: home.id, wp: null });
        if (o == 0) evt('move', `${fname(f)} is heading back to ${home.n} after its rescue.`, home.id, f.id);
      }
      return true;
    }
  }
  if (!atHome) return false;
  const taken = g => G.fl.some(t => t != f && t.o == o && t.rescue == g.id);
  const stranded = G.fl
    .filter(g => g.o == o && g != f && needsTender(g) && !taken(g) && fuelReach(f, { x: g.x, y: g.y }, true))
    .sort((a, b) => dist(a, f) - dist(b, f))[0];
  if (!stranded) return false;
  f.rescue = stranded.id;
  goTo(stranded);
  if (o == 0) evt('move', `${fname(f)} is flying out to refuel ${fname(stranded)}.`, nearestPlanet(stranded).id, f.id);
  return true;
}

// Orders for the AI's idle tender fleet f (from = the world it's at or nearest): rescues first;
// away from home with nothing to do, go home; at home, travel with a warfleet waiting there that
// has no tender yet (keeping one tender free at home for rescues once it has more than one).
function aiTender(o, f, from) {
  if (tenderRescue(f)) return;
  if (!(f.at != null && from.o == o)) {
    const home = nearestOwn(o, f);
    if (home) Object.assign(f, { dest: home.id, wp: null });
    return;
  }
  const free = G.fl.filter(t => t.o == o && t != f && fs(t).boom && !fs(t).atk && t.at != null && G.pl[t.at].o == o).length;
  const host = G.fl.find(g => g.o == o && g != f && g.at == f.at && !moving(g) && fs(g).atk > 0 && !fs(g).col && !fs(g).boom && !g.guard);
  if (host && (free > 0 || G.turn % 3 == 0)) mergeFleets(host, f);
}
