// Desktop layout around the full-window map:
//   left    the outliner: turn controls, empire summary, your worlds and fleets, drawer buttons
//   right   the context panel for the selected world or fleet (tabs), or an open drawer
//   tools   small map toolbar (zoom, fit, centre, layers) at the top of the map area
//   status  a line along the bottom describing what's under the cursor
// render() fills each of these; where they sit is set in style.css.

// ---------- Drawers ----------
// Empire-wide screens. A drawer replaces the context panel while it's open, and closes when you
// click the map, press Esc or press its key again.
const DRAWERS = [
  ['rep', 'Report', 'Monthly report', 'R', () => pRep()],
  ['res', 'Research', 'Research', 'T', () => pRes()],
  ['design', 'Designs', 'Ship designs', 'B', () => pDesign()], // B for blueprints (D pans the map)
  ['emp', 'Empire', 'Empire', 'E', () => pEmp()],
  ['log', 'Log', 'Log', 'L', () => pLog()],
];
const drawerDef = () => DRAWERS.find(d => d[0] == G.drawer);

// Open drawer id, or close it if it's already open.
function toggleDrawer(id) {
  G.drawer = G.drawer == id ? null : id;
  G.scrollTop = true;
}

// Context panel tab for 'planet' or 'fleet'.
const ctab = kind => (G.ctab = G.ctab || { planet: 'over', fleet: 'orders' })[kind];

// ---------- Outliner (left) ----------

// What your fleet f is doing, in a word or two (outliner, Empire fleets list).
function fleetDoing(f) {
  const t = target(f);
  if (f.scrap) return 'scrapping';
  if (f.ic) return 'guard';
  if (f.auto != null) return 'exploring';
  if (f.tgt != null) return 'intercept';
  if (t) return `\u2192 ${f.dest != null ? G.pl[f.dest].n : 'space'} ${Math.ceil(dist(f, t) / fs(f).spd)}mo`;
  return 'idle';
}

function outliner() {
  const P = G.P[0];
  const own = G.pl.filter(p => p.o == 0);
  const latest = G.reps[0];
  const alerts = latest ? latest.ev.filter(e => e.k == 'alert' || e.k == 'warn').length : 0;
  const st = researchStats(P);
  const fk = focusField(P);
  const pts = st.perTurn * researchShare(P)[fk];
  const left = pts ? Math.ceil((rc(P.t[fk]) - P.rp[fk]) / pts) : null;

  // Turn controls. The Report button turns red with a count when there are alerts.
  let s =
    `<div class=ol-name><span title="Your empire">${G.empire || DEFAULT_EMPIRE}</span><b class=turn title="Month ${G.turn} of the game">${dateText(G.turn)}</b></div>` +
    '<div class=ol-top>' +
    '<button data-a=menu class=menubtn title="Game menu: save, load, keyboard shortcuts, main menu">☰ Menu</button>' +
    `<button data-a=drawer data-v=rep class="report ${alerts ? 'alerts' : ''}" title="This month's report (R)${alerts ? `: ${alerts} alerts and warnings` : ''}">${alerts ? `⚠ Report <span class=cnt>${alerts}</span>` : 'Report'}</button>` +
    '<button data-a=end class="on endturn" title="End the month: everyone\u2019s orders are carried out (Space)">End month</button>' +
    '</div>' +
    '<div class="ol-stats sis">' +
    statIcon('worlds', isFinite(WIN) ? `${own.length}<span class=mu>/${WIN}</span>` : own.length, isFinite(WIN) ? `${own.length} held; ${WIN} wins the game` : `${own.length} held`) +
    statIcon('goods', `<span class=r0>${own.reduce((a, p) => a + res(p), 0)}</span>`, 'all worlds') +
    statIcon('cp', `${cpUsed(0)}<span class=mu>/${cpCap(0)}</span>`) +
    statIcon('res', `${FLD[fk].split(' ')[0]} ${P.t[fk] + 1}<span class=mu> ${left != null ? left + 'mo' : '–'}</span>`,
      `researching ${techName(fk, P.t[fk] + 1)} (${FLD[fk]} ${P.t[fk] + 1}) in ${left != null ? left + ' months' : '–'}; goal ${techName(techOf(P.goal).k, techOf(P.goal).i)}`) +
    statIcon('min', cf(empireMinerals(0), 1, Math.floor)) +
    '</div>';

  // Worlds: status flags first (queue empty, fighting), else population.
  const fighting = new Set(G.bat.filter(b => b.t == G.turn && b.planet != null).map(b => b.planet));
  const worlds = own
    .sort((a, b) => b.pop - a.pop)
    .map(p => {
      const flag = fighting.has(p.id) || p.siege
        ? '<span class=bd title="Under attack this month">⚔ attacked</span>'
        : !p.q.length
          ? '<span class=bd title="Production queue empty">empty</span>'
          : `<span class=mu>${R0(p.pop)}k</span>`;
      const sel = G.focus == 'planet' && G.sel == p.id;
      return `<div class="ol-row ${sel ? 'sel' : ''}" data-a=olw data-v=${p.id} title="${p.n} (double-click to centre)">` +
        `<span style="color:var(--p0)">●</span><span class=nm>${p.n}${p.id == G.home ? ' <span class=r0>★</span>' : ''}</span>${flag}</div>`;
    })
    .join('');

  // Fleets: what each is doing, plus its number-key group.
  const groupOf = id => Object.keys(G.groups || {}).find(k => G.groups[k] == id);
  const fleets = G.fl
    .filter(f => f.o == 0)
    .map(f => {
      const doing = fleetDoing(f);
      const g = groupOf(f.id);
      const sel = G.focus == 'fleet' && G.fsel == f.id;
      return `<div class="ol-row ${sel ? 'sel' : ''}" data-a=olf data-v=${f.id} title="${esc(fname(f))}: ${desc(f)} (double-click to centre)">` +
        `<span style="color:var(--p0)">▲</span><span class=nm>${esc(fname(f))}</span><span class=mu>${doing}</span>${g ? `<kbd>${g}</kbd>` : ''}</div>`;
    })
    .join('');

  s +=
    '<div class=ol-lists>' +
    `<div class=ol-h><span>Worlds</span>${emptyQueues().length ? `<button class=ol-nextq data-a=nextq title="Next world with an empty production queue (Q)">${emptyQueues().length} empty \u2192</button>` : `<span>${own.length}</span>`}</div>${worlds || '<p class=mu>No worlds.</p>'}` +
    `<div class=ol-h><span>Fleets</span><span>${G.fl.filter(f => f.o == 0).length}</span></div>${fleets || '<p class=mu>No fleets.</p>'}` +
    '</div>' +
    '<div class=ol-drawers>' +
    DRAWERS.map(([k, l, t, key]) => `<button data-a=drawer data-v=${k} class="${G.drawer == k ? 'on' : ''}" title="${t} (${key})">${l}</button>`).join('') +
    '</div>';
  return s;
}

// ---------- Map toolbar and layers ----------

function toolsPanel() {
  const b = (a, l, t, on, v = '') => `<button data-a=${a} ${v ? `data-v=${v}` : ''} title="${t}" class="${on ? 'on' : ''}">${l}</button>`;
  return b('zi', '+', 'Zoom in') + b('zo', '−', 'Zoom out') + b('zf', 'Fit', 'Show the whole galaxy') +
    b('zc', 'Centre', 'Centre on the selection (F)') + b('lyo', 'Layers', 'Map layers', G.lyo) +
    '<span class=tools-gap></span>' +
    b('tool', 'Measure', 'Measure: click two points for the distance and travel time (M)', G.tool == 'measure', 'measure') +
    b('tool', 'Line', 'Draw a line: click its two ends', G.tool == 'line', 'line') +
    b('tool', 'Circle', 'Draw a circle: click its centre, then its edge', G.tool == 'circle', 'circle') +
    ((G.marks || []).length ? b('clearmarks', 'Clear', 'Remove your lines and circles') : '');
}

function layerMenu() {
  if (!G.lyo) return '';
  const layers = [
    ['scan', 'Scanner range of the selection'],
    ['scov', 'Scan coverage (intel)'],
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

// ---------- Right panel: drawer, or the selection's context panel ----------

// Whose thing the right panel shows (for its colour): 0 = yours, 1 / 2 = a rival, -1 =
// unclaimed or unknown, null = a drawer or nothing.
function rightOwner() {
  if (drawerDef()) return null;
  const f = G.focus == 'fleet' && G.fl.find(x => x.id == G.fsel);
  if (f) return f.o;
  const p = G.focus != 'none' && G.pl[G.sel];
  if (!p) return null;
  return p.o == 0 ? 0 : p.k && p.k.o >= 0 ? p.k.o : -1;
}

function rightPanel() {
  const d = drawerDef();
  if (d) {
    return `<div class=rp-head><b>${d[2]}</b><button data-a=drawer data-v=${d[0]} title="Close (Esc)">×</button></div>` +
      `<div class=rp-body id=rbody>${d[4]()}</div>`;
  }
  const f = G.focus == 'fleet' && G.fl.find(x => x.id == G.fsel && (x.o == 0 || detFleet(x) > 0));
  if (f) return fleetPanel(f);
  const p = G.focus != 'none' && G.pl[G.sel];
  return p ? worldPanel(p) : '';
}

const tabsBar = (kind, opts) =>
  '<div class=ctabs>' +
  opts.map(([k, l]) => `<button data-a=ctab data-k=${kind} data-v=${k} class="${ctab(kind) == k ? 'on' : ''}">${l}</button>`).join('') +
  '</div>';
const closeX = '<button data-a=selx class=x title="Deselect (Esc)">×</button>';
const kv = (k, v) => `<div class=kv><span>${k}</span><span>${v}</span></div>`;
const sec = t => `<div class=sec>${t}</div>`;

// ----- Worlds -----

function worldPanel(p) {
  const k = p.k;
  const own = p.o == 0;
  const owner = own ? 0 : k && k.o >= 0 ? k.o : -1;
  const colour = owner >= 0 ? `var(${COL[owner]})` : 'var(--un)';
  let s =
    `<div class=rp-head><span class=dot style="background:${colour}"></span><b>${p.n}</b>${worldTag(p)}${closeX}</div>` +
    '<div class=rp-sub>';
  if (own) {
    s += `<span class=sis>${statIcon('pop', R0(p.pop) + 'k')}${statIcon('goods', `<span class=r0>${res(p)}</span>`)}${statIcon('min', cf(stockOf(p), 1, Math.floor), p.pool != null ? 'shared starport pool' : '')}</span>`;
  } else {
    const who = owner > 0 ? `<span style="color:var(${COL[owner]})">${NAMEP[owner]}</span>` : k ? 'Unclaimed' : 'Not scanned yet';
    const pop = owner > 0 && k.pop != null ? ` · pop ${k.approx ? 'about ' : ''}${k.pop}k` : '';
    s += who + pop + (k ? ` · ${colonyInfo(p)}` : '');
  }
  s += '</div>' + battleLinks(G.bat.filter(b => b.t == G.turn && b.planet == p.id));
  const nHere = G.fl.filter(x => x.at == p.id && !moving(x) && (x.o == 0 || detFleet(x) > 0)).length;
  const tabs = own
    ? [['over', 'Overview'], ['prod', 'Production'], ['fleets', `Fleets (${nHere})`], ['plan', 'Plan']]
    : [['over', 'Overview'], ['fleets', `Fleets (${nHere})`]];
  if (!tabs.some(t => t[0] == ctab('planet'))) G.ctab.planet = 'over';
  s += tabsBar('planet', tabs);
  const body = { over: worldOverview, prod: worldProduction, fleets: planetFleets, plan: planEditor }[ctab('planet')](p);
  return s + `<div class=rp-body id=rbody>${body}</div>`;
}

// World p's type, e.g. "Iron (dense metal core: the best metals)".
const worldTypeText = p => {
  const W = WORLD_TYPES[p.wt];
  return W ? `<b>${W.n}</b> <span class=mu>${W.d}</span>` : '<span class=mu>unknown</span>';
};
// Your world p's starport, and the pool it's in.
function portText(p) {
  if (!p.port) return `<span class=mu title="Build one (Production tab) to share minerals with your other starport worlds in this patch of territory">none · minerals stay here</span>`;
  const L = p.pool != null && G.pools[p.pool];
  if (!L) return '<span title="No other starport world in this patch of your territory yet">built <span class=mu>· not pooled yet</span></span>';
  return `built <span class=mu>· pooled with ${L.ids.length - 1} other world${L.ids.length > 2 ? 's' : ''}</span>`;
}

function worldOverview(p) {
  const h = hab(0, p);
  const kh = p.o == 0 ? 2 : (p.k && p.k.h) || 0;
  let s = '';
  if (p.o == 0) {
    const sim = qsim(p);
    const next = p.q.length
      ? `${p.q[0].l} ${sim[0].pop ? '<span class=bd>(waiting for colonists)</span>' : sim[0].t ? `(${sim[0].t}mo)` : '<span class=bd>(stalled)</span>'}` + (p.q.length > 1 ? ` <span class=mu>+${p.q.length - 1} more</span>` : '')
      : '<span class=bd>queue empty</span>';
    const rf = refine(p);
    const gain = mined(p);
    const D = defStr(G.P[0]);
    s +=
      sec('People and output') +
      kv(iconLabel('pop', 'Population'), `${R0(p.pop)}k <span class=mu>/ ${cap(p)}k</span>`) +
      kv(iconLabel('goods', 'Goods'), `<span class=r0>${res(p)}</span> / month` + (rf.goods >= 0.5 ? ` <span class=mu>(${R0(rf.goods)} refined)</span>` : '')) +
      kv(iconLabel('fac', 'Factories'), idleText(p.fac, slots(p))) +
      kv(iconLabel('mine', 'Mines'), idleText(p.mn, slots(p))) +
      kv('Building', next) +
      (p.spare >= 1 ? kv('To research', `${Math.floor(p.spare)} unused goods last month`) : '') +
      sec(`Minerals <span class=mu>(${p.pool != null ? 'pool' : 'stock'} · mined here per month)</span>`) +
      kv('World type', worldTypeText(p)) +
      RES.slice(1).map((n, k) => kv(`<span class=r${k + 1}>${n}</span>`, `${Math.floor(stockOf(p)[k])} <span class=mu>${(gain[k] - rf.take[k]) >= 0 ? '+' : ''}${(gain[k] - rf.take[k]).toFixed(1)} · ${R0(p.c[k])}% conc.</span>`)).join('') +
      kv(iconLabel('port', 'Starport'), portText(p)) +
      sec('Defense') +
      kv(iconLabel('def', 'Defenses'), `${p.def || 0} <span class=mu>/ ${defCap(p)} · ${defTier(G.P[0]).n}</span>`) +
      kv('Attack / armor', `${R0((p.def || 0) * D.atk)} / ${R0((p.def || 0) * D.hp)}`) +
      sec('Scanner') +
      kv(iconLabel('scan', `Level ${p.sc || 1} <span class=mu>${SCN[p.sc || 1].n}</span>`, `level ${p.sc || 1}, ${SCN[p.sc || 1].n}`), `detect <b class=detect>${R0(psr(p))} ly</b> · identify <b class=identify>${R0(psr(p) * scanShare(p))} ly</b>`);
  } else {
    const k = p.k;
    s += sec('What you know');
    if (!k) s += '<p class=mu>Not scanned yet. Send a scout.</p>';
    else {
      s += kv('Owner', k.o < 0 ? 'Unclaimed' : `<span style="color:var(${COL[k.o]})">${NAMEP[k.o]}</span>`);
      if (k.o >= 0) s += kv('Population', k.pop != null ? `${k.approx ? 'about ' : ''}${k.pop}k` : '<span class=mu>unknown (scan it closer)</span>');
      s += kv('Last seen', dateText(k.t));
    }
    s += intelList(G.pi[p.id]);
  }
  s += sec('World');
  if (kh == 2) {
    s += kv('Habitability', `<b style="color:var(${h ? '--ok' : '--bad'})">${h}%</b>`) +
      (p.o != 0 ? kv('World type', worldTypeText(p)) : '') + // your own worlds show it under Minerals
      kv(`Minerals <span class=mu>(${MINERALS})</span>`, cf(p.c, 1, Math.round));
  } else if (kh == 1) {
    const [band, col] = habBand(h);
    s += kv('Habitability', `looks <b style="color:var(${col})">${band}</b> <span class=mu>(not surveyed)</span>`) + kv('World type', worldTypeText(p));
  } else s += kv('Habitability', '<span class=mu>unknown</span>');
  const near = G.pl.filter(x => x != p).sort((a, b) => dist(a, p) - dist(b, p)).slice(0, 4);
  s += kv('Nearest', near.map(x => `${wlink(x)} <span class=mu>${R0(dist(x, p))}</span>`).join(' · '));
  return s;
}

// Production: the catalogue (what you can add) beside the queue. Neither moves as you click:
// catalogue rows stay put, and new items go to the bottom of the queue.
function worldProduction(p) {
  const P = G.P[0];
  const n = t => p.q.filter(i => i.t == t).length;
  const best = bestScanner(P);
  const row = (attrs, label, right, title, dim) =>
    `<div class="cat ${dim ? 'dim' : ''}" ${attrs} title="${title}"><span class=nm>${label}</span><span class=mu>${right}</span></div>`;
  let cat =
    '<div class=cat-h>Buildings</div>' +
    row('data-a=aq data-v=fac', svgIcon('fac') + ' Factory', `${p.fac + n('fac')}/${slots(p)}`, `Factory: ${FAC_COST.join('/')} (Shift-click: 5)`, p.fac + n('fac') >= slots(p)) +
    row('data-a=aq data-v=mine', svgIcon('mine') + ' Mine', `${p.mn + n('mine')}/${slots(p)}`, `Mine: ${MINE_COST.join('/')} (Shift-click: 5)`, p.mn + n('mine') >= slots(p)) +
    row('data-a=aq data-v=def', svgIcon('def') + ' Defense', `${(p.def || 0) + n('def')}/${defCap(p)}`, `${defTier(P).n}: ${DEF_COST.join('/')} (Shift-click: 5)`, (p.def || 0) + n('def') >= defCap(p)) +
    (best > (p.sc || 1) && !n('scan')
      ? row(`data-a=aq data-v=scan data-i=${best}`, svgIcon('scan') + ` ${SCN[best].n} scanner`, `${SCN[best].r} ly`, `Upgrade scanner: ${SCN[best].c.join('/')}`)
      : row('', svgIcon('scan') + ' Scanner', n('scan') ? 'queued' : 'best built', 'Already has the best scanner your tech allows', true)) +
    (!p.port && !n('port')
      ? row('data-a=aq data-v=port', svgIcon('port') + ' Starport', PORT_COST.join('/'), 'Starport: shares this world\u2019s minerals with your other starport worlds in the same patch of territory')
      : row('', svgIcon('port') + ' Starport', p.port ? 'built' : 'queued', p.port ? 'This world has a starport' : 'A starport is queued here', true));
  const ships = activeDesigns();
  const shipRow = ([i, d]) => {
    const cp = shipCP(P, d);
    return `<div class=cat data-a=aq data-v=ship data-i=${i} title="${esc(designTip(P, d))} — cost ${ds(P, d).cost.map(Math.ceil).join('/')} (Shift-click: 5)">` +
      `<span class=nm>${icon(d, 2, P)} ${d.n}</span><span class=mu>${cp ? cp + ' CP' : ''}</span>` +
      `<button class=star data-a=fav data-v=${i} title="${d.fav ? 'Unpin from favourites' : 'Pin to favourites'}">${d.fav ? '★' : '☆'}</button></div>`;
  };
  const favs = ships.filter(([, d]) => d.fav);
  if (favs.length) cat += '<div class=cat-h>★ Favourites</div>' + favs.map(shipRow).join('');
  cat += '<div class=cat-h>Ships</div>' + ships.filter(([, d]) => !d.fav).map(shipRow).join('');

  const sim = qsim(p);
  const queue =
    p.q
      .map((it, i) => {
        const z = sim[i];
        const full = it.full || it.rem;
        const total = full.reduce((a, v) => a + v, 0) || 1;
        const paid = 1 - it.rem.reduce((a, v) => a + v, 0) / total;
        const eta = z.pop ? '<span class=bd>colonists</span>' : z.t ? `${z.t}mo` : '<span class=bd>stalled</span>';
        const tip = z.lim.some(Boolean) ? `Waiting on ${z.lim.map((v, k) => (v ? RES_SHORT[k] : '')).filter(Boolean).join(', ')}` : '';
        return (
          `<div class="q ${i == G.flashRow ? 'flash-row' : ''}" draggable=true data-qi=${i} title="${tip}">` +
          '<span class="grip mu">⋮⋮</span>' +
          `<div class=nm>${it.t == 'ship' ? icon(P.ds[it.d], 2, P) + ' ' : STAT_ICONS[it.t] ? svgIcon(it.t) + ' ' : ''}${it.l}<div class=pb><i style="width:${R0(paid * 100)}%"></i></div></div>` +
          `<span class=mu>${eta}</span><button class=x data-a=dq data-v=${i} title="Remove">×</button></div>`
        );
      })
      .join('') || '<p class=mu>Empty. Click something on the left to add it.</p>';
  const a = Math.floor(res(p) * (1 - P.pct / 100));
  // How long until the whole queue is built (the last item's finish time).
  const last = sim[sim.length - 1];
  const allDone = !p.q.length ? '' : sim.every(z => z.t && !z.pop) ? ` · done in ${last.t}mo` : ' · some held up';
  return (
    '<div class=prod2>' +
    `<div class=cat-col>${cat}</div>` +
    '<div class=q-col>' +
    `<div class=q-h><span>Queue${p.plan && p.plan.on ? ' · auto-build' : ''}${allDone}</span>${p.q.length ? '<button data-a=qclear class=link>Clear</button>' : ''}</div>` +
    queue +
    `<div class="notice-slot ${G.notice ? 'bd' : 'mu'}">${G.notice || `${a} goods a month for production · drag to reorder`}</div>` +
    '</div></div>'
  );
}

// ----- Fleets -----

function fleetPanel(f) {
  const own = f.o == 0;
  const t = fs(f);
  const P = G.P[f.o];
  const full = own || detFleet(f) == 2;
  let s =
    // Your fleet's name: click the pencil (or double-click the name) to rename it in place.
    `<div class=rp-head><span style="color:var(${COL[f.o]})">▲</span>` +
    (own && G.fren == f.id
      ? `<input type=text id=fn class=fn-edit value="${fname(f)}" maxlength=24 aria-label="Fleet name">`
      : `<b ${own ? 'data-a=fren title="Click to rename" class=fn-name' : ''}>${own ? fleetNameLinks(f) : NAMEP[f.o] + ' fleet'}</b>` +
        (own ? '<button class=ren data-a=fren title="Rename this fleet">\u270e</button>' : '')) +
    `${closeX}</div>` +
    `<div class=rp-sub>${whereLinks(f)}${own && moving(f) ? ` · ${R0(dist(f, target(f)))} ly, ${Math.ceil(dist(f, target(f)) / t.spd)}mo` : ''}</div>`;
  if (own) s += battleLinks(G.bat.filter(b => b.t == G.turn && b.sides.some(x => x.o == 0 && x.fids.includes(f.id))));
  if (full) {
    // The fleet's main figures as icons (tooltips explain each).
    const dmg = t.hpMax > t.hp + 0.5;
    s += '<div class="sis fsum">' +
      statIcon('ships', t.n) +
      statIcon('spd', t.spd + ' ly') +
      statIcon('atk', R0(t.atk)) +
      statIcon('arm', R0(t.hp) + (dmg ? `<span class=bd>/${R0(t.hpMax)}</span>` : ''), dmg ? 'damaged; repaired at your worlds' : '') +
      (own ? statIcon('fscan', `<b class=detect>${R0(fleetScan(f))}</b>/<b class=identify>${R0(fleetScan(f) * detailShare(P))}</b> ly`, `scanning ${f.scan}ly`) : '') +
      statIcon('cp', Object.entries(f.sh).reduce((a, [d, n]) => a + shipCP(P, P.ds[d]) * n, 0), 'used by this fleet') +
      '</div>';
  }
  if (!own) {
    let b = `<p class=mu>${spottedText(f)}</p>`;
    b += full ? `<p>${desc(f)}</p>` + statGrid(shipStats(t, P, f)) : `<p>${shipCountText(f)}, ship types unknown.</p>`;
    return s + `<div class=rp-body id=rbody>${b}${intelList(G.fi[f.id])}</div>`;
  }
  s += tabsBar('fleet', [['orders', 'Orders'], ['ships', `Ships (${t.n})`], ['stats', 'Stats']]);
  const body = { orders: () => fleetOrders(f, t), ships: () => fleetShips(f), stats: () => statGrid(shipStats(t, P, f)) }[ctab('fleet')]();
  return s + `<div class=rp-body id=rbody>${body}</div>`;
}

// Your fleet's ships: rename, a row per class (with how many to split off), split, scrap and merge.
function fleetShips(f) {
  const P = G.P[0];
  const t = fs(f);
  const canSplit = !moving(f);
  let s = Object.entries(f.sh)
    .filter(e => e[1] > 0)
    .map(([d, n]) => {
      const u = ds(P, P.ds[d]);
      const dmg = dmgOf(f, d) / (u.hp * n);
      const pick = canSplit ? `<label class=mu>split <input type=number class=spl data-d=${d} min=0 max=${n} value=0 style="width:3.2em"></label>` : '';
      return `<div class=row><span><span class=dlink data-a=dlink data-v=${d} title="${esc(designTip(P, P.ds[d]))}
(click to open the blueprint)">${icon(P.ds[d], 3, P)} ${n}× ${P.ds[d].n}</span>${dmg > 0.005 ? ` <span class=bd>${R0(dmg * 100)}% dmg</span>` : ''}</span>${pick}</div>`;
    })
    .join('');
  if (canSplit) {
    s += '<p><button data-a=split>Split off selected</button><button data-a=scrapsel>Scrap selected</button></p>';
    // Split every ship into its own fleet; asks for a second click first.
    if (t.n > 1) {
      s += G.confirmSplit == f.id
        ? `<p><span class=bd>Split into ${t.n} separate fleets?</span> <button data-a=splitall class=on>Yes, split</button><button data-a=splitno>Cancel</button></p>`
        : '<p><button data-a=splitall>Split into single ships\u2026</button></p>';
    }
    const mates = G.fl.filter(g => g.o == 0 && g != f && samePlace(f, g));
    if (mates.length) {
      s += sec('Here with this fleet') +
        mates.map(g => `<div class=row><span>${esc(fname(g))} <span class=mu>${desc(g)}</span></span><button data-a=merge data-v=${g.id}>Merge in</button></div>`).join('');
    }
  } else s += '<p class=mu>Stop the fleet to split or merge it.</p>';
  return s;
}

// ---------- Status line (bottom) ----------

// Describe what's under the cursor (G.mouse, in ly): the world or fleet there, its distance
// from your selection (and travel time for a selected fleet), the coordinates and the zoom.
function statusLine() {
  const zoom = `<span class=mu style="margin-left:auto">Zoom ${(G.z || 1).toFixed(1)}×</span>`;
  if (!G.mouse) return zoom; // kept at the right, where it sits with the cursor's coordinates
  const m = G.mouse;
  const parts = [];
  const p = G.pl.find(q => dist(q, m) * G.sc < 9);
  if (p) {
    const k = p.k;
    const owner = p.o == 0 ? 'yours' : k && k.o > 0 ? NAMEP[k.o] : k ? 'unclaimed' : 'unknown';
    const h = p.o == 0 || (k && k.h == 2) ? `${hab(0, p)}% habitable` : k && k.h == 1 ? `looks ${habBand(hab(0, p))[0]}` : '';
    parts.push(`<b>${p.n}</b> · ${owner}${h ? ' · ' + h : ''}`);
  }
  const at = p || m;
  const f = G.focus == 'fleet' && G.fl.find(x => x.id == G.fsel && x.o == 0);
  const sel = f || (G.focus != 'none' && G.pl[G.sel]);
  if (sel && sel != p) {
    const d = dist(sel, at);
    parts.push(`${R0(d)} ly from ${f ? esc(fname(f)) : sel.n}${f ? ` · ${Math.ceil(d / fs(f).spd)} months` : ''}`);
  }
  parts.push(`<span class=mu style="margin-left:auto">x ${R0(m.x)} · y ${R0(m.y)} ly</span>`, zoom.replace(' style="margin-left:auto"', ''));
  return parts.join('<span class=sep></span>');
}
const updateStatus = () => {
  const el = $('#status');
  if (el && G) el.innerHTML = statusLine();
};

// ---------- Context menu (right-click on a world when no fleet of yours is selected) ----------

function showMenu(cx, cy, p) {
  let m = $('#cmenu');
  if (!m) {
    m = document.createElement('div');
    m.id = 'cmenu';
    m.className = 'panel';
    document.body.appendChild(m);
  }
  const item = (a, l, key) => `<div data-a=${a} data-v=${p.id}>${l}${key ? `<kbd>${key}</kbd>` : ''}</div>`;
  // Send one of your idle fleets here (the nearest few, with travel time).
  const send = idleFleets()
    .filter(f => f.at != p.id)
    .sort((a, b) => dist(a, p) - dist(b, p))
    .slice(0, 4)
    .map(f => `<div data-a=sendhere data-v=${p.id} data-i=${f.id}>Send ${esc(fname(f))} <span class=mu>${Math.ceil(dist(f, p) / fs(f).spd)}mo</span></div>`)
    .join('');
  m.innerHTML =
    `<div class=mu style="padding:4px 12px;font-size:12px">${p.n}${G.rally == p.id ? ' \u00b7 rally point' : ''}</div>` +
    item('wsel', 'Select') +
    (p.o == 0 ? item('wprod', 'Production', 'P') : '') +
    item('wcentre', 'Centre map', 'F') +
    (p.o == 0 ? (G.rally == p.id ? item('rally', 'Clear rally point') : item('rally', 'Set as rally point')) : '') +
    (send ? '<div class=cm-sep></div>' + send : '');
  m.style.display = 'block';
  m.style.left = Math.min(innerWidth - m.offsetWidth - 6, cx) + 'px';
  m.style.top = Math.min(innerHeight - m.offsetHeight - 6, cy) + 'px';
}
const hideMenu = () => {
  const m = $('#cmenu');
  if (m) m.style.display = 'none';
};

// ---------- Production queue drag-to-reorder ----------

document.addEventListener('dragstart', e => {
  const r = e.target.closest && e.target.closest('.q[data-qi]');
  if (!r) return;
  G.dragQ = +r.dataset.qi;
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', r.dataset.qi);
  r.classList.add('dragging');
});
document.addEventListener('dragover', e => {
  if (G && G.dragQ != null && e.target.closest('.q[data-qi]')) e.preventDefault();
});
document.addEventListener('drop', e => {
  const r = e.target.closest && e.target.closest('.q[data-qi]');
  if (!G || G.dragQ == null || !r) return;
  e.preventDefault();
  const p = G.pl[G.sel];
  const from = G.dragQ;
  const to = +r.dataset.qi;
  G.dragQ = null;
  if (!p || from == to) return render();
  const [it] = p.q.splice(from, 1);
  p.q.splice(to, 0, it);
  G.flashRow = to;
  render();
});
document.addEventListener('dragend', () => {
  if (G) G.dragQ = null;
});

// Double-clicking a world or fleet in the outliner also centres the map on it.
document.addEventListener('dblclick', e => {
  const r = e.target.closest && e.target.closest('.ol-row');
  if (!r || !G) return;
  const t = r.dataset.a == 'olw' ? G.pl[+r.dataset.v] : G.fl.find(f => f.id == +r.dataset.v);
  if (!t) return;
  Object.assign(G, { cx: t.x, cy: t.y, z: Math.max(G.z || 1, 2.5) });
  render();
});
