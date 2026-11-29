// End-of-turn processing: growth, production, research, movement, battles, victory.

function endTurn() {
  if (G.over) return;
  G.ev = [];

  // Auto-scouts: send each idle one to the nearest world whose habitability you don't know yet.
  G.fl
    .filter(f => f.o == 0 && f.auto != null && !moving(f))
    .forEach(f => {
      const c = G.pl[f.auto];
      const t = G.pl
        .filter(p => !(p.k && p.k.h) && p.o != 0 && !G.fl.some(g => g.o == 0 && g.dest == p.id))
        .sort((a, b) => dist(a, c) - dist(b, c))[0];
      if (t) f.dest = t.id;
      else {
        f.auto = null;
        evt('move', fname(f) + ' has finished auto-scouting.', f.at);
      }
    });

  G.P.forEach((P, o) => {
    if (P.ai) aiPlay(o);
  });

  // Every player's worlds: grow, mine, produce, research.
  G.P.forEach((P, o) => {
    let tot = 0; // research points this turn
    G.pl
      .filter(p => p.o == o)
      .forEach(p => {
        // Population: logistic growth up to capacity; shrinks on uninhabitable worlds.
        const h = hab(o, p);
        if (h == 0) p.pop *= 0.9;
        else {
          p.pop += p.pop * P.r.rate * (1 - p.pop / (h * 10));
          if (p.pop > h * 10) p.pop = h * 10;
        }

        // Mining.
        for (let k = 0; k < 3; k++) p.s[k] += (p.mn * p.c[k]) / 100;

        // Split resources between research and production.
        const r = res(p);
        const rs = Math.floor((r * P.pct) / 100);
        tot += rs;
        let av = r - rs;

        // Your worlds' production plans top up their queues (before and after building).
        if (o == 0) applyPlan(p);

        // Pay into the queue in order; finish as many items as can be afforded.
        while (p.q.length) {
          const it = p.q[0];
          let done = true;
          for (let k = 0; k < 4; k++) {
            const pay = Math.min(it.rem[k], k ? p.s[k - 1] : av);
            it.rem[k] -= pay;
            if (k) p.s[k - 1] -= pay;
            else av -= pay;
            if (it.rem[k] > 1e-9) done = false;
          }
          if (!done) break;
          p.q.shift();
          if (it.t == 'fac') p.fac++;
          else if (it.t == 'mine') p.mn++;
          else if (it.t == 'scan') p.sc = it.lv;
          else {
            const nf = addFleet(o, p.id, { [it.d]: 1 });
            if (o == 0) evt('built', it.l + ' completed at ' + p.n + ' (in ' + fname(nf) + ').', p.id);
          }
          if (o == 0 && it.t != 'ship') log(p.n + ' built: ' + it.l);
        }

        // Warn you about empty queues, or ones about to run dry.
        if (o == 0) {
          applyPlan(p);
          const a = r * (1 - P.pct / 100);
          const it = p.q[0];
          if (!p.q.length) evt('warn', 'Production queue empty at ' + p.n + '.', p.id);
          else if (p.q.length == 1 && it.rem.every((v, k) => v <= (k ? p.s[k - 1] : a) + 1e-9)) {
            evt('warn', 'Last item at ' + p.n + ' (' + it.l + ') completes next turn; queue will then be empty.', p.id);
          }
        }
      });

    P.pts += tot;
    const c = rc(P.t[P.fld]);
    if (P.pts >= c) {
      P.pts -= c;
      P.t[P.fld]++;
      if (o == 0) evt('research', FLD[P.fld] + ' research reached level ' + P.t[P.fld] + '.');
    }
  });

  // Move fleets toward their destinations.
  // A planet destination puts the fleet "at" that planet; a point in space leaves it in deep space.
  G.fl.forEach(f => {
    const t = target(f);
    if (!t) return;
    const s = fs(f).spd;
    const d = dist(f, t);
    if (d <= s) {
      f.x = t.x;
      f.y = t.y;
      if (f.dest != null) {
        f.at = t.id;
        f.dest = null;
        if (f.o == 0) evt('move', fname(f) + ' (' + desc(f) + ') arrived at ' + t.n + '.', t.id);
      } else {
        f.at = null;
        f.wp = null;
        const n = nearestPlanet(f);
        if (f.o == 0) evt('move', fname(f) + ' (' + desc(f) + ') reached its position in deep space near ' + n.n + '.', n.id);
      }
    } else {
      f.x += ((t.x - f.x) / d) * s;
      f.y += ((t.y - f.y) / d) * s;
      f.at = null;
    }
  });

  G.pl.forEach(battle);

  // Auto-colonize: your colony fleets flagged to settle on arrival try it once they're parked
  // at a world (after any battle there). The flag is cleared either way.
  G.fl
    .filter(f => f.o == 0 && f.ac && f.at != null && !moving(f))
    .forEach(f => {
      f.ac = false;
      const p = G.pl[f.at];
      const name = fname(f);
      const why = colonize(f);
      if (why) evt('warn', name + ' could not colonize ' + p.n + ': ' + why, p.id);
      else evt('built', name + ' founded a colony at ' + p.n + '.', p.id);
    });

  scan();

  // Victory: WIN worlds (half the galaxy), or no rival has worlds or colony ships left.
  const cnt = [0, 1, 2].map(o => G.pl.filter(p => p.o == o).length);
  const alive = o => cnt[o] > 0 || G.fl.some(f => f.o == o && fs(f).col > 0);
  if (cnt[0] >= WIN || (!alive(1) && !alive(2))) {
    G.over = 1;
    log('Victory! You rule the galaxy.');
  } else if (!alive(0)) {
    G.over = 1;
    log('Your empire has fallen.');
  }

  // Every turn gets a report (even an empty one), shown at the top of the Report tab.
  G.turn++;
  G.rp = false;
  G.reps.unshift({ t: G.turn, ev: G.ev });
  G.reps.length = Math.min(G.reps.length, 10);
  G.showOld = false; // earlier reports start hidden again
  G.tab = 'rep';
  G.scrollTop = true;
  render();
}
