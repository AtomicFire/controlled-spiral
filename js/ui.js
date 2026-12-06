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
  // Drawn in the owner's ship style (see shipart.js), 8 x px pixels square.
  const size = 8 * px;
  return (
    `<svg width='${size}' height='${size}' viewBox='0 0 32 32' style='vertical-align:middle' class=ship>` +
    (P && d.s && d.s.length ? `<title>${esc(designTip(P, d))}</title>` : '') +
    shipArt((P && P.style) || DEFAULT_SHIP_STYLE, d, size) +
    '</svg>'
  );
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
        `<div class=sg><h4>${title}</h4><dl>` + rows.map(([l, v, tip]) => (tip ? `<dt title="${esc(tip)}">${l}</dt><dd title="${esc(tip)}">${v}</dd>` : `<dt>${l}</dt><dd>${v}</dd>`)).join('') + '</dl></div>'
    )
    .join('') +
  '</div>';

const R0 = Math.round;

// Months as text with one decimal place at most, e.g. "4.5 months", "1 month".
const monthsText = m => {
  const v = Math.floor(m * 10 + 1e-6) / 10;
  return v + (v == 1 ? ' month' : ' months');
};
// "4.5 of 6 months" for fleet f (stats t); "out of fuel" at none.
const fuelText = (f, t) => (outOfFuel(f) ? 'out of fuel' : `${monthsText(t.months).replace(/ months?$/, '')} of ${monthsText(t.fuelCap / t.fuelUse)}`);
// Fuel rows for ship or fleet stats t (from ds or fs); f = the fleet, if it's one.
function fuelRows(t, f) {
  if (!t.fuelUse) return [];
  const full = t.fuelCap / t.fuelUse;
  const tip = `Fuel\nA fleet burns a month\u2019s fuel for every month it ends away from your worlds, and refuels completely at one of them. With none left it can\u2019t move until a fleet with a refuelling boom tops it up. Logistics research cuts fuel use.`;
  const rows = [
    f ? ['Fuel left', `<b class="${outOfFuel(f) ? 'bd' : ''}">${fuelText(f, t)}</b>`, tip] : ['Fuel', `<b>${monthsText(full)}</b>`, tip],
    ['Tanks', `${R0(t.fuelCap)} fuel, burns ${Math.round(t.fuelUse * 10) / 10} a month`],
    ['Range', `${R0(t.spd * full)} ly one way, ${R0((t.spd * full) / 2)} ly out and back`, 'Range\nOn full tanks: how far it can fly before the fuel runs out, and how far it can go and still get back.'],
  ];
  if (t.boom) rows.push(['Refuelling boom', 'refuels your other fleets in the same place']);
  if (t.skim) rows.push(['Gas skimmers', `+${Math.round(t.skim * 10) / 10} fuel a month while parked at any world`]);
  if (t.scoop) rows.push(['Ramscoops', `+${Math.round(t.scoop * 10) / 10} fuel a month while moving`]);
  return rows;
}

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
      ['Evasion', `${R0(ev * 100)}%${f ? '' : ' (+' + R0(EVADE_PASSIVE * 100) + '% scanning passively)'}`, `Evasion\nShare of enemy fire dodged. Smaller ships dodge more. In battle, up to +${R0(EVADE_PER_SPEED * EVADE_SPEED_MAX * 100)}% against slower attackers (twice as fast or more) and down to ${R0(EVADE_PER_SPEED * EVADE_SPEED_MIN * 100)}% against faster ones; planetary defenses don't move, so speed makes no difference against them.`],
      ['Shields', `beams -${R0(Math.min(60, (10 * t.sh) / n))}%`],
      ['Jammers', `missiles -${R0(Math.min(60, (12 * t.jm) / n))}%`],
      ['Combat power', R0((t.atk * t.hp) / 100 / (1 - ev))],
    ]],
    ['Movement', [
      ['Speed', `<b>${t.spd}</b> ly/month`],
      ['Mass', R0(t.mass)],
      ...(t.th != null ? [['Thrust', R0(t.th)]] : []),
    ]],
    ['Fuel', fuelRows(t, f)],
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
  if (p.id == G.rally) tags.push('<span title="New warships built elsewhere gather here">Rally point</span>');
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

// ---------- World and fleet panel pieces (see panels.js for the panels themselves) ----------

// "50 / 30 (20 idle)": how many there are against how many the population can run.
const idleText = (n, room) => (n > room ? `${n} / ${room} <span class=bd>(${n - room} idle)</span>` : `${n} / ${room}`);

function planetFleets(p) {
  const here = G.fl.filter(x => x.at == p.id && (x.o == 0 || detFleet(x) > 0));
  const coming = G.fl.filter(x => x.o == 0 && x.dest == p.id && x.at != p.id);
  let s = here.length ? '<p>Here:</p>' + here.map(f => `<div>${fleetButton(f)}</div>`).join('') : '<p class=mu>No fleets you can see here.</p>';
  if (coming.length) {
    s += '<p>On the way:</p>' + coming.map(f => `<div>${fleetButton(f, `, ${Math.ceil(dist(f, p) / fs(f).spd)} months`)}</div>`).join('');
  }
  return s;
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
    `<p class=mu>Keeps up to 2 items queued. Mines and factories come first (a mine before each factory), then a starport, the scanner, defenses, guard ships, then more mines and factories, until every factory and mine slot is filled. Defenses can fill every slot too, which grows with the world. Items you add yourself still count.</p>` +
    `<p><label><input type=checkbox id=plon ${pl.on ? 'checked' : ''}> Plan active</label> ` +
    `<label><input type=checkbox id=plmf ${pl.mf ? 'checked' : ''}> Mines and factories (equal numbers, mine first)</label></p>` +
    `<p><label><input type=checkbox id=plpt ${pl.port !== false ? 'checked' : ''}> Starport (pools minerals)</label> ` +
    `<label><input type=checkbox id=plsc ${pl.scan ? 'checked' : ''}> Best scanner available (now ${SCN[bestScanner(P)].n})</label> Defenses: ${sel('pldf', [...nums, [10, 10], [20, 20], [-1, `all slots (${defCap(p)} now)`]], pl.defs || 0)} ` +
    `Guards: ${sel('plg', nums, pl.guards)} x ${sel('pld', armed.map(([i, d]) => [i, esc(d.n)]), pl.guardDesign)}</p>`;
  return s;
}

// Order buttons for your fleet f (t = its stats).
function fleetOrders(f, t) {
  let s = '';
  if (f.scrap) {
    return `<p><b>Being scrapped</b> at ${f.dest != null ? G.pl[f.dest].n : G.pl[f.at].n} ` +
      `(returns ${cf(scrapValue(f))}). <button data-a=unscrap>Cancel scrapping</button></p>`;
  }

  // Summary: what's in the fleet, what it's doing, and its main figures.
  const P = G.P[0];
  const status = moving(f)
    ? `Heading to ${f.dest != null ? wlink(G.pl[f.dest]) : 'a point in space'} · ${R0(dist(f, target(f)))} ly, arrives in ${turnsText(Math.ceil(dist(f, target(f)) / t.spd))}`
    : f.at != null ? `Holding at ${wlink(G.pl[f.at])}` : 'Holding in space';
  const fuelNote = isFinite(t.months) ? ` · <span class="${outOfFuel(f) || f.lowWarned ? 'bd' : 'mu'}" title="Fuel left (it refuels completely at your worlds)">fuel: ${fuelText(f, t)}</span>` : '';
  s += `<p>${status}${fuelNote}</p>`;
  s += '<div class=chips>' + Object.entries(f.sh).filter(e => e[1] > 0)
    .map(([d, n]) => `<span class="fchip dlink" data-a=dlink data-v=${d} title="${esc(designTip(P, P.ds[d]))}
(click to open the blueprint)">${icon(P.ds[d], 2, P)} ${n}\u00d7 ${P.ds[d].n}</span>`).join('') + '</div>';

  // Colony fleets: what you know about the destination.
  if (t.col && f.dest != null) s += `<p>Destination ${wlink(G.pl[f.dest])}: ${colonyInfo(G.pl[f.dest])}.</p>`;

  // Moving: right-click the map (hold Shift to preview). Touch screens get a button instead.
  s += '<p class="hint mu">Right-click the map to move here · or hold <kbd>Shift</kbd> and click · <kbd>Ctrl</kbd>+right-click a world to add a waypoint</p>';
  // Waypoints: the route after the current destination, and the patrol loop.
  if (f.route && f.route.length) {
    s += `<p>Then: ${f.route.map(id => wlink(G.pl[id])).join(' \u2192 ')}${f.patrol ? ' \u21bb' : ''} ` +
      `<button data-a=patrol class="${f.patrol ? 'on' : ''}" title="Keep going round the route">Patrol${f.patrol ? ': on' : ''}</button>` +
      '<button data-a=clearroute>Clear route</button></p>';
  } else if (moving(f) && f.dest != null) {
    const home = f.at != null ? f.at : f.from;
    if (home != null && home != f.dest) s += `<p class=mu><button data-a=patrol title="Go back and forth between the two worlds">Patrol between ${G.pl[home].n} and ${G.pl[f.dest].n}</button></p>`;
  }
  const armHint = 'Tap a world or empty space';
  s += `<p><button data-a=arm class="touch-only ${G.arm ? 'on' : ''}">${G.arm ? armHint : 'Set destination'}</button>`;
  if (moving(f)) s += '<button data-a=stop>Stop</button>';
  if (t.col) {
    s += f.ac
      ? '<button data-a=ac class=on>Settle on arrival: on</button>'
      : '<button data-a=ac title="Colonize an unclaimed world, or invade an enemy one, when the fleet gets there">Settle on arrival</button>';
  }
  if (t.boom && !t.atk && !t.col) {
    // Tenders: auto-rescue (on unless you turn it off).
    s += f.noRescue
      ? '<button data-a=rescue title="Fly out to refuel your stranded fleets, then come home">Auto-rescue: off</button>'
      : `<button data-a=rescue class=on title="Flies out to refuel your fleets that are stranded or nearly out of fuel (and can be reached and got back from), then comes home. Click to turn off.">Auto-rescue: on${f.rescue != null && G.fl.some(g => g.id == f.rescue) ? ' (rescuing ' + esc(fname(G.fl.find(g => g.id == f.rescue))) + ')' : ''}</button>`;
  } else if (t.atk == 0 && !t.col) {
    s += f.auto != null
      ? '<button data-a=auto data-v=off class=on>Stop auto-scout</button>'
      : '<button data-a=auto>Auto-scout from destination</button>';
  }
  const here = f.at != null && !moving(f) ? G.pl[f.at] : null;
  if (here && here.o < 0 && t.col) s += '<button data-a=col>Colonize</button>';
  if (here && here.o > 0 && t.col) {
    s += f.inv ? '<button data-a=inv class=on>Invading at end of month (cancel)</button>' : '<button data-a=inv>Invade at end of month</button>';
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
  // Icon on the left; name and buttons on the top line, stats and cost underneath.
  let s =
    `<div class=drow>${icon(d, 4)}<div class=dmain><div class=dtop>` +
    `<input type=text class=dnm data-i=${i} value="${d.n}" maxlength=16><span class=dbtns>${buttons}</span></div>` +
    '<div class="dstat sis mu">' +
    statIcon('spd', t.spd + ' ly') +
    statIcon('atk', R0(t.atk)) +
    statIcon('arm', R0(t.hp)) +
    (t.scan ? statIcon('fscan', t.scan + ' ly', 'detect range when scanning actively') : '') +
    (t.cloak ? statIcon('cloak', R0(t.cloak * 100) + '%') : '') +
    (t.col ? statIcon('pop', t.col + 'k', 'colonists carried') : '') +
    (shipCP(P, d) ? statIcon('cp', shipCP(P, d), 'used by each ship') : '') +
    `<span class=si title="Cost (goods / transition / noble / light)">${cf(t.cost)}</span></div></div></div>`;
  if (G.dsel == i) s += statGrid(shipStats(t, P));
  return s;
}

// Like-for-like part upgrades: each family from weakest to strongest. A design's part is
// swapped for the strongest unlocked part of its own family (beams stay beams, and so on).
const PART_FAMILIES = [
  ['eng', 'ion', 'fus', 'warp'],
  ['beam', 'las'],
  ['mis', 'tor'],
  ['rail', 'plas'],
  ['arm', 'tri', 'neu'],
  ['shd', 'dfl'],
  ['jam', 'jam2'],
  ['cloak', 'cloak2'],
  ['col', 'hab'],
  ['scan', 'scan2'],
  ['tank', 'tank2'],
];
function upgradePart(P, k) {
  const fam = PART_FAMILIES.find(f => f.includes(k));
  if (!fam) return k;
  const better = fam.slice(fam.indexOf(k)).filter(x => ok(P, PARTS[x].req));
  return better[better.length - 1];
}
// Design d with its parts upgraded, or null if nothing better is unlocked.
function upgradedParts(P, d) {
  const s = d.s.map(k => upgradePart(P, k));
  return s.some((k, i) => k != d.s[i]) ? s : null;
}
// "2x Engine to Ion drive, Beam to Heavy laser" for a tooltip.
function upgradeText(d, s) {
  const swaps = {};
  d.s.forEach((k, i) => {
    if (k != s[i]) {
      const key = PARTS[k].n + ' to ' + PARTS[s[i]].n;
      swaps[key] = (swaps[key] || 0) + 1;
    }
  });
  return Object.entries(swaps).map(([t, n]) => (n > 1 ? n + 'x ' : '') + t).join(', ');
}

function designList() {
  const P = G.P[0];
  const upgradable = activeDesigns().filter(([, d]) => upgradedParts(P, d));
  return (
    '<p class=mu>Rename a class by editing its name. Edit changes its parts. Archived classes are hidden from production. ' +
    'Upgrade swaps parts for the best of the same kind you\u2019ve researched (classes with ships in service get a new version).</p>' +
    '<p><button data-a=dnew class=on>+ New class</button>' +
    (upgradable.length ? `<button data-a=dupall title="${upgradable.map(([, d]) => d.n).join(', ')}">Upgrade all (${upgradable.length})</button>` : '') +
    '</p>' +
    activeDesigns()
      .map(([i, d]) => {
        const up = upgradedParts(P, d);
        return designRow(
          d,
          i,
          `<button data-a=dsel data-v=${i} class="${G.dsel == i ? 'on' : ''}">Details</button><button data-a=dedit data-v=${i}>Edit</button>` +
            (up ? `<button data-a=dup data-v=${i} class=upg title="Upgrade: ${upgradeText(d, up)}">Upgrade</button>` : '') +
            `<button data-a=arch data-v=${i}>Archive</button>`
        );
      })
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
            `${partLabel(k, dr.h)}${lk ? ' (needs ' + reqt(v.req) + ')' : ''}</option>`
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

// Research points per turn for player P at its current share, and each field's share and
// progress text. Recomputed live as the sliders move.
function researchStats(P, o = 0) {
  const perTurn = G.pl.filter(p => p.o == o).reduce((a, p) => a + Math.floor((res(p) * P.pct) / 100), 0) * pace('research');
  const share = researchShare(P);
  const rows = {};
  for (const f in FLD) {
    const pts = perTurn * share[f];
    const t = pts ? Math.ceil((rc(P.t[f]) - P.rp[f]) / pts) : null;
    rows[f] = `${R0(share[f] * 100)}%${t != null ? ` · ${turnsText(t)}` : ''}`;
  }
  return { perTurn, share, rows };
}

// Months until P reaches its goal at perTurn points a month (worked out by stepping the
// research forward), or null if that's more than 50 years away.
function researchETA(P, perTurn) {
  const g = researchGoal(P);
  if (!perTurn) return null;
  const Q = { t: { ...P.t }, rp: { ...P.rp }, goal: P.goal, focus: P.focus };
  for (let m = 1; m <= 600; m++) {
    const share = researchShare(Q);
    for (const k in FLD) {
      Q.rp[k] += perTurn * share[k];
      if (Q.rp[k] >= rc(Q.t[k])) {
        Q.rp[k] -= rc(Q.t[k]);
        Q.t[k]++;
      }
    }
    if (Q.t[g.k] >= g.i) return m;
  }
  return null;
}

const etaText = (P, perTurn) => {
  const m = researchETA(P, perTurn);
  return m == null ? 'over 50 years at this rate' : 'about ' + turnsText(m);
};

// Update the Research screen's numbers in place (so dragging a slider isn't interrupted).
function updateResearch() {
  const P = G.P[0];
  const st = researchStats(P);
  const pt = $('#rpt');
  if (pt) pt.textContent = `(${st.perTurn.toFixed(1)} points per month)`;
  const et = $('#reta');
  if (et) et.textContent = etaText(P, st.perTurn);
  for (const f in st.rows) {
    const el = $('#rs-' + f);
    if (el) el.textContent = st.rows[f];
  }
}

// One tech's state for player P: done, step (getting the focus share), open (getting a
// share of the rest), wait (next in its field, but needs another field first) or later.
function techState(P, k, i, fk) {
  if (P.t[k] >= i) return 'done';
  if (i > P.t[k] + 1) return 'later';
  if (k == fk) return 'step';
  return techOpen(P, k) ? 'open' : 'wait';
}

// Tooltip text for tech (k, i).
// Tooltip for tech (k, i), as HTML lines (see data-tth): the bonus, what it unlocks and what it
// needs each in their own colour, then its progress.
function techTip(P, k, i, st, share) {
  const L = [esc(techName(k, i)), `<span class=tt-bonus>${FLD[k]} level ${i}: ${esc(FLD_BONUS[k])}</span>`];
  const u = i <= TECH_ROW ? unlocksAt(k, i) : [];
  if (u.length) L.push(`<span class=tt-unlock>Unlocks: ${u.map(esc).join(', ')}</span>`);
  const pre = Object.entries(techPre(k, i));
  if (pre.length) L.push(`<span class=tt-needs>Also needs: ${pre.map(([f, l]) => `${esc(techName(f, l))} (${FLD[f]} ${l})`).join(', ')}</span>`);
  const mu = t => `<span class=mu>${t}</span>`;
  if (st == 'done') L.push(mu('Researched.'));
  else if (st == 'step' || st == 'open') L.push(mu(`${Math.floor(P.rp[k])} of ${rc(P.t[k])} points; getting ${R0(share[k] * 100)}% of research.`));
  else L.push(mu(`Costs ${rc(i - 1)} points.`));
  if (st != 'done') L.push(mu(techId(k, i) == P.goal ? 'This is your research goal.' : 'Click to make this your research goal.'));
  return L.join('\n');
}

function pRes() {
  const P = G.P[0];
  const st = researchStats(P);
  const g = researchGoal(P);
  const fk = focusField(P);
  const path = techPath(P, g.k, g.i);

  let s =
    '<div class=rs-top><div>' +
    `<p>Share of goods spent on research: <b id=pv>${P.pct}%</b> <span class=mu id=rpt>(${st.perTurn.toFixed(1)} points per month)</span></p>` +
    `<input type=range id=rng min=0 max=60 value=${P.pct}>` +
    '</div><div>' +
    `<p>Focus: <b id=fov>${P.focus}%</b> goes to the next step towards your goal; the rest is shared equally by the other open techs.</p>` +
    `<input type=range id=foc min=20 max=100 step=5 value=${P.focus}>` +
    '</div></div>';

  // Goal line, and the techs still needed on the way to it.
  const order = [...path].map(techOf).sort((x, y) => x.i - y.i || 'wpaescl'.indexOf(x.k) - 'wpaescl'.indexOf(y.k));
  s +=
    `<p class=rs-goal>Goal: <b class=r0>${techName(g.k, g.i)}</b> <span class=mu>(${FLD[g.k]} ${g.i})</span> · now researching <b>${techName(fk, P.t[fk] + 1)}</b> · reached in <span id=reta>${etaText(P, st.perTurn)}</span>` +
    (order.length > 1 ? `<br><span class=mu>On the way: ${order.map(x => techName(x.k, x.i)).join(' → ')}</span>` : '') +
    '</p>';

  // The tree: a row per field, TECH_ROW techs and then refinements.
  s += '<div class=ttree><svg id=tlines></svg>';
  s += '<div class=th></div>' + Array.from({ length: TECH_ROW }, (_, i) => `<div class=th>${i + 1}</div>`).join('') + '<div class=th title="Refinements: after the last tech, each field keeps improving">+</div>';
  for (const k in FLD) {
    s += `<div class=tfield title="${esc(FLD[k] + '\n' + FLD_INFO[k])}"><b>${FLD[k]}</b><span class=mu>L${P.t[k]} · <span id=rs-${k}>${st.rows[k]}</span></span></div>`;
    for (let i = 1; i <= TECH_ROW + 1; i++) {
      // The last column is the field's next refinement (or the first one, still to come).
      const ii = i <= TECH_ROW ? i : Math.max(P.t[k], TECH_ROW) + 1;
      const stt = techState(P, k, ii, fk);
      const id = techId(k, ii);
      const cls = ['tnode', stt, id == P.goal ? 'goal' : '', path.has(id) ? 'path' : ''].join(' ');
      const prog = stt == 'step' || stt == 'open' ? `<i style="width:${Math.min(100, (100 * P.rp[k]) / rc(P.t[k]))}%"></i>` : '';
      const label = i <= TECH_ROW ? techName(k, ii) : P.t[k] >= TECH_ROW ? `Refinement ${ii - TECH_ROW}` : 'Refinements';
      s += `<div class="${cls}" data-v=${id} ${stt != 'done' ? 'data-a=goal' : ''} data-tth="${esc(techTip(P, k, ii, stt, st.share))}">${id == P.goal ? '<em>★</em>' : ''}<span>${label}</span>${prog}</div>`;
    }
  }
  s += '</div>';
  s +=
    '<p class=mu>Click any tech to make it your goal; techs it needs from other fields are researched first. ' +
    'Bright outline: getting research now. Lines show what a tech needs from other fields (hover a tech to see its own).</p>';
  return s;
}

// Lines from each tech to the techs it needs in other fields: always for techs on the way to
// the goal, and for the tech under the mouse.
let techHover = null;
function drawTechLines() {
  const svg = $('#tlines');
  if (!svg) return;
  const tree = svg.parentNode;
  const P = G.P[0];
  const g = researchGoal(P);
  const path = techPath(P, g.k, g.i);
  const node = id => tree.querySelector(`.tnode[data-v="${id}"]`);
  svg.setAttribute('width', tree.scrollWidth);
  svg.setAttribute('height', tree.scrollHeight);
  const lines = [];
  const add = (id, cls) => {
    const { k, i } = techOf(id);
    const to = node(id);
    if (!to) return;
    for (const [f, l] of Object.entries(techPre(k, i))) {
      const from = node(techId(f, l));
      if (!from) continue;
      const x1 = from.offsetLeft + from.offsetWidth;
      const y1 = from.offsetTop + from.offsetHeight / 2;
      const x2 = to.offsetLeft;
      const y2 = to.offsetTop + to.offsetHeight / 2;
      const dx = Math.max(14, (x2 - x1) / 2);
      lines.push(`<path class="${cls}${P.t[f] >= l ? ' met' : ''}" d="M${x1} ${y1} C${x1 + dx} ${y1} ${x2 - dx} ${y2} ${x2} ${y2}"/>`);
    }
  };
  path.forEach(id => add(id, 'lp'));
  if (techHover) add(techHover, 'lh');
  svg.innerHTML = lines.join('');
}
document.addEventListener('mouseover', e => {
  const n = e.target.closest && e.target.closest('.tnode');
  const id = n ? n.dataset.v : null;
  if (id == techHover) return;
  techHover = id;
  drawTechLines();
});

// ---------- Empire tab: Worlds, Rivals, Technology ----------

function pEmp() {
  const [cur, tabs] = subTabs('emp', [['worlds', 'Worlds'], ['fleets', 'Fleets'], ['rivals', 'Rivals'], ['tech', 'Technology'], ['hist', 'History']]);
  return tabs + { worlds: empWorlds, fleets: empFleets, rivals: empRivals, tech: empTech, hist: empHistory }[cur]();
}

// Sorting for the Empire lists: G.esort[list] = {k, d} (key and direction, 1 or -1). sortBar
// draws the buttons (clicking the current key again reverses it); sortList sorts by it.
function sortBar(list, keys) {
  const s = (G.esort || {})[list] || { k: keys[0][0], d: keys[0][2] || 1 };
  return (
    '<div class=sortbar><span class=mu>Sort:</span>' +
    keys.map(([k, l]) => `<button data-a=esort data-k=${list} data-v=${k} class="${s.k == k ? 'on' : ''}">${l}${s.k == k ? (s.d > 0 ? ' \u25b2' : ' \u25bc') : ''}</button>`).join('') +
    '</div>'
  );
}
function sortList(list, items, keys, val) {
  const s = (G.esort || {})[list] || { k: keys[0][0], d: keys[0][2] || 1 };
  return items.slice().sort((a, b) => {
    const x = val(a, s.k);
    const y = val(b, s.k);
    return (typeof x == 'string' ? x.localeCompare(y) : x - y) * s.d;
  });
}

// Small line icons for figures (16x16, drawn in the text colour). Each shows with a tooltip
// saying what it is (STAT_TIPS, plus any detail passed in).
const STAT_ICONS = {
  pop: '<circle cx="8" cy="5" r="2.6"/><path d="M3 14c0-3 2.2-5 5-5s5 2 5 5"/>',
  goods: '<path d="M2.5 5.5 8 3l5.5 2.5v6L8 14l-5.5-2.5z"/><path d="M2.5 5.5 8 8l5.5-2.5M8 8v6"/>',
  fac: '<path d="M2 14V7l3.5 2V7L9 9V4h3v10z"/><path d="M5 14v-2.5M8.5 14v-2.5"/>',
  mine: '<path d="M3 6c2.5-3 7.5-3 10 0"/><path d="M8 4.5 4 14"/>',
  def: '<path d="M8 2 13 4v4c0 3-2.2 5-5 6-2.8-1-5-3-5-6V4z"/>',
  scan: '<circle cx="8" cy="12" r="1.2"/><path d="M5 9.5a4 4 0 0 1 6 0M3 7a7.5 7.5 0 0 1 10 0"/>',
  worlds: '<circle cx="8" cy="8" r="4"/><path d="M1.5 10.5c2-1.6 11-4.6 13-5"/>',
  min: '<path d="M8 2 13 6.5 8 14 3 6.5z"/><path d="M3 6.5h10M8 2v12"/>',
  fleet: '<path d="M8 2.5 12.5 13 8 10.5 3.5 13z"/>',
  ships: '<path d="M5 3 8 10 5 8.5 2 10zM11 6l3 7-3-1.5L8 13z"/>',
  cp: '<path d="M3 5l5 3 5-3M3 9l5 3 5-3"/>',
  res: '<path d="M6 2h4M7 2v4.5L3 13h10L9 6.5V2"/><path d="M4.8 10h6.4"/>',
  spd: '<path d="M3 4l4 4-4 4M8.5 4l4 4-4 4"/>',
  atk: '<circle cx="8" cy="8" r="4.5"/><path d="M8 1.5v3M8 11.5v3M1.5 8h3M11.5 8h3"/>',
  arm: '<path d="M8 2l5.5 3v6L8 14l-5.5-3V5z"/>',
};
STAT_ICONS.fscan = STAT_ICONS.scan;
STAT_ICONS.port = '<circle cx="8" cy="8" r="2.6"/><path d="M8 1.5v3.5M8 11v3.5M1.5 8H5M11 8h3.5"/>';
STAT_ICONS.cloak = '<path d="M2 8c2-3 4-4.5 6-4.5S12 5 14 8c-2 3-4 4.5-6 4.5S4 11 2 8z"/><path d="M3 13 13 3"/>';
// What each icon is, and a line explaining it (both shown in its tooltip).
const STAT_TIPS = {
  pop: ['Population', 'People on the world; they work factories and mines and grow over time'],
  goods: ['Goods per month', 'Made by factories and people; spent on production, and unused goods go to research'],
  fac: ['Factories', 'Turn people and minerals into goods'],
  mine: ['Mines', 'Dig up minerals each month'],
  def: ['Defenses', 'Fight attackers in orbit'],
  scan: ['Planetary scanner', 'Sees fleets and worlds around it; higher levels see further'],
  worlds: ['Worlds', 'Worlds you hold'],
  min: ['Minerals in stock', 'Transition metals / noble metals / light elements, used to build'],
  fleet: ['Fleets', 'Your fleets'],
  ships: ['Ships', 'Ships in all your fleets'],
  cp: ['Command points', 'Used / limit. Every warship needs some; more worlds, factories and Logistics research raise the limit'],
  res: ['Research', 'Your research focus'],
  spd: ['Speed', 'Light years per month; a fleet moves at its slowest ship\u2019s speed'],
  atk: ['Attack', 'Total weapon damage per round of combat'],
  arm: ['Armor', 'Total damage the fleet can take'],
  cloak: ['Stealth', 'How much closer enemies must be to spot it'],
  port: ['Starport', 'Shares this world\u2019s minerals with every other starport world in the same patch of your territory'],
  fscan: ['Scanner range', 'Detect / identify distance in ly; passive scanning sees less far but is harder to spot'],
};
const statTip = (k, detail) => `${STAT_TIPS[k][0]}${detail ? ': ' + detail : ''}\n${STAT_TIPS[k][1]}`;
const svgIcon = k => `<svg class=sicon viewBox="0 0 16 16">${STAT_ICONS[k]}</svg>`;
const statIcon = (k, v, detail) => `<span class=si title="${statTip(k, detail)}">${svgIcon(k)}${v}</span>`;
// A label with its icon in front, for name/value rows.
const iconLabel = (k, label, detail) => `<span class=si title="${statTip(k, detail)}">${svgIcon(k)}${label}</span>`;

function empWorlds() {
  const own = G.pl.filter(p => p.o == 0);
  const mf = G.fl.filter(f => f.o == 0);
  const sum = f => own.reduce((a, p) => a + f(p), 0);
  return (
    // Empire totals as icon figures (tooltips say what each is).
    '<div class="sis esum">' +
    statIcon('worlds', isFinite(WIN) ? `${own.length}<span class=mu>/${WIN}</span>` : own.length, isFinite(WIN) ? `${own.length} held; ${WIN} wins the game` : `${own.length} held`) +
    statIcon('pop', R0(sum(p => p.pop)) + 'k', 'all worlds') +
    statIcon('goods', `<span class=r0>${sum(res)}</span>`, 'all worlds') +
    statIcon('min', cf(empireMinerals(0), 1, Math.floor)) +
    statIcon('fleet', mf.length) +
    statIcon('ships', mf.reduce((a, f) => a + fs(f).n, 0)) +
    statIcon('cp', `${cpUsed(0)}<span class=mu>/${cpCap(0)}</span>`) +
    '</div>' +
    sortBar('worlds', WORLD_SORT) +
    sortList('worlds', own, WORLD_SORT, (p, k) => ({ name: p.n, pop: p.pop, goods: res(p), def: p.def || 0, queue: p.q.length }[k]))
      .map(
        p =>
          // Name, tags and queue state on the top line; figures underneath.
          `<div class=wrow><div class=dtop><button data-a=pl data-v=${p.id}>${p.n}</button><span class=wtag>${worldTag(p)}</span>` +
          '<span class=wq>' +
          (p.plan && p.plan.on ? '<span style="color:var(--ok)" title="A production plan keeps this queue topped up">auto-build</span>' : '<span class=mu>manual</span>') +
          ` · <b class="${p.q.length ? 'mu' : 'bd'}">${p.q.length ? p.q.length + ' queued' : 'IDLE'}</b></span></div>` +
          '<div class="dstat mu sis">' +
          statIcon('pop', R0(p.pop) + 'k') +
          statIcon('goods', res(p)) +
          statIcon('fac', p.fac) +
          statIcon('mine', p.mn) +
          statIcon('def', p.def || 0) +
          statIcon('scan', p.sc || 1, `level ${p.sc || 1}, ${SCN[p.sc || 1].n}`) +
          '</div></div>'
      )
      .join('')
  );
}

// Empire History: small line charts of your worlds (and rivals' known worlds), population,
// goods and warship attack, month by month since this was first recorded.
function empHistory() {
  const H = G.hist || [];
  if (H.length < 2) return '<p class=mu>History builds up month by month: check back after a few months.</p>';
  const chart = (title, series, fmt = v => v) => {
    const W = 360;
    const Ht = 110;
    const pad = { l: 34, r: 8, t: 8, b: 18 };
    const max = Math.max(1, ...series.flatMap(s => s.v));
    const xs = i => pad.l + (i / (H.length - 1)) * (W - pad.l - pad.r);
    const ys = v => pad.t + (1 - v / max) * (Ht - pad.t - pad.b);
    const lines = series
      .map(s => `<polyline fill="none" stroke="var(${s.col})" stroke-width="${s.main ? 1.8 : 1.2}" ${s.main ? '' : 'stroke-dasharray="3 2"'} points="${s.v.map((v, i) => f1(xs(i)) + ',' + f1(ys(v))).join(' ')}"/>`)
      .join('');
    const last = series.map(s => `<span style="color:var(${s.col})">${s.name} ${fmt(s.v[s.v.length - 1])}</span>`).join(' \u00b7 ');
    return (
      `<div class=hchart><div class=hhead><b>${title}</b><span class=mu>${last}</span></div>` +
      `<svg viewBox="0 0 ${W} ${Ht}" width="100%" role=img aria-label="${title}">` +
      `<line x1=${pad.l} y1=${Ht - pad.b} x2=${W - pad.r} y2=${Ht - pad.b} stroke="var(--ln)"/>` +
      `<text x=${pad.l - 4} y=${pad.t + 8} text-anchor=end class=hax>${fmt(max)}</text><text x=${pad.l - 4} y=${Ht - pad.b} text-anchor=end class=hax>0</text>` +
      `<text x=${pad.l} y=${Ht - 4} class=hax>${dateText(H[0].t)}</text><text x=${W - pad.r} y=${Ht - 4} text-anchor=end class=hax>${dateText(H[H.length - 1].t)}</text>` +
      lines + '</svg></div>'
    );
  };
  const rivalIds = G.P.map((P, o) => o).filter(o => o > 0 && G.met[o]);
  return (
    '<p class=mu>Your figures, month by month. Rivals show only the worlds you know they hold (dashed).</p>' +
    chart('Worlds', [{ name: 'You', col: '--p0', main: 1, v: H.map(h => h.w) }, ...rivalIds.map(o => ({ name: NAMEP[o], col: COL[o], v: H.map(h => (h.rivals && h.rivals[o]) || 0) }))]) +
    chart('Population', [{ name: 'You', col: '--p0', main: 1, v: H.map(h => h.pop) }], v => R0(v) + 'k') +
    chart('Goods per month', [{ name: 'You', col: '--rs', main: 1, v: H.map(h => h.goods) }]) +
    chart('Warship attack', [{ name: 'You', col: '--bad', main: 1, v: H.map(h => h.atk) }])
  );
}

// Sort keys for the Empire lists: [key, label, default direction].
const WORLD_SORT = [['name', 'Name', 1], ['pop', 'Population', -1], ['goods', 'Goods', -1], ['def', 'Defenses', -1], ['queue', 'Queue', 1]];
const FLEET_SORT = [['name', 'Name', 1], ['ships', 'Ships', -1], ['atk', 'Attack', -1], ['spd', 'Speed', -1], ['doing', 'Status', 1]];

// Your fleets, sortable: what each is doing and its main figures.
function empFleets() {
  const mine = G.fl.filter(f => f.o == 0);
  if (!mine.length) return '<p class=mu>No fleets.</p>';
  return (
    sortBar('fleets', FLEET_SORT) +
    sortList('fleets', mine, FLEET_SORT, (f, k) => ({ name: fname(f), ships: fs(f).n, atk: fs(f).atk, spd: fs(f).spd, doing: fleetDoing(f) }[k]))
      .map(f => {
        const t = fs(f);
        return (
          `<div class=wrow><div class=dtop><button data-a=olf data-v=${f.id}>${esc(fname(f))}</button><span class=wtag>${f.at != null && !moving(f) ? 'at ' + G.pl[f.at].n : ''}</span>` +
          `<span class="wq ${fleetDoing(f) == 'idle' ? 'bd' : 'mu'}">${fleetDoing(f)}</span></div>` +
          '<div class="dstat mu sis">' +
          statIcon('ships', t.n) +
          statIcon('atk', R0(t.atk)) +
          statIcon('arm', R0(t.hp) + (t.hpMax > t.hp + 0.5 ? `<span class=bd>/${R0(t.hpMax)}</span>` : '')) +
          statIcon('spd', t.spd + ' ly') +
          (t.col ? statIcon('pop', t.col + 'k', 'colonists carried') : '') +
          '</div></div>'
        );
      })
      .join('')
  );
}

// What you know about each rival you've met, including intelligence gathered by your scanners.
function empRivals() {
  const met = G.P.map((P, o) => o).filter(o => o > 0 && G.met[o]);
  if (!met.length) return '<p class=mu>No contact with any rival yet.</p>';
  return (
    '<p class=mu>Scanners pick up intelligence on enemy worlds and fleets they can see: active fleet scanners most often, planetary scanners least, and less often at long range.</p>' +
    met
      .map(o => {
        const worlds = G.pl.filter(p => p.k && p.k.o == o);
        const tech = Object.entries(G.rt[o] || {}).map(([k, x]) => [FLD[k], `${x.v} <span class=mu>(${dateText(x.t)})</span>`]);
        // Ship classes: name and date on one line, what's known about it underneath (older saves
        // may say "hull hull").
        const designs = Object.entries(G.rd[o] || {}).map(
          ([n, x]) => `<div class=rclass><div><b>${esc(n)}</b><span class=mu>${dateText(x.t)}</span></div><div class=mu>${x.v.replace('hull hull', 'hull')}</div></div>`
        );
        return (
          `<h3 style="color:var(${COL[o]})">${NAMEP[o]}</h3>` +
          `<p>${worlds.length} known world${worlds.length == 1 ? '' : 's'} · ${G.fl.filter(f => f.o == o && detFleet(f) > 0).length} fleets in view</p>` +
          (worlds.length ? `<div class=chips>${worlds.map(p => `<button data-a=goto data-v=${p.id}>${p.n}</button>`).join('')}</div>` : '') +
          (tech.length ? statGrid([['Known tech', tech]]) : '') +
          (designs.length ? `<div class=sg><h4>Known ship classes</h4>${designs.join('')}</div>` : '') +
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
  return '<p class=mu>Intelligence:</p>' + rows.map(x => `<p>• ${x.v} <span class=mu>(${dateText(x.t)})</span></p>`).join('');
}

function empTech() {
  const P = G.P[0];
  return (
    `<p>Race: <b>${P.r.n}</b>. <span class=mu>${P.r.note}</span></p>` + raceTraits(P.r) +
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

// Turn world and fleet names in a message into links (only in its text, not inside its tags).
// World links select the world; fleet links select one of your fleets that still exists.
function linkify(html) {
  const names = [
    ...G.pl.map(p => [p.n, wlink(p)]),
    ...G.fl.filter(f => f.o == 0).map(f => [fname(f), `<a href="#" class=wl data-a=fs data-v=${f.id} title="Select this fleet">${esc(fname(f))}</a>`]),
  ].sort((a, b) => b[0].length - a[0].length);
  if (!names.length) return html;
  const re = new RegExp('\\b(' + names.map(([n]) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')\\b', 'g');
  const map = new Map(names);
  return html
    .split(/(<[^>]+>)/)
    .map((part, i) => (i % 2 ? part : part.replace(re, m => map.get(m) || m)))
    .join('');
}

// Events that pass the report filters, sorted by kind. Names in them are links; a battle gets
// a Battle summary button, and queue warnings an Open queue button.
const evList = ev =>
  ev
    .filter(e => shown(e.k))
    .sort((a, b) => EO.indexOf(a.k) - EO.indexOf(b.k))
    .map(
      e =>
        `<div class="ev${e.k == 'alert' ? ' alert' : ''}" style="border-left:3px solid var(${EVK[e.k][1]});padding-left:8px;margin:6px 0">${e.k == 'alert' ? '⚠ ' : ''}${linkify(e.t)}` +
        `${e.bid != null && G.bat.some(b => b.id == e.bid) ? ` <button data-a=bat data-v=${e.bid}>Battle summary</button>` : ''}` +
        `${e.pid != null && e.go == 'prod' ? ` <button data-a=open data-v=planet:prod data-i=${e.pid}>Open queue</button>` : ''}</div>`
    )
    .join('');

// The latest report, with filters and earlier reports behind buttons.
// Your fleets with no orders: stopped, not auto-scouting, intercepting or being scrapped
// (the ones Tab cycles through).
const idleFleets = () => G.fl.filter(f => f.o == 0 && !moving(f) && f.auto == null && !f.scrap && !f.ic).sort((a, b) => a.id - b.id);

// "Needs attention" at the top of the latest report: worlds attacked, research finished, empty
// production queues, fleets out of or low on fuel, and idle fleets, each with buttons to jump straight to it.
function attentionList(r) {
  const rows = [];
  const btns = (list, f, max = 6) =>
    list.slice(0, max).map(f).join('') + (list.length > max ? ` <span class=mu>+${list.length - max} more</span>` : '');
  const attacked = [...new Set(r.ev.filter(e => e.k == 'alert' && e.pid != null).map(e => e.pid))].map(id => G.pl[id]);
  if (attacked.length) rows.push(['bd', `\u2694 ${attacked.length} world${attacked.length > 1 ? 's' : ''} attacked`, btns(attacked, p => `<button data-a=wsel data-v=${p.id}>${p.n}</button>`)]);
  const res = r.ev.filter(e => e.k == 'research').length;
  if (res) rows.push(['', `Research: ${res} new level${res > 1 ? 's' : ''}`, '<button data-a=drawer data-v=res>Open research</button>']);
  const empty = emptyQueues();
  if (empty.length) rows.push(['bd', `${empty.length} empty production queue${empty.length > 1 ? 's' : ''}`, btns(empty, p => `<button data-a=wprod data-v=${p.id}>${p.n}</button>`)]);
  const dry = G.fl.filter(f => f.o == 0 && outOfFuel(f));
  if (dry.length) rows.push(['bd', `${dry.length} fleet${dry.length > 1 ? 's' : ''} out of fuel`, btns(dry, f => `<button data-a=olf data-v=${f.id}>${fname(f)}</button>`)]);
  const low = G.fl.filter(f => f.o == 0 && f.lowWarned && !outOfFuel(f));
  if (low.length) rows.push(['bd', `${low.length} fleet${low.length > 1 ? 's' : ''} low on fuel`, btns(low, f => `<button data-a=olf data-v=${f.id}>${fname(f)}</button>`)]);
  const idle = idleFleets();
  if (idle.length) rows.push(['', `${idle.length} idle fleet${idle.length > 1 ? 's' : ''} <span class=mu>(Tab)</span>`, btns(idle, f => `<button data-a=olf data-v=${f.id}>${fname(f)}</button>`)]);
  if (!rows.length) return '';
  return '<div class=attn><h4>Needs attention</h4>' + rows.map(([c, t, b]) => `<div class=attn-row><span class="${c}">${t}</span><span class=attn-b>${b}</span></div>`).join('') + '</div>';
}

function pRep() {
  if (!G.reps.length) return '<p class=mu>No reports yet. A report appears here at the end of each month.</p>';
  const one = r => {
    const hidden = r.ev.filter(e => !shown(e.k)).length;
    return (evList(r.ev) || '<p class=mu>Nothing to report this month.</p>') +
      (hidden ? `<p class=mu>${hidden} hidden by filters.</p>` : '');
  };
  const [latest, ...older] = G.reps;
  let s = `<h3>${dateText(latest.t)} report <button data-a=rfilt class="${G.repFilt ? 'on' : ''}">Filter</button></h3>`;
  if (G.repFilt) {
    s += '<p>' + EO.map(k => `<label style="margin-right:10px"><input type=checkbox data-a=rf data-v=${k} ${shown(k) ? 'checked' : ''}> ${EVK[k][0]}</label>`).join('') + '</p>';
  }
  s += attentionList(latest) + one(latest);
  if (older.length) {
    s += `<p><button data-a=old class="${G.showOld ? 'on' : ''}">` +
      `${G.showOld ? 'Hide' : 'Show'} earlier reports (${older.length})</button></p>`;
    if (G.showOld) s += older.map(r => `<h3 class=mu>${dateText(r.t)}</h3>` + one(r)).join('');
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
    `<p class=mu>${dateText(b.t)}${res ? ` · <b style="color:var(${col})">${res}</b>` : ' · seen by your scanners'}</p>`;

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

  // Round by round: each side's fire (by weapon type, and what shields and jammers stopped),
  // ships it destroyed and people it killed; then the damage the survivors carry.
  if (b.rounds && b.rounds.length) {
    const who = o => `<b style="color:var(${COL[o]})">${o == 0 ? 'You' : NAMEP[o]}</b>`;
    s += '<h3>Round by round</h3>' + b.rounds.map((log, i) =>
      `<div class=round><span class=mu>Round ${i + 1}</span>` +
      log.filter(L => L.b + L.mi + L.ra + L.pop > 0).map(L => {
        const parts = [['beam', L.b], ['missile', L.mi], ['railgun', L.ra]].filter(x => x[1] >= 0.5).map(([n, v]) => `${R0(v)} ${n}`);
        const fired = parts.length ? parts.slice(0, -1).join(', ') + (parts.length > 1 ? ' and ' : '') + parts[parts.length - 1] + ' damage' : '';
        const kills = Object.entries(L.killed).map(([k, n]) => {
          const [o, name] = [+k.split(':')[0], k.slice(k.indexOf(':') + 1)];
          return `${n}\u00d7 ${o == 0 ? 'your ' : NAMEP[o] + ' '}${esc(name)}`;
        });
        return `<div>${who(L.o)} fired ${fired || 'nothing'}` +
          (L.blocked >= 0.5 ? ` <span class=mu>(${R0(L.blocked)} stopped by shields and jammers)</span>` : '') +
          (kills.length ? ` and destroyed <b>${kills.join(', ')}</b>` : '') +
          (L.pop >= 0.5 ? `, killing ${R0(L.pop)}k people` : '') + '.</div>';
      }).join('') + '</div>'
    ).join('');
    const hurt = b.sides.filter(x => x.damaged && Object.keys(x.damaged).length);
    if (hurt.length) {
      s += '<p>' + hurt.map(x => `${who(x.o)} survivors damaged: ` +
        Object.entries(x.damaged).map(([n, d]) => `${d.n}\u00d7 ${esc(n)} (${R0(d.share * 100)}% armor lost)`).join(', ')).join('<br>') +
        ' <span class=mu>Damaged ships are repaired at their own worlds.</span></p>';
    }
  }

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
      const eta = p => Math.ceil(dist(f, p) / t.spd) + 'mo';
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

// "Battle here this turn: Victory [Battle summary]" lines for the selection card.
function battleLinks(list) {
  return list
    .map(b => {
      const res = outcome(b, 0);
      const col = { Victory: '--ok', Defeat: '--bad' }[res] || '--p1';
      const what = b.bombardment ? 'Bombardment' : 'Battle';
      return (
        `<p><span class=bd>\u2694</span> ${what} this month: ` +
        `${res ? `<b style="color:var(${col})">${res}</b>` : '<span class=mu>seen by your scanners</span>'} ` +
        `<button data-a=bat data-v=${b.id}>Battle summary</button></p>`
      );
    })
    .join('');
}

// Feedback after a click: briefly flash the button that was pressed (found again by its data
// attributes, since the panels were redrawn). Newly queued items flash via G.flashRow.
function flashFeedback() {
  const f = G.flash;
  G.flash = null;
  G.flashRow = null;
  if (!f) return;
  const sel = `[data-a="${f.a}"]` + (f.v != null ? `[data-v="${CSS.escape(f.v)}"]` : '') + (f.i != null ? `[data-i="${CSS.escape(f.i)}"]` : '');
  document.querySelectorAll(sel).forEach(el => el.classList.add(f.deny ? 'flash-deny' : 'flash'));
}

// Redraw everything: the outliner, map toolbar, layers, right panel and status line (see
// panels.js), the map, and any overlay. Scroll positions are kept while you stay on the same
// view, and reset when it changes.
function render() {
  withScanners(renderNow); // nothing moves while drawing, so scanner lists are reused
}
function renderNow() {
  const keep = id => ($(id) ? $(id).scrollTop : 0);
  const rScroll = keep('#rbody');
  const lScroll = keep('.ol-lists');
  const key = [G.drawer || '', G.focus, G.focus == 'fleet' ? G.fsel : G.sel, JSON.stringify(G.ctab || {}), G.drawer ? JSON.stringify(G.sub) : ''].join('|');
  $('#left').innerHTML = outliner();
  $('#tools').innerHTML = toolsPanel();
  $('#lyr').innerHTML = layerMenu();
  $('#right').innerHTML = rightPanel();
  const o = rightOwner();
  $('#right').dataset.owner = o == null ? '' : o; // colour-codes the panel: yours, rival, unclaimed
  $('#right').classList.toggle('wide', G.drawer == 'res'); // the research tree needs room
  drawTechLines();
  updateStatus();
  if ($('.ol-lists')) $('.ol-lists').scrollTop = lScroll;
  if ($('#rbody')) $('#rbody').scrollTop = key == G.rkey && !G.scrollTop ? rScroll : 0;
  G.rkey = key;
  G.scrollTop = false;
  draw();
  flashFeedback();
  if (G.frenFocus && $('#fn')) {
    G.frenFocus = false;
    $('#fn').focus();
    $('#fn').select();
  }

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
      `<div><h1>${G.log[0].slice(G.log[0].indexOf(': ') + 2)}</h1>` +
      (G.finalScores
        ? '<div class=keys>' + G.finalScores.map(x => `<kbd style="color:var(${COL[x.o]})">${x.o ? NAMEP[x.o] : esc(G.empire)}</kbd><span>${x.s}</span>`).join('') + '</div>'
        : '') +
      `<button class=on onclick="intro('title')">Main menu</button></div>`;
  }
}

// ---------- Game menu: save, load, new game ----------

// The keyboard shortcuts (handled by the keydown listener below), for the game menu.
const SHORTCUTS = [
  ['Space', 'End month'],
  ['Tab / Shift+Tab', 'Select your next / previous idle fleet'],
  ['Q', 'Next world with an empty production queue'],
  ['F', 'Centre the map on your selection'],
  ['P', 'Open the selected world\u2019s production queue'],
  ['R T B E L', 'Open or close Report, Research, Designs, Empire, Log'],
  ['W A S D / arrows', 'Pan the map'],
  ['+ / \u2212', 'Zoom in / out'],
  ['[ / ]', 'Previous / next tab of the right panel'],
  ['Ctrl+1\u20139', 'Give the selected fleet a number key (1\u20139 selects it, twice centres)'],
  ['Right-click', 'Send the selected fleet there'],
  ['Shift + click', 'Preview the course, then click to send the fleet there'],
  ['M', 'Measure distances on the map (Line and Circle draw)'],
  ['Esc', 'Cancel, close, or deselect'],
];
const shortcutList = () =>
  '<div class=keys>' + SHORTCUTS.map(([k, d]) => `<kbd>${k}</kbd><span>${d}</span>`).join('') + '</div>';

function gameMenu() {
  const sp = G.speed || SPEED_DEFAULT;
  return (
    '<div><h1>Game menu</h1>' +
    `<p class=mu>${dateText(G.turn)} · pace: ships x${sp.ship}, growth x${sp.growth}, research x${sp.research}. The latest month is always kept as "${AUTOSAVE}".</p>` +
    `<p class=mu>Galaxy: ${NPL} stars, ${(GALAXY_SHAPES.find(s => s[0] == GAL.shape) || GALAXY_SHAPES[0])[1].toLowerCase()}, ${G.P.length - 1} rival${G.P.length > 2 ? 's' : ''} (${difficulty().n.toLowerCase()}). Goal: ${goalText()}.` +
    (G.cfg.seed ? ` Seed: <b class=seed>${G.cfg.seed}</b> (the same seed and settings make the same galaxy).` : '') +
    (G.cfg.endTurn ? ` Your score now: <b>${score(0)}</b>.` : '') + '</p>' +
    `<p><input type=text id=svn placeholder="Save name" maxlength=40 value="${esc(G.saveName || '')}"><button data-a=dosave class=on>Save</button>` +
    `${G.saveMsg ? ` <span class=mu>${G.saveMsg}</span>` : ''}</p>` +
    '<h3>Saved games</h3>' + saveList() +
    '<h3>Keyboard shortcuts</h3>' + shortcutList() +
    '<p><button data-a=menux class=on>Back to the game</button><button data-a=mainmenu title="Saves this month as ${AUTOSAVE}, then goes to the main menu">Main menu</button></p></div>'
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

// Select the next of your worlds with an empty production queue (Q, or the outliner button),
// open its Production tab and centre the map on it.
const emptyQueues = () => G.pl.filter(p => p.o == 0 && !p.q.length).sort((a, b) => a.id - b.id);
function nextEmptyQueue() {
  const list = emptyQueues();
  if (!list.length) return;
  const i = list.findIndex(p => p.id == G.sel && G.focus == 'planet');
  const p = list[(i + 1) % list.length];
  Object.assign(G, { sel: p.id, focus: 'planet', drawer: null, cx: p.x, cy: p.y, scrollTop: true });
  G.ctab.planet = 'prod';
}

// ---------- Event handling ----------

// Every element with a data-a attribute is handled here; data-v / data-i / data-k carry values.
document.addEventListener('click', e => {
  const b = e.target.closest('[data-a]');
  hideMenu();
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

  // Selecting something on the map, in the outliner or via a link closes any open drawer.
  const pickWorld = id => Object.assign(G, { sel: id, focus: 'planet', drawer: null, arm: false });
  const pickFleet = id => Object.assign(G, { fsel: id, focus: 'fleet', drawer: null, arm: false });
  ctab('planet');

  if (a == 'end') return endTurn();
  else if (a == 'drawer' || a == 'scr') {
    toggleDrawer(v);
    G.arm = false;
  } else if (a == 'ctab') {
    G.ctab[b.dataset.k] = v;
    G.scrollTop = true;
  } else if (a == 'olw') pickWorld(+v);
  else if (a == 'olf') pickFleet(+v);
  else if (a == 'wprod') {
    pickWorld(+v);
    G.ctab.planet = 'prod';
  } else if (a == 'wcentre') {
    const w = G.pl[+v];
    Object.assign(G, { cx: w.x, cy: w.y, z: Math.max(G.z || 1, 2.5) });
  } else if (a == 'fav') {
    P.ds[+v].fav = !P.ds[+v].fav;
  } else if (a == 'open') {
    // Open a world or fleet tab, e.g. "planet:prod" (data-i, if given, selects that world first).
    const [kind, sub] = v.split(':');
    if (kind == 'planet') pickWorld(b.dataset.i != null ? +b.dataset.i : G.sel);
    else pickFleet(G.fsel);
    if (sub) G.ctab[kind] = { info: 'over', ships: 'orders' }[sub] || sub;
    G.scrollTop = true;
  } else if (a == 'selx') G.focus = 'none';
  else if (a == 'wsel') {
    // World link: select it, centre the map on it, and close the battle summary if it's open.
    const w = G.pl[+v];
    Object.assign(G, { sel: w.id, focus: 'planet', bview: null, drawer: null, cx: w.x, cy: w.y });
  }
  else if (a == 'sub') {
    G.sub[b.dataset.k] = v;
    G.scrollTop = true;
  } else if (a == 'aq') {
    // Add to queue, but not more factories/mines/defenses than the population can run.
    const n = t => p.q.filter(i => i.t == t).length;
    const limit = t => (t == 'def' ? defCap(p) : slots(p));
    const full = t => (t == 'fac' ? p.fac : t == 'mine' ? p.mn : p.def || 0) + n(t) >= limit(t);
    // Shift-click adds 5 (as many as fit).
    const want = e.shiftKey && v != 'scan' && v != 'port' ? 5 : 1;
    let added = 0;
    while (added < want && !(['fac', 'mine', 'def'].includes(v) && full(v))) {
      q(p, v, +b.dataset.i);
      added++;
    }
    if (added) G.flashRow = p.q.length - 1; // highlight the newest queue item
    if (added < want) {
      // Say why nothing (more) was added, under the queue (and flash the button red).
      G.notice =
        v == 'def'
          ? `${p.n} can't man any more defenses yet (limit ${defCap(p)}: 1 per ${DEF_PER_POP}k people and 1 per ${DEF_PER_FAC} working factories).`
          : `Not enough people on ${p.n} to run more ${v == 'fac' ? 'factories' : 'mines'} (room for ${slots(p)}, counting what's queued).`;
      log(G.notice);
      if (!added) G.deny = true;
    }
  } else if (a == 'dq') p.q.splice(+v, 1);
  else if (a == 'qclear') p.q = [];
  else if (a == 'menu') {
    G.menu = true;
    G.saveMsg = '';
  } else if (a == 'menux') G.menu = false;
  else if (a == 'fren') {
    G.fren = G.fsel;
    G.frenFocus = true;
  }
  else if (a == 'mainmenu') {
    // Keep this turn's orders: Continue on the main menu reloads the autosave.
    G.menu = false;
    saveGame(AUTOSAVE);
    return intro('title');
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
  } else if (a == 'fs') pickFleet(+v);
  else if (a == 'pl' || a == 'goto') {
    pickWorld(+v);
  } else if (a == 'arm') {
    G.arm = !G.arm;
    G.hover = null;
  } else if (a == 'stop') {
    // Cancel the move: the fleet stays where it is (at a world, or in deep space).
    if (f) {
      setAuto(f, null);
      Object.assign(f, { dest: null, wp: null, tgt: null, wd: null, rescue: null });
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
  } else if (a == 'zi') G.z = Math.min(zoomMax(), (G.z || 1) * 1.4);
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
  } else if (a == 'rescue') {
    // Tender auto-rescue on/off (turning it off drops any rescue it was on).
    if (f) {
      f.noRescue = !f.noRescue;
      if (f.noRescue) f.rescue = null;
    }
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
  } else if (a == 'splitall') {
    // Second click: split every ship of the selected fleet into its own fleet.
    if (!f) return;
    if (G.confirmSplit != f.id) G.confirmSplit = f.id;
    else {
      G.confirmSplit = null;
      // The fleet keeps one ship of its first class; every other ship leaves in a fleet of its own.
      Object.keys(f.sh).forEach((d, j) => {
        const keep = j == 0 ? 1 : 0;
        while ((f.sh[d] || 0) > keep) splitFleet(f, { [d]: 1 });
      });
    }
  } else if (a == 'splitno') G.confirmSplit = null;
  else if (a == 'merge') {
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
  } else if (a == 'goal') P.goal = v;
  else if (a == 'dsel') G.dsel = G.dsel == +v ? null : +v;
  else if (a == 'dlink') {
    // From a fleet's ship list: open the design's blueprint in the Designs drawer.
    G.drawer = 'design';
    G.sub.design = G.P[0].ds[+v].arch ? 'arch' : 'list';
    G.dsel = +v;
    setTimeout(() => document.querySelector(`#right .dnm[data-i="${+v}"]`)?.scrollIntoView({ block: 'center' }), 50);
  }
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
  } else if (a == 'nextq') nextEmptyQueue();
  else if (a == 'patrol') {
    const f = fl();
    if (f) {
      f.patrol = !f.patrol;
      // A simple there-and-back patrol: the starting world becomes the route back.
      const home = f.at != null ? f.at : f.from;
      if (f.patrol && !(f.route && f.route.length) && home != null) f.route = [home];
      if (!f.patrol && f.route && f.route.length == 1 && f.route[0] == home) f.route = null;
    }
  } else if (a == 'clearroute') {
    const f = fl();
    if (f) Object.assign(f, { route: null, patrol: false });
  }
  else if (a == 'tool') {
    // Map tools: measure, or draw lines and circles (see the map click handler in map.js).
    G.tool = G.tool == v ? null : v;
    G.toolA = null;
    G.measure = null;
  } else if (a == 'clearmarks') {
    G.marks = [];
    G.measure = null;
  }
  else if (a == 'rally') {
    // Rally point: your new warships built elsewhere head here (one world at a time).
    G.rally = G.rally == +v ? null : +v;
    G.notice = G.rally != null ? `New warships will gather at ${G.pl[G.rally].n}.` : 'Rally point cleared.';
  } else if (a == 'sendhere') {
    const f = G.fl.find(x => x.id == +b.dataset.i);
    if (f) {
      sendFleet(f, G.pl[+v]);
      pickFleet(f.id);
    }
  }
  else if (a == 'esort') {
    // Empire list sorting: a new key starts in its default direction; the same key reverses.
    G.esort = G.esort || {};
    const keys = b.dataset.k == 'worlds' ? WORLD_SORT : FLEET_SORT;
    const cur = G.esort[b.dataset.k] || { k: keys[0][0], d: keys[0][2] };
    G.esort[b.dataset.k] = cur.k == v ? { k: v, d: -cur.d } : { k: v, d: keys.find(x => x[0] == v)[2] };
  }
  else if (a == 'dnew') {
    G.dr = { h: 1, s: ['eng', 'beam', 'arm', 'none'] };
    G.sub.design = 'new';
  } else if (a == 'dup' || a == 'dupall') {
    // Upgrade one class, or every class that can be, to the best parts of the same kinds.
    const list = a == 'dup' ? [+v] : activeDesigns().map(([i]) => i);
    list.forEach(i => {
      const d = P.ds[i];
      const s = upgradedParts(P, d);
      if (s) updateDesign(P, i, d.n, d.h, s);
    });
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
  } else if (t.id == 'empname') INTRO.name = t.value;
  else if (t.id.startsWith('sp-')) {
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
    $('#nsn').value = t.value;
    $('#nsv').innerHTML = galaxySizeText();
  } else if (t.id == 'nsn') {
    // Star count typed in: apply it once it's in range (it's tidied up when the box is left).
    const n = Math.round(+t.value);
    if (t.value !== '' && n >= MIN_STARS && n <= MAX_STARS) {
      setGalaxySize(n);
      $('#ns').value = n;
      $('#nsv').innerHTML = galaxySizeText();
    }
  } else if (['gshape', 'nriv', 'gwin', 'gseed', 'gdiff'].includes(t.id)) {
    // Setup screen galaxy options.
    if (t.id == 'gshape') {
      INTRO.shape = t.value;
      INTRO.shapePicked = true; // the title screen's galaxy follows it
    }
    if (t.id == 'nriv') INTRO.rivals = +t.value;
    if (t.id == 'gwin') INTRO.win = t.value;
    if (t.id == 'gdiff') INTRO.diff = t.value;
    if (t.id == 'gseed') INTRO.seed = t.value.trim().toUpperCase();
    $('#nsv').innerHTML = galaxySizeText();
    $('#gshapev').textContent = GALAXY_SHAPES.find(s => s[0] == INTRO.shape)[2] + '. Eliminating every rival always wins too.';
  }
});

// Dropdowns and text boxes: design hull/parts, names, production plan settings.
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id == 'nsn') {
    // Leaving the star count box: clamp to the allowed range, or put back the current count.
    const n = Math.round(+t.value);
    const v = t.value === '' || !isFinite(n) ? NPL : Math.min(MAX_STARS, Math.max(MIN_STARS, n));
    setGalaxySize(v);
    t.value = v;
    $('#ns').value = v;
    $('#nsv').innerHTML = galaxySizeText();
    return; // the setup screen needs no re-render (and there may be no game yet)
  } else if (t.id == 'dh') {
    G.dr.h = +t.value;
    G.dr.s = [];
  } else if (t.classList.contains('sl')) G.dr.s[+t.dataset.i] = t.value;
  else if (t.classList.contains('dnm')) {
    const d = G.P[0].ds[+t.dataset.i];
    d.n = esc(t.value.trim()) || d.n;
  } else if (t.id == 'fn') {
    const f = fl();
    if (f) f.name = esc(t.value.trim()) || f.name;
    G.fren = null;
  } else if (['plon', 'plmf', 'plsc', 'plg', 'pld', 'pldf'].includes(t.id)) {
    // Production plan settings for the selected world; changes apply to the queue right away.
    const p = G.pl[G.sel];
    const pl = p && p.plan;
    if (!pl) return;
    if (t.id == 'plon') pl.on = t.checked;
    else if (t.id == 'plmf') pl.mf = t.checked;
    else if (t.id == 'plsc') pl.scan = t.checked;
    else if (t.id == 'plpt') pl.port = t.checked;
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
//   Space        end turn
//   Tab          select the next idle fleet (Shift+Tab: previous) and centre the map on it
//   F            centre the map on the selection
//   P            the selected world's production queue
//   R T B E L    open or close a drawer: Report, Research (Tech), Designs (Blueprints), Empire, Log
//   WASD/arrows  pan the map;  + / -  zoom in / out
//   [ and ]      previous / next tab of the right panel
//   Ctrl+1..9    give the selected fleet that number; 1..9 selects it, twice centres on it
//   Esc          cancel picking a destination, close a drawer, summary or menu, or deselect
// While a start screen, the game menu or a battle summary is showing, only Esc works.
addEventListener('keydown', e => {
  // Renaming a fleet: Enter saves (via the change event), Esc cancels.
  if (G && e.target.id == 'fn') {
    if (e.key == 'Enter') e.target.blur();
    if (e.key == 'Escape') {
      G.fren = null;
      render();
    }
    return;
  }
  if (!G || e.metaKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
  const k = e.key.length == 1 ? e.key.toLowerCase() : e.key;
  const overlay = $('#ov').style.display == 'block' || G.bview != null;
  if (k == 'Shift') return; // (the map watches Shift for its course preview)
  hideMenu();
  if (k == 'Escape') {
    if (G.tool && !overlay) {
      // Esc first drops a half-drawn shape, then leaves the tool.
      if (G.toolA) G.toolA = null;
      else Object.assign(G, { tool: null, measure: null });
      return render();
    }
    if (G.bview != null) G.bview = null;
    else if (G.menu) G.menu = false;
    else if (overlay) return;
    else if (G.arm) {
      G.arm = false;
      G.hover = null;
    } else if (G.drawer) G.drawer = null;
    else G.focus = 'none';
    return render();
  }
  if (overlay || G.over) return;
  // Fleet number groups.
  if (/^[1-9]$/.test(k)) {
    G.groups = G.groups || {};
    if (e.ctrlKey) {
      if (G.focus == 'fleet' && G.fl.some(f => f.id == G.fsel && f.o == 0)) G.groups[k] = G.fsel;
      return render();
    }
    const f = G.fl.find(x => x.id == G.groups[k]);
    if (!f) return;
    const again = G.focus == 'fleet' && G.fsel == f.id && Date.now() - (G.lastGroupKey || 0) < 500;
    G.lastGroupKey = Date.now();
    Object.assign(G, { fsel: f.id, focus: 'fleet', drawer: null });
    if (again) Object.assign(G, { cx: f.x, cy: f.y });
    return render();
  }
  if (e.ctrlKey) return;
  if (k == ' ') {
    e.preventDefault(); // don't also press whichever button has focus
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    return endTurn();
  }
  if (k == 'q') {
    nextEmptyQueue();
    return render();
  }
  if (k == 'Tab') {
    e.preventDefault();
    const idle = idleFleets();
    if (!idle.length) return;
    const i = idle.findIndex(f => f.id == G.fsel && G.focus == 'fleet');
    const f = idle[(i + (e.shiftKey ? -1 : 1) + idle.length) % idle.length] || idle[0];
    Object.assign(G, { fsel: f.id, focus: 'fleet', cx: f.x, cy: f.y, drawer: null });
    return render();
  }
  if (k == 'm') {
    Object.assign(G, { tool: G.tool == 'measure' ? null : 'measure', toolA: null, measure: null });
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
    Object.assign(G, { sel: p.id, focus: 'planet', drawer: null, scrollTop: true });
    ctab('planet');
    G.ctab.planet = 'prod';
    return render();
  }
  // Pan (a quarter of the map area per press) and zoom (around the centre of the map area).
  const pan = { w: [0, -1], arrowup: [0, -1], s: [0, 1], arrowdown: [0, 1], a: [-1, 0], arrowleft: [-1, 0], d: [1, 0], arrowright: [1, 0] }[k.toLowerCase()];
  if (pan) {
    e.preventDefault();
    const v = mapView($('#cv').getBoundingClientRect());
    setCentre((G.cx == null ? GW / 2 : G.cx) + (pan[0] * v.w) / 4 / G.sc, (G.cy == null ? GH / 2 : G.cy) + (pan[1] * v.h) / 4 / G.sc);
    return draw();
  }
  if (k == '+' || k == '=' || k == '-' || k == '_') {
    const r = $('#cv').getBoundingClientRect();
    const v = mapView(r);
    return zoomAt(r.left + v.x, r.top + v.y, (G.z || 1) * (k == '-' || k == '_' ? 1 / 1.4 : 1.4));
  }
  // Right panel tabs.
  if ((k == '[' || k == ']') && !G.drawer && G.focus != 'none') {
    const tabs = [...document.querySelectorAll('#right .ctabs button')];
    const i = tabs.findIndex(b => b.classList.contains('on'));
    const next = tabs[(i + (k == ']' ? 1 : -1) + tabs.length) % tabs.length];
    if (next) next.click();
    return;
  }
  const d = DRAWERS.find(x => x[3].toLowerCase() == k);
  if (d) {
    toggleDrawer(d[0]);
    return render();
  }
});

// ---------- Tooltips ----------
// The game draws its own tooltips for anything with a title (or an icon with an SVG <title>),
// because some browsers and embedded views never show the native ones. The title is moved to
// data-tt while hovered so the native tooltip doesn't show as well. The first line of a
// multi-line tooltip is bold.
{
  const TT_DELAY = 350; // ms of hovering before it shows
  let timer = null;
  let cur = null;
  let pos = [0, 0];
  const box = () => {
    let t = $('#uitip');
    if (!t) {
      t = document.createElement('div');
      t.id = 'uitip';
      document.body.appendChild(t);
    }
    return t;
  };
  const hide = () => {
    clearTimeout(timer);
    if (cur && cur.dataset.tt != null) {
      cur.setAttribute('title', cur.dataset.tt);
      delete cur.dataset.tt;
    }
    cur = null;
    box().style.display = 'none';
  };
  const show = (text, x, y, el) => {
    // data-tth holds ready-made HTML (written by the game itself, never from a player's text).
    const lines = el.dataset && el.dataset.tth != null ? text.split('\n') : text.split('\n').map(esc);
    const t = box();
    // Things shown with an icon repeat it in the tooltip.
    const ic = el.querySelector && el.querySelector(':scope > svg.sicon');
    const head = (ic ? ic.outerHTML + ' ' : '') + lines[0];
    t.innerHTML = lines.length > 1 ? `<b>${head}</b><br>${lines.slice(1).join('<br>')}` : head;
    t.style.display = 'block';
    t.style.left = Math.max(8, Math.min(innerWidth - t.offsetWidth - 8, x + 12)) + 'px';
    t.style.top = (y + 18 + t.offsetHeight > innerHeight - 8 ? y - t.offsetHeight - 10 : y + 18) + 'px';
  };
  document.addEventListener('mouseover', e => {
    if (!e.target.closest) return;
    // The nearest element with a title, unless an icon with its own SVG <title> is nearer.
    let el = e.target.closest('[title], [data-tt], [data-tth]');
    const svg = e.target.closest('svg');
    const st = svg && svg.querySelector(':scope > title');
    if (st && (!el || el.contains(svg))) el = svg;
    if (el == cur) return;
    hide();
    if (!el) return;
    const text = el == svg ? st.textContent : el.getAttribute('title') || el.dataset.tt || el.dataset.tth;
    if (!text) return;
    cur = el;
    if (el.hasAttribute('title')) {
      el.dataset.tt = el.getAttribute('title');
      el.removeAttribute('title');
    }
    timer = setTimeout(() => cur == el && el.isConnected && show(text, pos[0], pos[1], el), TT_DELAY);
  });
  document.addEventListener('mousemove', e => (pos = [e.clientX, e.clientY]), { passive: true });
  document.addEventListener('mousedown', hide, true);
  document.addEventListener('wheel', hide, { passive: true });
  document.addEventListener('keydown', hide, true);
  // Re-rendering replaces the hovered element, so check it's still there.
  setInterval(() => cur && !cur.isConnected && hide(), 300);
}
