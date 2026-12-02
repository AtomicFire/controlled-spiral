// End-of-turn processing: orders, growth, production, research, movement, battles, victory.

function endTurn() {
  if (G.over) return;
  G.ev = [];

  // Auto-scouts: first fly (passively) to the world they start exploring from; from there,
  // scanning actively, visit unsurveyed worlds one after another, always the nearest to where
  // the scout is now (so it works outward through its neighbourhood rather than jumping back
  // toward its start). Worlds known to belong to a rival are skipped (unarmed ships don't
  // linger there).
  G.fl
    .filter(f => f.o == 0 && f.auto != null && !moving(f))
    .forEach(f => {
      const c = G.pl[f.auto];
      if (!f.autoLive) {
        if (f.at != c.id) return (f.dest = c.id);
        f.autoLive = true;
        f.scan = 'active';
      }
      const todo = G.pl.filter(p => !surveyed(p) && p.o != 0 && !(p.k && p.k.o > 0) && !G.fl.some(g => g.o == 0 && g.dest == p.id));
      const t = todo.sort((a, b) => dist(a, f) - dist(b, f))[0];
      if (t) f.dest = t.id;
      else {
        setAuto(f, null);
        evt('move', fname(f) + ' has finished auto-scouting and switched to passive scanning.', f.at, f.id);
      }
    });

  // Auto-intercept. Two modes (f.ic.mode):
  //   'fleet': chase the nearest enemy fleet you can see within range of the fleet itself (the
  //            range moves with it); when there's none, resume any route it was on.
  //   'area':  defend a world or point (the post): chase enemies only inside the area, and go
  //            back to the post once the enemy is beaten or has left the area.
  // Every empire's fleets can intercept (the AI sets it on its defenders; see aiDefend).
  withScanners(() => G.fl
    .filter(f => f.ic && !f.scrap)
    .forEach(f => {
      const ic = f.ic;
      const centre = icCentre(f);
      const foe = G.fl
        .filter(e => e.o != f.o && detFleet(e, f.o) > 0 && dist(e, centre) <= ic.r)
        .sort((a, b) => dist(a, f) - dist(b, f))[0];
      if (foe) {
        if (f.tgt != foe.id) {
          if (f.o == 0) evt('move', `${fname(f)} is moving to intercept a ${NAMEP[foe.o]} fleet.`, null, f.id);
          if (ic.mode == 'fleet' && f.tgt == null && (f.dest != null || f.wp)) ic.resume = { dest: f.dest, wp: f.wp };
        }
        Object.assign(f, { tgt: foe.id, dest: null, wp: null });
      } else {
        f.tgt = null;
        if (ic.mode == 'fleet') {
          if (ic.resume && !moving(f)) Object.assign(f, ic.resume);
          ic.resume = null;
        } else {
          const away = ic.pid != null ? f.at != ic.pid : dist(f, ic) > 1;
          if (away && !moving(f)) {
            if (ic.pid != null) f.dest = ic.pid;
            else f.wp = { x: ic.x, y: ic.y };
          }
        }
      }
    }));

  // Your fleets with no weapons (scouts, colony ships) don't linger at hostile worlds: an enemy
  // world, or one with armed enemy ships. Scouts carry on scouting: they head for the nearest
  // world you haven't surveyed that isn't known to be hostile. Colony ships (and scouts with
  // nothing left to explore) head for your nearest world, or failing that the nearest world you
  // know to be unclaimed. Colony fleets ordered to invade or settle stay.
  G.fl
    .filter(f => f.o == 0 && f.at != null && !moving(f) && fs(f).atk == 0 && !f.scrap)
    .forEach(f => {
      const p = G.pl[f.at];
      const armedFoes = G.fl.some(g => g.o != 0 && g.at == p.id && fs(g).atk > 0);
      const enemyWorld = p.o > 0;
      const staying = (f.inv || f.ac) && !armedFoes && !p.def;
      if (!(armedFoes || enemyWorld) || staying || (f.auto != null && f.autoLive)) return;
      const near = list => list.sort((a, b) => dist(a, f) - dist(b, f))[0];
      const hostile = q => (q.k && q.k.o > 0) || G.fl.some(g => g.o != 0 && g.at == q.id && fs(g).atk > 0 && detFleet(g) > 0);
      const taken = q => G.fl.some(g => g != f && g.o == 0 && g.dest == q.id);
      const explore = !fs(f).col && near(G.pl.filter(q => q.id != p.id && !surveyed(q) && !hostile(q) && !taken(q)));
      const safe = explore || near(G.pl.filter(q => q.o == 0)) || near(G.pl.filter(q => q.id != p.id && q.k && q.k.o < 0));
      if (!safe) return;
      f.dest = safe.id;
      const why = explore ? `to scout ${safe.n} instead` : `for ${safe.n}`;
      evt('move', `${fname(f)} has no weapons, so it is leaving hostile ${p.n} ${why}.`, p.id, f.id);
    });

  G.P.forEach((P, o) => {
    if (P.ai) withScanners(() => aiPlay(o));
  });

  // Every player's worlds: grow, mine, produce, research.
  const idle = [];
  G.P.forEach((P, o) => {
    let tot = 0; // research points this turn
    const before = o == 0 ? unlocked(P) : null;
    const cpWaiting = []; // your ships held back by the command limit, reported together
    const colonyWaiting = []; // your colony ships held back by the colony ship limit
    G.pl
      .filter(p => p.o == o)
      .forEach(p => {
        // Population: logistic growth up to capacity; shrinks on uninhabitable worlds.
        const h = hab(o, p);
        if (h == 0) p.pop *= 0.9;
        else {
          p.pop += p.pop * P.r.rate * pace('growth') * (1 - p.pop / (h * 10));
          if (p.pop > h * 10) p.pop = h * 10;
        }

        // Mining, then goods: from population and factories, plus surplus minerals refined.
        const gain = mined(p);
        for (let k = 0; k < 3; k++) p.s[k] += gain[k];
        const r = res(p);
        const { take } = refine(p);
        for (let k = 0; k < 3; k++) p.s[k] -= take[k];

        // Split goods between research and production (plus any scrapping credit).
        const rs = Math.floor((r * P.pct) / 100);
        tot += rs;
        let av = r - rs + (p.credit || 0);
        p.credit = 0;

        // Your worlds' production plans top up their queues (before and after building).
        if (o == 0) applyPlan(p);

        // Pay into the queue in order; finish as many items as can be afforded.
        // Colony ships also need colonists: the world must keep MIN_POP_LEFT k after they board.
        while (p.q.length) {
          const it = p.q[0];
          const colonists = it.t == 'ship' ? ds(P, P.ds[it.d]).col : 0;
          let done = true;
          for (let k = 0; k < 4; k++) {
            const pay = Math.min(it.rem[k], k ? p.s[k - 1] : av);
            it.rem[k] -= pay;
            if (k) p.s[k - 1] -= pay;
            else av -= pay;
            if (it.rem[k] > 1e-9) done = false;
          }
          if (!done) break;
          if (colonists && p.pop - colonists < MIN_POP_LEFT) {
            if (o == 0) evt('warn', `${it.l} at ${p.n} is paid for but waiting for ${colonists}k colonists (the world needs ${colonists + MIN_POP_LEFT}k).`, p.id, null, null, 'prod');
            break;
          }
          if (colonists && colonyShips(o) >= COLONY_LIMIT) {
            if (o == 0) colonyWaiting.push(`${it.l} at ${p.n}`);
            break;
          }
          const cp = it.t == 'ship' ? shipCP(P, P.ds[it.d]) : 0;
          if (cp && cpUsed(o) + cp > cpCap(o)) {
            if (o == 0) cpWaiting.push(`${it.l} at ${p.n}`);
            break;
          }
          p.q.shift();
          if (it.t == 'fac') p.fac++;
          else if (it.t == 'mine') p.mn++;
          else if (it.t == 'def') p.def = (p.def || 0) + 1;
          else if (it.t == 'scan') p.sc = it.lv;
          else {
            // Colony ships always form their own fleet. Your new warships head for your rally
            // point, if you've set one (see G.rally), in a fleet of their own.
            p.pop -= colonists;
            const rally = o == 0 && G.rally != null && G.rally != p.id && G.pl[G.rally].o == 0 && !colonists && ds(P, P.ds[it.d]).atk > 0;
            const nf = addFleet(o, p.id, { [it.d]: 1 }, colonists > 0 || rally);
            if (rally) Object.assign(nf, { dest: G.rally, rallying: true });
            if (o == 0) evt('built', it.l + ' completed at ' + p.n + ' (in ' + fname(nf) + ')' + (rally ? `, heading for the rally point at ${G.pl[G.rally].n}` : '') + '.', p.id, nf.id);
          }
          if (o == 0 && it.t != 'ship') log(p.n + ' built: ' + it.l);
        }

        // Goods the queue couldn't use this turn (nothing left to build, or items waiting on
        // minerals, colonists or command points) go to research instead of being wasted.
        p.spare = Math.max(0, av);
        tot += p.spare;

        // Warn you about empty queues (every turn), and the turn before a queue runs dry
        // (unless the world's production plan will top it up).
        if (o == 0) {
          applyPlan(p);
          if (!p.q.length) idle.push(p);
          else if (!planWants(p) && qsim(p).every(z => z.t == 1 && !z.pop)) {
            const items = p.q.map(i => i.l).join(', ');
            evt('warn', `Production queue at ${p.n} runs dry next month: ${items} will be finished and nothing else is queued.`, p.id, null, null, 'prod');
          }
        }
      });

    if (colonyWaiting.length) {
      evt('warn', `Colony ship limit reached (${COLONY_LIMIT} in service): ${colonyWaiting.join(', ')} will launch when one of your colony ships settles a world or is lost.`);
    }
    if (cpWaiting.length) {
      evt('warn', `Waiting for command points (${cpUsed(0)} of ${cpCap(0)} used): ${cpWaiting.join(', ')}. These are paid for and will launch when there's room; research Logistics, colonise more worlds or scrap ships.`);
    }

    // Research: most goes to the focus field, the rest is shared by the others. Report what
    // each breakthrough unlocks.
    const share = researchShare(P);
    for (const k in FLD) {
      P.rp[k] = (P.rp[k] || 0) + tot * pace('research') * share[k];
      const c = rc(P.t[k]);
      if (P.rp[k] < c) continue;
      P.rp[k] -= c;
      P.t[k]++;
      if (o == 0) {
        const fresh = unlocked(P).filter(x => !before.includes(x));
        before.push(...fresh);
        evt(
          'research',
          `<b>${FLD[k]} research reached level ${P.t[k]}.</b>` + (fresh.length ? ` <b class=r0>New: ${fresh.join(', ')}.</b>` : '')
        );
      }
    }
  });
  idle.forEach(p => evt('warn', 'Production queue empty at ' + p.n + '.', p.id, null, null, 'prod'));

  // Move fleets toward their destinations; interceptors move last so they chase where their
  // target ended up. A planet destination puts the fleet "at" that planet; a point in space
  // leaves it in deep space; reaching an intercept target puts it right on top of that fleet.
  const order = [...G.fl.filter(f => f.tgt == null), ...G.fl.filter(f => f.tgt != null)];
  order.forEach(f => {
    const t = target(f);
    if (!t) return;
    f.bomb = false; // leaving a world ends any bombardment of it
    f.inv = false;
    const s = fs(f).spd;
    const d = dist(f, t);
    if (d <= s) {
      f.x = t.x;
      f.y = t.y;
      const kind = f.auto != null ? 'automove' : 'move';
      if (f.tgt != null) {
        f.at = t.at;
        f.tgt = null;
        if (f.o == 0) evt('move', `${fname(f)} caught the ${NAMEP[t.o]} fleet it was intercepting.`, nearestPlanet(f).id, f.id);
      } else if (f.dest != null) {
        f.at = t.id;
        f.dest = null;
        // An auto-scout reaching the world it explores from starts scanning actively right away.
        if (f.auto == t.id && !f.autoLive) {
          f.autoLive = true;
          f.scan = 'active';
        }
        if (f.o == 0) evt(kind, fname(f) + ' (' + desc(f) + ') arrived at ' + t.n + '.', t.id, f.id);
        // Waypoints: on to the next world of its route (a patrol puts this one back at the end).
        if (f.route && f.route.length) {
          f.dest = f.route.shift();
          if (f.patrol) f.route.push(t.id);
          if (f.dest == f.at) f.dest = null;
          if (!f.route.length && !f.patrol) f.route = null;
        }
      } else {
        f.at = null;
        f.wp = null;
        const n = nearestPlanet(f);
        if (f.o == 0) evt(kind, fname(f) + ' (' + desc(f) + ') reached its position in deep space near ' + n.n + '.', n.id, f.id);
      }
    } else {
      f.x += ((t.x - f.x) / d) * s;
      f.y += ((t.y - f.y) / d) * s;
      f.at = null;
    }
  });

  G.pl.forEach(battle);
  spaceBattles();
  G.pl.forEach(groundWar);

  // Repairs: damaged ships idle at one of their owner's worlds fix REPAIR_RATE of their armor a turn.
  G.fl.forEach(f => {
    if (!f.dmg || f.at == null || moving(f) || G.pl[f.at].o != f.o) return;
    const P = G.P[f.o];
    for (const d in f.dmg) {
      const was = f.dmg[d];
      f.dmg[d] = Math.max(0, was - REPAIR_RATE * ds(P, P.ds[d]).hp * f.sh[d]);
      if (f.o == 0 && was > 0 && !f.dmg[d]) evt('move', `${fname(f)}: repairs to its ${P.ds[d].n} ships are complete.`, f.at, f.id);
    }
  });
  G.fl.forEach(f => {
    if (f.bomb && (f.at == null || G.pl[f.at].o < 0 || G.pl[f.at].o == f.o)) f.bomb = false;
  });

  // Scrapping: fleets ordered to scrap are dismantled once idle at one of their owner's worlds.
  G.fl
    .filter(f => f.scrap && f.at != null && !moving(f) && G.pl[f.at].o == f.o)
    .forEach(f => {
      const p = G.pl[f.at];
      const v = scrapValue(f);
      p.credit = (p.credit || 0) + v[0];
      for (let k = 0; k < 3; k++) p.s[k] += v[k + 1];
      if (f.o == 0) evt('scrap', `${fname(f)} (${desc(f)}) was dismantled at ${p.n}, recovering ${cf(v)}.`, p.id);
      f.sh = {};
    });
  tidy();

  // Your colony fleets ordered to settle or invade (now, or on arrival) try it once they're
  // parked at a world, after any battle there. An unclaimed world is colonized; an enemy world
  // is invaded. The order is cleared either way.
  G.fl
    .filter(f => f.o == 0 && (f.ac || f.inv) && f.at != null && !moving(f))
    .forEach(f => {
      f.ac = f.inv = false;
      const p = G.pl[f.at];
      const name = fname(f);
      const enemy = p.o > 0;
      const why = enemy ? invade(f) : colonize(f);
      if (why) evt('warn', `${name} could not ${enemy ? 'invade' : 'colonize'} ${p.n}: ${why}`, p.id, G.fl.includes(f) ? f.id : null);
      else if (!enemy) evt('colony', name + ' founded a colony at ' + p.n + '.', p.id);
    });
  G.pl.forEach(abandonIfEmpty);

  // New warships that reached the rally point join the fleet waiting there (if there is one).
  G.fl
    .filter(f => f.o == 0 && f.rallying && !moving(f))
    .forEach(f => {
      f.rallying = false;
      const host = f.at != null && G.fl.find(g => g != f && g.o == 0 && g.at == f.at && !moving(g) && !g.scrap && !g.ic && !g.rallying);
      if (host) mergeFleets(host, f);
    });

  scan();
  G.P.forEach((P, o) => P.ai && aiScan(o));

  // Victory: hold WIN worlds (see setVictory), or no rival has worlds or colony ships left;
  // under a score rule, the highest score when the deadline comes.
  const cnt = G.P.map((P, o) => G.pl.filter(p => p.o == o).length);
  const alive = o => cnt[o] > 0 || G.fl.some(f => f.o == o && fs(f).col > 0);
  const rivalsLeft = G.P.some((P, o) => o > 0 && alive(o));
  if (cnt[0] >= WIN || !rivalsLeft) {
    G.over = 1;
    log('Victory! You rule the galaxy.');
  } else if (!alive(0)) {
    G.over = 1;
    log('Your empire has fallen.');
  } else if (G.cfg.endTurn && G.turn + 1 >= G.cfg.endTurn) {
    const scores = G.P.map((P, o) => ({ o, s: alive(o) ? score(o) : 0 })).sort((a, b) => b.s - a.s);
    G.over = 1;
    G.finalScores = scores;
    if (scores[0].o == 0) log(`Victory! Your empire has the highest score: ${scores[0].s}.`);
    else log(`The ${NAMEP[scores[0].o]} wins with a score of ${scores[0].s} to your ${scores.find(x => x.o == 0).s}.`);
  }

  recordHistory();

  // Every turn gets a report (even an empty one), shown at the top of the Report tab.
  G.turn++;
  G.rp = false;
  G.reps.unshift({ t: G.turn, ev: G.ev });
  G.reps.length = Math.min(G.reps.length, 10);
  G.showOld = false; // earlier reports start hidden again
  G.scrollTop = true;
  if (!G.over) G.drawer = 'rep'; // the new month's report opens in the right panel
  saveGame(AUTOSAVE); // keep the latest turn (errors, e.g. storage full, are ignored here)
  render();
}
