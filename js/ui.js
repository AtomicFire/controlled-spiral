// Panels, tabs, reports, intro screen and UI event handling.

// ---------- Ship icons ----------

// Pixel-art SVG of design d at px pixels per cell: the hull silhouette, with weapons drawn
// near the nose, engines near the tail, and other parts near the middle.
// A one-line summary of design d (of player P) for tooltips.
function designTip(P, d) {
  const t = ds(P, d);
  const bits = [`attack ${R0(t.atk)}`, `armor ${R0(t.hp)}`, `speed ${t.spd} ly`, `evasion ${R0(evasion(t) * 100)}%`];
  if (t.scan) bits.push(`scanner ${t.scan} ly`);
  if (t.col) bits.push(`${t.col}k colonists`);
  if (t.cloak) bits.push(`stealth ${R0(t.cloak * 100)}%`);
  if (t.jm) bits.push('jammers');
  const cp = shipCP(P, d);
  if (cp) bits.push(`${cp} CP`);
  return `${d.n ? d.n + ' (' + HULLS[d.h].n + ')' : HULLS[d.h].n}: ${bits.join(', ')}`;
}

function icon(d, px, P = G && G.P[0]) {
  const sh = SHAPES[d.h];
  const cells = [];
  sh.forEach((r, y) => [...r].forEach((c, x) => {
    if (c == '#') cells.push([x, y]);
  }));

  let o =
    `<svg width='${8 * px}' height='${8 * px}' viewBox='0 0 8 8' shape-rendering='crispEdges' style='vertical-align:middle'>` +
    (P && d.s && d.s.length ? `<title>${esc(designTip(P, d))}</title>` : '') +
    cells.map(([x, y]) => `<rect x='${x}' y='${y}' width='1' height='1' fill='var(--un)'/>`).join('');

  const ps = d.s.filter(k => PARTS[k] && PARTS[k].ic);
  const eng = ps.filter(k => PARTS[k].cat == 'eng');
  const wp = ps.filter(k => PARTS[k].cat == 'wpn');
  const ot = ps.filter(k => !PARTS[k].cat);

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
      o += `<rect x='${c[0]}' y='${c[1]}' width='1' height='1' fill='${PARTS[k].ic}'/>`;
    }
  };
  wp.forEach(k => put(k, top));
  eng.forEach(k => put(k, bot));
  ot.forEach(k => put(k, mid));
  return o + '</svg>';
}

// ---------- Shared pieces ----------

// Colour key for costs: goods/transition/noble/light.
const KEY =
  '<span class=mu>Key: </span>' + RES.map((n, i) => `<span class=r${i}>${n.toLowerCase()}</span>`).join('/');

// A row of sub-tab buttons for tab `key`. Returns [selected sub-tab id, html].
function subTabs(key, opts) {
  const ids = opts.map(o => o[0]);
  const cur = ids.includes(G.sub[key]) ? G.sub[key] : ids[0];
  const html =
    '<div class=subtabs>' +
    opts.map(([k, l]) => `<button data-a=sub data-k=${key} data-v=${k} class="${cur == k ? 'on' : ''}">${l}</button>`).join('') +
    '</div>';
  return [cur, html];
}

// Grouped stats: groups = [[title, [[label, value], ...]], ...]. Empty groups are skipped.
const statGrid = groups =>
  '<div class=stats>' +
  groups
    .filter(([, rows]) => rows.length)
    .map(
      ([title, rows]) =>
        `<div class=sg><h4>${title}</h4><dl>` + rows.map(([l, v]) => `<dt>${l}</dt><dd>${v}</dd>`).join('') + '</dl></div>'
    )
    .join('') +
  '</div>';

const R0 = Math.round;

// Stat groups for ship or fleet stats t (from ds or fs) of player P. For a fleet, pass f to
// include its scanner mode; for a design, its cost is included.
function shipStats(t, P, f) {
  const n = t.n || 1;
  const scanR = f ? fleetScan(f) : t.scan || SCAN_NONE;
  const detail = R0(scanR * detailShare(P));
  const ev = f ? t.ev : evasion(t);
  return [
    ['Combat', [
      ['Attack', `<b>${R0(t.atk)}</b>`],
      ['Beam / missile / rail', `${R0(t.b)} / ${R0(t.mi)} / ${R0(t.ra)}`],
      ['Armor', t.hpMax > t.hp + 0.5 ? `<b class=bd>${R0(t.hp)}</b> / ${R0(t.hpMax)} (damaged: repairs at your worlds)` : `<b>${R0(t.hp)}</b>`],
      ['Evasion', `${R0(ev * 100)}%${f ? '' : ' (+' + R0(EVADE_PASSIVE * 100) + '% scanning passively)'}`],
      ['Shields', `beams -${R0(Math.min(60, (10 * t.sh) / n))}%`],
      ['Jammers', `missiles -${R0(Math.min(60, (12 * t.jm) / n))}%`],
      ['Combat power', R0((t.atk * t.hp) / 100 / (1 - ev))],
    ]],
    ['Movement', [
      ['Speed', `<b>${t.spd}</b> ly/turn`],
      ['Mass', R0(t.mass)],
      ...(t.th != null ? [['Thrust', R0(t.th)]] : []),
    ]],
    ['Sensors', [
      ['Scanner', `${R0(scanR)} ly${f ? ' (' + f.scan + ')' : t.scan ? '' : ' (no scanner module)'}`],
      ['Full detail within', detail + ' ly'],
    ]],
    ['Stealth', [
      ['Stealth', `<b>${R0(t.cloak * 100)}%</b>`],
      ['Jamming noise', `${R0((t.noise != null ? t.noise : Math.min(NOISE_MAX, NOISE_PER_JAMMER * t.jm)) * 100)}%`],
    ]],
    ['Cargo and cost', [
      ['Colonists', t.col + 'k'],
      ...(t.cost ? [['Cost', cf(t.cost)]] : []),
    ]],
  ];
}

// ---------- World links ----------
// World names shown as links: clicking one selects that world and centres the map on it.
const wlink = p => `<a href="#" class=wl data-a=wsel data-v=${p.id} title="Show ${p.n}">${p.n}</a>`;

// where(f) with the world names as links, e.g. "At <Vela>, bound for <Tiga>".
function whereLinks(f) {
  const here = f.at != null ? 'At ' + wlink(G.pl[f.at]) : 'In deep space near ' + wlink(nearestPlanet(f));
  if (f.o || !moving(f)) return here;
  const to = f.tgt != null ? targetName(f) : f.dest != null ? wlink(G.pl[f.dest]) : 'deep space near ' + wlink(nearestPlanet(f.wp));
  return (f.at != null ? here + ', bound for ' : 'En route to ') + to;
}

// A fleet's name with the world it's named after as a link ("<Vela> Fleet 3").
function fleetNameLinks(f) {
  const name = fname(f);
  const w = G.pl.filter(p => name.startsWith(p.n + ' ')).sort((a, b) => b.n.length - a.n.length)[0];
  return w ? wlink(w) + esc(name.slice(w.n.length)) : name;
}

// " (Homeworld, Largest world)" label for your special worlds, coloured as on the map.
function worldTag(p) {
  if (p.o != 0) return '';
  const tags = [];
  if (p.id == G.home) tags.push('<span class=r0>Homeworld</span>');
  if (p.id == biggestWorld()) tags.push('Largest world');
  return tags.length ? ` <span class=mu style="font-size:14px">(${tags.join(', ')})</span>` : '';
}

// What you know about world p as a colony target, e.g. "87% habitable, unclaimed".
function colonyInfo(p) {
  const k = p.k;
  if (p.o == 0) return '<span style="color:var(--p0)">already yours</span>';
  if (k && k.o > 0) return `<span class=bd>held by ${NAMEP[k.o]}</span>`;
  if (!k) return '<span class=mu>not scanned yet</span>';
  if (!k.h) return '<span class=mu>habitability unknown</span>, unclaimed';
  const h = hab(0, p);
  if (k.h < 2) {
    const [band, col] = habBand(h);
    return `<b style="color:var(${col})">looks ${band}</b> <span class=mu>(not surveyed)</span>, unclaimed`;
  }
  return `<b style="color:var(${h ? '--ok' : '--bad'})">${h}% habitable</b>, unclaimed`;
}

// A button that selects fleet f, labelled with what you can see of it.
const fleetButton = (f, extra = '') =>
  `<button data-a=fs data-v=${f.id}>${f.o ? NAMEP[f.o] + ' fleet (' + shipCountText(f) + ')' : fname(f) + ': ' + desc(f)}${extra}</button>`;

// Your ship designs that aren't archived, as [index, design] pairs.
// Sorted by hull size (scouts first), then name.
const bySize = list => list.sort(([, a], [, b]) => HULL_ORDER.indexOf(a.h) - HULL_ORDER.indexOf(b.h) || a.n.localeCompare(b.n));
const activeDesigns = () => bySize(G.P[0].ds.map((d, i) => [i, d]).filter(([, d]) => !d.arch));

// ---------- Planet tab: Info, Fleets, Production ----------

function pPlanet() {
  const p = G.pl[G.sel];
  if (!p) return '<p class=mu>Tap a world on the map.</p>';
  const own = p.o == 0;
  const [cur, tabs] = subTabs('planet', own
    ? [['info', 'Info'], ['fleets', 'Fleets'], ['prod', 'Production']]
    : [['info', 'Info'], ['fleets', 'Fleets']]);
  const body = { info: planetInfo, fleets: planetFleets, prod: planetProd }[cur](p);
  return `<h3>${p.n}${worldTag(p)}</h3>` + tabs + body;
}

// "50 / 30 (20 idle)": how many there are against how many the population can run.
const idleText = (n, room) => (n > room ? `${n} / ${room} <span class=bd>(${n - room} idle)</span>` : `${n} / ${room}`);

function planetInfo(p) {
  const h = hab(0, p);
  const f = fl();
  let s = '';

  // Habitability and minerals, if known.
  const kh = p.o == 0 ? 2 : (p.k && p.k.h) || 0;
  if (kh == 2) {
    s += `<p>Habitability for your race: <b style="color:var(${h ? '--ok' : '--bad'})">${h}%</b>. ` +
      `Mineral concentrations (${MINERALS}): ${cf(p.c, 1, Math.round)}</p>`;
  } else if (kh == 1) {
    const [band, col] = habBand(h);
    s += `<p>Scanned from a distance: looks <b style="color:var(${col})">${band}</b> for your race. ` +
      `<span class=mu>Park a ship here for a turn (or use a ${SCN[SURVEY_SCANNER].n} scanner) for an exact survey and mineral readings.</span></p>`;
  } else {
    s += `<p class=mu>Habitability and minerals unknown. Scan it up close, or park a ship here for a turn to survey it.</p>`;
  }

  if (p.o == 0) {
    // Next construction, then the world's economy.
    const sim = qsim(p);
    if (p.q.length) {
      const z = sim[0];
      const eta = z.pop ? '<span class=bd>waiting for colonists</span>' : z.t ? `in ${z.t} turn${z.t > 1 ? 's' : ''}` : '<span class=bd>stalled</span>';
      s += `<p>Next construction: <b>${p.q[0].l}</b> ${eta}` +
        `${p.q.length > 1 ? ` <span class=mu>(then ${p.q.length - 1} more)</span>` : ''} ` +
        `<button data-a=sub data-k=planet data-v=prod>Production</button></p>`;
    } else {
      s += `<p><span class=bd>Production queue empty.</span> <button data-a=sub data-k=planet data-v=prod>Production</button></p>`;
    }
    const m = slots(p);
    const D = defStr(G.P[0]);
    s += statGrid([
      ['Economy', [
        ['Population', `${R0(p.pop)}k of ${cap(p)}k`],
        ['Goods', `${res(p)} per turn`],
        ['Factories', idleText(p.fac, m)],
        ['Mines', idleText(p.mn, m)],
        ['Stockpile', cf(p.s, 1, Math.floor)],
      ]],
      ['Defense', [
        ['Defenses', `${p.def || 0} / ${defCap(p)} (${defTier(G.P[0]).n})`],
        ['Their attack / armor', `${R0((p.def || 0) * D.atk)} / ${R0((p.def || 0) * D.hp)}`],
        ['Scanner', `${SCN[p.sc || 1].n}, ${R0(psr(p))} ly`],
        ['Identifies within', R0(psr(p) * scanShare(p)) + ' ly'],
      ]],
    ]);
    if (p.plan && p.plan.on) s += '<p class=mu>A production plan keeps this queue topped up.</p>';
  } else {
    const k = p.k;
    if (!k) s += '<p class=mu>Not scanned yet. Send a scout.</p>';
    else {
      const owner = k.o < 0 ? 'Unclaimed' : 'Held by ' + NAMEP[k.o];
      const pop = k.o < 0 ? '' : k.pop != null ? `, pop ${k.approx ? 'about ' : ''}${k.pop}k` : ', pop unknown (need a closer or better scanner)';
      s += `<p>${owner}${pop} <span class=mu>(seen turn ${k.t})</span></p>`;
    }
    s += intelList(G.pi[p.id]);
  }

  if (f) {
    const d = R0(dist(f, p));
    s += `<p class=mu>Selected fleet is ${d} ly away (${Math.ceil(d / fs(f).spd)} turns at its speed).</p>`;
  }
  const near = G.pl.filter(x => x != p).sort((a, b) => dist(a, p) - dist(b, p)).slice(0, 4);
  s += `<p class=mu>Nearest worlds: ${near.map(x => x.n + ' ' + R0(dist(x, p)) + ' ly').join(', ')}</p>`;
  return s;
}

function planetFleets(p) {
  const here = G.fl.filter(x => x.at == p.id && (x.o == 0 || detFleet(x) > 0));
  const coming = G.fl.filter(x => x.o == 0 && x.dest == p.id && x.at != p.id);
  let s = here.length ? '<p>Here:</p>' + here.map(f => `<div>${fleetButton(f)}</div>`).join('') : '<p class=mu>No fleets you can see here.</p>';
  if (coming.length) {
    s += '<p>On the way:</p>' + coming.map(f => `<div>${fleetButton(f, `, ${Math.ceil(dist(f, p) / fs(f).spd)} turns`)}</div>`).join('');
  }
  return s;
}

function planetProd(p) {
  const P = G.P[0];
  const rf = refine(p);
  const gain = mined(p);
  const a = Math.floor(res(p) * (1 - P.pct / 100));
  let s = statGrid([
    ['This world', [
      ['Population', `${R0(p.pop)}k of ${cap(p)}k`],
      ['Goods for production', `<span class=r0>${a}</span> per turn` + (rf.goods >= 0.5 ? ` <span class=mu>(${R0(rf.goods)} refined)</span>` : '')],
      ['Factories / mines', `${p.fac} / ${p.mn} <span class=mu>(room for ${slots(p)} each)</span>` + (p.fac > slots(p) || p.mn > slots(p) ? ' <span class=bd>some idle</span>' : '')],
      ['Defenses', `${p.def || 0} <span class=mu>(room for ${defCap(p)})</span>`],
    ]],
    ['Mineral stockpile', RES.slice(1).map((n, k) => [n, `<span class=r${k + 1}>${Math.floor(p.s[k])}</span> <span class=mu>(+${(gain[k] - rf.take[k]).toFixed(1)}/turn)</span>`])],
  ]);
  s += `<p class=mu>${KEY}. Goods come from population and factories each turn; factories also refine minerals above ${REFINE_RESERVE} of a kind into goods. Minerals come from this world's stockpile. Goods the queue can't use go to research.${p.spare >= 1 ? ` <b>Last turn ${Math.floor(p.spare)} went to research.</b>` : ''}</p>`;

  const sim = qsim(p);
  const NM = RES_SHORT;
  const queue =
    p.q
      .map((it, i) => {
        const z = sim[i];
        const waiting = z.lim.map((v, k) => (v ? NM[k] : '')).filter(Boolean);
        // Minerals this item still needs but this world isn't mining at all.
        const dead = [1, 2, 3].filter(k => z.lim[k] && p.mn * p.c[k - 1] < 0.01);
        const shipIcon = it.t == 'ship' ? icon(P.ds[it.d], 3) + ' ' : '';
        const eta = z.t
          ? `<span class=mu>Done in ${z.t} turn${z.t > 1 ? 's' : ''}</span>`
          : '<span class=bd>Stalled at current rates</span>';
        const waitText = waiting.length ? ` <span class=mu>(waiting on ${waiting.join(', ')})</span>` : '';
        const deadText = dead.length
          ? ` <span class=bd>Will run out of ${dead.map(k => NM[k]).join(', ')}: no mining income</span>`
          : '';
        const popText = z.pop
          ? ` <span class=bd>Needs ${ds(P, P.ds[it.d]).col}k colonists; this world must keep ${MIN_POP_LEFT}k</span>`
          : '';
        return (
          `<div class=row><span>${shipIcon}${it.l}: ${cf(it.rem)}<br>${eta}${waitText}${deadText}${popText}</span>` +
          `<span><button data-a=qt data-v=${i}>Priority</button>` +
          `<button data-a=qu data-v=${i}>Up</button><button data-a=qd data-v=${i}>Down</button>` +
          `<button data-a=dq data-v=${i}>Remove</button></span></div>`
        );
      })
      .join('') || '<p class=bd>Empty. Add something with the buttons.</p>';

  // Add buttons in their own column, so they stay put as the queue grows.
  let add =
    (G.notice ? `<p class="bd notice" role=alert>${G.notice}</p>` : '') +
    `<p class=mu>Command points: <b>${cpUsed(0)} / ${cpCap(0)}</b></p>` +
    '<button data-a=aq data-v=fac>+ Factory</button><button data-a=aq data-v=mine>+ Mine</button>' +
    `<button data-a=aq data-v=def>+ Defense (${defTier(P).n}) ${cf(DEF_COST)}</button>` +
    activeDesigns()
      .map(([i, d]) => {
        const cp = shipCP(P, d);
        return `<button data-a=aq data-v=ship data-i=${i}>${icon(d, 2.5)} + ${d.n} <span class=mu>${cp ? cp + ' CP' : ''}</span></button>`;
      })
      .join('') +
    '<p class=mu>Change scanner:</p>';
  for (let l = 1; l < SCN.length; l++) {
    if (l == (p.sc || 1)) continue;
    const S = SCN[l];
    add += ok(P, { s: S.req || 0 })
      ? `<button data-a=aq data-v=scan data-i=${l}>${S.n} (${S.r} ly) ${cf(S.c)}</button>`
      : `<button disabled>${S.n}: needs Scanners ${S.req}</button>`;
  }
  const clear = p.q.length ? '<p><button data-a=qclear>Clear queue</button></p>' : '';
  return s + `<div class=prod><div class=pq>${queue}${clear}</div><div class=padd>${add}</div></div>` + planEditor(p);
}

// The production plan for your world p: what its queue is topped up with automatically.
function planEditor(p) {
  const pl = p.plan;
  let s = '<h3>Production plan</h3>';
  if (!pl) {
    return s + '<p class=mu>No plan: this queue is fully manual.</p><button data-a=mkplan>Create a production plan</button>';
  }
  const P = G.P[0];
  const sel = (id, opts, val) =>
    `<select id=${id}>` + opts.map(([v, l]) => `<option value=${v} ${v == val ? 'selected' : ''}>${l}</option>`).join('') + '</select>';
  const armed = activeDesigns().filter(([, d]) => ds(P, d).atk > 0);
  const nums = [0, 1, 2, 3, 4, 5, 6].map(n => [n, n]);
  s +=
    `<p class=mu>Keeps up to 2 items queued. Mines and factories come first (a mine before each factory), then the scanner, defenses, guard ships, then more mines and factories. Items you add yourself still count.</p>` +
    `<p><label><input type=checkbox id=plon ${pl.on ? 'checked' : ''}> Plan active</label> ` +
    `<label><input type=checkbox id=plmf ${pl.mf ? 'checked' : ''}> Mines and factories (equal numbers, mine first)</label></p>` +
    `<p><label><input type=checkbox id=plsc ${pl.scan ? 'checked' : ''}> Best scanner available (now ${SCN[bestScanner(P)].n})</label> Defenses: ${sel('pldf', nums, pl.defs || 0)} ` +
    `Guards: ${sel('plg', nums, pl.guards)} x ${sel('pld', armed.map(([i, d]) => [i, esc(d.n)]), pl.guardDesign)}</p>`;
  return s;
}

// ---------- Fleets tab ----------

// Selected fleet (details and orders) at the top, then your other fleets, nearest to the
// selected world first.
function pFleet() {
  const f = G.fl.find(f => f.id == G.fsel);
  const ref = G.pl[G.sel];
  const others = G.fl.filter(g => g.o == 0 && g != f);
  if (ref) others.sort((a, b) => dist(a, ref) - dist(b, ref));
  // Fleets in the same place as the selected one are highlighted (and listed first).
  const withF = g => f && (f.at != null ? g.at == f.at : g.at == null && dist(g, f) <= SAME_PLACE);
  others.sort((a, b) => withF(b) - withF(a));
  const list = others.length
    ? `<h3>${f ? 'Other fleets' : 'Your fleets'}${ref ? ` <span class=mu style="font-size:14px">(nearest ${ref.n} first)</span>` : ''}</h3>` +
      others
        .map(g => {
          const tags = (g.auto != null ? ' [auto-scout]' : '') + (g.ac ? ' [auto-colonize]' : '') + (g.ic ? ' [intercept]' : '') + (g.scrap ? ' [scrapping]' : '');
          const d = ref ? ` <span class=mu>${R0(dist(g, ref))} ly</span>` : '';
          const here = withF(g) ? ' class=here' : '';
          return `<div><button data-a=fs data-v=${g.id}${here}>${withF(g) ? '<b>Here:</b> ' : ''}${fname(g)}: ${where(g)}, ${desc(g)}${tags}</button>${d}</div>`;
        })
        .join('')
    : f ? '' : '<p class=mu>No fleets.</p>';
  if (!f) return '<p class=mu>Tap a fleet on the map, or pick one below.</p>' + list;
  return fleetDetail(f) + list;
}

function fleetDetail(f) {
  const own = f.o == 0;
  const t = fs(f);
  const P = G.P[f.o];
  const full = own || detFleet(f) == 2;

  let s = own
    ? `<p><input type=text id=fn value="${fname(f)}" maxlength=24 aria-label="Fleet name"> ${whereLinks(f)}`
    : `<h3>${NAMEP[f.o]} fleet</h3><p>${whereLinks(f)}`;
  if (own && moving(f)) {
    const d = R0(dist(f, target(f)));
    s += `: ${d} ly, ${Math.ceil(d / t.spd)} turns`;
  }
  s += '</p>';
  if (!own) s += `<p class=mu>${spottedText(f)}</p>`;
  if (!full) {
    const why = t.noise ? 'Its jammers scramble your scans: get closer to identify it.' : 'Bring a scanner closer to identify them.';
    return s + `<p>${shipCountText(f)}. Ship types unknown. <span class=mu>${why}</span></p>` + intelList(G.fi[f.id]);
  }
  if (!own) s += intelList(G.fi[f.id]);

  // Orders first, so they're always in view; then ships and stats in sub-tabs.
  if (own) s += fleetOrders(f, t);
  const [cur, tabs] = subTabs('fleet', [['ships', 'Ships'], ['stats', 'Stats']]);
  s += tabs;
  if (cur == 'stats') return s + statGrid(shipStats(t, P, f));

  // Ships: one row per design. Your idle fleets get split/scrap controls and merge buttons.
  const canSplit = own && !moving(f);
  s += Object.entries(f.sh)
    .filter(e => e[1] > 0)
    .map(([d, n]) => {
      const u = ds(P, P.ds[d]);
      const pick = canSplit
        ? `<label class=mu>select <input type=number class=spl data-d=${d} min=0 max=${n} value=0 style="width:3.5em"> of ${n}</label>`
        : '';
      const dmg = dmgOf(f, d) / (u.hp * n);
      return (
        `<div class=row><span>${icon(P.ds[d], 3, P)} ${n}x ${P.ds[d].n} ` +
        `<span class=mu>speed ${u.spd}, attack ${R0(u.atk)}, armor ${R0(u.hp)}</span>` +
        `${dmg > 0.005 ? ` <span class=bd>${R0(dmg * 100)}% damaged</span>` : ''}</span>${pick}</div>`
      );
    })
    .join('');
  if (canSplit) {
    s += '<p><button data-a=split>Split selected into a new fleet</button><button data-a=scrapsel>Scrap selected</button></p>';
    const mates = G.fl.filter(g => g.o == 0 && g != f && samePlace(f, g));
    if (mates.length) {
      s += '<p class=mu>Merge into this fleet:</p><p>' +
        mates.map(g => `<button data-a=merge data-v=${g.id}>${fname(g)} (${desc(g)})</button>`).join('') + '</p>';
    }
  }
  return s;
}

// Order buttons for your fleet f (t = its stats).
function fleetOrders(f, t) {
  let s = '';
  if (f.scrap) {
    return `<p><b>Being scrapped</b> at ${f.dest != null ? G.pl[f.dest].n : G.pl[f.at].n} ` +
      `(returns ${cf(scrapValue(f))}). <button data-a=unscrap>Cancel scrapping</button></p>`;
  }

  // Colony fleets: what you know about the destination.
  if (t.col && f.dest != null) s += `<p>Destination ${G.pl[f.dest].n}: ${colonyInfo(G.pl[f.dest])}.</p>`;

  const armHint = 'Tap a world or empty space' + (t.col ? ' (labels: habitability/turns)' : ' (labels: ly/turns)');
  s += `<p><button data-a=arm class="${G.arm ? 'on' : ''}">${G.arm ? armHint : 'Set destination'}</button>`;
  if (moving(f)) s += '<button data-a=stop>Stop</button>';
  if (t.col) {
    s += f.ac
      ? '<button data-a=ac class=on>Settle on arrival: on</button>'
      : '<button data-a=ac title="Colonize an unclaimed world, or invade an enemy one, when the fleet gets there">Settle on arrival</button>';
  }
  if (t.atk == 0 && !t.col) {
    s += f.auto != null
      ? '<button data-a=auto data-v=off class=on>Stop auto-scout</button>'
      : '<button data-a=auto>Auto-scout from destination</button>';
  }
  const here = f.at != null && !moving(f) ? G.pl[f.at] : null;
  if (here && here.o < 0 && t.col) s += '<button data-a=col>Colonize</button>';
  if (here && here.o > 0 && t.col) {
    s += f.inv ? '<button data-a=inv class=on>Invading at end of turn (cancel)</button>' : '<button data-a=inv>Invade at end of turn</button>';
  }
  if (here && here.o > 0 && t.atk > 0) {
    s += f.bomb
      ? '<button data-a=bomb class=on>Bombarding population (stop)</button>'
      : '<button data-a=bomb title="Fire on the population as well as its defenders">Bombard population</button>';
  }
  s += '</p>';
  if (f.auto != null) {
    s += `<p class=mu>${f.autoLive ? 'Exploring outward from ' + G.pl[f.auto].n + ', scanning actively.' : 'Flying to ' + G.pl[f.auto].n + ' scanning passively, to hide where it came from; it switches to active scanning there.'}</p>`;
  }
  if (here && here.o > 0 && t.col) {
    const why = invadeProblem(f);
    s += `<p>${invadeOdds(f)}${why ? ` <span class=bd>Can't land yet: ${why}</span>` : ''}</p>`;
  }
  if (f.bomb) {
    s += `<p class=mu>While defenders remain, ${R0(BOMB_SPLIT * 100)}% of this fleet's fire goes at the population and its defenders fight ${R0((BOMB_DEFENDER_BONUS - 1) * 100)}% harder. Each point of damage kills ${BOMB_KILL}k people.</p>`;
  }
  s += '<p>';
  s += `<button data-a=scanmode title="Active: full range, but easier to spot. Passive: ${R0(PASSIVE_SCAN * 100)}% range, harder to spot.">Scanners: ${f.scan}</button>`;
  s += '<button data-a=scrap>Scrap fleet</button></p>';
  if (t.atk > 0) {
    const mode = f.ic ? f.ic.mode || 'area' : 'off';
    const spot = f.at != null ? G.pl[f.at].n : 'this point';
    const b = (v, l) => `<button data-a=ic data-v=${v} class="${mode == v ? 'on' : ''}">${l}</button>`;
    s += `<p>Auto-intercept: ${b('off', 'Off')}${b('fleet', 'Around this fleet')}${b('area', mode == 'area' ? 'Defending ' + (f.ic.pid != null ? G.pl[f.ic.pid].n : 'a point') : 'Defend ' + spot)}`;
    if (f.ic) s += ` <label>range <input type=range id=icr min=20 max=300 step=10 value=${f.ic.r} style="width:8em"> <b id=icv>${f.ic.r} ly</b></label>`;
    s += '</p>';
    if (mode == 'fleet') s += '<p class=mu>Chases enemy fleets you can see within the red circle around this fleet (it moves with the fleet), then carries on with any route it had.</p>';
    if (mode == 'area') s += '<p class=mu>Chases enemy fleets you can see inside the red circle, and returns to the centre (the red x) once the enemy is beaten or leaves the area.</p>';
  }
  return s;
}

// ---------- Designs tab: Classes, New design, Archived ----------

function pDesign() {
  const [cur, tabs] = subTabs('design', [['list', 'Classes'], ['new', G.dr.edit != null ? 'Edit design' : 'New design'], ['arch', 'Archived']]);
  return tabs + { list: designList, new: designNew, arch: designArchived }[cur]();
}

function designRow(d, i, buttons) {
  const P = G.P[0];
  const t = ds(P, d);
  let s =
    `<div class=row><span>${icon(d, 4)} ` +
    `<input type=text class=dnm data-i=${i} value="${d.n}" maxlength=16 style="width:9em"> ` +
    `<span class=mu>speed ${t.spd}, atk ${R0(t.atk)}, armor ${R0(t.hp)}${t.scan ? ', scan ' + t.scan + ' ly' : ''}` +
    `${t.cloak ? ', stealth ' + R0(t.cloak * 100) + '%' : ''}</span> ${cf(t.cost)}</span><span>${buttons}</span></div>`;
  if (G.dsel == i) s += statGrid(shipStats(t, P));
  return s;
}

function designList() {
  return (
    '<p class=mu>Rename a class by editing its name. Edit changes its parts. Archived classes are hidden from production.</p>' +
    activeDesigns()
      .map(([i, d]) =>
        designRow(d, i, `<button data-a=dsel data-v=${i} class="${G.dsel == i ? 'on' : ''}">Details</button><button data-a=dedit data-v=${i}>Edit</button><button data-a=arch data-v=${i}>Archive</button>`)
      )
      .join('')
  );
}

function designArchived() {
  const list = bySize(G.P[0].ds.map((d, i) => [i, d]).filter(([, d]) => d.arch));
  return list.length
    ? list.map(([i, d]) => designRow(d, i, `<button data-a=unarch data-v=${i}>Restore</button>`)).join('')
    : '<p class=mu>No archived classes.</p>';
}

// Are there ships of your design i in service?
const inService = i => G.fl.some(f => f.o == 0 && f.sh[i] > 0);

function designNew() {
  const P = G.P[0];
  const dr = G.dr;
  const H = HULLS[dr.h];
  const editing = dr.edit != null && P.ds[dr.edit];
  let s = editing
    ? `<p>Editing <b>${editing.n}</b>. <span class=mu>${inService(dr.edit) ? 'Ships of this class are in service, so saving makes a new version (the old one is archived; queued ships switch to the new version).' : 'No ships of this class are in service, so it is changed in place.'}</span></p>`
    : '';
  s +=
    `<select id=dh>` +
    HULLS.map((h, i) => {
      const lk = !ok(P, h.req);
      const note = h.armorX ? `, armor x${h.armorX}, weapons x${h.weaponX}` : '';
      return `<option value=${i} ${i == dr.h ? 'selected' : ''} ${lk ? 'disabled' : ''}>${h.n} (${h.s} slots${note})${lk ? ' (needs ' + reqt(h.req) + ')' : ''}</option>`;
    }).join('') +
    `</select><div>`;
  for (let i = 0; i < H.s; i++) {
    s +=
      `<select class=sl data-i=${i}>` +
      Object.entries(PARTS)
        .map(([k, v]) => {
          const lk = !ok(P, v.req);
          return (
            `<option value=${k} ${dr.s[i] == k ? 'selected' : ''} ${lk ? 'disabled' : ''}>` +
            `${partLabel(k)}${lk ? ' (needs ' + reqt(v.req) + ')' : ''}</option>`
          );
        })
        .join('') +
      `</select>`;
  }
  const t = ds(P, { h: dr.h, s: dr.s.slice(0, H.s).filter(x => x && x != 'none') });
  return (
    s +
    `</div><p>${icon({ h: dr.h, s: dr.s.slice(0, H.s) }, 6)}</p>` +
    `<p class=mu>Beams and lasers are blunted by shields, missiles and torpedoes by jammers; railguns and plasma ignore both. Small, light ships evade more fire. ${KEY}.</p>` +
    statGrid(shipStats(t, P)) +
    (editing
      ? `<p><input type=text id=dn value="${editing.n}" maxlength=16><button data-a=dupdate class=on>Save changes</button>` +
        '<button data-a=save>Save as a new design</button><button data-a=dcancel>Cancel</button></p>'
      : `<p><input type=text id=dn placeholder="Design name" maxlength=16><button data-a=save>Save design</button></p>`)
  );
}

// ---------- Research tab ----------

// Research points per turn for player P at its current share, and each field's progress text
// (share, points, turns to the next level). Recomputed live as the sliders move.
function researchStats(P, o = 0) {
  const perTurn = G.pl.filter(p => p.o == o).reduce((a, p) => a + Math.floor((res(p) * P.pct) / 100), 0) * pace('research');
  const share = researchShare(P);
  const rows = {};
  for (const f in FLD) {
    const pts = perTurn * share[f];
    const t = pts ? Math.ceil((rc(P.t[f]) - P.rp[f]) / pts) : null;
    rows[f] = `${R0(share[f] * 100)}% \u00b7 ${Math.floor(P.rp[f])} / ${rc(P.t[f])}${t != null ? ` \u00b7 ~${turnsText(t)}` : ' \u00b7 no progress'}`;
  }
  return { perTurn, rows };
}

// Update the Research tab's numbers in place (so dragging a slider isn't interrupted).
function updateResearch() {
  const st = researchStats(G.P[0]);
  const pt = $('#rpt');
  if (pt) pt.textContent = `(${st.perTurn.toFixed(1)} points per turn)`;
  for (const f in st.rows) {
    const el = $('#rs-' + f);
    if (el) el.textContent = st.rows[f];
  }
}

function pRes() {
  const P = G.P[0];
  const st = researchStats(P);
  const k = P.fld;
  const lv = P.t[k];

  let s =
    `<h3>Research</h3><p>Share of goods spent on research: <b id=pv>${P.pct}%</b> <span class=mu id=rpt>(${st.perTurn.toFixed(1)} points per turn)</span></p>` +
    `<input type=range id=rng min=0 max=60 value=${P.pct} style="width:100%">` +
    `<p>Focus: <b id=fov>${P.focus}%</b> of research goes to the focus field; the rest is shared equally by the others.</p>` +
    `<input type=range id=foc min=20 max=100 step=5 value=${P.focus} style="width:100%">` +
    '<p class=mu>Pick the focus field. Each field keeps its own progress.</p>' +
    Object.keys(FLD)
      .map(
        f =>
          `<div class=row><span><button data-a=fld data-v=${f} class="${k == f ? 'on' : ''}">${FLD[f]} L${P.t[f]}</button></span>` +
          `<span class=mu id=rs-${f}>${st.rows[f]}</span></div>`
      )
      .join('');

  // Details of the focus field.
  s += `<h3>${FLD[k]}: level ${lv}</h3><p>${FLD_INFO[k]}</p>`;
  const next = unlocksAt(k, lv + 1);
  s += `<p>Level ${lv + 1} unlocks: ${next.length ? '<b class=r0>' + next.join(', ') + '</b>' : '<span class=mu>no new items (stats improve)</span>'}</p>`;
  const later = [];
  for (let l = lv + 2; l <= lv + 6; l++) {
    const u = unlocksAt(k, l);
    if (u.length) later.push(`L${l}: ${u.join(', ')}`);
  }
  if (later.length) s += `<p class=mu>Later: ${later.join('; ')}.</p>`;
  return s;
}

// ---------- Empire tab: Worlds, Rivals, Technology ----------

function pEmp() {
  const [cur, tabs] = subTabs('emp', [['worlds', 'Worlds'], ['rivals', 'Rivals'], ['tech', 'Technology']]);
  return tabs + { worlds: empWorlds, rivals: empRivals, tech: empTech }[cur]();
}

function empWorlds() {
  const own = G.pl.filter(p => p.o == 0);
  const mf = G.fl.filter(f => f.o == 0);
  const sum = f => own.reduce((a, p) => a + f(p), 0);
  return (
    `<p>${own.length} worlds, ${R0(sum(p => p.pop))}k population, ${sum(res)} goods per turn. ` +
    `Minerals (${MINERALS}) ${cf([0, 1, 2].map(k => sum(p => p.s[k])), 1, Math.floor)}. ` +
    `${mf.length} fleets, ${mf.reduce((a, f) => a + fs(f).n, 0)} ships, ${cpUsed(0)} of ${cpCap(0)} command points.</p>` +
    own
      .map(
        p =>
          `<div class=row><span><button data-a=pl data-v=${p.id}>${p.n}</button>${worldTag(p)}</span>` +
          `<span class=mu>pop ${R0(p.pop)}k, goods ${res(p)}, F${p.fac} M${p.mn} D${p.def || 0}, ${SCN[p.sc || 1].n}</span>` +
          (p.plan && p.plan.on ? '<span style="color:var(--ok)" title="A production plan keeps this queue topped up">auto-build</span>' : '<span class=mu>manual</span>') +
          `<b class="${p.q.length ? 'mu' : 'bd'}">${p.q.length ? p.q.length + ' queued' : 'IDLE'}</b></div>`
      )
      .join('')
  );
}

// What you know about each rival you've met, including intelligence gathered by your scanners.
function empRivals() {
  const met = [1, 2].filter(o => G.met[o]);
  if (!met.length) return '<p class=mu>No contact with any rival yet.</p>';
  return (
    '<p class=mu>Scanners pick up intelligence on enemy worlds and fleets they can see: active fleet scanners most often, planetary scanners least, and less often at long range.</p>' +
    met
      .map(o => {
        const worlds = G.pl.filter(p => p.k && p.k.o == o);
        const tech = Object.entries(G.rt[o]).map(([k, x]) => [FLD[k], `${x.v} <span class=mu>(T${x.t})</span>`]);
        const designs = Object.entries(G.rd[o]).map(([n, x]) => [esc(n), `${x.v} <span class=mu>(T${x.t})</span>`]);
        return (
          `<h3 style="color:var(${COL[o]})">${NAMEP[o]}</h3>` +
          `<p>${worlds.length} known worlds${worlds.length ? ': ' + worlds.map(p => `<button data-a=goto data-v=${p.id}>${p.n}</button>`).join('') : ''}. ` +
          `${G.fl.filter(f => f.o == o && detFleet(f) > 0).length} fleets in view.</p>` +
          statGrid([['Known tech', tech], ['Known ship classes', designs]]) +
          (tech.length || designs.length ? '' : '<p class=mu>No intelligence on their tech or ships yet.</p>')
        );
      })
      .join('')
  );
}

// Intelligence facts {key: {v, t}} as a list, e.g. on an enemy world's Info tab.
function intelList(facts) {
  if (!facts) return '';
  const rows = Object.values(facts).sort((a, b) => b.t - a.t);
  return '<p class=mu>Intelligence:</p>' + rows.map(x => `<p>• ${x.v} <span class=mu>(turn ${x.t})</span></p>`).join('');
}

function empTech() {
  const P = G.P[0];
  return (
    `<p>Race: <b>${P.r.n}</b>. <span class=mu>${P.r.note}</span></p>` +
    statGrid([
      ['Tech levels', Object.keys(FLD).map(k => [FLD[k], P.t[k]])],
      ['Defenses', [['Best type', defTier(P).n], ['Attack each', R0(defStr(P).atk)], ['Armor each', R0(defStr(P).hp)]]],
    ])
  );
}

// ---------- Log and reports ----------

const pLog = () =>
  '<div class=pre>' + (G.log.map(m => `<p>${m}</p>`).join('') || '<p class=mu>Nothing yet.</p>') + '</div>';

// Report event kinds: label (for filters) and colour. Listed in the order they're shown.
const EVK = {
  alert: ['Alerts (attacks on your worlds)', '--bad'],
  research: ['Research', '--p0'],
  combat: ['Combat', '--bad'],
  detect: ['Contacts', '--p2'],
  intel: ['Intelligence', '--bo'],
  warn: ['Warnings', '--p1'],
  scout: ['Surveys', '--ok'],
  colony: ['New colonies', '--ok'],
  built: ['Construction', '--ok'],
  move: ['Fleet movements', '--mu'],
  automove: ['Auto-scout arrivals', '--mu'],
  scrap: ['Scrapping', '--mu'],
};
const EO = Object.keys(EVK);
const shown = k => G.repShow[k] !== false;

// Events that pass the report filters, sorted by kind, with View world / View fleet buttons.
const evList = ev =>
  ev
    .filter(e => shown(e.k))
    .sort((a, b) => EO.indexOf(a.k) - EO.indexOf(b.k))
    .map(
      e =>
        `<div class="ev${e.k == 'alert' ? ' alert' : ''}" style="border-left:3px solid var(${EVK[e.k][1]});padding-left:8px;margin:6px 0">${e.k == 'alert' ? '⚠ ' : ''}${e.t}` +
        `${e.bid != null && G.bat.some(b => b.id == e.bid) ? ` <button data-a=bat data-v=${e.bid}>Battle summary</button>` : ''}` +
        `${e.pid != null ? (e.go == 'prod' ? ` <button data-a=open data-v=planet:prod data-i=${e.pid}>Open queue</button>` : ` <button data-a=goto data-v=${e.pid}>View world</button>`) : ''}` +
        `${e.fid != null && G.fl.some(f => f.id == e.fid) ? ` <button data-a=fs data-v=${e.fid}>View fleet</button>` : ''}</div>`
    )
    .join('');

// The latest report, with filters and earlier reports behind buttons.
function pRep() {
  if (!G.reps.length) return '<p class=mu>No reports yet. A report appears here after each turn.</p>';
  const one = r => {
    const hidden = r.ev.filter(e => !shown(e.k)).length;
    return (evList(r.ev) || '<p class=mu>Nothing to report this turn.</p>') +
      (hidden ? `<p class=mu>${hidden} hidden by filters.</p>` : '');
  };
  const [latest, ...older] = G.reps;
  let s = `<h3>Turn ${latest.t} report <button data-a=rfilt class="${G.repFilt ? 'on' : ''}">Filter</button></h3>`;
  if (G.repFilt) {
    s += '<p>' + EO.map(k => `<label style="margin-right:10px"><input type=checkbox data-a=rf data-v=${k} ${shown(k) ? 'checked' : ''}> ${EVK[k][0]}</label>`).join('') + '</p>';
  }
  s += one(latest);
  if (older.length) {
    s += `<p><button data-a=old class="${G.showOld ? 'on' : ''}">` +
      `${G.showOld ? 'Hide' : 'Show'} earlier reports (${older.length})</button></p>`;
    if (G.showOld) s += older.map(r => `<h3 class=mu>Turn ${r.t}</h3>` + one(r)).join('');
  }
  return s;
}

// ---------- Battle summary ----------

// Full details of battle b, shown over the map. For the latest turn's battles, your surviving
// fleets get orders: continue as they were, withdraw to a nearby world, bombard, or invade.
function battleSummary(b) {
  const res = outcome(b, 0);
  const col = { Victory: '--ok', Defeat: '--bad' }[res] || '--p1';
  let s =
    `<div><h1>${b.bombardment ? 'Bombardment of ' : 'Battle at '}${b.planet != null ? wlink(G.pl[b.planet]) : 'deep space near ' + wlink(G.pl[b.pid])}</h1>` +
    `<p class=mu>Turn ${b.t}${res ? ` · <b style="color:var(${col})">${res}</b>` : ' · seen by your scanners'}</p>`;

  b.sides.forEach(x => {
    const name = x.o == 0 ? 'Your forces' : NAMEP[x.o];
    const groups = [
      ['Forces', [
        ['Started with', countText(x.before) || 'no ships'],
        ['Lost', countText(x.lost) || 'nothing'],
        ['Remaining', countText(x.left) || 'nothing'],
      ]],
      ['Fighting', [
        ['Attack', R0(x.atk)],
        ['Armor', R0(x.hp0)],
        ['Average evasion', R0(x.ev * 100) + '%'],
        ['Damage dealt', R0(x.dealt)],
        ['Damage taken', R0(x.took)],
        ...(x.bomb ? [['Orders', 'bombarding the population']] : []),
      ]],
    ];
    if (x.pl) {
      groups.push(['World', [
        ['Population', `${R0(x.pl.pop0)}k → <b>${R0(x.pl.pop1)}k</b>`],
        ['Collateral losses', R0(x.pl.collateral) + 'k'],
        ['Killed by bombardment', R0(x.pl.bombKill) + 'k'],
        ['Factories', `${x.pl.fac0} → <b>${x.pl.fac1}</b>`],
        ['Defenses', `${x.pl.def0} → <b>${x.pl.def1}</b> (${x.pl.defName})`],
      ]]);
    }
    s += `<h3 style="color:var(${COL[x.o]})">${name}${x.alive ? '' : ' <span class=bd>(wiped out)</span>'}</h3>` + statGrid(groups);
  });

  const me = b.sides.find(x => x.o == 0);
  const mine = me ? me.fids.map(id => G.fl.find(f => f.id == id && f.o == 0)).filter(Boolean) : [];
  if (mine.length && b.t == G.turn) {
    const world = b.planet != null ? G.pl[b.planet] : null;
    s += '<h3>Your surviving fleets</h3><p class=mu>Continue keeps a fleet’s current orders. Withdrawing cancels intercepts and bombardment.</p>';
    mine.forEach(f => {
      const t = fs(f);
      const near = list => list.sort((a, c) => dist(a, f) - dist(c, f))[0];
      const friendly = near(G.pl.filter(p => p.o == 0 && p.id != f.at));
      const neutral = near(G.pl.filter(p => p.o != 0 && p.k && p.k.o < 0 && p.id != f.at));
      const eta = p => Math.ceil(dist(f, p) / t.spd) + 't';
      const wd = (p, kind) =>
        p ? `<button data-a=wd data-v=${f.id} data-i=${p.id} class="${f.wd == p.id ? 'on' : ''}">Withdraw to ${p.n} (${kind}, ${eta(p)})</button>` : '';
      const atWorld = world && f.at == world.id && world.o > 0;
      s +=
        `<div class=row><span><b>${fleetNameLinks(f)}</b>: ${desc(f)}<br><span class=mu>${whereLinks(f)}</span></span><span>` +
        `<button data-a=bcont data-v=${f.id} class="${f.wd == null ? 'on' : ''}">Continue</button>` +
        wd(friendly, 'yours') +
        wd(neutral, 'unclaimed') +
        (atWorld && t.atk > 0 ? `<button data-a=bomb data-v=${f.id} class="${f.bomb ? 'on' : ''}">${f.bomb ? 'Bombarding population' : 'Bombard population'}</button>` : '') +
        (atWorld && t.col ? `<button data-a=inv data-v=${f.id} class="${f.inv ? 'on' : ''}">${f.inv ? 'Invading' : 'Invade'}</button>` : '') +
        '</span></div>';
      if (atWorld && t.col) s += `<p class=mu>${invadeOdds(f)} ${invadeProblem(f)}</p>`;
    });
  }
  return s + '<p><button data-a=batx class=on>Close</button></p></div>';
}

// ---------- Panels ----------
// The map fills the window; these panels float over it. Each panel is a function that returns
// its HTML (an empty string hides it). render() fills every element listed in PANELS, then
// the detail panel. Where each panel sits is set in style.css, so the layout can change there.

// Screens shown in the detail panel: id, rail label, title, and the function that draws it.
const SCREENS = [
  ['rep', 'Report', 'Turn report', () => pRep(), 'top'], // opened from the top bar, not the rail
  ['planet', 'World', 'World', () => pPlanet()],
  ['fleet', 'Fleets', 'Fleets', () => pFleet()],
  ['emp', 'Empire', 'Empire', () => pEmp()],
  ['design', 'Designs', 'Ship designs', () => pDesign()],
  ['res', 'Research', 'Research', () => pRes()],
  ['log', 'Log', 'Log', () => pLog()],
];
const screen = id => SCREENS.find(s => s[0] == id) || SCREENS[0];
const detailOpen = () => G.dOpen !== false;

// Turn controls (top left): turn number, alerts, game menu and End turn.
function topBar() {
  const latest = G.reps[0];
  const alerts = latest ? latest.ev.filter(e => e.k == 'alert' || e.k == 'warn').length : 0;
  return (
    `<b class=turn>Turn ${G.turn}</b>` +
    // The Report button turns red with a warning symbol and count when there are alerts or
    // warnings this turn. It has a fixed width, so the Game and End turn buttons never move.
    `<button data-a=scr data-v=rep class="report ${alerts ? 'alerts' : ''}" title="${alerts ? alerts + ' alerts and warnings this turn' : 'Turn report'} (R)">` +
    `${alerts ? `\u26a0 Report ${alerts}` : 'Report'}</button>` +
    '<button data-a=menu title="Save, load or start a new game">Game</button><button data-a=end class="on endturn" title="End turn (Space)">End turn</button>'
  );
}

// Empire summary (bottom left): worlds, goods, minerals, command points and research.
function statsPanel() {
  const P = G.P[0];
  const own = G.pl.filter(p => p.o == 0);
  const minerals = [0, 1, 2].map(k => own.reduce((a, p) => a + p.s[k], 0));
  const st = researchStats(P);
  const pts = st.perTurn * researchShare(P)[P.fld];
  const need = rc(P.t[P.fld]);
  const left = pts ? Math.ceil((need - P.rp[P.fld]) / pts) : null;
  const bar = f => `<div class=bar><i style="width:${Math.min(100, Math.round(f * 100))}%"></i></div>`;
  const cell = (label, value, title, extra = '') => `<div title="${title}"><span>${label}</span>${value}${extra}</div>`;
  return (
    '<div class=stat-grid>' +
    cell('Worlds', `${own.length} <span class=mu>/ ${WIN}</span>`, 'Worlds you hold / worlds needed to win') +
    cell('Goods', `<span class=r0>${own.reduce((a, p) => a + res(p), 0)}</span>`, 'Goods made per turn') +
    cell('Minerals', cf(minerals, 1, Math.floor), `Minerals stockpiled (${MINERALS})`) +
    cell('Command', `${cpUsed(0)} <span class=mu>/ ${cpCap(0)}</span>`, 'Command points used / limit', bar(cpUsed(0) / cpCap(0))) +
    cell(`${FLD[P.fld]} ${P.t[P.fld] + 1}`, left != null ? turnsText(left) : 'no research', 'Research focus: next level', bar(P.rp[P.fld] / need)) +
    '</div>'
  );
}

// Left rail: map tools, then one button per screen (opens it in the detail panel, or hides
// the panel if that screen is already showing).
function railPanel() {
  const tool = (a, l, t) => `<button data-a=${a} title="${t}">${l}</button>`;
  return (
    tool('zi', '+', 'Zoom in') +
    tool('zo', '−', 'Zoom out') +
    tool('zf', 'Fit', 'Show the whole galaxy') +
    tool('zc', 'Centre', 'Centre on the selection (F)') +
    `<button data-a=lyo class="${G.lyo ? 'on' : ''}" title="Map layers">Layers</button>` +
    '<hr>' +
    SCREENS.filter(s => s[4] != 'top')
      .map(([k, l, t]) => `<button data-a=scr data-v=${k} title="${t}" class="${G.tab == k && detailOpen() ? 'on' : ''}">${l}</button>`)
      .join('')
  );
}

// Map layer toggles (shown when the Layers button is on).
function layerMenu() {
  if (!G.lyo) return '';
  const layers = [
    ['scan', 'Scanner ranges'],
    ['fleets', 'Fleets'],
    ['routes', 'Routes'],
    ['labels', 'Names'],
    ['hab', 'Habitability colours'],
    ['terr', 'Territory borders'],
  ];
  return layers
    .map(([k, l]) => `<label style='display:block'><input type=checkbox data-a=ly data-v=${k} ${G.ly[k] ? 'checked' : ''}> ${l}</label>`)
    .join('');
}

// Selection card: the world or fleet you last picked, with its key facts and actions.
function selCard() {
  const f = G.focus == 'fleet' && G.fl.find(x => x.id == G.fsel && (x.o == 0 || detFleet(x) > 0));
  if (f) return fleetCard(f);
  const p = G.focus != 'none' && G.pl[G.sel];
  return p ? worldCard(p) : '';
}

// "Deep-space scanner: detect 244 ly, identify 107 ly (ideal)" for the selection card. Ideal
// means against an uncloaked, unjammed fleet: stealth shrinks both, jamming shrinks identify.
const scanLine = (what, range, share) =>
  `<p class=mu title="Against an uncloaked, unjammed fleet. Stealth shrinks both ranges; jamming shrinks identify.">${what}: ` +
  `detect <b class=detect>${R0(range)} ly</b>, identify <b class=identify>${R0(range * share)} ly</b> (ideal)</p>`;

// "Battle here this turn: Victory [Battle summary]" lines for the selection card.
function battleLinks(list) {
  return list
    .map(b => {
      const res = outcome(b, 0);
      const col = { Victory: '--ok', Defeat: '--bad' }[res] || '--p1';
      const what = b.bombardment ? 'Bombardment' : 'Battle';
      return (
        `<p><span class=bd>\u2694</span> ${what} this turn: ` +
        `${res ? `<b style="color:var(${col})">${res}</b>` : '<span class=mu>seen by your scanners</span>'} ` +
        `<button data-a=bat data-v=${b.id}>Battle summary</button></p>`
      );
    })
    .join('');
}

const closeBtn = '<button data-a=selx title="Close" style="margin-left:auto;padding:0 8px">×</button>';

function worldCard(p) {
  const k = p.k;
  const owner = p.o == 0 ? 0 : k && k.o >= 0 ? k.o : -1;
  const colour = owner >= 0 ? `var(${COL[owner]})` : 'var(--un)';
  let s = `<div class=card-head><span class=dot style="background:${colour}"></span><b>${p.n}</b>${worldTag(p)}${closeBtn}</div>`;
  s += battleLinks(G.bat.filter(b => b.t == G.turn && b.planet == p.id));
  if (p.o == 0) {
    s +=
      '<div class=card-stats>' +
      `<div><span>Population</span>${R0(p.pop)}k / ${cap(p)}k</div>` +
      `<div><span>Goods</span><b class=r0 style="font-weight:400">${res(p)}</b></div>` +
      `<div><span>Fac / mine / def</span>${p.fac} / ${p.mn} / ${p.def || 0}</div>` +
      '</div>' +
      `<p class=mu>${p.q.length ? 'Building ' + p.q[0].l + (p.q.length > 1 ? ` (+${p.q.length - 1} more)` : '') : '<span class=bd>Queue empty</span>'}${p.plan && p.plan.on ? ' · auto-build' : ''}</p>` +
      scanLine(SCN[p.sc || 1].n + ' scanner', psr(p), scanShare(p));
  } else {
    const who = owner > 0 ? `<span style="color:var(${COL[owner]})">${NAMEP[owner]}</span>` : k ? 'Unclaimed' : 'Not scanned yet';
    const pop = owner > 0 && k.pop != null ? ` · pop ${k.approx ? 'about ' : ''}${k.pop}k` : '';
    s += `<p>${who}${pop}</p>${k ? `<p>${colonyInfo(p)}</p>` : ''}`;
  }
  const here = G.fl.filter(x => x.at == p.id && !moving(x) && (x.o == 0 || detFleet(x) > 0));
  if (here.length) s += '<p class=mu style="margin-top:6px">Fleets here:</p>' + here.slice(0, 4).map(x => `<div>${fleetButton(x)}</div>`).join('');
  s += '<p>' + `<button data-a=open data-v=planet:info>Details</button>`;
  if (p.o == 0) s += `<button data-a=open data-v=planet:prod title="Production (P)">Production</button>`;
  return s + '</p>';
}

function fleetCard(f) {
  const own = f.o == 0;
  const t = fs(f);
  const full = own || detFleet(f) == 2;
  let s =
    `<div class=card-head><span style="color:var(${COL[f.o]})">▲</span><b>${own ? fleetNameLinks(f) : NAMEP[f.o] + ' fleet'}</b>${closeBtn}</div>` +
    `<p class=mu>${whereLinks(f)}${own && moving(f) ? ` · ${Math.ceil(dist(f, target(f)) / t.spd)} turns` : ''}</p>` +
    `<p>${full ? desc(f) : shipCountText(f)}</p>` +
    (own ? battleLinks(G.bat.filter(b => b.t == G.turn && b.sides.some(x => x.o == 0 && x.fids.includes(f.id)))) : '');
  if (full) {
    s +=
      '<div class=card-stats>' +
      `<div><span>Speed</span>${t.spd} ly</div><div><span>Attack</span>${R0(t.atk)}</div>` +
      `<div><span>Armor</span>${R0(t.hp)}${t.hpMax > t.hp + 0.5 ? ' <span class=bd>dmg</span>' : ''}</div></div>`;
  }
  if (own) s += scanLine(`Scanners (${f.scan})`, fleetScan(f), detailShare(G.P[0]));
  if (own) s += `<p><button data-a=open data-v=fleet:ships>Orders</button><button data-a=arm class="${G.arm ? 'on' : ''}">${G.arm ? 'Tap the map' : 'Set destination'}</button></p>`;
  else s += `<p class=mu>${spottedText(f)}</p><p><button data-a=open data-v=fleet:ships>Details</button></p>`;
  return s;
}

// Report toast: a one-line summary of the latest turn report until you've looked at it.
function reportToast() {
  const r = G.reps[0];
  if (!r || G.toastSeen == r.t || (G.tab == 'rep' && detailOpen())) return '';
  const ev = r.ev.filter(e => shown(e.k)).sort((a, b) => EO.indexOf(a.k) - EO.indexOf(b.k));
  const first = ev[0] ? ev[0].t.replace(/<[^>]+>/g, '') : 'Nothing to report.';
  const short = first.length > 90 ? first.slice(0, 88) + '…' : first;
  return (
    `<div data-a=scr data-v=rep title="Open the report"><b>Turn ${r.t} report</b> <span class=mu>· ${ev.length} item${ev.length == 1 ? '' : 's'}</span>` +
    `<br><span class=mu>${short}</span></div>`
  );
}

const PANELS = { top: topBar, stats: statsPanel, rail: railPanel, lyr: layerMenu, sel: selCard, toast: reportToast };

// The detail panel: the current screen, with a header to hide or show it.
function renderDetail() {
  const [id, , title, fn] = screen(G.tab);
  const open = detailOpen();
  $('#detail').classList.toggle('closed', !open);
  $('#dhead').innerHTML = `<b>${title}</b><button data-a=dcol title="${open ? 'Hide' : 'Show'} this panel">${open ? '▾ Hide' : '▴ Show'}</button>`;
  $('#body').innerHTML = open ? fn() : '';
  if (id == 'rep' && open && G.reps[0]) G.toastSeen = G.reps[0].t;
  // Start each screen (and each new report) scrolled to the top so nothing is missed.
  if (G.tab != G.shownTab || G.scrollTop) $('#body').scrollTop = 0;
  if (G.tab != G.shownTab) G.dOpen = true;
  G.shownTab = G.tab;
  G.scrollTop = false;
}

// Feedback after a click: briefly flash the button that was pressed (found again by its data
// attributes, since the panels were redrawn) and any item just added to a production queue.
function flashFeedback() {
  const f = G.flash;
  G.flash = null;
  if (f) {
    const sel = `[data-a="${f.a}"]` + (f.v != null ? `[data-v="${CSS.escape(f.v)}"]` : '') + (f.i != null ? `[data-i="${CSS.escape(f.i)}"]` : '');
    document.querySelectorAll(sel).forEach(el => el.classList.add(f.deny ? 'flash-deny' : 'flash'));
  }
  if (G.flashRow != null) {
    const rows = document.querySelectorAll('.pq .row');
    if (rows[G.flashRow]) rows[G.flashRow].classList.add('flash-row');
    G.flashRow = null;
  }
}

function render() {
  if (G.tab != G.shownTab) G.dOpen = true; // switching screens shows the panel
  renderDetail();
  for (const id in PANELS) $('#' + id).innerHTML = PANELS[id]();
  draw();
  flashFeedback();

  // Battle summary, game menu and game-over screens.
  const bat = G.bview != null && G.bat.find(b => b.id == G.bview);
  $('#rp').style.display = bat ? 'block' : 'none';
  if (bat) $('#rp').innerHTML = battleSummary(bat);
  if (G.menu) {
    $('#ov').style.display = 'block';
    $('#ov').innerHTML = gameMenu();
  } else if (!G.over) $('#ov').style.display = 'none';
  if (G.over) {
    $('#ov').style.display = 'block';
    $('#ov').innerHTML =
      `<div><h1>${G.log[0].slice(G.log[0].indexOf(' ') + 1)}</h1>` +
      `<button class=on onclick="intro()">New game</button></div>`;
  }
}

// ---------- Game menu: save, load, new game ----------

// The keyboard shortcuts (handled by the keydown listener below), for the game menu.
const SHORTCUTS = [
  ['Space', 'End turn'],
  ['Tab / Shift+Tab', 'Select your next / previous idle fleet'],
  ['F', 'Centre the map on your selection'],
  ['P', 'Open the selected world\u2019s production queue'],
  ['R', 'Open or hide the turn report'],
  ['Esc', 'Cancel, close, or deselect'],
];
const shortcutList = () =>
  '<div class=keys>' + SHORTCUTS.map(([k, d]) => `<kbd>${k}</kbd><span>${d}</span>`).join('') + '</div>';

function gameMenu() {
  const sp = G.speed || SPEED_DEFAULT;
  return (
    '<div><h1>Game</h1>' +
    `<p class=mu>Turn ${G.turn} · pace: ships x${sp.ship}, growth x${sp.growth}, research x${sp.research}. The latest turn is always kept as "${AUTOSAVE}".</p>` +
    `<p><input type=text id=svn placeholder="Save name" maxlength=40 value="${esc(G.saveName || '')}"><button data-a=dosave class=on>Save</button>` +
    `${G.saveMsg ? ` <span class=mu>${G.saveMsg}</span>` : ''}</p>` +
    '<h3>Saved games</h3>' + saveList() +
    '<h3>Keyboard shortcuts</h3>' + shortcutList() +
    '<p><button data-a=menux class=on>Back to the game</button><button data-a=newg>New game</button></p></div>'
  );
}

// Design editing: save the design being edited (G.dr.edit). With no ships of the class in service
// it changes in place; otherwise it becomes a new version, the old one is archived, and queued
// ships switch to the new version (keeping what's already been paid).
function updateDesign(P, i, name, h, s) {
  let j = i;
  if (inService(i)) {
    P.ds[i].arch = true;
    P.ds.push({ n: name, h, s });
    j = P.ds.length - 1;
    P.ds[i].n = P.ds[i].n + ' (old)';
  } else Object.assign(P.ds[i], { n: name, h, s });
  const cost = ds(P, P.ds[j]).cost;
  G.pl.filter(p => p.o == 0).forEach(p =>
    p.q.forEach(it => {
      if (it.t != 'ship' || it.d != i) return;
      const oldCost = it.full || it.rem; // what the old version cost
      const paid = oldCost.map((c, k) => c - it.rem[k]);
      Object.assign(it, { d: j, l: name, rem: cost.map((c, k) => Math.max(0, c - paid[k])) });
    })
  );
  G.pl.filter(p => p.plan && p.plan.guardDesign == i).forEach(p => (p.plan.guardDesign = j));
}

// ---------- Event handling ----------

// Every element with a data-a attribute is handled here; data-v / data-i / data-k carry values.
document.addEventListener('click', e => {
  const b = e.target.closest('[data-a]');
  if (!b) return;
  if (b.tagName == 'A') e.preventDefault();
  const a = b.dataset.a;
  const v = b.dataset.v;
  // Save-list buttons also work on the start screen, before any game exists.
  // Deleting asks for a second click (Confirm delete) in the list itself.
  if (['load', 'delsave', 'delyes', 'delno'].includes(a)) {
    SAVE_UI.msg = '';
    if (a == 'load') {
      SAVE_UI.del = null;
      const err = loadGame(v);
      if (!err) return;
      SAVE_UI.msg = err;
    } else if (a == 'delsave') SAVE_UI.del = v;
    else if (a == 'delyes') {
      deleteSave(v);
      SAVE_UI.del = null;
      SAVE_UI.msg = `Deleted "${esc(v)}".`;
    } else SAVE_UI.del = null;
    return G && G.menu ? render() : intro();
  }
  if (introAction(a, v)) return; // start screens (see intro.js)
  if (!G) return;
  G.notice = null; // a "couldn't do that" message lasts until the next click
  const P = G.P[0];
  const p = G.pl[G.sel];
  const f = fl();

  // Read the split selection (number boxes on the Ships sub-tab) as {designIndex: n}.
  const picked = () => {
    const c = {};
    document.querySelectorAll('.spl').forEach(i => {
      if (+i.value > 0) c[i.dataset.d] = +i.value;
    });
    return c;
  };

  if (a == 'tab') {
    G.tab = v;
    G.arm = false;
  } else if (a == 'end') return endTurn();
  else if (a == 'scr') {
    // Rail buttons: open a screen, or hide the panel if it's already showing.
    if (G.tab == v && detailOpen()) G.dOpen = false;
    else {
      G.tab = v;
      G.dOpen = true;
    }
    G.arm = false;
  } else if (a == 'dcol') G.dOpen = !detailOpen();
  else if (a == 'open') {
    // Open a screen and sub-tab, e.g. "planet:prod" (data-i, if given, selects that world first).
    if (b.dataset.i != null) {
      G.sel = +b.dataset.i;
      G.focus = 'planet';
    }
    const [tab, sub] = v.split(':');
    G.tab = tab;
    if (sub) G.sub[tab] = sub;
    G.dOpen = true;
    G.scrollTop = true;
  } else if (a == 'selx') G.focus = 'none';
  else if (a == 'wsel') {
    // World link: select it, centre the map on it, and close the battle summary if it's open.
    const w = G.pl[+v];
    G.sel = w.id;
    G.focus = 'planet';
    G.bview = null;
    G.cx = w.x;
    G.cy = w.y;
  }
  else if (a == 'sub') {
    G.sub[b.dataset.k] = v;
    G.scrollTop = true;
  } else if (a == 'aq') {
    // Add to queue, but not more factories/mines/defenses than the population can run.
    const n = t => p.q.filter(i => i.t == t).length;
    const limit = t => (t == 'def' ? defCap(p) : slots(p));
    const full = t => (t == 'fac' ? p.fac : t == 'mine' ? p.mn : p.def || 0) + n(t) >= limit(t);
    if (['fac', 'mine', 'def'].includes(v) && full(v)) {
      // Say why nothing was added, next to the buttons (and flash the button red).
      G.notice =
        v == 'def'
          ? `${p.n} can't man any more defenses yet (limit ${defCap(p)}: 1 per ${DEF_PER_POP}k people and 1 per ${DEF_PER_FAC} working factories).`
          : `Not enough people on ${p.n} to run more ${v == 'fac' ? 'factories' : 'mines'} (room for ${slots(p)}, counting what's queued).`;
      log(G.notice);
      G.deny = true;
    } else {
      q(p, v, +b.dataset.i);
      G.flashRow = p.q.length - 1; // highlight the new queue item
    }
  } else if (a == 'dq') p.q.splice(+v, 1);
  else if (a == 'qclear') p.q = [];
  else if (a == 'menu') {
    G.menu = true;
    G.saveMsg = '';
  } else if (a == 'menux') G.menu = false;
  else if (a == 'newg') {
    G.menu = false;
    return intro('setup');
  } else if (a == 'dosave') {
    const name = $('#svn').value;
    const err = saveGame(name);
    G.saveName = name.trim();
    G.saveMsg = err || `Saved as "${esc(name.trim())}".`;
  }
  else if (a == 'qt') p.q.unshift(...p.q.splice(+v, 1)); // move to the front of the queue
  else if (a == 'qu' && +v > 0) {
    const i = +v;
    [p.q[i - 1], p.q[i]] = [p.q[i], p.q[i - 1]];
  } else if (a == 'qd' && +v < p.q.length - 1) {
    const i = +v;
    [p.q[i + 1], p.q[i]] = [p.q[i], p.q[i + 1]];
  } else if (a == 'old') G.showOld = !G.showOld;
  else if (a == 'rfilt') G.repFilt = !G.repFilt;
  else if (a == 'rf') G.repShow[v] = !shown(v);
  else if (a == 'ac') {
    if (f) f.ac = !f.ac;
  } else if (a == 'fs') {
    G.fsel = +v;
    G.focus = 'fleet';
    G.arm = false;
    G.tab = 'fleet';
  } else if (a == 'pl') {
    G.sel = +v;
    G.focus = 'planet';
    G.tab = 'planet';
  } else if (a == 'goto') {
    G.sel = +v;
    G.focus = 'planet';
    G.tab = 'planet';
  } else if (a == 'arm') {
    G.arm = !G.arm;
    G.hover = null;
  } else if (a == 'stop') {
    // Cancel the move: the fleet stays where it is (at a world, or in deep space).
    if (f) {
      setAuto(f, null);
      Object.assign(f, { dest: null, wp: null, tgt: null, wd: null });
    }
  } else if (a == 'bat') G.bview = +v;
  else if (a == 'batx') G.bview = null;
  else if (a == 'wd' || a == 'bcont') {
    // Battle summary: withdraw a fleet to a world (remembering its old orders), or undo that.
    const g = G.fl.find(x => x.id == +v && x.o == 0);
    if (!g) return;
    if (a == 'wd') {
      if (g.wd == null) g.prev = { dest: g.dest, wp: g.wp, tgt: g.tgt, ic: g.ic, bomb: g.bomb, auto: g.auto };
      setAuto(g, null);
      Object.assign(g, { dest: +b.dataset.i, wp: null, tgt: null, ic: null, bomb: false, inv: false, wd: +b.dataset.i });
    } else if (g.wd != null) {
      const pr = g.prev || {};
      Object.assign(g, { dest: pr.dest, wp: pr.wp, tgt: pr.tgt, ic: pr.ic, bomb: pr.bomb, wd: null });
      if (pr.auto != null) setAuto(g, pr.auto);
    }
  } else if (a == 'mkplan') {
    p.plan = defaultPlan();
    applyPlan(p);
  } else if (a == 'zi') G.z = Math.min(8, (G.z || 1) * 1.4);
  else if (a == 'zo') {
    G.z = Math.max(1, (G.z || 1) / 1.4); // keeps the current centre; Fit recentres
  } else if (a == 'zf') {
    G.z = 1;
    G.cx = G.cy = null;
  } else if (a == 'zc') {
    // Centre on the selected fleet or world (whichever the selection card shows).
    const t = (G.focus == 'fleet' && G.fl.find(g => g.id == G.fsel)) || G.pl[G.sel];
    if (t) {
      G.cx = t.x;
      G.cy = t.y;
      G.z = Math.max(G.z || 1, 2.5);
    }
  } else if (a == 'lyo') G.lyo = !G.lyo;
  else if (a == 'ly') G.ly[v] = !G.ly[v];
  else if (a == 'auto') {
    // Auto-scout outward from the destination, or from here (or the nearest world, in deep space).
    if (f) setAuto(f, v == 'off' ? null : f.dest != null ? f.dest : f.at != null ? f.at : nearestPlanet(f.wp || f).id);
  } else if (a == 'col') colonize(f);
  else if (a == 'inv' || a == 'bomb') {
    // Invade at the end of the turn, or bombard the population: toggles, for the selected fleet
    // or (from a battle summary) the fleet in data-v.
    const g = v != null ? G.fl.find(x => x.id == +v && x.o == 0) : f;
    if (!g) return;
    if (a == 'inv') g.inv = !g.inv;
    else g.bomb = !g.bomb;
  } else if (a == 'split' || a == 'scrapsel') {
    const g = f && splitFleet(f, picked());
    if (g) {
      G.fsel = g.id;
      if (a == 'scrapsel') orderScrap(g);
    } else return;
  } else if (a == 'merge') {
    const g = G.fl.find(x => x.id == +v);
    if (f && g && samePlace(f, g)) mergeFleets(f, g);
  } else if (a == 'scrap') {
    if (f && !orderScrap(f)) log('No world to scrap it at.');
  } else if (a == 'unscrap') {
    if (f) Object.assign(f, { scrap: false, dest: null });
  } else if (a == 'scanmode') {
    if (f) f.scan = f.scan == 'active' ? 'passive' : 'active';
  } else if (a == 'ic') {
    // Auto-intercept mode: off, around the fleet (range moves with it), or defending the world /
    // point the fleet is at now.
    if (!f) return;
    const r = f.ic ? f.ic.r : 100;
    if (v == 'off') {
      f.ic = null;
      f.tgt = null;
    } else if (v == 'fleet') f.ic = { mode: 'fleet', r };
    else f.ic = { mode: 'area', r, x: f.x, y: f.y, pid: f.at != null && !moving(f) ? f.at : null };
  } else if (a == 'fld') P.fld = v;
  else if (a == 'dsel') G.dsel = G.dsel == +v ? null : +v;
  else if (a == 'arch') P.ds[+v].arch = true;
  else if (a == 'unarch') P.ds[+v].arch = false;
  else if (a == 'save' || a == 'dupdate') {
    const s = G.dr.s.slice(0, HULLS[G.dr.h].s).filter(x => x && x != 'none');
    if (!s.length) return;
    const name = esc($('#dn').value.trim()) || 'Design ' + (P.ds.length + 1);
    if (a == 'dupdate') updateDesign(P, G.dr.edit, name, G.dr.h, s);
    else P.ds.push({ n: name, h: G.dr.h, s });
    G.dr = { h: 1, s: ['eng', 'beam', 'arm', 'none'] };
    G.sub.design = 'list';
  } else if (a == 'dedit') {
    const d = P.ds[+v];
    G.dr = { h: d.h, s: [...d.s], edit: +v };
    G.sub.design = 'new';
  } else if (a == 'dcancel') {
    G.dr = { h: 1, s: ['eng', 'beam', 'arm', 'none'] };
    G.sub.design = 'list';
  } else return;
  // The panels are redrawn, so the clicked button is a new element: flash it after rendering.
  G.flash = { a, v, i: b.dataset.i, deny: G.deny };
  G.deny = false;
  render();
});

// Sliders update live without a full re-render: research share, intercept range, star count.
document.addEventListener('input', e => {
  const t = e.target;
  if (t.id == 'rng') {
    G.P[0].pct = +t.value;
    $('#pv').textContent = t.value + '%';
    updateResearch();
  } else if (t.id == 'foc') {
    G.P[0].focus = +t.value;
    $('#fov').textContent = t.value + '%';
    updateResearch();
  } else if (t.id.startsWith('sp-')) {
    // Start screen pace sliders.
    PACE_PICK[t.id.slice(3)] = +t.value;
    $('#' + t.id + 'v').textContent = 'x' + t.value;
  } else if (t.id == 'icr') {
    const f = fl();
    if (f && f.ic) {
      f.ic.r = +t.value;
      $('#icv').textContent = t.value + ' ly';
      draw();
    }
  } else if (t.id == 'ns') {
    setGalaxySize(+t.value);
    $('#nsv').innerHTML = galaxySizeText();
  }
});

// Dropdowns and text boxes: design hull/parts, names, production plan settings.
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
    if (f) f.name = esc(t.value.trim()) || f.name;
  } else if (['plon', 'plmf', 'plsc', 'plg', 'pld', 'pldf'].includes(t.id)) {
    // Production plan settings for the selected world; changes apply to the queue right away.
    const p = G.pl[G.sel];
    const pl = p && p.plan;
    if (!pl) return;
    if (t.id == 'plon') pl.on = t.checked;
    else if (t.id == 'plmf') pl.mf = t.checked;
    else if (t.id == 'plsc') pl.scan = t.checked;
    else if (t.id == 'plg') pl.guards = +t.value;
    else if (t.id == 'pldf') pl.defs = +t.value;
    else pl.guardDesign = +t.value;
    applyPlan(p);
  } else return;
  render();
});

// On resize, redraw everything (panels can change layout, e.g. phone to desktop), once per frame.
let resizing = false;
addEventListener('resize', () => {
  if (!G || resizing) return;
  resizing = true;
  requestAnimationFrame(() => {
    resizing = false;
    render();
  });
});

// Keyboard shortcuts (ignored while typing in a text box):
//   Space  end turn
//   Tab    select the next idle fleet (Shift+Tab: previous) and centre the map on it
//   F      centre the map on the selection
//   P      open the selected world's production queue
//   R      open the turn report (or hide it if it's showing)
//   Esc    cancel picking a destination, close the battle summary or game menu, or deselect
// While a start screen, the game menu or a battle summary is showing, only Esc works.
addEventListener('keydown', e => {
  if (!G || e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
  const k = e.key.length == 1 ? e.key.toLowerCase() : e.key;
  const overlay = $('#ov').style.display == 'block' || G.bview != null;
  if (k == 'Escape') {
    if (G.bview != null) G.bview = null;
    else if (G.menu) G.menu = false;
    else if (overlay) return;
    else if (G.arm) {
      G.arm = false;
      G.hover = null;
    } else G.focus = 'none';
    return render();
  }
  if (overlay || G.over) return;
  if (k == ' ') {
    e.preventDefault(); // don't also press whichever button has focus
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    return endTurn();
  }
  if (k == 'Tab') {
    e.preventDefault();
    const idle = G.fl.filter(f => f.o == 0 && !moving(f) && f.auto == null && !f.scrap && !f.ic).sort((a, b) => a.id - b.id);
    if (!idle.length) return;
    const i = idle.findIndex(f => f.id == G.fsel && G.focus == 'fleet');
    const f = idle[(i + (e.shiftKey ? -1 : 1) + idle.length) % idle.length] || idle[0];
    Object.assign(G, { fsel: f.id, focus: 'fleet', cx: f.x, cy: f.y });
    if (G.tab == 'planet') G.tab = 'fleet';
    return render();
  }
  if (k == 'f') {
    const t = (G.focus == 'fleet' && G.fl.find(g => g.id == G.fsel)) || (G.focus != 'none' && G.pl[G.sel]);
    if (!t) return;
    Object.assign(G, { cx: t.x, cy: t.y, z: Math.max(G.z || 1, 2.5) });
    return render();
  }
  if (k == 'p') {
    // The selected world, or the world the selected fleet is at, if it's yours.
    const f = G.focus == 'fleet' && G.fl.find(g => g.id == G.fsel);
    const p = f ? (f.at != null ? G.pl[f.at] : null) : G.pl[G.sel];
    if (!p || p.o != 0) return;
    Object.assign(G, { sel: p.id, focus: 'planet', tab: 'planet', dOpen: true, scrollTop: true });
    G.sub.planet = 'prod';
    return render();
  }
  if (k == 'r') {
    if (G.tab == 'rep' && detailOpen()) G.dOpen = false;
    else Object.assign(G, { tab: 'rep', dOpen: true });
    return render();
  }
});
