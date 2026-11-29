// Computer opponents.

function aiPlay(o) {
  const P = G.P[o];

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

  // Keep each world's queue topped up: factories and mines first, then colony ships, then warships.
  G.pl
    .filter(p => p.o == o)
    .forEach(p => {
      if (p.q.length >= 2) return;
      const r = R();
      if (p.fac < slots(p) && r < 0.45) q(p, 'fac');
      else if (p.mn < slots(p) && r < 0.7) q(p, 'mine');
      else if (G.turn > 2 && r < 0.85 && G.fl.filter(f => f.o == o && fs(f).col > 0).length < 2) {
        q(p, 'ship', 1);
      } else if (G.turn > 6) q(p, 'ship', P.war[rr(0, P.war.length)]);
    });

  // Give orders to idle fleets parked at a planet.
  G.fl
    .filter(f => f.o == o && f.at != null && !moving(f))
    .forEach(f => {
      const s = fs(f);
      const from = G.pl[f.at];
      if (s.col > 0) {
        // Colony fleet: settle here, invade here, or head for the nearest good unclaimed world.
        if (from.o < 0 && hab(o, from) > 0) return colonize(f);
        if (from.o >= 0 && from.o != o) return invade(f);
        const t = G.pl
          .filter(p => p.o < 0 && hab(o, p) > 25 && !G.fl.some(g => g.o == o && g.dest == p.id))
          .sort((a, b) => dist(from, a) - dist(from, b))[0];
        if (t) f.dest = t.id;
      } else if (s.atk > 0) {
        // Warfleet: once strong enough (and after turn 12), attack your nearest world.
        if (s.atk >= 45 && G.turn > 12) {
          const t = G.pl.filter(p => p.o == 0).sort((a, b) => dist(from, a) - dist(from, b))[0];
          if (t) f.dest = t.id;
        }
      } else {
        // Scout: wander to a random world.
        f.dest = G.pl[rr(0, G.pl.length)].id;
      }
    });
}
