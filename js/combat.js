// Combat resolution: at worlds (idle fleets plus the owner's planetary defenses) and in deep
// space (fleets of different owners within SAME_PLACE ly of each other).

// Describe a side's starting forces, e.g. "2x Frigate, planetary defenses (10 factories, 3 defenses)".
const comp = s => {
  const m = {};
  s.before.forEach(({ sh }) => {
    for (const d in sh) {
      if (sh[d] > 0) {
        const n = G.P[s.o].ds[d].n;
        m[n] = (m[n] || 0) + sh[d];
      }
    }
  });
  return (
    Object.entries(m)
      .map(([n, c]) => c + 'x ' + n)
      .concat(s.pl ? [`planetary defenses (${s.fac0} factories, ${s.def0}x ${defTier(G.P[s.o]).n})`] : [])
      .join(', ') || 'no ships'
  );
};

// Battle at world p between idle fleets of different owners (and the owner's planet).
function battle(p) {
  fight(G.fl.filter(f => f.at == p.id && !moving(f)), p, p.n, p.id);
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
      fight(group, null, 'deep space near ' + n.n, n.id);
    }
  });
}

// Fight between fleets `fl` (and planet p's owner, if p is given). `label` names the place.
function fight(fl, p, label, pid) {
  const sides = [...new Set(fl.map(f => f.o))].map(o => ({ o, fl: fl.filter(f => f.o == o) }));
  if (p && p.o >= 0 && !sides.find(s => s.o == p.o)) sides.push({ o: p.o, fl: [] });
  if (sides.length < 2) return;

  // Total up each side's weapons, defences and armor.
  sides.forEach(s => {
    const P = G.P[s.o];
    Object.assign(s, { b: 0, mi: 0, ra: 0, sh: 0, jm: 0, n: 0, hp: 0, dealt: 0 });
    s.fl.forEach(f => {
      const t = fs(f);
      ['b', 'mi', 'ra', 'sh', 'jm', 'n', 'hp'].forEach(k => (s[k] += t[k]));
    });
    // The planet's owner gets planetary defenses: factories and defense installations shoot
    // beams; population, factories and defenses add armor.
    if (p && p.o == s.o) {
      const D = defStr(P);
      s.pl = 1;
      s.b += p.fac * 0.4 * (1 + 0.12 * P.t.w) + (p.def || 0) * D.atk;
      s.hp += p.pop / 8 + p.fac * 3 + (p.def || 0) * D.hp;
      s.pop0 = p.pop;
      s.fac0 = p.fac;
      s.def0 = p.def || 0;
    }
    s.hp0 = s.hp;
    s.before = s.fl.map(f => ({ f, sh: { ...f.sh } }));
  });
  if (sides.every(s => s.b + s.mi + s.ra == 0)) return;

  // Three rounds. Damage scales with how much of a side survives, and is split across enemies.
  // Shields blunt beams, jammers blunt missiles (each up to 60%); railguns ignore both.
  for (let r = 0; r < 3; r++) {
    const dm = sides.map(() => 0);
    sides.forEach(s => {
      const k = s.hp0 > 0 ? s.hp / s.hp0 : 0;
      const en = sides.filter(e => e != s && e.hp > 0);
      en.forEach(e => {
        const sa = e.n ? e.sh / e.n : 0; // shields per ship
        const ja = e.n ? e.jm / e.n : 0; // jammers per ship
        const d =
          ((s.b * (1 - Math.min(0.6, 0.1 * sa)) + s.mi * (1 - Math.min(0.6, 0.12 * ja)) + s.ra) * k) /
          en.length;
        s.dealt += d;
        dm[sides.indexOf(e)] += d;
      });
    });
    sides.forEach((s, i) => (s.hp = Math.max(0, s.hp - dm[i])));
  }

  // Apply losses in proportion to armor lost, and write the report.
  const lines = ['Battle at ' + label + ':'];
  let yourFleet = null;
  sides.forEach(s => {
    const k = s.hp0 > 0 ? s.hp / s.hp0 : 0;
    const lost = {};
    s.before.forEach(({ f, sh }) => {
      for (const d in sh) {
        const nn = Math.floor(sh[d] * k + R());
        const nm = G.P[s.o].ds[d].n;
        f.sh[d] = nn;
        if (sh[d] > nn) lost[nm] = (lost[nm] || 0) + sh[d] - nn;
      }
      if (s.o == 0) yourFleet = f;
    });

    let pt = '';
    if (s.pl) {
      const pf = Math.round(s.fac0 * (1 - k) * 0.5);
      const pd = Math.round(s.def0 * (1 - k) * 0.5);
      const pp = Math.round(s.pop0 * (1 - k) * 0.3);
      p.fac -= pf;
      p.def -= pd;
      p.pop -= pp;
      pt =
        pf || pp || pd
          ? `; planet lost ${pf} factories, ${pd} defenses and ${pp}k population`
          : '; planet undamaged';
    }

    s.k = k;
    const lostText =
      Object.entries(lost)
        .map(([n, c]) => c + 'x ' + n)
        .join(', ') || 'no ships';
    lines.push(
      NAMEP[s.o] + ': ' + comp(s) +
        ' (attack ' + Math.round(s.b + s.mi + s.ra) + ', armor ' + Math.round(s.hp0) + '). ' +
        'Dealt ' + Math.round(s.dealt) + ' damage, took ' + Math.round(s.hp0 - s.hp) + '. ' +
        'Lost: ' + lostText + pt + '.'
    );
  });

  const live = sides.filter(s => s.k > 0);
  lines.push(
    live.length == 1
      ? NAMEP[live[0].o] + ' holds the field.'
      : live.length
        ? 'No clear winner; both sides survive.'
        : 'Both sides were destroyed.'
  );

  // Only report battles you took part in or can see.
  const at = p || G.pl[pid];
  tidy();
  const fid = yourFleet && G.fl.includes(yourFleet) ? yourFleet.id : null;
  if (sides.some(s => s.o == 0) || det(at.x, at.y) > 0) evt('combat', lines.join('\n'), pid, fid);
}
