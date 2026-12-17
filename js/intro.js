// Start screens: the title (with a slowly turning galaxy), game setup, saved games and
// instructions. They're shown in the #ov overlay; INTRO.screen says which one.

const INTRO = { screen: 'title', race: 0, name: '', rivals: DEFAULT_RIVALS, shape: 'spiral', win: 'half', seed: '', style: DEFAULT_SHIP_STYLE, diff: 'normal' };

// Pace multipliers picked on the setup screen (kept between games).
const PACE_PICK = { ...SPEED_DEFAULT };

// The rest of the size line after the star count box, e.g. "stars, 1600 x 1060 ly. Hold 36 to win."
const galaxySizeText = () => {
  setVictory(INTRO.win);
  return `stars, ${GW} x ${GH} ly.${isFinite(WIN) ? ` Hold ${WIN} to win.` : ''}`;
};

// Show a start screen ('title', 'setup', 'saves' or 'help'); with no argument, the current one.
function intro(screen) {
  if (screen) INTRO.screen = screen;
  if (G) G.menu = false;
  $('#rp').style.display = 'none';
  $('#ov').style.display = 'block';
  const back = '<p><button data-a=intro data-v=title>← Back</button></p>';
  const screens = { title: introTitle, setup: introSetup, saves: introSaves, help: introHelp };
  $('#ov').innerHTML = '<div>' + (screens[INTRO.screen] || introTitle)(back) + '</div>';
  $('#ov').scrollTop = 0;
  if (INTRO.screen == 'title') startPreview();
}

// Clicks on the start screens. Returns true if it handled the click.
function introAction(a, v) {
  if (a == 'intro') intro(v);
  else if (a == 'pickrace') {
    INTRO.race = +v;
    intro();
  } else if (a == 'pickstyle') {
    INTRO.style = v;
    intro();
  } else if (a == 'startgame') {
    newGame(INTRO.race, PACE_PICK, INTRO.name.trim(), { rivals: INTRO.rivals, shape: INTRO.shape, win: INTRO.win, seed: INTRO.seed, style: INTRO.style, diff: INTRO.diff });
  }
  else if (a == 'continue') {
    const latest = saveIndex()[0];
    if (latest) loadGame(latest.name);
  } else return false;
  return true;
}

// ---------- Title ----------

function introTitle() {
  const latest = saveIndex()[0];
  return (
    `<h1 class=title>Controlled Spiral <span class=build>Build ${BUILD}</span></h1>` +
    '<div class=galframe><canvas id=galprev></canvas></div>' +
    '<div class=title-acts>' +
    (latest ? `<button data-a=continue class=on title="Load ${esc(latest.name)}">Continue <span class=sub>${esc(latest.name)}, ${dateText(latest.turn)}</span></button>` : '') +
    `<button data-a=intro data-v=setup class="${latest ? '' : 'on'}">New game</button>` +
    '<button data-a=intro data-v=saves>Saved games</button>' +
    '<button data-a=intro data-v=help>Instructions</button>' +
    '</div>' +
    '<p class=devnote>\u26a0 Development build: the game is still changing, and saved games may stop working or be lost in a later build.</p>'
  );
}

// The title screen's galaxy: drawn once face-on into a large sprite, then shown tilted and
// turning slowly. It uses the same shapes as the game (see makeGal and shapePoint): a random
// one, or the one last picked on the setup screen. Layers, back to front: a haze along the
// arms (or ring, bar, clumps), dark dust lanes on the inner edge of each arm, thousands of stars
// (blue-white in the arms, warmer in the middle), pink star-forming regions, and a bright
// bulge drawn separately so it stays round. No worlds.
let PREVIEW = null;
// How flat the disc looks: sin(viewing angle above its plane). 0.36 is about 21 degrees, a
// fairly edge-on view (0.5 would be 30 degrees, 1 face-on).
const PREVIEW_FLATTEN = 0.36;
// Shapes the title screen picks from at random (clusters isn't a real kind of galaxy).
const TITLE_SHAPES = ['spiral', 'spiral3', 'spiral4', 'barred', 'flocculent', 'lenticular', 'elliptical', 'ring', 'irregular', 'interacting'];
// How each shape looks on the title screen: bulge size (0 = none), a faint halo around it,
// glow in the middle, and whether it has pink star-forming regions (old, smooth galaxies don't).
const PREVIEW_LOOK = {
  spiral3: { glow: 0.7 }, spiral4: { glow: 0.7 },
  barred: { bulge: 0.4, glow: 0.4 }, flocculent: { bulge: 0.8 }, interacting: { bulge: 0.75 },
  lenticular: { bulge: 1.5, glow: 1.3, knots: false },
  elliptical: { bulge: 1.4, halo: 2.8, glow: 0.4, knots: false },
  ring: { bulge: 0.45, glow: 0.25 },
  irregular: { bulge: 0, glow: 0.2 },
};
function galaxyPreviewSprite(M) {
  const S = 900;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  g.translate(S / 2, S / 2);
  const rMax = S / 2 - 24;
  const rnd = Math.random;
  const noise = () => rnd() + rnd() + rnd() - 1.5; // roughly bell-shaped, -1.5..1.5
  const look = { bulge: 1, glow: 1, knots: true, ...PREVIEW_LOOK[M.shape] };
  const sample = () => {
    const p = shapePoint(M, rnd);
    return { ...p, x: p.x * rMax, y: p.y * rMax };
  };
  // A sample from the galaxy's structure (not its bulge or smooth disc), if it has any.
  const lumpy = () => {
    for (let i = 0; i < 30; i++) {
      const p = sample();
      if (p.part != 'bulge' && p.part != 'disc') return p;
    }
    return null;
  };
  const blob = (x, y, r, col, a) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(${col},${a})`);
    gr.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  };
  const S0 = M.shift || { x: 0, y: 0 };
  const cx = S0.x * rMax;
  const cy = S0.y * rMax;

  // Haze: warm near the core, shading to blue further out, so the structure blends into the bulge.
  g.globalCompositeOperation = 'lighter';
  const warmth = t => {
    const k = Math.min(1, t / 0.45);
    return [255 - 135 * k, 215 - 75 * k, 175 + 80 * k].map(Math.round).join(',');
  };
  for (let i = 0; i < 1000; i++) {
    const p = sample();
    if (p.part == 'bulge') continue;
    const smooth = p.part == 'disc';
    blob(p.x, p.y, 30 + 14 * (1 - p.r), warmth(p.r), smooth ? 0.035 : 0.045);
  }
  // A broad inner glow bridging the bulge and the start of the arms.
  for (let i = 0; i < 160 * look.glow; i++) {
    const r = rMax * 0.3 * Math.sqrt(rnd());
    const a = rnd() * Math.PI * 2;
    blob(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 46, '255,215,180', 0.035);
  }
  // Disc glow.
  const gk = Math.min(1, look.glow);
  const disc = g.createRadialGradient(cx, cy, 0, cx, cy, rMax);
  disc.addColorStop(0, `rgba(255,225,185,${0.3 * gk})`);
  disc.addColorStop(0.2, `rgba(255,205,165,${0.16 * gk})`);
  disc.addColorStop(0.45, `rgba(160,150,255,${0.07 * gk})`);
  disc.addColorStop(1, 'rgba(80,90,200,0)');
  g.fillStyle = disc;
  g.fillRect(-rMax, -rMax, rMax * 2, rMax * 2);

  // Dust lanes: darken a thin band just inside each arm.
  const arms = armCount(M);
  if (arms) {
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 700; i++) {
      const t = 0.08 + rnd() * 0.8;
      const [x, y] = armXY(M, i % arms, t, -0.03, -0.06 + noise() * 0.03);
      blob(x * rMax, y * rMax, 9 + 6 * t, '0,0,0', 0.09);
    }
  }

  // Stars (the bulge's are in its own sprite).
  g.globalCompositeOperation = 'lighter';
  const star = (x, y, size, col, a) => {
    g.fillStyle = `rgba(${col},${a})`;
    g.fillRect(x - size / 2, y - size / 2, size, size);
  };
  for (let i = 0; i < 7400; i++) {
    const p = sample();
    if (p.part == 'bulge') continue;
    if (p.part == 'disc') {
      star(p.x, p.y, 0.6 + rnd() * 0.6, '200,205,240', 0.12 + rnd() * 0.3);
      continue;
    }
    const bright = rnd() < 0.06;
    const col = p.part == 'bar' || p.part == 'companion' ? '255,228,190' : rnd() < 0.8 ? '205,215,255' : '255,240,220';
    star(p.x, p.y, bright ? 1.8 : 0.6 + rnd() * 0.8, col, bright ? 0.9 : 0.25 + rnd() * 0.5);
  }
  // A thin scattering of disc stars between the arms.
  if (arms) {
    for (let i = 0; i < 1500; i++) {
      const r = rMax * (M.main || 1) * Math.pow(rnd(), 0.6);
      const a = rnd() * Math.PI * 2;
      star(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 0.6 + rnd() * 0.6, '200,205,240', 0.12 + rnd() * 0.3);
    }
  }
  // Star-forming regions: small pink knots along the arms (or ring, or clumps).
  if (look.knots) {
    for (let i = 0; i < 60; i++) {
      const p = lumpy();
      if (p && p.r > 0.15) blob(p.x, p.y, 4 + rnd() * 5, '255,120,175', 0.35);
    }
  }
  return cv;
}

// The central bulge, drawn separately so it stays rounded (a bulge is a ball of stars, so it
// doesn't flatten like the disc when the galaxy is tilted): a warm glow, dense warm stars and a
// bright core, fading softly into the disc.
function bulgeSprite() {
  const S = 360;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  g.translate(S / 2, S / 2);
  g.globalCompositeOperation = 'lighter';
  const glow = (r, stops) => {
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, r);
    stops.forEach(([o, c]) => gr.addColorStop(o, c));
    g.fillStyle = gr;
    g.fillRect(-r, -r, r * 2, r * 2);
  };
  glow(S / 2, [[0, 'rgba(255,225,185,0.55)'], [0.25, 'rgba(255,210,170,0.25)'], [0.6, 'rgba(255,200,165,0.07)'], [1, 'rgba(255,200,165,0)']]);
  const noise = () => Math.random() + Math.random() + Math.random() - 1.5;
  for (let i = 0; i < 1800; i++) {
    const r = (S / 2) * 0.45 * Math.abs(noise()) * 0.75;
    const a = Math.random() * Math.PI * 2;
    g.fillStyle = `rgba(255,232,195,${(0.25 + Math.random() * 0.5).toFixed(2)})`;
    const size = 0.7 + Math.random() * 0.7;
    g.fillRect(Math.cos(a) * r, Math.sin(a) * r, size, size);
  }
  glow(S * 0.12, [[0, 'rgba(255,250,240,0.95)'], [1, 'rgba(255,240,215,0)']]);
  return cv;
}

function startPreview() {
  // The galaxy shown: the shape picked on the setup screen (if any), otherwise a random one.
  const want = INTRO.shapePicked && TITLE_SHAPES.includes(INTRO.shape) ? INTRO.shape : PREVIEW ? PREVIEW.M.shape : TITLE_SHAPES[Math.floor(Math.random() * TITLE_SHAPES.length)];
  if (!PREVIEW) {
    // A fixed starfield to sit behind it.
    const stars = document.createElement('canvas');
    stars.width = stars.height = 1024;
    const sg = stars.getContext('2d');
    for (let i = 0; i < 600; i++) {
      sg.globalAlpha = 0.1 + Math.random() * 0.45;
      sg.fillStyle = Math.random() < 0.15 ? '#ffe9c8' : '#c8d0ff';
      const s = Math.random() < 0.88 ? 1 : 1.6;
      sg.fillRect(Math.random() * 1024, Math.random() * 1024, s, s);
    }
    PREVIEW = { bulge: bulgeSprite(), stars, running: false };
  }
  if (!PREVIEW.M || PREVIEW.M.shape != want) {
    PREVIEW.M = makeGal(want, Math.random);
    PREVIEW.sprite = galaxyPreviewSprite(PREVIEW.M);
  }
  if (PREVIEW.running) return;
  PREVIEW.running = true;
  const frame = now => {
    const cv = $('#galprev');
    // Stop when the title screen isn't showing.
    if (!cv || $('#ov').style.display == 'none') return (PREVIEW.running = false);
    const r = cv.getBoundingClientRect();
    const dpr = devicePixelRatio || 1;
    if (cv.width != Math.round(r.width * dpr)) {
      cv.width = Math.round(r.width * dpr);
      cv.height = Math.round(r.height * dpr);
    }
    const x = cv.getContext('2d');
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.fillStyle = '#000';
    x.fillRect(0, 0, r.width, r.height);
    x.drawImage(PREVIEW.stars, 0, 0);
    x.drawImage(PREVIEW.stars, 1024, 0);
    const size = Math.min(r.width * 0.98, r.height * 2.6);
    x.save();
    x.translate(r.width / 2, r.height / 2);
    x.rotate(-0.26); // the disc's long axis tipped about 15 degrees on screen
    const spin = now / 60000; // turning once a minute
    x.save();
    x.scale(1, PREVIEW_FLATTEN); // the disc, seen at a low angle
    x.rotate(spin);
    x.drawImage(PREVIEW.sprite, -size / 2, -size / 2, size, size);
    x.restore();
    // Bulges, only slightly flattened: where galaxy point (gx, gy) is on screen as the disc turns.
    const M = PREVIEW.M;
    const look = { bulge: 1, ...PREVIEW_LOOK[M.shape] };
    const unit = (size * (900 / 2 - 24)) / 900; // pixels per galaxy radius
    const bulgeAt = (gx, gy, k) => {
      if (!k) return;
      const px = (gx * Math.cos(spin) - gy * Math.sin(spin)) * unit;
      const py = (gx * Math.sin(spin) + gy * Math.cos(spin)) * unit * PREVIEW_FLATTEN;
      const b = size * 0.4 * k;
      const h = b * (M.shape == 'elliptical' ? 0.72 : 0.8);
      x.drawImage(PREVIEW.bulge, px - b / 2, py - h / 2, b, h);
    };
    x.globalCompositeOperation = 'lighter';
    const S0 = M.shift || { x: 0, y: 0 };
    if (look.halo) {
      x.globalAlpha = 0.35;
      bulgeAt(S0.x, S0.y, look.halo);
      x.globalAlpha = 1;
    }
    bulgeAt(S0.x, S0.y, look.bulge);
    if (M.comp) bulgeAt(M.comp.x + S0.x, M.comp.y + S0.y, 0.3); // the companion
    x.globalCompositeOperation = 'source-over';
    x.restore();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

// ---------- Setup game ----------

function introSetup(back) {
  const opt = (id, opts, val) =>
    `<select id=${id}>` + opts.map(([v, l]) => `<option value=${v} ${v == val ? 'selected' : ''}>${l}</option>`).join('') + '</select>';
  const slider = (k, label) =>
    `<p class=mu>${label}: <b id=sp-${k}v>x${PACE_PICK[k]}</b></p>` +
    `<input type=range id=sp-${k} min=0.5 max=8 step=0.5 value=${PACE_PICK[k]} style="width:100%" aria-label="${label}">`;
  return (
    back +
    '<h1>Set up a game</h1>' +
    '<h3>Galaxy</h3>' +
    `<p class=mu>Size: <input type=number id=nsn min=${MIN_STARS} max=${MAX_STARS} value=${NPL} aria-label="Number of stars (${MIN_STARS} to ${MAX_STARS})" title="Type a number from ${MIN_STARS} to ${MAX_STARS}, or use the slider"> <span id=nsv>${galaxySizeText()}</span></p>` +
    `<input type=range id=ns min=${MIN_STARS} max=${MAX_STARS} value=${NPL} style="width:100%" aria-label="Number of stars">` +
    '<div class=setup-opts>' +
    `<label>Shape ${opt('gshape', GALAXY_SHAPES.map(([k, n]) => [k, n]), INTRO.shape)}</label>` +
    `<label>Rivals ${opt('nriv', [...Array(MAX_RIVALS)].map((_, i) => [i + 1, i + 1]), INTRO.rivals)}</label>` +
    `<label>Victory ${opt('gwin', VICTORY.map(v => [v.k, v.n]), INTRO.win)}</label>` +
    `<label title="Easy: rivals produce less and attack later. Hard: they produce more and attack sooner.">Difficulty ${opt('gdiff', DIFFICULTY.map(d => [d.k, d.n]), INTRO.diff)}</label>` +
    `<label title="The same seed and settings make the same galaxy; leave blank for a random one">Seed <input type=text id=gseed maxlength=12 placeholder="random" value="${esc(INTRO.seed)}" style="width:7.5em;text-transform:uppercase"></label>` +
    '</div>' +
    `<p class=mu id=gshapev>${GALAXY_SHAPES.find(s => s[0] == INTRO.shape)[2]}. Eliminating every rival always wins too.</p>` +
    '<details><summary class=mu>Game pace (x1 is the normal, slow pace; raise these to test quickly)</summary>' +
    slider('ship', 'Ship speed') + slider('growth', 'Population growth') + slider('research', 'Research') +
    '</details>' +
    '<h3>Your empire</h3>' +
    `<p><input type=text id=empname maxlength=28 placeholder="${DEFAULT_EMPIRE}" value="${esc(INTRO.name)}" aria-label="Empire name" style="width:100%;max-width:340px"></p>` +
    '<h3>Your race</h3>' +
    '<div class=race-pick><div class=race-list>' +
    RACES.map(
      (r, i) => `<button class="${INTRO.race == i ? 'on' : ''}" data-a=pickrace data-v=${i} aria-pressed=${INTRO.race == i}>${r.n}</button>`
    ).join('') +
    '</div>' +
    `<div class=race-detail><b>${RACES[INTRO.race].n}</b><p>${RACES[INTRO.race].note}</p>${raceTraits(RACES[INTRO.race])}</div>` +
    '</div>' +
    shipStylePicker() +
    `<p class=start-row><button data-a=startgame class=on>Start game as ${RACES[INTRO.race].n}</button></p>`
  );
}

// Ship style picker: a cruiser in each style; under it, every hull in the chosen style.
// Rivals get the other styles.
function shipStylePicker() {
  const fleet = [
    { h: 0, s: ['eng', 'scan'] },
    { h: 3, s: ['eng', 'col', 'col'] },
    { h: 1, s: ['eng', 'beam', 'beam', 'arm'] },
    { h: 2, s: ['ion', 'ion', 'las', 'las', 'las', 'tri'] },
    { h: 4, s: ['fus', 'fus', 'tor', 'tor', 'tor', 'tor', 'neu', 'shd', 'scan'] },
    { h: 5, s: ['warp', 'warp', 'warp', 'plas', 'plas', 'plas', 'plas', 'plas', 'neu', 'dfl', 'scan2', 'cloak'] },
  ];
  const art = (style, d, px) => `<svg width=${px} height=${px} viewBox="0 0 32 32">${shipArt(style, d, px)}</svg>`;
  return (
    '<h3>Ship style</h3>' +
    '<div class=style-pick>' +
    SHIP_STYLES.map(
      ([k, n]) =>
        `<button class="${INTRO.style == k ? 'on' : ''}" data-a=pickstyle data-v=${k} aria-pressed=${INTRO.style == k} title="${n}">` +
        `${art(k, fleet[3], 40)}<span>${n}</span></button>`
    ).join('') +
    '</div>' +
    `<p class="style-fleet mu">${fleet.map(d => `<span title="${HULLS[d.h].n}">${art(INTRO.style, d, 36)}</span>`).join('')}` +
    ' <span>Scout to dreadnought. Rivals use the other styles.</span></p>'
  );
}

// The ways race r differs from the default, as a short list for the setup screen.
function raceTraits(r) {
  const d = RACE_DEFAULTS;
  const pct = (v, base, label, inverse) => {
    if (v == base) return null;
    const up = inverse ? v < base : v > base;
    return `<span style="color:var(${up ? '--ok' : '--bad'})">${label} ${v > base ? '+' : '\u2212'}${Math.round(Math.abs(v / base - 1) * 100)}%</span>`;
  };
  const items = [
    pct(r.rate, d.rate, 'Growth'),
    pct(r.econ, d.econ, 'Goods'),
    pct(r.atk, d.atk, 'Weapons'),
    pct(r.mine, d.mine, 'Mining'),
    pct(r.spd, d.spd, 'Ship speed'),
    pct(r.scanR, d.scanR, 'Scanner range'),
    pct(r.def, d.def, 'Defenses'),
    pct(r.tol, d.tol, 'Habitability penalty', true),
    r.cloak ? `<span style="color:var(--ok)">Stealth +${Math.round(r.cloak * 100)}%</span>` : null,
    ...Object.entries(r.t0).map(([k, v]) => `<span style="color:var(--ok)">Starts at ${FLD[k]} ${v}</span>`),
    r.startDef != d.startDef ? `<span style="color:var(--ok)">${r.startDef} starting defenses</span>` : null,
    r.pop0 != d.pop0 ? `<span style="color:var(--bad)">${r.pop0}k starting people</span>` : null,
    r.homeHab != d.homeHab ? `<span style="color:var(--bad)">Homeworld ${r.homeHab}% habitable</span>` : null,
    r.colShips != d.colShips ? `<span style="color:var(--ok)">${r.colShips} colony ships</span>` : null,
  ].filter(Boolean);
  return items.length ? '<p class=traits>' + items.join(' \u00b7 ') + '</p>' : '';
}

// ---------- Saved games ----------

function introSaves(back) {
  return back + '<h1>Saved games</h1>' + saveList();
}

// ---------- Instructions ----------

// Small illustrations, drawn in the map's style on black.
const ILLO = {
  worlds:
    '<svg viewBox="0 0 220 60" class=illo role=img aria-label="World markers">' +
    '<circle cx=25 cy=26 r=5 fill="#4fd1c5"/><circle cx=25 cy=26 r=8 fill=none stroke="#4fd1c5" stroke-opacity=.4 />' +
    '<circle cx=80 cy=26 r=5 fill="#f6ad55"/>' +
    '<circle cx=135 cy=26 r=5 fill="#58d68d"/>' +
    '<circle cx=190 cy=26 r=5 fill=none stroke="#6b76a8" stroke-width=1.5 />' +
    '<g fill="#8a94c0" font-size=10 text-anchor=middle><text x=25 y=50>yours</text><text x=80 y=50>rival</text><text x=135 y=50>habitable</text><text x=190 y=50>unknown</text></g></svg>',
  scan:
    '<svg viewBox="0 0 220 120" class=illo role=img aria-label="Scanner zones: detect (outer) and identify (inner)">' +
    '<defs><radialGradient id=ig><stop offset="0" stop-color="#9fd3ff" stop-opacity=".12"/><stop offset=".85" stop-color="#9fd3ff" stop-opacity=".08"/><stop offset="1" stop-color="#9fd3ff" stop-opacity=".3"/></radialGradient>' +
    '<radialGradient id=dg><stop offset=".4" stop-color="#4678ff" stop-opacity=".04"/><stop offset=".92" stop-color="#4678ff" stop-opacity=".05"/><stop offset="1" stop-color="#4678ff" stop-opacity=".35"/></radialGradient></defs>' +
    '<circle cx=110 cy=60 r=55 fill="url(#dg)"/><circle cx=110 cy=60 r=24 fill="url(#ig)"/><circle cx=110 cy=60 r=4 fill="#4fd1c5"/></svg>',
  territory:
    '<svg viewBox="0 0 220 90" class=illo role=img aria-label="Territory">' +
    '<path d="M20 45 C20 15 70 10 95 25 C120 35 150 20 175 35 C200 50 190 80 160 78 C130 76 110 70 85 75 C50 82 20 72 20 45 Z" fill="#4fd1c5" fill-opacity=".1" stroke="#4fd1c5" stroke-opacity=".5" stroke-dasharray="2 4"/>' +
    '<circle cx=55 cy=45 r=4 fill="#4fd1c5"/><circle cx=95 cy=45 r=4 fill="#4fd1c5"/><circle cx=160 cy=55 r=4 fill="#4fd1c5"/></svg>',
  fleets:
    '<svg viewBox="0 0 220 70" class=illo role=img aria-label="Fleets and routes">' +
    '<circle cx=40 cy=40 r=5 fill="#4fd1c5"/><polygon points="32,24 36,32 28,32" fill="#4fd1c5"/><text x=18 y=31 font-size=9 fill="#4fd1c5" font-weight=bold>2</text>' +
    '<line x1=40 y1=40 x2=185 y2=35 stroke="#4fd1c5" stroke-dasharray="4 4" stroke-opacity=".9"/>' +
    '<polygon points="0,-5.5 4.5,3.5 -4.5,3.5" fill="#4fd1c5" transform="translate(110 38) rotate(88)"/>' +
    '<circle cx=185 cy=35 r=5 fill=none stroke="#6b76a8" stroke-width=1.5 /><rect x=128 y=46 width=72 height=14 fill="#000" opacity=.75 /><text x=132 y=56 font-size=10 fill="#dfe6ff">75 ly · 3 months</text></svg>',
  combat:
    '<svg viewBox="0 0 220 60" class=illo role=img aria-label="Battle marker on a world">' +
    '<g stroke="#e5604d" stroke-width=2 opacity=.85><line x1=100 y1=20 x2=120 y2=40 /><line x1=120 y1=20 x2=100 y2=40 /></g>' +
    '<circle cx=110 cy=30 r=13 fill=none stroke="#e5604d" stroke-opacity=.55 /><circle cx=110 cy=30 r=5 fill="#f6ad55"/></svg>',
};

function introHelp(back) {
  const sec = (title, body, illo = '') =>
    `<section class=help><div><h3>${title}</h3>${body}</div>${illo ? `<div class=illo-box>${illo}</div>` : ''}</section>`;
  return (
    back +
    '<h1>How to play</h1>' +
    '<p>You lead an empire competing with computer rivals for a galaxy. Each turn is a month: give your orders, then press <b>End month</b>. ' +
    'Every empire’s orders are carried out at the same time, and you receive a report on what happened.</p>' +
    sec(
      'Winning',
      '<p>By default, control half the worlds in the galaxy, or be the last empire left with worlds or colony ships.</p>' +
        '<p>The setup screen sets the galaxy\u2019s size (slider or typed number), shape (spirals with two to four arms, barred, flocculent, lenticular, elliptical, ring, irregular, an interacting pair, or clusters), number of rivals (one to four) and their difficulty, ' +
        'and other ways to win: a different share of the worlds, last empire standing, or the highest score at a set date ' +
        '(score counts worlds, people, tech levels and warships). A <b>seed</b> makes the same galaxy every time with the same settings, ' +
        'so you can replay one or share it; the game menu shows each game\u2019s seed.</p>'
    ) +
    sec(
      'Worlds',
      '<p>Each world suits your race to a different degree: its <b>habitability</b>, which limits how many people can live there. ' +
        'A scanner passing nearby gives you a rough idea of a world’s habitability. ' +
        'For an exact survey, including its minerals, keep a ship in orbit there for a month.</p>' +
        '<p>Each world has a <b>type</b> set by its temperature and gravity, and the type decides its minerals: volcanic, desert and iron worlds are rich in metals, ' +
        'ice worlds and ice giants in light elements, and temperate (terran) worlds have a balanced mix. Noble metals are scarce everywhere, but a few worlds hold rich deposits. ' +
        'Minerals never run out.</p>',
      ILLO.worlds
    ) +
    sec(
      'Economy and production',
      '<p>Your worlds make <b>goods</b> from their population and factories, and their mines produce three minerals: ' +
        '<b>transition metals</b>, <b>noble metals</b> and <b>light elements</b>. ' +
        'Each world builds from its own <b>production queue</b> of factories, mines, defenses, scanners, a starport and ships. ' +
        'Add items on the world’s Production tab; they’re paid for in order from that world’s goods and mineral stockpile. ' +
        'Factories and mines need people to run them, and a world can only man so many defenses for its size; any goods its queue can\u2019t use go to research.</p>' +
        '<p>Factories and mines cost only goods, but ships, defenses and scanners need minerals too: <b>transition metals</b> for hulls, armor and defenses, ' +
        '<b>noble metals</b> for electronics, shields and beam weapons, and <b>light elements</b> for engines, colonists and fuel. ' +
        'An item short of minerals waits (taking no goods) and the queue carries on with the items behind it. ' +
        'Each world mines into its own stockpile until it builds a <b>starport</b>: every world with a starport shares one mineral pool with your other starport worlds ' +
        'in the same continuous patch of territory, so a metal-rich world can supply a world rich in light elements.</p>' +
        '<p>To save managing every queue by hand, give a world a <b>production plan</b> (auto-build), also on its Production tab. ' +
        'The plan keeps the queue topped up with mines and factories, a starport, the best scanner you can build, and as many defenses and guard ships as you choose.</p>'
    ) +
    sec(
      'Research',
      '<p>Research is a tree of seven fields (weapons, propulsion, armor, economy, scanners, electronic warfare and logistics), each a row of ten techs researched in order; ' +
        'after the tenth, a field keeps improving with refinements. Every tech raises its field\u2019s bonus, many unlock new ship parts, hulls, scanners and defenses, ' +
        'and some also need a tech from another field first (the lines on the tree).</p>' +
        '<p>On the Research screen, set the share of your goods spent on research, then click any tech to make it your <b>goal</b>. ' +
        'The <b>focus</b> share goes to the next step on the way to it, other fields\u2019 techs included; the rest is shared equally by every other tech you can research now. ' +
        'When you reach the goal, the focus moves on to the next tech in that field.</p>'
    ) +
    sec(
      'Ships and fleets',
      '<p>Design ship classes from a hull and parts: engines, weapons, armor, shields, scanners, cloaks, colonists and fuel tanks. ' +
        'As research unlocks better parts, <b>Upgrade</b> on the Designs screen swaps them in like for like. ' +
        'Ship icons are drawn in your empire\u2019s ship style (picked at setup; every rival has its own), with rings for weapons, boxes for modules and coloured exhausts for engines. ' +
        'Ships travel in <b>fleets</b>: select a fleet, then choose a world or a point in space as its destination. ' +
        'Colony ships settle unclaimed worlds or invade rival ones. ' +
        'Your <b>command points</b> limit the size of your navy; you gain more with each world you hold, every 20 factories and each level of Logistics research.</p>',
      ILLO.fleets
    ) +
    sec(
      'Fuel',
      `<p>Every ship carries <b>${FUEL_MONTHS} months of fuel</b>, and a fleet shares its ships\u2019 fuel. A fleet burns a month\u2019s worth for every month it ends away from your worlds, ` +
        'and refuels at one of them, using that world\u2019s light elements (or its starport pool\u2019s), so a fleet can go about half its fuel out and still get back. ' +
        'If the light elements run out, fleets there only part-refuel. ' +
        'With no fuel left a fleet can\u2019t move, and in battle it can barely dodge. When you plot a course (right-click, or hold <kbd>Shift</kbd>), the label says whether the fleet can get there and back, and a dotted ring shows how far its fuel lasts; ' +
        'the Report warns you when a fleet is running low. ' +
        '<b>Logistics</b> research cuts fuel use and unlocks fuel parts: fuel tanks (sized to the hull, so big ships carry far more), drive regulators that cut a ship\u2019s fuel use, ' +
        'refuelling booms that let a fleet refuel your others in the same place (a big ship full of tanks makes a tender; unarmed tenders are on <b>auto-rescue</b> unless you turn it off, flying out to refuel your stranded fleets and then coming home), gas skimmers that refuel slowly while parked at any world, and late in the game ramscoops that gather fuel on the move, enough to keep a scout going indefinitely.</p>'
    ) +
    sec(
      'Scanning and stealth',
      '<p>You only see what your scanners see. Within the outer zone they <b class=detect>detect</b> fleets and worlds; ' +
        'within the inner zone they also <b class=identify>identify</b> them, revealing what they are. ' +
        'Cloaks shrink the distance at which enemies can spot your ships, and jammers make them harder to identify. ' +
        'Scanning actively reaches further but makes your fleet easier to spot. ' +
        'The <b>Scan coverage (intel)</b> map layer (under Layers) shows, fading in and out, everywhere you can see, and in <b style="color:var(--bad)">red</b> how far your rivals can probably see, estimated from what you know of their worlds, fleets and Scanners tech.</p>',
      ILLO.scan
    ) +
    sec(
      'Territory',
      '<p>Each world claims the space around it, and nearby worlds merge into larger regions, shown with dotted borders. ' +
        'Zoomed out, each empire\u2019s name lies along its territory, just outside the border.</p>',
      ILLO.territory
    ) +
    sec(
      'Combat',
      '<p>Fleets from rival empires fight when they meet. Small ships evade more fire, and so do ships faster than the enemy fleet (slower ones evade less; speed doesn\u2019t help against planetary defenses); fleets out of fuel lose most of their evasion. Shields weaken beams, and jammers weaken missiles. ' +
        'When you attack a world, its ships and defenses are hit first; you can then order a <b>bombardment</b> of its population ' +
        'and <b>invade</b> with colony ships, whose troops fight over several months. Damaged ships are repaired at your worlds.</p>' +
        '<p>A red cross marks where a battle took place last month; select the world to open the battle summary.</p>',
      ILLO.combat
    ) +
    sec(
      'Controls',
      '<p>Drag to pan; scroll or pinch to zoom, from the whole galaxy down to a world and its neighbours. Click a world or fleet on the map or in the list on the left to select it; its details and actions ' +
        'appear in the panel on the right. Click empty space or press <b>Esc</b> to deselect.</p>' +
        '<p>With one of your fleets selected, <b>right-click</b> a world or a point in space to send it there, or hold <b>Shift</b> to preview the course and click to confirm. ' +
        '<b>Ctrl+right-click</b> more worlds to add waypoints, and turn on <b>Patrol</b> in its orders to loop the route. ' +
        'Right-click a world with no fleet selected for a quick menu: send your nearest idle fleets there, or make it your <b>rally point</b>, where new warships gather. ' +
        'The Report, Research, Designs, Empire and Log screens open from the buttons at the bottom left. Each month\u2019s report starts with what needs your attention; ' +
        'the Empire screen has sortable lists of your worlds and fleets, and charts of your history.</p>' +
        '<p>For planning, <b>Measure</b> (above the map, or <b>M</b>) gives the distance and travel time between two points, and <b>Line</b> and <b>Circle</b> draw marks that stay with the game.</p>' +
        '<p>At the top left, <b>Menu</b> saves and loads games and returns to the main menu, and <b>Report</b> turns red when something needs your attention. ' +
        'Hover over an icon or button to see what it means.</p>' +
        '<p>Keyboard: <b>Space</b> ends the month, <b>Tab</b> selects your next idle fleet, <b>Q</b> the next world with an empty production queue, <b>F</b> centres the map on your selection, ' +
        '<b>P</b> opens the selected world\u2019s production queue, <b>R</b> <b>T</b> <b>B</b> <b>E</b> <b>L</b> open the Report, Research, Designs, Empire and Log, ' +
        '<b>W A S D</b> or the arrow keys pan, <b>+</b> and <b>\u2212</b> zoom, <b>[</b> and <b>]</b> switch the right panel\u2019s tabs, <b>M</b> measures, ' +
        '<b>Ctrl+1\u20139</b> gives the selected fleet a number key, and <b>Esc</b> cancels or deselects.</p>'
    ) +
    back
  );
}
