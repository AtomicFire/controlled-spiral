// Panels, tabs, reports, intro screen and UI event handling.

// ---------- Ship icons ----------

// Pixel-art SVG of design d at px pixels per cell: the hull silhouette, with weapons drawn
// near the nose, engines near the tail, and other parts near the middle.
function icon(d, px) {
  const sh = SHAPES[d.h];
  const cells = [];
  sh.forEach((r, y) => [...r].forEach((c, x) => {
    if (c == '#') cells.push([x, y]);
  }));

  let o =
    `<svg width='${8 * px}' height='${8 * px}' viewBox='0 0 8 8' shape-rendering='crispEdges' style='vertical-align:middle'>` +
    cells.map(([x, y]) => `<rect x='${x}' y='${y}' width='1' height='1' fill='var(--un)'/>`).join('');

  const ps = d.s.filter(k => PCOL[k]);
  const has = (k, a) => a.includes(k);
  const eng = ps.filter(k => has(k, ['eng', 'ion']));
  const wp = ps.filter(k => has(k, ['beam', 'mis', 'rail']));
  const ot = ps.filter(k => !has(k, ['eng', 'ion', 'beam', 'mis', 'rail']));

  // Cell orderings: from the top, from the bottom, and from the centre (ties go to the middle column).
  const used = new Set();
  const cd = (a, b) => Math.abs(a[0] - 3.5) - Math.abs(b[0] - 3.5);
  const top = [...cells].sort((a, b) => a[1] - b[1] || cd(a, b));
  const bot = [...cells].sort((a, b) => b[1] - a[1] || cd(a, b));
  const centre = c => Math.abs(c[0] - 3.5) + Math.abs(c[1] - 3.5);
  const mid = [...cells].sort((a, b) => centre(a) - centre(b));

  const put = (k, l) => {
    const c = l.find(c => !used.has(c));
    if (c) {
      used.add(c);
      o += `<rect x='${c[0]}' y='${c[1]}' width='1' height='1' fill='${PCOL[k]}'/>`;
    }
  };
  wp.forEach(k => put(k, top));
  eng.forEach(k => put(k, bot));
  ot.forEach(k => put(k, mid));
  return o + '</svg>';
}

// ---------- Planet tab ----------

// " (Homeworld)" / " (Largest world)" label for your special worlds, coloured as on the map.
function worldTag(p) {
  if (p.o != 0) return '';
  const tags = [];
  if (p.id == G.home) tags.push('<span class=r0>Homeworld</span>');
  if (p.id == biggestWorld()) tags.push('Largest world');
  return tags.length ? ` <span class=mu style="font-size:14px">(${tags.join(', ')})</span>` : '';
}

function pPlanet() {
  const p = G.pl[G.sel];
  if (!p) return '<p class=mu>Tap a world on the map.</p>';
  const h = hab(0, p);
  const P = G.P[0];
  const f = fl();

  // Habitability and minerals, if known.
  const kh = p.o == 0 || (p.k && p.k.h);
  let s = `<h3>${p.n}${worldTag(p)}</h3>`;
  s += kh
    ? `<p>Habitability for your race: <b style="color:var(${h ? '--ok' : '--bad'})">${h}%</b>. ` +
      `Mineral concentrations (iron/boron/germanium): ${cf(p.c, 1, Math.round)}</p>`
    : '<p class=mu>Habitability and minerals unknown. Visit with a ship, or build a Deep-space scanner.</p>';

  if (f) {
    const d = Math.round(dist(f, p));
    s += `<p class=mu>Selected fleet is ${d} ly away (${Math.ceil(d / fs(f).spd)} turns at its speed).</p>`;
  }

  const near = G.pl
    .filter(x => x != p)
    .sort((a, b) => dist(a, p) - dist(b, p))
    .slice(0, 4);
  s += `<p class=mu>Nearest worlds: ${near.map(x => x.n + ' ' + Math.round(dist(x, p)) + ' ly').join(', ')}</p>`;

  // Fleets here that you can see.
  const here = G.fl.filter(x => x.at == p.id && (x.o == 0 || det(x.x, x.y) > 0));
  if (here.length) {
    s +=
      '<p>Fleets here: ' +
      here
        .map(x => `<button data-a=fs data-v=${x.id}>${x.o ? NAMEP[x.o] : fname(x)} (${fs(x).n} ships)</button>`)
        .join('') +
      '</p>';
  }

  // Not your world: show what you last saw.
  if (p.o != 0) {
    const k = p.k;
    if (!k) return s + '<p class=mu>Not scanned yet. Send a scout.</p>';
    const owner = k.o < 0 ? 'Unclaimed' : 'Held by ' + NAMEP[k.o];
    const pop = k.o < 0 ? '' : k.pop != null ? ', pop ' + k.pop + 'k' : ', pop unknown (need a closer or better scanner)';
    return s + `<p>${owner}${pop} <span class=mu>(seen turn ${k.t})</span></p>`;
  }

  // Your world: economy, scanner, and production queue.
  const m = slots(p);
  const sc = SCN[p.sc || 1];
  s +=
    `<p>Population ${Math.round(p.pop)}k of ${cap(p)}k. Industry ${res(p)} per turn. ` +
    `Factories ${p.fac}/${m}. Mines ${p.mn}/${m}.</p>` +
    `<p>Stockpile: ${cf(p.s, 1, Math.floor)}</p>`;
  s +=
    `<p>Scanner: <b>${sc.n}</b>, range ${Math.round(psr(p))} ly, ` +
    `full detail within ${Math.round(psr(p) * SF[p.sc || 1])} ly.</p>` +
    `<h3>Production queue</h3>` +
    `<p class=mu>${KEY}. Industry comes from population and factories each turn; minerals come from this world's stockpile.</p>`;

  const sim = qsim(p);
  const NM = ['industry', 'iron', 'boron', 'germanium'];
  s +=
    p.q
      .map((it, i) => {
        const z = sim[i];
        const waiting = z.lim.map((v, k) => (v ? NM[k] : '')).filter(Boolean);
        // Minerals this item still needs but this world isn't mining at all.
        const dead = [1, 2, 3].filter(k => z.lim[k] && p.mn * p.c[k - 1] < 0.01);
        const shipIcon = it.t == 'ship' ? icon(G.P[0].ds[it.d], 3) + ' ' : '';
        const eta = z.t
          ? `<span class=mu>Done in ${z.t} turn${z.t > 1 ? 's' : ''}</span>`
          : '<span class=bd>Stalled at current rates</span>';
        const waitText = waiting.length ? ` <span class=mu>(waiting on ${waiting.join(', ')})</span>` : '';
        const deadText = dead.length
          ? ` <span class=bd>Will run out of ${dead.map(k => NM[k]).join(', ')}: no mining income</span>`
          : '';
        return (
          `<div class=row><span>${shipIcon}${it.l}: ${cf(it.rem)}<br>${eta}${waitText}${deadText}</span>` +
          `<span><button data-a=qt data-v=${i}>Priority</button>` +
          `<button data-a=qu data-v=${i}>Up</button><button data-a=qd data-v=${i}>Down</button>` +
          `<button data-a=dq data-v=${i}>Remove</button></span></div>`
        );
      })
      .join('') || '<p class=bd>Empty. Add something below.</p>';

  s +=
    '<p><button data-a=aq data-v=fac>+ Factory</button><button data-a=aq data-v=mine>+ Mine</button>' +
    P.ds.map((d, i) => `<button data-a=aq data-v=ship data-i=${i}>${icon(d, 2.5)} + ${d.n}</button>`).join('') +
    '</p><p class=mu>Change scanner:</p><p>';
  for (let l = 1; l < 5; l++) {
    if (l == (p.sc || 1)) continue;
    const S = SCN[l];
    s += ok(P, { s: S.req || 0 })
      ? `<button data-a=aq data-v=scan data-i=${l}>${S.n} (${S.r} ly, cost ${cf(S.c)})</button>`
      : `<button disabled>${S.n}: needs Scanners ${S.req}</button>`;
  }
  return s + '</p>';
}

// ---------- Fleets tab ----------

// What you know about world p as a colony target, e.g. "87% habitable, unclaimed".
function colonyInfo(p) {
  const k = p.k;
  if (p.o == 0) return '<span style="color:var(--p0)">already yours</span>';
  if (k && k.o > 0) return `<span class=bd>held by ${NAMEP[k.o]}</span>`;
  if (!k) return '<span class=mu>not scanned yet</span>';
  if (!k.h) return '<span class=mu>habitability unknown</span>, unclaimed';
  const h = hab(0, p);
  return `<b style="color:var(${h ? '--ok' : '--bad'})">${h}% habitable</b>, unclaimed`;
}

function pFleet() {
  const mine = G.fl.filter(f => f.o == 0);
  let s =
    mine
      .map(
        f =>
          `<div><button data-a=fs data-v=${f.id} class="${f.id == G.fsel ? 'on' : ''}">` +
          `${fname(f)}: ${where(f)}, ${desc(f)}${f.auto != null ? ' [auto-scout]' : ''}</button></div>`
      )
      .join('') || '<p class=mu>No fleets.</p>';

  const f = G.fl.find(f => f.id == G.fsel);
  if (!f) return s + '<p class=mu>Tap a fleet on the map to inspect it.</p>';
  const own = f.o == 0;
  const t = fs(f);
  const P = G.P[f.o];
  const full = own || det(f.x, f.y) == 2;

  s += own
    ? `<p class=mu>Fleet name</p><input type=text id=fn value="${fname(f)}" maxlength=24><p>${where(f)}`
    : `<h3>${NAMEP[f.o]} fleet</h3><p>${where(f)}`;
  if (own && f.dest != null) {
    const d = Math.round(dist(f, G.pl[f.dest]));
    s += `: ${d} ly, ${Math.ceil(d / t.spd)} turns`;
  }
  s += '</p>';
  if (!full) return s + `<p>${t.n} ships. Types unknown: bring a scanner closer.</p>`;

  // One row per ship design in the fleet.
  s += Object.entries(f.sh)
    .filter(e => e[1] > 0)
    .map(([d, n]) => {
      const u = ds(P, P.ds[d]);
      const detach = own && f.at != null && f.dest == null ? `<button data-a=det data-v=${d}>Detach 1</button>` : '';
      return (
        `<div class=row><span>${icon(P.ds[d], 3)} ${n}x ${P.ds[d].n} ` +
        `<span class=mu>speed ${u.spd}, attack ${Math.round(u.atk)}, armor ${Math.round(u.hp)}</span></span>${detach}</div>`
      );
    })
    .join('');

  const scanR = t.scan || 55;
  s +=
    `<p>Attack <b>${Math.round(t.atk)}</b> (beam ${Math.round(t.b)}, missile ${Math.round(t.mi)}, rail ${Math.round(t.ra)}). ` +
    `Armor <b>${Math.round(t.hp)}</b>. ` +
    `Shields cut beams ${Math.round(Math.min(60, (10 * t.sh) / t.n))}%, ` +
    `jammers cut missiles ${Math.round(Math.min(60, (12 * t.jm) / t.n))}%. ` +
    `Combat power <b>${Math.round((t.atk * t.hp) / 100)}</b>.</p>` +
    `<p>Speed ${t.spd} ly per turn. Scanner range ${scanR} ly, ` +
    `full detail within ${Math.round(scanR * Math.min(1, 0.4 + 0.1 * P.t.s))} ly. Colonists ${t.col}k.</p>`;
  if (!own) return s;

  // Colony fleets: what you know about the destination.
  if (t.col && f.dest != null) {
    s += `<p>Destination ${G.pl[f.dest].n}: ${colonyInfo(G.pl[f.dest])}.</p>`;
  }

  // Orders.
  const armHint = t.col ? 'Tap a world (labels: habitability/turns)' : 'Tap a world (labels: ly/turns)';
  s += `<p><button data-a=arm class="${G.arm ? 'on' : ''}">${G.arm ? armHint : 'Set destination'}</button>`;
  if (t.col) {
    s += f.ac
      ? '<button data-a=ac class=on>Auto-colonize on arrival: on</button>'
      : '<button data-a=ac>Auto-colonize on arrival</button>';
  }
  if (t.atk == 0 && !t.col) {
    s += f.auto != null
      ? '<button data-a=auto data-v=off class=on>Stop auto-scout</button>'
      : '<button data-a=auto>Auto-scout from destination</button>';
  }
  if (f.at != null) {
    const p = G.pl[f.at];
    if (p.o < 0 && t.col) s += '<button data-a=col>Colonize</button>';
    if (p.o > 0 && t.col) s += '<button data-a=inv>Invade</button>';
  }
  return s + '</p>';
}

// ---------- Designs tab ----------

function pDesign() {
  const P = G.P[0];
  const dr = G.dr;
  const H = HULLS[dr.h];

  let s =
    '<p class=mu>Rename a class by editing its name.</p>' +
    P.ds
      .map((d, i) => {
        const t = ds(P, d);
        return (
          `<div class=row><span>${icon(d, 4)} ` +
          `<input type=text class=dnm data-i=${i} value="${d.n}" maxlength=16 style="width:9em"> ` +
          `<span class=mu>speed ${t.spd}, mass ${t.mass}, atk ${Math.round(t.atk)}, armor ${Math.round(t.hp)}` +
          `${t.scan ? ', scan ' + t.scan + ' ly' : ''}</span> ${cf(t.cost)}</span></div>`
        );
      })
      .join('');

  // New design: hull picker, then one part picker per slot.
  s +=
    `<h3>New design</h3><select id=dh>` +
    HULLS.map((h, i) => `<option value=${i} ${i == dr.h ? 'selected' : ''}>${h.n} (${h.s} slots)</option>`).join('') +
    `</select><div>`;
  for (let i = 0; i < H.s; i++) {
    s +=
      `<select class=sl data-i=${i}>` +
      Object.entries(PARTS)
        .map(([k, v]) => {
          const lk = !ok(P, v.req);
          return (
            `<option value=${k} ${dr.s[i] == k ? 'selected' : ''} ${lk ? 'disabled' : ''}>` +
            `${v.n}${lk ? ' (needs ' + reqt(v.req) + ')' : ''}</option>`
          );
        })
        .join('') +
      `</select>`;
  }

  const t = ds(P, { h: dr.h, s: dr.s.slice(0, H.s).filter(x => x && x != 'none') });
  const scanText = t.scan
    ? t.scan + ' ly (full detail within ' + Math.round(t.scan * Math.min(1, 0.4 + 0.1 * P.t.s)) + ' ly)'
    : 'none';
  return (
    s +
    `</div><p>${icon({ h: dr.h, s: dr.s.slice(0, H.s) }, 6)}</p>` +
    `<p class=mu>Beams are blunted by shields, missiles by jammers, railguns ignore both. ` +
    `Mass ${t.mass}, thrust ${Math.round(t.th)}, speed ${t.spd} ly per turn, attack ${Math.round(t.atk)}, ` +
    `armor ${Math.round(t.hp)}, colonists ${t.col}k, scanner ${scanText}, cost ${cf(t.cost)}. ${KEY}.</p>` +
    `<input type=text id=dn placeholder="Design name" maxlength=16><button data-a=save>Save design</button>`
  );
}

// ---------- Research tab ----------

function pRes() {
  const P = G.P[0];
  return (
    `<h3>Research</h3><p>Share of industry spent on research: <b id=pv>${P.pct}%</b></p>` +
    `<input type=range id=rng min=0 max=60 value=${P.pct} style="width:100%">` +
    `<p class=mu>Points are shared between fields, so switching keeps progress. Higher levels unlock new parts and scanners.</p>` +
    Object.keys(FLD)
      .map(
        k =>
          `<button data-a=fld data-v=${k} class="${P.fld == k ? 'on' : ''}">${FLD[k]} L${P.t[k]}` +
          `${P.fld == k ? ' (' + Math.floor(P.pts) + '/' + rc(P.t[k]) + ')' : ''}</button>`
      )
      .join('')
  );
}

// ---------- Empire tab ----------

function pEmp() {
  const own = G.pl.filter(p => p.o == 0);
  const mf = G.fl.filter(f => f.o == 0);
  const sum = f => own.reduce((a, p) => a + f(p), 0);

  let s =
    `<h3>Empire</h3><p>${own.length} worlds, ${Math.round(sum(p => p.pop))}k population, ` +
    `${sum(res)} industry per turn. ` +
    `Minerals (iron/boron/germanium) ${cf([0, 1, 2].map(k => sum(p => p.s[k])), 1, Math.floor)}. ` +
    `${mf.length} fleets, ${mf.reduce((a, f) => a + fs(f).n, 0)} ships.</p><p>${KEY}</p>`;

  s += own
    .map(
      p =>
        `<div class=row><button data-a=pl data-v=${p.id}>${p.n}</button>` +
        `<span class=mu>pop ${Math.round(p.pop)}k, industry ${res(p)}, F${p.fac} M${p.mn}, ${SCN[p.sc || 1].n}</span>` +
        `<b class="${p.q.length ? 'mu' : 'bd'}">${p.q.length ? p.q.length + ' queued' : 'IDLE'}</b></div>`
    )
    .join('');

  s += G.met[1] || G.met[2] ? '<h3>Rivals (as far as known)</h3>' : '';
  s += [1, 2]
    .filter(o => G.met[o])
    .map(
      o =>
        `<p>${NAMEP[o]}: ${G.pl.filter(p => p.k && p.k.o == o).length} known worlds, ` +
        `${G.fl.filter(f => f.o == o && det(f.x, f.y) > 0).length} fleets in view</p>`
    )
    .join('');

  return (
    s +
    '<h3>Technology</h3><p>' +
    Object.keys(FLD)
      .map(k => FLD[k] + ' ' + G.P[0].t[k])
      .join(', ') +
    '</p>'
  );
}

// ---------- Log and reports ----------

const pLog = () =>
  '<div class=pre>' + (G.log.map(m => `<p>${m}</p>`).join('') || '<p class=mu>Nothing yet.</p>') + '</div>';

// Event colours, and the order events are listed in.
const EC = { combat: '--bad', built: '--ok', warn: '--p1', research: '--p0', detect: '--p2', move: '--mu' };
const EO = ['combat', 'detect', 'warn', 'built', 'research', 'move'];

// A list of events, sorted by kind, each with a "View world" button if it has a planet.
const evList = (ev, margin) =>
  [...ev]
    .sort((a, b) => EO.indexOf(a.k) - EO.indexOf(b.k))
    .map(
      e =>
        `<div class=ev style="border-left:3px solid var(${EC[e.k]});padding-left:8px;margin:${margin}px 0">${e.t}` +
        `${e.pid != null ? ` <button data-a=goto data-v=${e.pid}>View world</button>` : ''}</div>`
    )
    .join('');

// The latest report, with earlier ones behind a show/hide button.
function pRep() {
  if (!G.reps.length) return '<p class=mu>No reports yet. A report appears here after each turn.</p>';
  const one = r => evList(r.ev, 6) || '<p class=mu>Nothing to report this turn.</p>';
  const [latest, ...older] = G.reps;
  let s = `<h3>Turn ${latest.t} report</h3>` + one(latest);
  if (older.length) {
    s += `<p><button data-a=old class="${G.showOld ? 'on' : ''}">` +
      `${G.showOld ? 'Hide' : 'Show'} earlier reports (${older.length})</button></p>`;
    if (G.showOld) s += older.map(r => `<h3 class=mu>Turn ${r.t}</h3>` + one(r)).join('');
  }
  return s;
}

// ---------- Render ----------

function render() {
  const own = G.pl.filter(p => p.o == 0);
  $('#hud').textContent = `Turn ${G.turn}: ${own.length} worlds, ${own.reduce((a, p) => a + res(p), 0)} industry`;

  const tabs = [
    ['rep', 'Report' + (G.reps[0] ? ' (' + G.reps[0].ev.length + ')' : '')],
    ['planet', 'Planet'],
    ['fleet', 'Fleets'],
    ['emp', 'Empire'],
    ['design', 'Designs'],
    ['res', 'Research'],
    ['log', 'Log'],
  ];
  $('#tabs').innerHTML = tabs
    .map(([k, l]) => `<button data-a=tab data-v=${k} class="${G.tab == k ? 'on' : ''}">${l}</button>`)
    .join('');
  $('#body').innerHTML = { planet: pPlanet, fleet: pFleet, emp: pEmp, design: pDesign, res: pRes, log: pLog, rep: pRep }[G.tab]();

  // Start each tab (and each new report) scrolled to the top so nothing is missed.
  if (G.tab != G.shownTab || G.scrollTop) $('#panel').scrollTop = 0;
  G.shownTab = G.tab;
  G.scrollTop = false;

  // Map layer toggles.
  $('#lyr').style.display = G.lyo ? 'block' : 'none';
  const layers = [
    ['scan', 'Scanner ranges'],
    ['fleets', 'Fleets'],
    ['routes', 'Routes'],
    ['labels', 'Names'],
    ['hab', 'Habitability rings'],
  ];
  $('#lyr').innerHTML = layers
    .map(
      ([k, l]) =>
        `<label style='display:block'><input type=checkbox data-a=ly data-v=${k} ${G.ly[k] ? 'checked' : ''}> ${l}</label>`
    )
    .join('');
  draw();

  // Turn report pop-up (G.rp is never set to true at the moment, so this stays hidden).
  const rp = $('#rp');
  if (G.rp && G.ev.length && !G.over) {
    rp.style.display = 'block';
    rp.innerHTML =
      `<div><h1>Turn ${G.turn} report</h1>` + evList(G.ev, 8) + '<button data-a=close class=on>Continue</button></div>';
  } else rp.style.display = 'none';

  // Game over screen. The headline is the latest log line minus its "T12:" prefix.
  if (G.over) {
    $('#ov').style.display = 'block';
    $('#ov').innerHTML =
      `<div><h1>${G.log[0].slice(G.log[0].indexOf(' ') + 1)}</h1>` +
      `<button class=on onclick="intro()">New game</button></div>`;
  }
}

// ---------- Event handling ----------

// Every button with a data-a attribute is handled here; data-v / data-i carry its value.
document.addEventListener('click', e => {
  const b = e.target.closest('[data-a]');
  if (!b || !G) return;
  const a = b.dataset.a;
  const v = b.dataset.v;
  const P = G.P[0];
  const p = G.pl[G.sel];

  if (a == 'tab') {
    G.tab = v;
    G.arm = false;
  } else if (a == 'aq') {
    // Add to queue, but not more factories/mines than the population can run.
    const n = t => p.q.filter(i => i.t == t).length;
    if ((v == 'fac' && p.fac + n('fac') >= slots(p)) || (v == 'mine' && p.mn + n('mine') >= slots(p))) {
      log('Not enough population to run more.');
    } else q(p, v, +b.dataset.i);
  } else if (a == 'dq') p.q.splice(+v, 1);
  else if (a == 'qt') p.q.unshift(...p.q.splice(+v, 1)); // move to the front of the queue
  else if (a == 'old') G.showOld = !G.showOld;
  else if (a == 'ac') {
    const f = fl();
    if (f) f.ac = !f.ac;
  }
  else if (a == 'qu' && +v > 0) {
    const i = +v;
    [p.q[i - 1], p.q[i]] = [p.q[i], p.q[i - 1]];
  } else if (a == 'qd' && +v < p.q.length - 1) {
    const i = +v;
    [p.q[i + 1], p.q[i]] = [p.q[i], p.q[i + 1]];
  } else if (a == 'fs') {
    G.fsel = +v;
    G.arm = false;
    G.tab = 'fleet';
  } else if (a == 'pl') {
    G.sel = +v;
    G.tab = 'planet';
  } else if (a == 'goto') {
    G.sel = +v;
    G.tab = 'planet';
    G.rp = false;
  } else if (a == 'close') G.rp = false;
  else if (a == 'arm') G.arm = !G.arm;
  else if (a == 'zi') G.z = Math.min(8, (G.z || 1) * 1.4);
  else if (a == 'zo') {
    G.z = Math.max(1, (G.z || 1) / 1.4);
    if (G.z == 1) G.cx = G.cy = null;
  } else if (a == 'zf') {
    G.z = 1;
    G.cx = G.cy = null;
  } else if (a == 'zc') {
    // Centre on the selected fleet (on the Fleets tab) or the selected planet.
    const t = (G.tab == 'fleet' && G.fl.find(f => f.id == G.fsel)) || G.pl[G.sel];
    if (t) {
      G.cx = t.x;
      G.cy = t.y;
      G.z = Math.max(G.z || 1, 2.5);
    }
  } else if (a == 'lyo') G.lyo = !G.lyo;
  else if (a == 'ly') G.ly[v] = !G.ly[v];
  else if (a == 'auto') {
    const f = fl();
    if (f) f.auto = v == 'off' ? null : f.dest != null ? f.dest : f.at;
  } else if (a == 'col') colonize(fl());
  else if (a == 'inv') invade(fl());
  else if (a == 'det') {
    // Split one ship of design v off into a new fleet.
    const f = fl();
    if (f && f.sh[v] > 0) {
      f.sh[v]--;
      const g = { id: G.nid++, o: 0, at: f.at, x: f.x, y: f.y, dest: null, sh: { [v]: 1 } };
      G.fl.push(g);
      G.fsel = g.id;
      tidy();
    }
  } else if (a == 'fld') P.fld = v;
  else if (a == 'save') {
    const s = G.dr.s.slice(0, HULLS[G.dr.h].s).filter(x => x && x != 'none');
    if (!s.length) return;
    P.ds.push({ n: esc($('#dn').value) || 'Design ' + (P.ds.length + 1), h: G.dr.h, s });
  }
  render();
});

// Sliders update live without a full re-render: research share, and star count on the start screen.
document.addEventListener('input', e => {
  if (e.target.id == 'rng') {
    G.P[0].pct = +e.target.value;
    $('#pv').textContent = e.target.value + '%';
  } else if (e.target.id == 'ns') {
    setGalaxySize(+e.target.value);
    $('#nsv').innerHTML = galaxySizeText();
  }
});

// Dropdowns and text boxes: design hull/parts, design names, fleet name.
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id == 'dh') {
    G.dr.h = +t.value;
    G.dr.s = [];
  } else if (t.classList.contains('sl')) G.dr.s[+t.dataset.i] = t.value;
  else if (t.classList.contains('dnm')) {
    const d = G.P[0].ds[+t.dataset.i];
    d.n = esc(t.value.trim()) || d.n;
  } else if (t.id == 'fn') {
    const f = fl();
    if (f) f.name = esc(t.value.trim()) || undefined;
  } else return;
  render();
});

$('#end').onclick = endTurn;
addEventListener('resize', () => G && draw());

// ---------- Intro screen ----------

// e.g. "72 stars, 1600 x 1060 ly. Hold 36 to win."
const galaxySizeText = () => `<b>${NPL} stars</b>, ${GW} x ${GH} ly. Hold ${WIN} to win.`;

// Start screen: pick the galaxy size (kept from the last game), then a race to begin.
function intro() {
  $('#rp').style.display = 'none';
  $('#ov').style.display = 'block';
  $('#ov').innerHTML =
    '<div><h1>Stellar Conflict Test</h1><p>Settle worlds that suit your race, mine minerals, design ships and outgrow ' +
    'two rival empires. Hold half the worlds in the galaxy to win.</p>' +
    `<p class=mu>Galaxy size: <span id=nsv>${galaxySizeText()}</span></p>` +
    `<input type=range id=ns min=${MIN_STARS} max=${MAX_STARS} value=${NPL} style="width:100%" aria-label="Number of stars">` +
    `<p class=mu>Pick your race to begin:</p>` +
    RACES.map(
      (r, i) => `<button class=r onclick="newGame(${i})"><b>${r.n}</b><br><span class=mu>${r.note}</span></button>`
    ).join('') +
    '</div>';
}
