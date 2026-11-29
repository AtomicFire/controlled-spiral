// Computer opponents. They play by the same rules as you: they only know what their own
// scanners have shown them (P.know, updated by aiScan), build the same items, and colony
// ships cost them colonists too.

function aiPlay(o) {
  const P = G.P[o];
  const K = P.know;
  const known = p => K[p.id];
  const targeted = p => G.fl.some(g => g.o == o && g.dest == p.id);

  // Pick a new research field every 10 turns.
  if (G.turn % 10 == 1) P.fld = 'wpaesc'[rr(0, 6)];

  // New warship designs as Electronic warfare tech allows: jamming frigates, then cloaked raiders.
  const addWarship = (n, h, s) => {
    if (P.ds.some(d => d.n == n)) return;
    P.ds.push({ n, h, s });
    P.war.push(P.ds.length - 1);
  };
  if (P.t.c >= 1) addWarship('Jammer frigate', 1, ['eng', 'beam', 'jam', 'arm']);
  if (P.t.c >= 2) addWarship('Raider', 1, ['eng', 'beam', 'beam', 'cloak']);

  // What it still needs to explore: worlds it has never surveyed.
  const unsurveyed = G.pl.filter(p => !(known(p) && known(p).h));
  const scouts = G.fl.filter(f => f.o == o && fs(f).atk == 0 && !fs(f).col).length;
  const colonyFleets = G.fl.filter(f => f.o == o && fs(f).col > 0).length;
  const goodTargets = G.pl.filter(p => known(p) && known(p).h && known(p).o < 0 && hab(o, p) > 25);

  // Keep each world's queue topped up.
  G.pl
    .filter(p => p.o == o)
    .forEach(p => {
      if (p.q.length >= 2) return;
      const r = R();
      const nextScan = [2, 3, 4].find(l => l > (p.sc || 1) && ok(P, { s: SCN[l].req }));
      if (p.fac < slots(p) && r < 0.4) q(p, 'fac');
      else if (p.mn < slots(p) && r < 0.6) q(p, 'mine');
      else if (scouts < 1 && unsurveyed.length && r < 0.7) q(p, 'ship', 0);
      else if (G.turn > 2 && r < 0.8 && colonyFleets < 2 && goodTargets.length && p.pop > 100) q(p, 'ship', 1);
      else if (nextScan && r < 0.85) q(p, 'scan', nextScan);
      else if (p.def < Math.min(3, slots(p)) && r < 0.9) q(p, 'def');
      else if (G.turn > 6) q(p, 'ship', P.war[rr(0, P.war.length)]);
    });

  // Give orders to idle fleets parked at a planet (or waiting in deep space).
  G.fl
    .filter(f => f.o == o && !moving(f))
    .forEach(f => {
      const s = fs(f);
      const from = f.at != null ? G.pl[f.at] : nearestPlanet(f);
      const nearest = list => list.sort((a, b) => dist(f, a) - dist(f, b))[0];
      if (s.col > 0) {
        // Colony fleet: settle or invade where it is, else head for the nearest known good world.
        if (f.at != null && from.o < 0 && hab(o, from) > 0) return colonize(f);
        if (f.at != null && from.o >= 0 && from.o != o) return invade(f);
        const t = nearest(goodTargets.filter(p => !targeted(p)));
        if (t) f.dest = t.id;
      } else if (s.atk > 0) {
        // Warfleet: once strong enough (and after turn 12), attack the nearest rival world it
        // knows of; if it knows of none, go looking.
        if (s.atk >= 45 && G.turn > 12) {
          const t = nearest(G.pl.filter(p => known(p) && known(p).o >= 0 && known(p).o != o));
          const look = nearest(unsurveyed.filter(p => !targeted(p)));
          if (t) f.dest = t.id;
          else if (look) f.dest = look.id;
        }
      } else {
        // Scout: survey the nearest unsurveyed world nobody else is heading for.
        const t = nearest(unsurveyed.filter(p => !targeted(p) && p.id != f.at));
        f.dest = t ? t.id : G.pl[rr(0, G.pl.length)].id;
      }
    });
}
