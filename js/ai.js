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
  while (s.length < n) s.push(arm);
  const key = h + ':' + s.join(',');
  if (P.ds.some(d => d.key == key)) return;
  const mk = P.ds.filter(d => d.key).length + 1;
  P.ds.push({ n: `${HULLS[h].n} Mk ${mk}`, h, s, key });
  P.war = [...P.war, P.ds.length - 1].slice(-2); // build the two newest warship designs
}

function aiPlay(o) {
  const P = G.P[o];
  const K = P.know;
  const known = p => K[p.id];
  const targeted = p => G.fl.some(g => g.o == o && g.dest == p.id);

  // Pick a new research field every 10 turns; refresh warship designs every 8.
  if (G.turn % 10 == 1) P.fld = 'wpaesc'[rr(0, 6)];
  if (G.turn % 8 == 0) aiDesign(o);

  // New warship designs as Electronic warfare tech allows: jamming frigates, then cloaked raiders.
  const addWarship = (n, h, s) => {
    if (P.ds.some(d => d.n == n)) return;
    P.ds.push({ n, h, s });
    P.war.push(P.ds.length - 1);
  };
  if (P.t.c >= 1) addWarship('Jammer frigate', 1, ['eng', 'beam', 'jam', 'arm', 'arm']);
  if (P.t.c >= 2) addWarship('Raider', 1, ['eng', 'beam', 'beam', 'cloak', 'arm']);

  // What it still needs to explore: worlds it has never surveyed.
  const unsurveyed = G.pl.filter(p => !(known(p) && known(p).h >= 2));
  const scouts = G.fl.filter(f => f.o == o && fs(f).atk == 0 && !fs(f).col).length;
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
      if (p.q.length >= 2) return;
      const r = R();
      const nextScan = [...Array(maxScan - 1)].map((_, i) => i + 2).find(l => l > (p.sc || 1) && ok(P, { s: SCN[l].req }));
      if (p.mn <= p.fac && p.mn < slots(p) && r < 0.4) q(p, 'mine');
      else if (p.fac < slots(p) && r < 0.6) q(p, 'fac');
      else if (scouts < 1 && unsurveyed.length && r < 0.7) q(p, 'ship', 0);
      else if (G.turn > 2 && r < 0.8 && colonyFleets < 2 && (goodTargets.length || sieges.length) && p.pop > 100) q(p, 'ship', 1);
      else if (nextScan && r < 0.85) q(p, 'scan', nextScan);
      else if (p.def < Math.min(3 + Math.floor(G.turn / 30), slots(p)) && r < 0.9) q(p, 'def');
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
        // Colony fleet: settle or invade where it is, else head for a besieged enemy world it
        // can take, or the nearest known good world.
        if (f.at != null && from.o < 0 && hab(o, from) > 0) return colonize(f);
        if (f.at != null && from.o >= 0 && from.o != o && !invadeProblem(f) && s.col > from.pop * INVADE_RATIO) return invade(f);
        const t = nearest(sieges.filter(p => s.col > p.pop * INVADE_RATIO)) || nearest(goodTargets.filter(p => !targeted(p)));
        if (t && t.id != f.at) f.dest = t.id;
      } else if (s.atk > 0) {
        // Warfleet at a rival world whose defenses are gone: bombard the population, but stop
        // while there are still people to conquer.
        f.bomb = f.at != null && from.o >= 0 && from.o != o && !from.def && from.pop > 60;
        if (f.bomb) return;
        // Otherwise, once strong enough (and after turn 12), attack the nearest rival world it
        // knows of; if it knows of none, go looking.
        if (s.atk >= 45 && G.turn > 12) {
          const t = nearest(G.pl.filter(p => known(p) && known(p).o >= 0 && known(p).o != o));
          const look = nearest(unsurveyed.filter(p => !targeted(p)));
          if (t) f.dest = t.id;
          else if (look) f.dest = look.id;
        }
      } else {
        // Scout (scanning actively): survey the nearest unsurveyed world nobody else is heading for.
        f.scan = 'active';
        const t = nearest(unsurveyed.filter(p => !targeted(p) && p.id != f.at));
        f.dest = t ? t.id : G.pl[rr(0, G.pl.length)].id;
      }
    });
}
