// Combat resolution: at worlds (idle fleets plus the owner's planetary defenses) and in deep
// space (fleets of different owners within SAME_PLACE ly of each other).
//
// Each side is a set of groups (one per design per fleet, plus the world's defenses). Every
// round, each side's fire is split between its enemies, then spread over each enemy's groups
// in proportion to their armor x (1 - evasion): big ships draw fire, and every group also
// dodges its evasion share of the shots aimed at it (small groups dodge all-or-nothing).
// Evasion is higher for small ships, and for ships faster than the side shooting at them;
// ships out of fuel lose most of theirs.
// Fleets attack ships and defenses; a world's population only takes collateral damage unless
// a fleet is ordered to bombard it.

// Battle at world p between idle fleets of different owners (and the owner's planet).
function battle(p) {
  fight(G.fl.filter(f => f.at == p.id && !moving(f)), p, p.n, p.id, p);
}

// Battles in deep space: group fleets that aren't at a world by distance, and fight where
// a group holds fleets of more than one owner.
function spaceBattles() {
  const out = G.fl.filter(f => f.at == null);
  const done = new Set();
  out.forEach(f => {
    if (done.has(f)) return;
    const group = out.filter(g => !done.has(g) && dist(f, g) <= SAME_PLACE);
    group.forEach(g => done.add(g));
    if (new Set(group.map(g => g.o)).size > 1) {
      const n = nearestPlanet(f);
      fight(group, null, 'deep space near ' + n.n, n.id, { x: f.x, y: f.y });
    }
  });
}

const sumOf = (list, k) => list.reduce((a, g) => a + g[k], 0);
const hpNow = s => sumOf(s.groups, 'hp');

// "2x Frigate, 3 defenses" from {name: count}.
const countText = m =>
  Object.entries(m)
    .filter(e => e[1] > 0)
    .map(([n, c]) => c + 'x ' + n)
    .join(', ');

// Fight between fleets `fl` (and planet p's owner, if p is given). `label` names the place,
// pid is the nearest world (for the report), pos the battle's position.
function fight(fl, p, label, pid, pos) {
  const sides = [...new Set(fl.map(f => f.o))].map(o => ({ o, fl: fl.filter(f => f.o == o) }));
  if (p && p.o >= 0 && !sides.find(s => s.o == p.o)) sides.push({ o: p.o, fl: [] });
  if (sides.length < 2) return;

  // Build each side's groups and totals.
  sides.forEach(s => {
    const P = G.P[s.o];
    s.groups = [];
    s.fl.forEach(f => {
      for (const d in f.sh) {
        const n = f.sh[d];
        if (n <= 0) continue;
        const t = ds(P, P.ds[d]);
        const start = Math.max(1, t.hp * n - dmgOf(f, d)); // damaged ships start weaker
        s.groups.push({
          f, d, name: P.ds[d].n, n0: n, per: t.hp, hp0: start, hp: start, ev: evasion(t, f), spd: t.spd, mass: t.mass * n, dry: outOfFuel(f),
          b: t.b * n, mi: t.mi * n, ra: t.ra * n, sh: t.sh * n, jm: t.jm * n,
        });
      }
    });
    s.n = sumOf(s.groups, 'n0'); // ships (for shields and jammers per ship)
    const sm = sumOf(s.groups, 'mass');
    s.spd = sm ? s.groups.reduce((a, g) => a + g.spd * g.mass, 0) / sm : 0; // 0: no ships, only defenses
    s.bomb = !!(p && p.o >= 0 && p.o != s.o && s.fl.some(f => f.bomb && fs(f).atk > 0));
    if (p && p.o == s.o) {
      const D = defStr(P);
      s.pl = { pop0: p.pop, fac0: p.fac, def0: p.def || 0, defName: defTier(P).n };
      if (p.def > 0) {
        s.groups.push({ def: true, name: defTier(P).n, n0: p.def, hp0: p.def * D.hp, hp: p.def * D.hp, ev: 0, b: p.def * D.atk, mi: 0, ra: 0, sh: 0, jm: 0 });
      }
    }
    for (const k of ['b', 'mi', 'ra', 'sh', 'jm']) s[k] = sumOf(s.groups, k);
    s.atk = s.b + s.mi + s.ra;
    s.hp0 = hpNow(s);
    s.dealt = 0;
    s.popDmg = 0;
  });

  // Can side s hurt side e? It needs weapons, and e needs something to shoot (or a population
  // that s is bombarding). No battle if nobody can hurt anybody: e.g. warships idling at an
  // undefended world without orders to bombard it.
  const canHit = (s, e) => s.atk > 0 && (hpNow(e) > 0 || (s.bomb && e.pl && p.pop - e.popDmg * BOMB_KILL > 0));
  if (!sides.some(s => sides.some(e => e != s && canHit(s, e)))) return;
  const bombed = s => s.pl && sides.some(e => e.bomb);

  // Ships group g has left with hp armor (defenses use their own armor per installation).
  const shipsLeft = g => {
    const per = g.def ? g.hp0 / g.n0 : g.per;
    return g.hp0 > 0 ? Math.min(g.n0, Math.max(0, Math.ceil(g.hp / per - 0.01))) : g.n0;
  };
  const gname = g => (g.def ? g.name + ' (defense)' : g.name);
  // Group g's evasion against fire from side s: its own, adjusted for speed against s's ships.
  // Ships out of fuel can barely manoeuvre: they keep STRANDED_EVADE of their evasion, and get
  // the slowest-ship penalty against any fleet.
  const evVs = (g, s) => {
    if (g.def) return g.ev;
    if (g.dry) return Math.max(0, g.ev * STRANDED_EVADE + (s.spd ? EVADE_PER_SPEED * EVADE_SPEED_MIN : 0));
    return !s.spd ? g.ev : Math.max(0, Math.min(EVADE_MAX, g.ev + speedEvasion(g.spd, s.spd)));
  };

  // Three rounds. Damage scales with how much of a side survives, and is split across enemies.
  // Shields blunt beams, jammers blunt missiles (each up to 60%); railgun-types ignore both.
  // Each round is logged for the battle summary: what each side fired (by weapon type), how much
  // shields and jammers stopped, and which ships it destroyed.
  const rounds = [];
  for (let r = 0; r < 3; r++) {
    const hits = new Map();
    const by = new Map(); // group -> Map(attacking side -> damage landed)
    const log = sides.map(s => ({ o: s.o, b: 0, mi: 0, ra: 0, blocked: 0, pop: 0, killed: {} }));
    const logOf = s => log[sides.indexOf(s)];
    sides.forEach(s => {
      const k = s.hp0 > 0 ? hpNow(s) / s.hp0 : 0;
      if (!k) return;
      const en = sides.filter(e => e != s && canHit(s, e));
      en.forEach(e => {
        const bonus = bombed(s) ? BOMB_DEFENDER_BONUS : 1;
        const sa = e.n ? e.sh / e.n : 0;
        const ja = e.n ? e.jm / e.n : 0;
        const raw = (s.atk * k * bonus) / en.length;
        let mil = ((s.b * (1 - Math.min(0.6, 0.1 * sa)) + s.mi * (1 - Math.min(0.6, 0.12 * ja)) + s.ra) * k * bonus) / en.length;
        const L = logOf(s);
        const fk = (k * bonus) / en.length;
        L.b += s.b * fk;
        L.mi += s.mi * fk;
        L.ra += s.ra * fk;
        L.blocked += (s.b * Math.min(0.6, 0.1 * sa) + s.mi * Math.min(0.6, 0.12 * ja)) * fk;
        // Bombarding: part of the fire goes at the population (all of it once defenders are gone).
        if (s.bomb && e.pl) {
          const share = hpNow(e) > 0 ? BOMB_SPLIT : 1;
          e.popDmg += raw * share;
          s.dealt += raw * share;
          L.pop += raw * share * BOMB_KILL;
          mil *= 1 - share;
        }
        // Spread the rest over e's groups by armor x (1 - evasion); each group dodges its evasion.
        const alive = e.groups.filter(g => g.hp > 0);
        const ev = new Map(alive.map(g => [g, evVs(g, s)]));
        const w = alive.reduce((a, g) => a + g.hp * (1 - ev.get(g)), 0);
        alive.forEach(g => {
          const gev = ev.get(g);
          const aimed = w ? (mil * g.hp * (1 - gev)) / w : 0;
          const landed = g.n0 <= 2 ? (R() < gev ? 0 : aimed) : aimed * (1 - gev);
          hits.set(g, (hits.get(g) || 0) + landed);
          if (!by.has(g)) by.set(g, new Map());
          by.get(g).set(s, (by.get(g).get(s) || 0) + landed);
          s.dealt += landed;
        });
      });
    });
    // Ships destroyed this round, credited to whichever side did them most damage.
    hits.forEach((d, g) => {
      const before = shipsLeft(g);
      g.hp = Math.max(0, g.hp - d);
      const lost = before - shipsLeft(g);
      if (lost > 0) {
        const killer = [...by.get(g).entries()].sort((a, c) => c[1] - a[1])[0][0];
        const K = logOf(killer).killed;
        const key = sides.find(s => s.groups.includes(g)).o + ':' + gname(g);
        K[key] = (K[key] || 0) + lost;
      }
    });
    if (log.some(L => L.b + L.mi + L.ra + L.pop > 0)) rounds.push(log);
  }

  // Apply losses: each group keeps as many ships as its remaining armor covers. The record's
  // turn (t) is the turn whose report it appears in.
  const rec = { id: (G.bid = (G.bid || 0) + 1), t: G.turn + 1, label, pid, x: pos.x, y: pos.y, planet: p ? p.id : null, sides: [], rounds };
  sides.forEach(s => {
    const before = {};
    const lost = {};
    const left = {};
    const damaged = {}; // survivors still carrying damage: name -> share of their armor lost
    s.groups.forEach(g => {
      // Ships are lost only when their armor is gone: the survivors share the remaining armor
      // (so they carry the damage). Defenses use their own armor per installation too.
      const per = g.def ? g.hp0 / g.n0 : g.per;
      const nn = g.hp0 > 0 ? Math.min(g.n0, Math.max(0, Math.ceil(g.hp / per - 0.01))) : g.n0;
      const nm = g.def ? g.name + ' (defense)' : g.name;
      before[nm] = (before[nm] || 0) + g.n0;
      lost[nm] = (lost[nm] || 0) + g.n0 - nn;
      left[nm] = (left[nm] || 0) + nn;
      if (g.def) p.def = nn;
      else {
        // Survivors keep the damage they've taken (up to 90% of their armor) until repaired.
        g.f.sh[g.d] = nn;
        g.f.dmg = g.f.dmg || {};
        g.f.dmg[g.d] = nn ? Math.min(0.9 * nn * g.per, Math.max(0, nn * g.per - g.hp)) : 0;
        if (nn && g.f.dmg[g.d] > 0.5) damaged[nm] = { n: nn, share: g.f.dmg[g.d] / (nn * g.per) };
      }
    });

    const side = {
      o: s.o, before, lost, left, damaged, atk: s.atk, hp0: s.hp0, dealt: s.dealt, took: s.hp0 - hpNow(s),
      alive: hpNow(s) > 0, armed: s.groups.some(g => g.hp > 0 && g.b + g.mi + g.ra > 0), bomb: s.bomb, fids: s.fl.map(f => f.id),
      ev: s.n ? s.groups.filter(g => !g.def).reduce((a, g) => a + g.ev * g.n0, 0) / s.n : 0,
    };

    // The world: collateral damage once its defenders fall, plus whatever bombardment killed.
    if (s.pl) {
      const kMil = s.hp0 > 0 ? hpNow(s) / s.hp0 : 1;
      const collateral = s.pl.pop0 * (1 - kMil) * COLLATERAL_POP;
      const bombKill = s.popDmg * BOMB_KILL;
      const popLost = Math.min(p.pop, collateral + bombKill);
      const facLost = Math.min(p.fac, Math.round(s.pl.fac0 * ((1 - kMil) * 0.15 + (s.pl.pop0 ? (0.5 * bombKill) / s.pl.pop0 : 0))));
      p.pop -= popLost;
      p.fac -= facLost;
      side.pl = { ...s.pl, pop1: p.pop, fac1: p.fac, def1: p.def, collateral, bombKill: Math.min(bombKill, s.pl.pop0) };
    }
    rec.sides.push(side);
  });
  rec.bombardment = rec.sides.some(s => s.pl && s.hp0 == 0);

  // Only report battles you took part in or can see.
  tidy();
  const you = rec.sides.find(s => s.o == 0);
  if (!you && !det(pos.x, pos.y)) {
    if (p) abandonIfEmpty(p);
    return;
  }
  G.bat.unshift(rec);
  G.bat.length = Math.min(G.bat.length, 40);
  const fid = you ? you.fids.find(id => G.fl.some(f => f.id == id)) : null;
  evt('combat', battleBrief(rec), pid, fid, rec.id);
  const bomber = rec.sides.find(s => s.bomb);
  if (p && p.o == 0 && bomber) {
    evt('alert', `${NAMEP[bomber.o]} is bombarding ${p.n}: population ${Math.round(rec.sides.find(s => s.pl).pl.pop0)}k → ${Math.round(p.pop)}k. Send warships to drive them off.`, p.id, null, rec.id);
  }
  if (p) abandonIfEmpty(p);
}

// Battle outcome for player o (null if not in it): Victory if o survives and no armed enemy
// does; Defeat if o is wiped out and an enemy isn't; else Mutual destruction or Stalemate.
function outcome(rec, o) {
  const me = rec.sides.find(s => s.o == o);
  if (!me) return null;
  const foes = rec.sides.filter(s => s != me);
  if (me.alive && !foes.some(s => s.armed)) return 'Victory';
  if (!me.alive) return foes.some(s => s.alive) ? 'Defeat' : 'Mutual destruction';
  return 'Stalemate';
}

// One-paragraph battle summary for the turn report.
function battleBrief(rec) {
  const title = (rec.bombardment ? 'Bombardment of ' : 'Battle at ') + rec.label;
  const res = outcome(rec, 0);
  const col = { Victory: '--ok', Defeat: '--bad' }[res] || '--p1';
  let s = res
    ? `<b>${title}: <span style="color:var(${col})">${res}</span>.</b> `
    : `<b>${title}</b> <span class=mu>(seen by your scanners)</span>: ` +
      (rec.sides.filter(x => x.alive).map(x => NAMEP[x.o]).join(' and ') || 'nobody') + ' still standing. ';
  s += rec.sides
    .map(x => `${x.o == 0 ? 'You' : NAMEP[x.o]} lost ${countText(x.lost) || 'nothing'}`)
    .join('; ') + '.';
  const w = rec.sides.find(x => x.pl);
  if (w && Math.round(w.pl.pop0) != Math.round(w.pl.pop1)) {
    s += ` Population of ${rec.label}: ${Math.round(w.pl.pop0)}k → ${Math.round(w.pl.pop1)}k.`;
  }
  return s;
}
