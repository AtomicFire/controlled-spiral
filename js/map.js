// Galaxy map: drawing, tapping, panning and zooming.
// The galaxy is GW x GH ly (see data.js). G.sc is pixels per ly; G.ox/G.oy is the screen offset.

// The part of the window the map should frame: the window minus the panels around its edges
// (top bar, left rail, right column; on narrow screens the right column sits at the bottom).
// Returns the centre of that area and its size, in screen pixels.
function mapView(r) {
  const rect = id => ($('#' + id) && $('#' + id).offsetParent && $('#' + id).innerHTML ? $('#' + id).getBoundingClientRect() : null);
  const left = rect('left');
  const right = rect('right');
  const status = rect('status');
  const narrow = innerWidth <= 760;
  let l = 0;
  let t = 0;
  let rr2 = r.width;
  let b = status ? status.top - 4 : r.height;
  if (narrow) {
    // Phones: the outliner is a strip along the top and the right panel a drawer at the bottom.
    if (left) t = left.bottom + 6;
    if (right) b = Math.min(b, right.top - 6);
  } else {
    if (left) l = left.right + 8;
    // Frame the map as if the right panel is always open, so selecting or deselecting (which
    // shows or hides it) doesn't move or rescale the map. With it hidden, the map simply
    // carries on into that space.
    const rp = $('#right');
    if (right) rr2 = right.left - 8;
    else if (rp) rr2 = r.width - (parseFloat(getComputedStyle(rp).width) || 400) - (parseFloat(getComputedStyle(rp).right) || 10) - 8;
  }
  const w = Math.max(100, rr2 - l);
  const h = Math.max(100, b - t);
  return { x: l + w / 2, y: t + h / 2, w, h };
}

// The map is always drawn on black space, so it uses its own fixed (dark) palette rather than
// the page's light/dark theme colours.
const MAP_COL = {
  '--tx': '#dfe6ff', '--mu': '#8a94c0', '--un': '#6b76a8', '--ok': '#58d68d', '--bad': '#e5604d',
  '--rs': '#f2d64b', '--p0': '#4fd1c5', '--p1': '#f6ad55', '--p2': '#fc6f8f', '--p3': '#b794f6', '--p4': '#d4e157',
  '--detect': '#4678ff', '--identify': '#9fd3ff',
};
// The scan zone colours as [r, g, b] (matching --detect and --identify).
const DETECT_RGB = [70, 120, 255];
const IDENTIFY_RGB = [159, 211, 255];
const mc = n => MAP_COL[n] || n;

// Pre-drawn frames of a scanner's range for an identify share: faint ripples spreading outward,
// a soft bright crest where each zone ends (identify pale blue, detect blue, the same colours as
// the distances on the card), and a thin darker band just outside the identify crest so it
// stands out. SCAN_FRAMES frames cover one ripple's movement; a few shares are kept.
// Draw image img scaled into (dx, dy, dw, dh), but only the part inside the w x h view. Zoomed in,
// the galaxy glow, territory and scan ranges are many times bigger than the window, and scaling
// the whole image every frame is very slow in some browsers (Firefox especially).
function drawVisible(x, img, dx, dy, dw, dh, w, h) {
  const x0 = Math.max(0, dx), y0 = Math.max(0, dy);
  const x1 = Math.min(w, dx + dw), y1 = Math.min(h, dy + dh);
  if (x1 <= x0 || y1 <= y0) return;
  const kx = img.width / dw, ky = img.height / dh; // image px per screen px
  x.drawImage(img, (x0 - dx) * kx, (y0 - dy) * ky, (x1 - x0) * kx, (y1 - y0) * ky, x0, y0, x1 - x0, y1 - y0);
}

const COV = {}; // offscreen canvas for the scan coverage layer
const COV_PULSE_MS = 6000; // one fade in and out of the scan coverage layer
const SCAN_FRAMES = 16;
const SCAN_SPRITE = 320; // px
const SCAN_CACHE = new Map();
function scanFrames(share) {
  const key = share.toFixed(3);
  if (SCAN_CACHE.has(key)) return SCAN_CACHE.get(key);
  if (SCAN_CACHE.size >= 4) SCAN_CACHE.delete(SCAN_CACHE.keys().next().value);
  const crest = (t, at, w) => Math.exp(-(((t - at) / w) ** 2));
  const dark = 0.035;
  const N = 90;
  const frames = [];
  for (let f = 0; f < SCAN_FRAMES; f++) {
    const phase = f / SCAN_FRAMES;
    const cv = document.createElement('canvas');
    cv.width = cv.height = SCAN_SPRITE;
    const x = cv.getContext('2d');
    const R = SCAN_SPRITE / 2;
    const g = x.createRadialGradient(R, R, 0, R, R, R);
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const inner = t <= share;
      const ripple = Math.pow(0.5 + 0.5 * Math.cos(2 * Math.PI * (t * 7 - phase)), 6) * 0.04;
      const shadow = t > share && t < share + dark ? 1 - (t - share) / dark : 0;
      if (shadow > 0.3) {
        g.addColorStop(t, `rgba(0,0,0,${(0.2 * shadow).toFixed(3)})`);
        continue;
      }
      const a = (inner ? 0.05 : 0.035) + ripple * (inner ? 0.75 : 1) + (inner ? 0.17 * crest(t, share, 0.025) : 0) + 0.24 * crest(t, 1, 0.03);
      const [r, gg, b] = inner ? IDENTIFY_RGB : DETECT_RGB;
      g.addColorStop(t, `rgba(${r},${gg},${b},${Math.min(0.42, a).toFixed(3)})`);
    }
    g.addColorStop(1, `rgba(${DETECT_RGB.join(',')},0.3)`);
    x.fillStyle = g;
    x.beginPath();
    x.arc(R, R, R, 0, 7);
    x.fill();
    frames.push(cv);
  }
  SCAN_CACHE.set(key, frames);
  return frames;
}

// The selected scanner's ripples move outward one band every SCAN_PULSE_MS milliseconds. While a
// scan range is showing, the map redraws about SCAN_FPS times a second to animate them (and not
// at all otherwise, or when the page is hidden).
const SCAN_PULSE_MS = 2500;
const SCAN_FPS = 24;
const selScanShowing = () => {
  if (!G || !G.ly || !G.ly.scan || G.over) return false;
  if (G.focus == 'fleet') return G.fl.some(f => f.id == G.fsel && f.o == 0);
  return G.focus != 'none' && G.pl[G.sel] && G.pl[G.sel].o == 0;
};
// Frames per second needed: the selection's moving ripples need SCAN_FPS; the coverage layer's
// slow fade is fine at a lower rate; otherwise nothing animates.
const COV_FPS = 12;
const animFps = () => (selScanShowing() ? SCAN_FPS : G && G.ly && G.ly.scov && !G.over ? COV_FPS : 0);
{
  let last = 0;
  const tick = now => {
    const fps = animFps();
    if (fps && now - last >= 1000 / fps && !document.hidden) {
      last = now;
      draw();
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// The galaxy's glow (a warm core fading to a blue haze, plus soft light around every star so
// the arms show), drawn once per game into an image covering the galaxy plus a margin, at
// GLOW_RES pixels per ly, and scaled onto the map. Drawing ~100 soft gradients on every pan
// frame was slow in some browsers.
const GLOW_RES = 0.75;
const GLOW_PAD = 80; // ly of margin around the galaxy
let GLOW = { key: null };
function glowSprite() {
  const key = GAL.rot + ':' + GW + ':' + G.pl.length + ':' + GAL.shape;
  if (GLOW.key === key) return GLOW;
  const k = GLOW_RES;
  const cv = document.createElement('canvas');
  cv.width = Math.ceil((GW + 2 * GLOW_PAD) * k);
  cv.height = Math.ceil((GH + 2 * GLOW_PAD) * k);
  const x = cv.getContext('2d');
  const X = v => (v + GLOW_PAD) * k;
  const Y = v => (v + GLOW_PAD) * k;
  const rMax = (GW / 2 - 40) * k;
  const tilt = (GH / 2 - 30) / (GW / 2 - 40);
  x.save();
  // The core sits in the middle (for an interacting pair, the middle of the main galaxy).
  const [cx, cy] = GAL.shift ? galToMap(GAL.shift.x, GAL.shift.y) : [GW / 2, GH / 2];
  x.translate(X(cx), Y(cy));
  x.scale(1, tilt);
  // A bright core for spirals and ellipticals; rings, irregulars and clusters have little in the middle.
  const cs = { spiral: 1, spiral3: 1, spiral4: 0.95, barred: 0.85, flocculent: 0.8, lenticular: 1.35, elliptical: 1.25, ring: 0.2, irregular: 0.2, interacting: 0.85, clusters: 0.25 }[GAL.shape || 'spiral'] || 1;
  const core = x.createRadialGradient(0, 0, 0, 0, 0, rMax * 1.05);
  core.addColorStop(0, `rgba(255,236,200,${(0.55 * cs).toFixed(3)})`);
  core.addColorStop(0.1, `rgba(255,214,170,${(0.3 * cs).toFixed(3)})`);
  core.addColorStop(0.3, `rgba(170,150,255,${(0.14 * Math.min(1, cs * 1.5)).toFixed(3)})`);
  core.addColorStop(0.65, 'rgba(110,120,240,0.07)');
  core.addColorStop(1, 'rgba(80,90,200,0)');
  x.fillStyle = core;
  x.fillRect(-rMax * 1.05, -rMax * 1.05, rMax * 2.1, rMax * 2.1);
  x.restore();
  x.globalCompositeOperation = 'lighter';
  // Soft warm glow of radius r (galaxy radii) around galaxy point (gx, gy), squashed by sy.
  const glow = (gx, gy, r, a, sy = 1, rot = 0) => {
    const [mx, my] = galToMap(gx, gy);
    x.save();
    x.translate(X(mx), Y(my));
    x.scale(1, tilt);
    x.rotate(rot);
    x.scale(1, sy);
    const g = x.createRadialGradient(0, 0, 0, 0, 0, r * rMax);
    g.addColorStop(0, `rgba(255,226,190,${a})`);
    g.addColorStop(1, 'rgba(255,214,170,0)');
    x.fillStyle = g;
    x.fillRect(-r * rMax, -r * rMax, r * rMax * 2, r * rMax * 2);
    x.restore();
  };
  if (GAL.bar) glow(0, 0, GAL.bar * 1.15, 0.28, 0.22, GAL.rot); // the bar
  if (GAL.comp) glow(GAL.comp.x + GAL.shift.x, GAL.comp.y + GAL.shift.y, GAL.comp.r * 1.8, 0.4); // the companion's core
  if (GAL.clumps) GAL.clumps.forEach(c => glow(c.x, c.y, c.r * 1.2, 0.13)); // irregular clumps
  const haze = 58 * k;
  for (const p of G.pl) {
    const g = x.createRadialGradient(X(p.x), Y(p.y), 0, X(p.x), Y(p.y), haze);
    g.addColorStop(0, 'rgba(130,145,255,0.15)');
    g.addColorStop(0.5, 'rgba(120,135,255,0.06)');
    g.addColorStop(1, 'rgba(120,135,255,0)');
    x.fillStyle = g;
    x.fillRect(X(p.x) - haze, Y(p.y) - haze, haze * 2, haze * 2);
  }
  GLOW = { key, cv };
  return GLOW;
}

// Cached background layer (see draw).
let BG = { key: null, cv: null };

// Deep background: faint stars and a few distant spiral galaxies. They're far away, so they
// aren't tied to the galaxy map: each layer is a pre-drawn tile repeated across the whole
// window (so there's never an edge, however far you zoom out), and it shifts only slightly as
// you pan and zoom (parallax), which makes it feel distant.
const STAR_TILE = 1024; // px
const GALAXY_TILE = [2300, 1500]; // px; large, so the few galaxies don't obviously repeat
const STAR_PARALLAX = 0.18;
const GALAXY_PARALLAX = 0.08;
let DEEP = { key: null };

// A seeded random number generator, so each game's background is fixed (from its rotation).
function seeded(seed) {
  let s = Math.floor(seed * 1e6) % 2147483646 || 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

// One distant galaxy as a small sprite: a soft core and two diffuse spiral arms, flattened.
function galaxySprite(rnd, hue) {
  const S = 240;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  g.translate(S / 2, S / 2);
  g.scale(1, 0.35 + rnd() * 0.45); // tilt
  g.rotate(rnd() * Math.PI * 2);
  g.globalCompositeOperation = 'lighter';
  const blob = (x, y, r, a, col) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(${col},${a})`);
    gr.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  };
  const wind = 2.2 + rnd() * 1.5;
  for (let arm = 0; arm < 2; arm++) {
    for (let t = 0.04; t < 1; t += 0.012) {
      const ang = arm * Math.PI + t * wind * Math.PI;
      const rad = (S / 2 - 18) * t;
      const jitter = (rnd() - 0.5) * 8 * t;
      blob(Math.cos(ang) * rad + jitter, Math.sin(ang) * rad + jitter, 10 + 8 * t, 0.07 * (1 - t), hue);
    }
  }
  blob(0, 0, S * 0.22, 0.5, '255,238,210');
  blob(0, 0, S * 0.08, 0.6, '255,248,235');
  return cv;
}

// Build the two background tiles for this game (stars, galaxies).
function deepTiles() {
  if (DEEP.key === GAL.rot) return DEEP;
  const rnd = seeded(GAL.rot || 0.123);
  const stars = document.createElement('canvas');
  stars.width = stars.height = STAR_TILE;
  const sg = stars.getContext('2d');
  for (let i = 0; i < 700; i++) {
    sg.globalAlpha = 0.1 + rnd() * 0.42;
    sg.fillStyle = rnd() < 0.15 ? '#ffe9c8' : '#c8d0ff';
    const size = rnd() < 0.88 ? 1 : 1.6;
    sg.fillRect(rnd() * STAR_TILE, rnd() * STAR_TILE, size, size);
  }
  const gal = document.createElement('canvas');
  [gal.width, gal.height] = GALAXY_TILE;
  const gg = gal.getContext('2d');
  const hues = ['170,180,255', '200,170,255', '255,200,170', '160,210,255'];
  for (let i = 0; i < 4; i++) {
    const sp = galaxySprite(rnd, hues[i % hues.length]);
    const size = 70 + rnd() * 110;
    gg.globalAlpha = 0.16 + rnd() * 0.16;
    // Spread them out: one per quarter of the tile, kept away from its edges.
    const qx = (i % 2) * 0.5 + 0.1 + rnd() * 0.3;
    const qy = Math.floor(i / 2) * 0.5 + 0.1 + rnd() * 0.3;
    gg.drawImage(sp, qx * GALAXY_TILE[0] - size / 2, qy * GALAXY_TILE[1] - size / 2, size, size);
  }
  DEEP = { key: GAL.rot, stars, gal };
  return DEEP;
}

// Repeat a tile across the window, shifted by the map offset x parallax.
function drawTiled(x, img, w, h, W, H, k) {
  const ox = ((((G.ox || 0) * k) % w) + w) % w;
  const oy = ((((G.oy || 0) * k) % h) + h) % h;
  for (let tx = ox - w; tx < W; tx += w) for (let ty = oy - h; ty < H; ty += h) x.drawImage(img, tx, ty);
}

function draw() {
  const c = $('#cv');
  const r = c.getBoundingClientRect();
  const dpr = devicePixelRatio || 1;
  // Resizing a canvas reallocates it (slow, especially in Firefox), so only do it when the
  // window size changes; otherwise just clear it.
  const cw = Math.round(r.width * dpr);
  const ch = Math.round(r.height * dpr);
  if (c.width != cw || c.height != ch) {
    c.width = cw;
    c.height = ch;
  }
  const x = c.getContext('2d');
  x.setTransform(dpr, 0, 0, dpr, 0, 0);

  const L = G.ly;
  const v = mapView(r);
  const z = G.z || 1;
  const sc = Math.min(v.w / GW, v.h / GH) * z;
  G.sc = sc;
  G.ox = v.x - (G.cx == null ? GW / 2 : G.cx) * sc;
  G.oy = v.y - (G.cy == null ? GH / 2 : G.cy) * sc;

  const X = v => G.ox + v * sc; // galaxy -> screen
  const Y = v => G.oy + v * sc;
  const sf = G.fl.find(f => f.id == G.fsel);
  const sp = G.pl[G.sel];
  // Planet radius: small when zoomed out (less clutter), growing as you zoom in: 2.2px at the
  // whole-galaxy view, about 3.6px at 2x, up to 5.8px from 4x.
  const pr = Math.min(5.8, 2.2 * Math.pow(z, 0.7));

  const ring = (px, py, rad, col, a, dash, w = 1.5) => {
    x.globalAlpha = a;
    x.strokeStyle = col;
    x.lineWidth = w;
    x.setLineDash(dash || []);
    x.beginPath();
    x.arc(px, py, rad, 0, 7);
    x.stroke();
    x.setLineDash([]);
    x.globalAlpha = 1;
  };
  const cross = (px, py, col, s = 4) => {
    x.strokeStyle = col;
    x.lineWidth = 1.5;
    x.beginPath();
    x.moveTo(px - s, py - s);
    x.lineTo(px + s, py + s);
    x.moveTo(px + s, py - s);
    x.lineTo(px - s, py + s);
    x.stroke();
  };
  // Selection: four corner brackets around a point (one style for worlds and fleets).
  const reticle = (px, py, s) => {
    x.strokeStyle = '#ffffff';
    x.lineWidth = 1.5;
    x.beginPath();
    for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      x.moveTo(px + dx * s, py + dy * (s - 4));
      x.lineTo(px + dx * s, py + dy * s);
      x.lineTo(px + dx * (s - 4), py + dy * s);
    }
    x.stroke();
  };

  // Background: space, the galaxy's glow and territory. It only changes when the view or the
  // territory changes, so it's drawn once onto a cached canvas and copied on other frames (the
  // scanner animation redraws the map many times a second).
  const bgKey = [r.width, r.height, dpr, G.ox, G.oy, sc, L.terr ? 1 : 0, L.terr ? territory().key : '', GAL.rot].join('|');
  if (BG.key !== bgKey) {
    BG.key = bgKey;
    BG.cv = BG.cv || document.createElement('canvas');
    if (BG.cv.width != c.width || BG.cv.height != c.height) {
      BG.cv.width = c.width;
      BG.cv.height = c.height;
    }
    const x = BG.cv.getContext('2d');
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Space, then the galaxy's glow: a warm core fading to a faint blue haze, plus a soft glow
    // around every star so the spiral arms show.
    x.fillStyle = '#000';
    x.fillRect(0, 0, r.width, r.height);
    const deep = deepTiles();
    drawTiled(x, deep.gal, GALAXY_TILE[0], GALAXY_TILE[1], r.width, r.height, GALAXY_PARALLAX);
    drawTiled(x, deep.stars, STAR_TILE, STAR_TILE, r.width, r.height, STAR_PARALLAX);
    x.globalAlpha = 1;
    // The glow is pre-drawn once per game (see glowSprite) and just scaled into place.
    const gs = glowSprite();
    x.globalCompositeOperation = 'lighter';
    drawVisible(x, gs.cv, X(-GLOW_PAD), Y(-GLOW_PAD), (GW + 2 * GLOW_PAD) * sc, (GH + 2 * GLOW_PAD) * sc, r.width, r.height);
    x.globalCompositeOperation = 'source-over';

    if (L.terr) drawTerritory(x, r, sc, mc);
  }
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.drawImage(BG.cv, 0, 0);
  x.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Scanner range of the selected world or fleet: a softly shaded disc out to the full range
  // (where things are detected), a brighter inner disc for the identify zone, and solid edges
  // (unlike the dotted territory borders). The exact distances are on the selection card.
  // Scanner range of the selection, shaded like a radial wave (see scanFrames). The frames are
  // pre-drawn, so each animation frame is just one scaled image.
  // Scan coverage layer: every scanner you have, merged (overlaps don't get darker): blue where
  // things are detected, pale blue where they are identified. It slowly fades in and out, like the
  // rival ranges below.
  const pulse = 0.5 + 0.5 * Math.sin((2 * Math.PI * performance.now()) / COV_PULSE_MS);
  if (L.scov) {
    // The merged discs are drawn into two offscreen canvases (yours, rivals') only when the view
    // or the game changes; each animation frame just draws them with the pulsing alpha.
    const cv = x.canvas;
    const key = [cv.width, cv.height, G.ox.toFixed(1), G.oy.toFixed(1), sc, G.turn, G.fl.length, G.pl.filter(p => p.o == 0).length].join('|');
    if (COV.key != key) {
      COV.key = key;
      const layer = (name, fill) => {
        if (!COV[name]) COV[name] = document.createElement('canvas');
        const k = COV[name];
        if (k.width != cv.width || k.height != cv.height) {
          k.width = cv.width;
          k.height = cv.height;
        }
        const c = k.getContext('2d');
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.clearRect(0, 0, cv.width, cv.height);
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
        fill(c);
      };
      const discs = (c, list, col, k) => {
        c.fillStyle = col;
        c.beginPath();
        list.forEach(s => {
          const R = s.r * (k ? s.fr : 1) * sc;
          c.moveTo(X(s.x) + R, Y(s.y));
          c.arc(X(s.x), Y(s.y), R, 0, 7);
        });
        c.fill();
      };
      const own = scanners(0);
      layer('own', c => {
        discs(c, own, `rgb(${DETECT_RGB.join(',')})`, 0);
        discs(c, own, `rgb(${IDENTIFY_RGB.join(',')})`, 1);
      });
      // Rival scanners you know of (see knownEnemyScanners), merged in red.
      layer('rival', c => discs(c, knownEnemyScanners(), mc('--bad'), 0));
    }
    x.save();
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.globalAlpha = 0.1 + 0.1 * pulse; // never fades below half its peak
    x.drawImage(COV.own, 0, 0);
    x.globalAlpha = 0.13 + 0.13 * pulse;
    x.drawImage(COV.rival, 0, 0);
    x.restore();
  }

  const scanZone = (gx, gy, range, share) => {
    const frames = scanFrames(share);
    const i = Math.floor(((performance.now() / SCAN_PULSE_MS) % 1) * frames.length); // ripples drift outward
    const R = range * sc;
    drawVisible(x, frames[i], X(gx) - R, Y(gy) - R, R * 2, R * 2, r.width, r.height);
  };
  if (L.scan && sp && sp.o == 0 && G.focus != 'fleet' && G.focus != 'none') scanZone(sp.x, sp.y, psr(sp), scanShare(sp));
  if (L.scan && sf && sf.o == 0 && G.focus == 'fleet') scanZone(sf.x, sf.y, fleetScan(sf), detailShare(G.P[0]));

  // The selected fleet's auto-intercept zone: around the fleet itself, or around the post it
  // defends (marked with an x).
  if (sf && sf.o == 0 && sf.ic && G.focus == 'fleet') {
    const ic = icCentre(sf);
    ring(X(ic.x), Y(ic.y), sf.ic.r * sc, mc('--bad'), 0.8, [8, 4]);
    if (sf.ic.mode != 'fleet') cross(X(ic.x), Y(ic.y), mc('--bad'));
  }

  x.font = '11px sans-serif';

  // Your planning marks (lines and circles), the measurement, and the shape being drawn.
  const markCol = 'rgba(223,230,255,0.75)';
  const tag = (text, px, py) => {
    x.font = '11px sans-serif';
    const w = x.measureText(text).width;
    // Keep it inside the map area.
    px = Math.max(v.x - v.w / 2 + 4, Math.min(v.x + v.w / 2 - w - 8, px));
    py = Math.max(v.y - v.h / 2 + 14, Math.min(v.y + v.h / 2 - 4, py));
    x.globalAlpha = 0.8;
    x.fillStyle = '#000';
    x.fillRect(px - 3, py - 11, w + 6, 15);
    x.globalAlpha = 1;
    x.fillStyle = mc('--tx');
    x.fillText(text, px, py);
  };
  const shape = (m, a = 0.75) => {
    x.globalAlpha = a;
    x.strokeStyle = markCol;
    x.lineWidth = 1.3;
    x.setLineDash([6, 4]);
    x.beginPath();
    if (m.t == 'circle') x.arc(X(m.c.x), Y(m.c.y), m.r * sc, 0, 7);
    else {
      x.moveTo(X(m.a.x), Y(m.a.y));
      x.lineTo(X(m.b.x), Y(m.b.y));
    }
    x.stroke();
    x.setLineDash([]);
    x.globalAlpha = 1;
  };
  (G.marks || []).forEach(m => {
    shape(m);
    if (m.t == 'circle') tag(m.r + ' ly', X(m.c.x) + m.r * sc * 0.71 + 4, Y(m.c.y) - m.r * sc * 0.71);
  });
  const measureLabel = (a, b) => {
    const d = Math.round(dist(a, b));
    const [spd, who] = toolSpeed();
    return `${d} ly \u00b7 ${turnsText(Math.max(1, Math.ceil(d / spd)))} for ${who}`;
  };
  if (G.measure) {
    shape({ t: 'line', a: G.measure.a, b: G.measure.b }, 0.95);
    tag(measureLabel(G.measure.a, G.measure.b), X(G.measure.b.x) + 8, Y(G.measure.b.y) - 6);
  }
  if (G.tool && G.toolA && G.mouse) {
    const m = G.tool == 'circle' ? { t: 'circle', c: G.toolA, r: dist(G.toolA, G.mouse) } : { t: 'line', a: G.toolA, b: G.mouse };
    shape(m, 0.5);
    const label = G.tool == 'measure' ? measureLabel(G.toolA, G.mouse) : G.tool == 'circle' ? Math.round(m.r) + ' ly radius' : Math.round(dist(G.toolA, G.mouse)) + ' ly';
    tag(label, X(G.mouse.x) + 12, Y(G.mouse.y) - 8);
  }

  // Routes of your moving fleets: faint dashed lines. The fleet the selection card is showing
  // gets a brighter line and a distance/turns label by its destination (placed with the names).
  const extraBoxes = []; // things world names should avoid (battle markers)
  let routeLabel = null;
  if (L.routes) {
    G.fl
      .filter(f => f.o == 0 && moving(f))
      .forEach(f => {
        const t = target(f);
        const sel = f.id == G.fsel && G.focus == 'fleet';
        x.globalAlpha = sel ? 0.9 : 0.4;
        x.setLineDash([4, 4]);
        x.strokeStyle = mc('--p0');
        x.lineWidth = sel ? 1.5 : 1;
        x.beginPath();
        x.moveTo(X(f.x), Y(f.y));
        x.lineTo(X(t.x), Y(t.y));
        x.stroke();
        x.setLineDash([]);
        if (f.wp) cross(X(t.x), Y(t.y), mc('--p0'), 3);
        x.globalAlpha = 1;
        if (sel) {
          const d = Math.round(dist(f, t));
          routeLabel = { px: X(t.x), py: Y(t.y), pri: -1, text: d + ' ly \u00b7 ' + turnsText(Math.ceil(d / fs(f).spd)), col: mc('--tx'), alpha: 1, bg: true };
        }
      });
    // Waypoints after the destination: fainter dotted legs (a patrol closes the loop).
    G.fl
      .filter(f => f.o == 0 && f.route && f.route.length && f.dest != null)
      .forEach(f => {
        const sel = f.id == G.fsel && G.focus == 'fleet';
        const pts = [G.pl[f.dest], ...f.route.map(id => G.pl[id])];
        if (f.patrol) pts.push(G.pl[f.dest]);
        x.globalAlpha = sel ? 0.7 : 0.25;
        x.strokeStyle = mc('--p0');
        x.lineWidth = 1;
        x.setLineDash([2, 4]);
        x.beginPath();
        x.moveTo(X(pts[0].x), Y(pts[0].y));
        pts.slice(1).forEach(p => x.lineTo(X(p.x), Y(p.y)));
        x.stroke();
        x.setLineDash([]);
        x.globalAlpha = 1;
      });
  }

  // Course preview (hold Shift, or while picking a destination): a line from the selected fleet
  // to the world or point under the cursor, labelled with distance and turns, and for colony
  // fleets the world's habitability as far as you know it.
  if ((G.arm || G.shift) && sf && sf.o == 0 && G.focus == 'fleet' && G.hover) {
    const tgt = snapTarget(G.hover);
    const d = Math.round(dist(sf, tgt));
    x.setLineDash([5, 4]);
    x.strokeStyle = mc('--p0');
    x.lineWidth = 1.5;
    x.beginPath();
    x.moveTo(X(sf.x), Y(sf.y));
    x.lineTo(X(tgt.x), Y(tgt.y));
    x.stroke();
    x.setLineDash([]);
    if (tgt.n) ring(X(tgt.x), Y(tgt.y), pr + 7, mc('--p0'), 0.9, null, 1.2);
    else cross(X(tgt.x), Y(tgt.y), mc('--p0'));
    const l1 = `${tgt.n ? tgt.n + ' \u00b7 ' : ''}${d} ly \u00b7 ${turnsText(Math.ceil(d / fs(sf).spd))}`;
    let l2 = '';
    let c2 = mc('--mu');
    // Fuel: whether it can get there, and back home again.
    const fl = fuelPreview(sf, tgt);
    if (tgt.n && fs(sf).col > 0) {
      const k = tgt.k;
      if (k && k.o >= 0) [l2, c2] = [k.o == 0 ? 'yours' : 'held by ' + NAMEP[k.o], mc(COL[k.o])];
      else if (k && k.h == 2) [l2, c2] = [`${hab(0, tgt)}% habitable \u00b7 unclaimed`, mc(hab(0, tgt) ? '--ok' : '--bad')];
      else if (k && k.h == 1) [l2, c2] = [`looks ${habBand(hab(0, tgt))[0]}`, mc(habBand(hab(0, tgt))[1])];
      else l2 = 'habitability unknown';
    }
    x.font = '11px sans-serif';
    const lines = [[l1, mc('--tx')], ...(l2 ? [[l2, c2]] : []), ...(fl ? [fl] : [])];
    const w = Math.max(...lines.map(([t]) => x.measureText(t).width));
    const lx = X(tgt.x) + 12;
    const ly = Y(tgt.y) - 18;
    x.fillStyle = 'rgba(0,0,0,0.8)';
    x.fillRect(lx - 4, ly - 12, w + 8, 3 + 14 * lines.length);
    lines.forEach(([t, c], i) => {
      x.fillStyle = c;
      x.fillText(t, lx, ly + 14 * i);
    });
    // Fuel range: how far the fleet can fly before its fuel runs out (dotted).
    const fr = fuelRange(sf);
    if (fr) {
      x.setLineDash([2, 5]);
      x.strokeStyle = mc('--p1');
      x.globalAlpha = 0.55;
      x.lineWidth = 1.2;
      x.beginPath();
      x.arc(X(sf.x), Y(sf.y), fr * sc, 0, Math.PI * 2);
      x.stroke();
      x.setLineDash([]);
      x.globalAlpha = 1;
    }
  }

  // Your homeworld (if you still hold it) and your most populous world get highlighted names.
  const homeId = G.pl[G.home] && G.pl[G.home].o == 0 ? G.home : null;
  const bigId = biggestWorld();
  // Zoomed out, only key worlds are named: your capital (homeworld, else largest world) and each
  // rival's largest world as far as you know (from scans and intelligence).
  const capital = homeId != null ? homeId : bigId;
  const rivalTop = G.P.map((P, o) => o)
    .filter(o => o > 0)
    .map(o => {
      const known = G.pl.filter(p => p.k && p.k.o == o);
      return known.length ? known.reduce((b, p) => (knownPop(p) > knownPop(b) ? p : b)).id : null;
    })
    .filter(id => id != null);
  const labels = [];
  if (routeLabel) labels.push(routeLabel);

  // Last turn's battles you fought or saw, centred on the world or deep-space site: a red cross
  // behind a faint red ring, drawn before the worlds so the world stays visible on top. Tapping a
  // world selects it as usual (its card links to the battle); a deep-space site opens the
  // battle summary when tapped.
  G.bat.forEach(b => (b._x = null));
  G.bat
    .filter(b => b.t == G.turn)
    .forEach(b => {
      const bx = X(b.x);
      const by = Y(b.y);
      const s = pr + 6;
      x.globalAlpha = 0.85;
      x.strokeStyle = mc('--bad');
      x.lineWidth = 2;
      x.beginPath();
      x.moveTo(bx - s, by - s);
      x.lineTo(bx + s, by + s);
      x.moveTo(bx + s, by - s);
      x.lineTo(bx - s, by + s);
      x.stroke();
      x.globalAlpha = 1;
      ring(bx, by, pr + 9, mc('--bad'), 0.55, null, 1.2);
      if (b.planet == null) {
        b._x = bx;
        b._y = by;
      }
    });

  // Planets. Colonised worlds: filled in the owner's colour, with a faint ring. Surveyed
  // unclaimed worlds: green if habitable for you (brighter = better) or red if not; scanned
  // from afar: outlined in the rough band's colour. Others: hollow grey, faintly filled once seen.
  G.pl.forEach(p => {
    const k = p.k;
    const h = hab(0, p);
    const px = X(p.x);
    const py = Y(p.y);
    p._sx = px;
    p._sy = py;
    const owner = p.o == 0 ? 0 : k && k.o >= 0 ? k.o : -1;

    x.beginPath();
    x.arc(px, py, pr, 0, 7);
    if (owner >= 0) {
      x.fillStyle = mc(COL[owner]);
      x.fill();
      ring(px, py, pr + 3, mc(COL[owner]), 0.35, null, 1);
    } else if (L.hab && k && k.h == 2) {
      x.fillStyle = mc(h ? '--ok' : '--bad');
      x.globalAlpha = h ? 0.45 + (0.55 * h) / 100 : 0.8;
      x.fill();
      x.globalAlpha = 1;
    } else if (L.hab && k && k.h == 1) {
      x.strokeStyle = mc(habBand(h)[1]);
      x.lineWidth = 1.5;
      x.stroke();
    } else {
      x.strokeStyle = mc('--un');
      x.lineWidth = 1.5;
      x.stroke();
      if (k) {
        x.fillStyle = mc('--un');
        x.globalAlpha = 0.35;
        x.fill();
        x.globalAlpha = 1;
      }
    }

    if (p.id == G.sel && G.focus != 'fleet' && G.focus != 'none') reticle(px, py, pr + 6);

    // Names are placed after the fleets are drawn (see placeLabels), so they can avoid them.
    if (L.labels) {
      const pri = p.id == G.sel ? 0 : p.id == capital ? 1 : rivalTop.includes(p.id) ? 2 : owner == 0 ? 3 : owner > 0 ? 4 : 5;
      const show = pri <= 2 || (z >= LABEL_ZOOM_OWNED && pri <= 4) || z >= LABEL_ZOOM_ALL;
      if (show) {
        labels.push({
          px, py, pri, text: p.n,
          col: mc(p.id == homeId ? '--rs' : owner >= 0 ? COL[owner] : '--mu'),
          bold: p.id == homeId || p.id == bigId,
          alpha: owner >= 0 || p.id == G.sel ? 1 : 0.75,
        });
      }
    }

    // While picking a destination, label every world with distance/turns. For a fleet carrying
    // colonists, show habitability and who holds the world instead of the distance.
    if (G.arm && sf && sf.o == 0) {
      const d = Math.round(dist(sf, p));
      const turns = Math.ceil(d / fs(sf).spd) + 'mo';
      let text = d + '/' + turns;
      let col = mc('--tx');
      if (fs(sf).col > 0) {
        if (k && k.o >= 0) [text, col] = [(k.o == 0 ? 'yours' : 'held') + ' ' + turns, mc(COL[k.o])];
        else if (k && k.h == 1) [text, col] = ['~' + habBand(h)[0] + ' ' + turns, mc(habBand(h)[1])];
        else if (!(p.o == 0 || (k && k.h == 2))) [text, col] = ['?% ' + turns, mc('--mu')];
        else [text, col] = [h + '% ' + turns, mc(h ? '--ok' : '--bad')];
      }
      x.fillStyle = col;
      x.fillText(text, px - 12, py + pr + 13);
    }
  });

  // Fleets: one marker per owner per place (with a count when several fleets share it). At a
  // world, yours sit above-left and others above-right; in deep space they sit on their
  // position, and yours point toward their destination. Every fleet in a group gets the
  // marker's screen position (f._x/f._y) so taps can find it.
  G.fl.forEach(f => (f._x = null));
  const groups = new Map();
  const src0 = scanners(0); // your scanners, worked out once for every fleet's visibility check
  (L.fleets ? G.fl.filter(f => f.o == 0 || detFleet(f, 0, src0) > 0) : []).forEach(f => {
    const key = f.o + (f.at != null ? '|p' + f.at : '|x' + Math.round(f.x / 6) + ',' + Math.round(f.y / 6));
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(f);
  });
  groups.forEach(list => {
    const f = list[0];
    const inSpace = f.at == null;
    const gx = inSpace ? X(f.x) : X(f.x) + (f.o ? 1 : -1) * (pr + 7);
    const gy = inSpace ? Y(f.y) : Y(f.y) - (pr + 8);
    list.forEach(g => {
      g._x = gx;
      g._y = gy;
    });
    let angle = 0;
    if (inSpace && f.o == 0 && moving(f)) {
      const t = target(f);
      angle = Math.atan2(t.y - f.y, t.x - f.x) + Math.PI / 2;
    }
    const stats = list.map(fs);
    if (stats.some(s => s.noise > 0)) ring(gx, gy, 8, mc(COL[f.o]), 0.6, [1, 2], 1);
    x.save();
    x.translate(gx, gy);
    x.rotate(angle);
    if (f.o == 0 && stats.every(s => s.cloak > 0.2)) x.globalAlpha = 0.45;
    x.fillStyle = mc(COL[f.o]);
    x.beginPath();
    x.moveTo(0, -5.5);
    x.lineTo(4.5, 3.5);
    x.lineTo(-4.5, 3.5);
    x.closePath();
    x.fill();
    x.restore();
    if (list.length > 1) {
      x.font = 'bold 10px sans-serif';
      x.fillStyle = mc(COL[f.o]);
      x.fillText(list.length, gx + (f.o ? 7 : -13), gy + 4);
      x.font = '11px sans-serif';
    }
    if (G.focus == 'fleet' && list.some(g => g.id == G.fsel)) reticle(gx, gy, 9);
  });

  // Deep-space battle markers are tappable, so names keep clear of them.
  G.bat
    .filter(b => b.t == G.turn && b.planet == null)
    .forEach(b => extraBoxes.push([X(b.x) - 11, Y(b.y) - 11, X(b.x) + 11, Y(b.y) + 11]));
  // Your rally point: a small flag beside the world.
  const rp = G.rally != null && G.pl[G.rally];
  if (rp && rp.o == 0) {
    const fx = X(rp.x) - pr - 5;
    const fy = Y(rp.y) - pr - 3;
    x.globalAlpha = 1;
    x.strokeStyle = mc('--p0');
    x.fillStyle = mc('--p0');
    x.lineWidth = 1.2;
    x.beginPath();
    x.moveTo(fx, fy + 8);
    x.lineTo(fx, fy - 4);
    x.stroke();
    x.beginPath();
    x.moveTo(fx, fy - 4);
    x.lineTo(fx - 6, fy - 1.5);
    x.lineTo(fx, fy + 1);
    x.fill();
  }

  // Scale bar, just under the map controls (or, when they're hidden on phones, in the
  // bottom-right corner of the map area). Its length is picked so the bar stays between about
  // 40 and 110 pixels whatever the zoom. World names keep clear of it.
  const ly = [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000].filter(n => n * sc <= 110).pop() || 5;
  const tools = $('#tools').offsetParent && $('#tools').getBoundingClientRect();
  const bx = tools ? tools.left - r.left + 1 : v.x + v.w / 2 - ly * sc - 8;
  const by = tools ? tools.bottom - r.top + 22 : v.y + v.h / 2 - 6;
  extraBoxes.push([bx - 2, by - 18, bx + Math.max(ly * sc, 50) + 2, by + 3]);
  // Empire names in space, zoomed out: each empire's name (yours, and rivals' as far as you know
  // their worlds) runs along the empire's length (see empireAxis), a little outside its border
  // on the side facing away from the galaxy's middle. Names stay put: one that would overlap a
  // name already drawn (yours first, then bigger empires) is left out, and one off the screen
  // just isn't seen. World names keep clear of them.
  if (L.terr && (G.z || 1) < LABEL_ZOOM_OWNED) {
    // Smaller when zoomed out: 8px at the whole-galaxy view, growing to 13px.
    const H = Math.round(Math.max(8, Math.min(13, 5 + 3 * (G.z || 1))));
    x.font = `600 ${H}px sans-serif`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    const T = territory();
    const PAD = 10; // pixels between the border and the name
    const drawn = []; // sample points along each drawn name, to test for overlaps
    const empires = G.P.map((P, o) => ({ o, worlds: G.pl.filter(p => (o == 0 ? p.o == 0 : p.k && p.k.o == o)) }))
      .filter(e => e.worlds.length && T.owners[e.o])
      .sort((a, b) => (a.o == 0 ? -1 : b.o == 0 ? 1 : b.worlds.length - a.worlds.length));
    for (const { o, worlds } of empires) {
      const A = empireAxis(T, o);
      // On the line along the empire, just past its border, centred on its length.
      const mx = X(A.x) + A.nx * (PAD + H / 2);
      const my = Y(A.y) + A.ny * (PAD + H / 2);
      // Turned whichever way keeps the text the right way up.
      let rot = Math.atan2(A.uy, A.ux);
      if (Math.cos(rot) < -1e-6) rot += Math.PI;
      const text = (o == 0 ? G.empire || DEFAULT_EMPIRE : NAMEP[o]).toUpperCase().split('').join('\u200a');
      const w = x.measureText(text).width;
      const ux = Math.cos(rot);
      const uy = Math.sin(rot);
      const pts = [];
      for (let t = -w / 2; t <= w / 2; t += H / 2) pts.push([mx + ux * t, my + uy * t]);
      if (drawn.some(q => q.some(([a, b]) => pts.some(([c, d]) => Math.hypot(a - c, b - d) < H + 2)))) continue;
      drawn.push(pts);
      x.save();
      x.translate(mx, my);
      x.rotate(rot);
      x.globalAlpha = 0.38; // faint, so it doesn't compete with the map
      x.fillStyle = mc(COL[o]);
      x.fillText(text, 0, 0);
      x.restore();
      // A box around the turned name, for world names to keep clear of.
      const hx = (Math.abs(ux) * w) / 2 + (Math.abs(uy) * H) / 2;
      const hy = (Math.abs(uy) * w) / 2 + (Math.abs(ux) * H) / 2;
      extraBoxes.push([mx - hx - 2, my - hy - 2, mx + hx + 2, my + hy + 2]);
    }
    x.textAlign = 'left';
    x.textBaseline = 'alphabetic';
  }
  placeLabels(x, labels, pr, groups, extraBoxes);

  x.strokeStyle = mc('--mu');
  x.fillStyle = mc('--mu');
  x.lineWidth = 2;
  x.beginPath();
  x.moveTo(bx, by);
  x.lineTo(bx + ly * sc, by);
  x.stroke();
  x.fillText(ly + ' ly', bx + 2, by - 5);
}

// The population you know a world to have: from your latest scan, or from intelligence.
function knownPop(p) {
  const fact = G.pi[p.id] && G.pi[p.id].pop;
  const fromIntel = fact ? parseInt(fact.v.replace(/\D+/g, ''), 10) || 0 : 0;
  return Math.max((p.k && p.k.pop) || 0, fromIntel);
}

// World names zoom thresholds: below LABEL_ZOOM_OWNED only key worlds (and the selection) are
// named; from there all your and known rival worlds; from LABEL_ZOOM_ALL every world.
const LABEL_ZOOM_OWNED = 2.5;
const LABEL_ZOOM_ALL = 4.2;

// Place world names so they don't overlap each other, the worlds or the fleet markers. Each
// name tries a few spots around its world (below-right first, opposite the fleet markers that
// sit above); the most important names are placed first and always shown, others are dropped
// if there's no room.
function placeLabels(x, labels, pr, groups, extra = []) {
  const boxes = [...extra]; // occupied rectangles [x1, y1, x2, y2]
  const hits = b => boxes.some(o => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
  G.pl.forEach(p => {
    if (p._sx != null) boxes.push([p._sx - pr - 1, p._sy - pr - 1, p._sx + pr + 1, p._sy + pr + 1]);
  });
  groups.forEach(list => {
    const f = list[0];
    if (f._x != null) boxes.push([f._x - 7, f._y - 7, f._x + (list.length > 1 ? 14 : 7), f._y + 6]);
  });
  labels.sort((a, b) => a.pri - b.pri);
  for (const l of labels) {
    x.font = (l.bold ? 'bold ' : '') + '11px sans-serif';
    const w = x.measureText(l.text).width;
    const h = 11;
    const spots = [
      [l.px + pr + 3, l.py + pr + h - 1], // below right
      [l.px + pr + 5, l.py + 4], // right
      [l.px - pr - 3 - w, l.py + pr + h - 1], // below left
      [l.px - w / 2, l.py + pr + h + 2], // below
      [l.px - pr - 5 - w, l.py + 4], // left
      [l.px + pr + 3, l.py - pr - 3], // above right
    ];
    let spot = spots.find(([sx, sy]) => !hits([sx - 1, sy - h, sx + w + 1, sy + 2]));
    if (!spot) {
      if (l.pri > 2) continue;
      spot = spots[0];
    }
    boxes.push([spot[0] - 1, spot[1] - h, spot[0] + w + 1, spot[1] + 2]);
    if (l.bg) {
      x.globalAlpha = 0.75;
      x.fillStyle = '#000';
      x.fillRect(spot[0] - 3, spot[1] - h - 1, w + 6, h + 5);
    }
    x.globalAlpha = l.alpha;
    x.fillStyle = l.col;
    x.fillText(l.text, spot[0], spot[1]);
  }
  x.globalAlpha = 1;
  x.font = '11px sans-serif';
}

// Territory, as far as you know (your own worlds, plus rival worlds your scanners have seen, as
// of when you saw them). Each world gives off "influence" that fades smoothly to nothing at
// TERR_REACH ly; an owner's influence is the sum over its worlds, so nearby worlds blend into
// one flowing region instead of a cluster of circles (like metaballs). A point belongs to an
// owner where its influence is above TERR_LEVEL and stronger than any rival's; a little gentle
// noise roughens the edges so they look organic rather than drawn with a compass.
//
// It's worked out on a fixed grid in galaxy coordinates (TERR_CELL ly apart), so it doesn't
// shift as you zoom or pan, and only recomputed when ownership changes. For each owner, every
// grid point gets a "depth": positive inside, zero on the border, negative outside. Borders are
// traced where the depth crosses zero (marching squares, with interpolation, so they're smooth);
// the fill is a small image of the depths, scaled up with smoothing, so its edge is soft.
const TERR_CELL = 8;
// The grid reaches this far past the galaxy's edges, so worlds near an edge get their whole
// territory (a whole number of cells, at least TERR_REACH).
const TERR_PAD = 19 * TERR_CELL;
// A lone world's territory reaches exactly as far as a Basic planetary scanner detects
// (SCN[1].r, 70 ly), so the two always line up. A long reach with a matching threshold makes
// groups of worlds add up to more: two worlds together reach about 100 ly.
const TERR_REACH = 150; // ly at which a world's influence fades to zero
let TERR = { key: null };

// A world's influence at distance d: 1 at the world, easing smoothly to 0 at TERR_REACH.
const influence = d => {
  const t = 1 - (d * d) / (TERR_REACH * TERR_REACH);
  return t > 0 ? t * t : 0;
};
// Influence needed to count as territory: what a lone world gives at the Basic scanner's range.
const TERR_LEVEL = influence(SCN[1].r);

// Gentle, fixed noise (a few overlapping waves), so borders wobble a little.
const terrNoise = (x, y) =>
  0.5 * Math.sin(x / 41 + 1.7 * Math.sin(y / 67)) + 0.35 * Math.sin(y / 29 + x / 53) + 0.25 * Math.sin((x + y) / 19);

// Where an empire's name goes (worked out once per change of borders, in galaxy ly), using the
// empire's largest connected patch of territory: u is the direction of the patch's length (its
// long axis; for a roundish patch, square to the line from the galaxy's middle), n is square to
// that, on the side away from the middle, and (x, y) is the patch's farthest point along n,
// level with the middle of its length.
function empireAxis(T, o) {
  T.axis = T.axis || {};
  if (T.axis[o]) return T.axis[o];
  const W = T.nx;
  // The biggest connected patch.
  const best = terrPatches(T, o).cells.slice(1).reduce((a, c) => (c.length > a.length ? c : a), []);
  const at = k => [(k % W) * TERR_CELL - TERR_PAD, Math.floor(k / W) * TERR_CELL - TERR_PAD];
  let cx = 0, cy = 0;
  for (const k of best) {
    const [gx, gy] = at(k);
    cx += gx;
    cy += gy;
  }
  cx /= best.length || 1;
  cy /= best.length || 1;
  let sxx = 0, syy = 0, sxy = 0;
  for (const k of best) {
    const [gx, gy] = at(k);
    sxx += (gx - cx) ** 2;
    syy += (gy - cy) ** 2;
    sxy += (gx - cx) * (gy - cy);
  }
  // Spread along the long and short axes (eigenvalues of the spread).
  const mid = (sxx + syy) / 2;
  const diff = Math.hypot((sxx - syy) / 2, sxy);
  const out = Math.atan2(cy - GH / 2, cx - GW / 2);
  const ang = mid + diff > 1.6 * (mid - diff) ? 0.5 * Math.atan2(2 * sxy, sxx - syy) : out + Math.PI / 2;
  const ux = Math.cos(ang), uy = Math.sin(ang);
  let nx = -uy, ny = ux;
  if (nx * Math.cos(out) + ny * Math.sin(out) < 0) [nx, ny] = [-nx, -ny];
  // The patch's extent along u and n.
  let uMin = Infinity, uMax = -Infinity, nMax = 0;
  for (const k of best) {
    const [gx, gy] = at(k);
    const u = (gx - cx) * ux + (gy - cy) * uy;
    const n = (gx - cx) * nx + (gy - cy) * ny;
    if (u < uMin) uMin = u;
    if (u > uMax) uMax = u;
    if (n > nMax) nMax = n;
  }
  const um = isFinite(uMin) ? (uMin + uMax) / 2 : 0;
  return (T.axis[o] = { ux, uy, nx, ny, x: cx + ux * um + nx * nMax, y: cy + uy * um + ny * nMax });
}

// Territory as you see it (rivals' worlds as far as you know them), for the map.
function territory() {
  const worlds = G.pl.map(p => ({ p, o: p.o == 0 ? 0 : p.k && p.k.o > 0 ? p.k.o : -1 })).filter(w => w.o >= 0);
  const key = GW + ':' + worlds.map(w => w.p.id + '.' + w.o).join(',');
  if (TERR.key !== key) TERR = buildTerritory(worlds, key, true);
  return TERR;
}
// Territory as it really is (every world's true owner), for the rules: mineral pools follow it.
let TERR_TRUE = { key: null };
function trueTerritory() {
  const worlds = G.pl.filter(p => p.o >= 0).map(p => ({ p, o: p.o }));
  const key = GW + ':' + worlds.map(w => w.p.id + '.' + w.o).join(',');
  if (TERR_TRUE.key !== key) TERR_TRUE = buildTerritory(worlds, key, false);
  return TERR_TRUE;
}
// The territory of the given worlds ([{p, o}]), with border lines for drawing if `lines`.
function buildTerritory(worlds, key, lines) {
  const nx = Math.ceil((GW + 2 * TERR_PAD) / TERR_CELL) + 1;
  const ny = Math.ceil((GH + 2 * TERR_PAD) / TERR_CELL) + 1;
  const owners = [...new Set(worlds.map(w => w.o))];
  // Influence of each owner at every grid point.
  const field = {};
  for (const o of owners) {
    const mine = worlds.filter(w => w.o == o).map(w => w.p);
    const f = new Float32Array(nx * ny);
    for (const p of mine) {
      // Only grid points within reach of the world need updating.
      const i0 = Math.max(0, Math.floor((p.x + TERR_PAD - TERR_REACH) / TERR_CELL));
      const i1 = Math.min(nx - 1, Math.ceil((p.x + TERR_PAD + TERR_REACH) / TERR_CELL));
      const j0 = Math.max(0, Math.floor((p.y + TERR_PAD - TERR_REACH) / TERR_CELL));
      const j1 = Math.min(ny - 1, Math.ceil((p.y + TERR_PAD + TERR_REACH) / TERR_CELL));
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) f[j * nx + i] += influence(Math.hypot(p.x - (i * TERR_CELL - TERR_PAD), p.y - (j * TERR_CELL - TERR_PAD)));
      }
    }
    field[o] = f;
  }
  const out = { key, nx, ny, owners: {} };
  for (const o of owners) {
    const depth = new Float32Array(nx * ny);
    const f = field[o];
    for (let k = 0; k < depth.length; k++) {
      let rival = 0;
      for (const q of owners) if (q != o) rival = Math.max(rival, field[q][k]);
      const gx = (k % nx) * TERR_CELL - TERR_PAD;
      const gy = Math.floor(k / nx) * TERR_CELL - TERR_PAD;
      const level = TERR_LEVEL * (1 + 0.12 * terrNoise(gx, gy));
      // Inside if strong enough, and stronger than every rival (borders meet where they're equal).
      depth[k] = Math.min(f[k] - level, (f[k] - rival) * 0.5);
    }
    out.owners[o] = { depth, lines: lines ? joinSegments(contour(depth, nx, ny)) : null, img: null };
  }
  return out;
}

// Owner o's connected patches of territory T (4-neighbour flood fill over the grid): comp gives
// each grid point's patch number (0 = outside), cells each patch's grid points. Cached in T.
function terrPatches(T, o) {
  T.patches = T.patches || {};
  if (T.patches[o]) return T.patches[o];
  const t = T.owners[o];
  const W = T.nx;
  const comp = new Int32Array(T.nx * T.ny);
  const cells = [null];
  if (t) {
    for (let k0 = 0; k0 < comp.length; k0++) {
      if (comp[k0] || t.depth[k0] <= 0) continue;
      const id = cells.length;
      const list = [k0];
      comp[k0] = id;
      for (let q = 0; q < list.length; q++) {
        const k = list[q];
        const i = k % W;
        for (const m of [i > 0 ? k - 1 : -1, i < W - 1 ? k + 1 : -1, k - W, k + W]) {
          if (m >= 0 && m < comp.length && !comp[m] && t.depth[m] > 0) {
            comp[m] = id;
            list.push(m);
          }
        }
      }
      cells.push(list);
    }
  }
  return (T.patches[o] = { comp, cells });
}
// The patch of owner o's territory T that galaxy point (x, y) is in (0 if outside it). A world
// sits on the grid point nearest it, or failing that any inside point next to it.
function patchAt(T, o, x, y) {
  const { comp } = terrPatches(T, o);
  const i = Math.round((x + TERR_PAD) / TERR_CELL);
  const j = Math.round((y + TERR_PAD) / TERR_CELL);
  for (const [di, dj] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const ii = i + di, jj = j + dj;
    if (ii >= 0 && jj >= 0 && ii < T.nx && jj < T.ny && comp[jj * T.nx + ii]) return comp[jj * T.nx + ii];
  }
  return 0;
}

// Marching squares: line segments (in galaxy ly) where the depth field crosses zero.
function contour(v, nx, ny) {
  const segs = [];
  const C = TERR_CELL;
  const at = (i, j) => v[j * nx + i];
  const lerp = (a, b) => a / (a - b); // where between two corners the value hits zero
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = at(i, j), b = at(i + 1, j), c = at(i + 1, j + 1), d = at(i, j + 1);
      const idx = (a > 0 ? 8 : 0) | (b > 0 ? 4 : 0) | (c > 0 ? 2 : 0) | (d > 0 ? 1 : 0);
      if (idx == 0 || idx == 15) continue;
      const x0 = i * C - TERR_PAD, y0 = j * C - TERR_PAD;
      const top = [x0 + lerp(a, b) * C, y0];
      const right = [x0 + C, y0 + lerp(b, c) * C];
      const bottom = [x0 + lerp(d, c) * C, y0 + C];
      const left = [x0, y0 + lerp(a, d) * C];
      const add = (p, q) => segs.push([p[0], p[1], q[0], q[1]]);
      switch (idx) {
        case 1: case 14: add(left, bottom); break;
        case 2: case 13: add(bottom, right); break;
        case 3: case 12: add(left, right); break;
        case 4: case 11: add(top, right); break;
        case 6: case 9: add(top, bottom); break;
        case 7: case 8: add(left, top); break;
        case 5: add(left, top); add(bottom, right); break;
        case 10: add(top, right); add(left, bottom); break;
      }
    }
  }
  return segs;
}

// Chain contour segments that share end points into polylines (so dotted borders flow evenly).
function joinSegments(segs) {
  const k = (x, y) => Math.round(x * 100) + ',' + Math.round(y * 100);
  const ends = new Map();
  segs.forEach((s, i) => {
    for (const key of [k(s[0], s[1]), k(s[2], s[3])]) {
      if (!ends.has(key)) ends.set(key, []);
      ends.get(key).push(i);
    }
  });
  const used = new Uint8Array(segs.length);
  const lines = [];
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const line = [[segs[i][0], segs[i][1]], [segs[i][2], segs[i][3]]];
    // Grow the line from its tail, then from its head.
    for (const atEnd of [true, false]) {
      for (;;) {
        const tip = atEnd ? line[line.length - 1] : line[0];
        const next = (ends.get(k(tip[0], tip[1])) || []).find(j => !used[j]);
        if (next == null) break;
        used[next] = 1;
        const s = segs[next];
        const far = k(s[0], s[1]) == k(tip[0], tip[1]) ? [s[2], s[3]] : [s[0], s[1]];
        if (atEnd) line.push(far);
        else line.unshift(far);
      }
    }
    lines.push(line);
  }
  return lines;
}

// Draw territory: a soft, faint fill in the owner's colour and a dotted border.
function drawTerritory(x, r, sc, css) {
  const T = territory();
  const X = v => G.ox + v * sc;
  const Y = v => G.oy + v * sc;
  for (const o in T.owners) {
    const t = T.owners[o];
    const col = css(COL[o]);
    if (!t.img) {
      // One pixel per grid point; alpha rises over the first few ly inside the border.
      const cv = document.createElement('canvas');
      cv.width = T.nx;
      cv.height = T.ny;
      const g = cv.getContext('2d');
      const im = g.createImageData(T.nx, T.ny);
      const [cr, cg, cb] = [1, 3, 5].map(k => parseInt(col.slice(k, k + 2), 16));
      for (let k = 0; k < t.depth.length; k++) {
        const a = Math.max(0, Math.min(1, t.depth[k] / 0.35));
        im.data[k * 4] = cr;
        im.data[k * 4 + 1] = cg;
        im.data[k * 4 + 2] = cb;
        im.data[k * 4 + 3] = Math.round(a * 255);
      }
      g.putImageData(im, 0, 0);
      t.img = cv;
    }
    // Stronger than the galaxy's own blue haze behind it, so territory stands out from it.
    x.globalAlpha = o == 0 ? 0.18 : 0.13;
    x.imageSmoothingEnabled = true;
    // Grid point (i, j) is at galaxy (i, j) x TERR_CELL - TERR_PAD, the centre of image pixel (i, j).
    drawVisible(x, t.img, X(-TERR_PAD - TERR_CELL / 2), Y(-TERR_PAD - TERR_CELL / 2), T.nx * TERR_CELL * sc, T.ny * TERR_CELL * sc, r.width, r.height);
    x.globalAlpha = 0.7;
    x.strokeStyle = col;
    x.lineWidth = o == 0 ? 1.6 : 1.3;
    x.setLineDash([2, 4]);
    // Each border line is drawn through the midpoints of its steps with curves, to smooth it.
    x.beginPath();
    for (const line of t.lines) {
      const P = line.map(([a, b]) => [X(a), Y(b)]);
      x.moveTo(P[0][0], P[0][1]);
      for (let i = 1; i < P.length - 1; i++) {
        x.quadraticCurveTo(P[i][0], P[i][1], (P[i][0] + P[i + 1][0]) / 2, (P[i][1] + P[i + 1][1]) / 2);
      }
      x.lineTo(P[P.length - 1][0], P[P.length - 1][1]);
    }
    x.stroke();
    x.setLineDash([]);
  }
  x.globalAlpha = 1;
}

// Send your fleet f to world p, or (p null) to the point (wx, wy) in deep space. Sending it to
// the world it's already at cancels its move.
function sendFleet(f, p, wx, wy) {
  setAuto(f, null);
  f.rescue = null; // your order replaces any rescue it was on (auto-rescue resumes once it's home)
  f.wd = null;
  f.tgt = null;
  f.route = null; // a new order replaces any waypoints
  f.patrol = false;
  if (f.at != null) f.from = f.at; // where it set off from (for a there-and-back patrol)
  if (p) {
    f.dest = p.id === f.at ? null : p.id;
    f.wp = null;
  } else {
    f.dest = null;
    f.wp = { x: Math.max(0, Math.min(GW, Math.round(wx))), y: Math.max(0, Math.min(GH, Math.round(wy))) };
  }
}

// Add world p to the end of fleet f's route: the fleet goes to its destination, then on to
// each waypoint in turn (f.route, world ids). With f.patrol it loops round them for ever.
function addWaypoint(f, p) {
  setAuto(f, null);
  f.tgt = null;
  if (f.dest == null && !f.wp) {
    if (p.id != f.at) f.dest = p.id;
    if (f.patrol && f.at != null) f.route = [...(f.route || []), f.at]; // (start of the loop)
    return;
  }
  f.route = [...(f.route || []), p.id];
}

// The world under a map point if it's within a few pixels, else the point itself.
function snapTarget(pt) {
  const b = G.pl.reduce((m, p) => (dist(p, pt) < dist(m, pt) ? p : m));
  return dist(b, pt) * G.sc <= 14 ? b : pt;
}

// Right-click: with one of your fleets selected, send it there (a world near the cursor, or
// that point in space). Otherwise, on a world, open its menu. (Long-press on touch screens.)
$('#cv').addEventListener('contextmenu', e => {
  e.preventDefault();
  if (!G || G.over) return;
  const r = e.target.getBoundingClientRect();
  const wx = (e.clientX - r.left - G.ox) / G.sc;
  const wy = (e.clientY - r.top - G.oy) / G.sc;
  const tgt = snapTarget({ x: wx, y: wy });
  const f = G.focus == 'fleet' && fl();
  // Ctrl (or Cmd) + right-click on a world adds it as the next waypoint of your fleet's route.
  if (f && tgt.n && (e.ctrlKey || e.metaKey)) {
    addWaypoint(f, tgt);
    return render();
  }
  if (f) {
    sendFleet(f, tgt.n ? tgt : null, wx, wy);
    G.arm = false;
    return render();
  }
  if (tgt.n) showMenu(e.clientX, e.clientY, tgt);
});

// Map tools (G.tool): 'measure' shows the distance between two clicked points and how long the
// trip takes; 'line' and 'circle' add a shape to G.marks (kept with the game) for planning.
// Points snap to a world when you click close to one.
function toolPoint(e) {
  const r = $('#cv').getBoundingClientRect();
  const cx = e.clientX - r.left;
  const cy = e.clientY - r.top;
  const p = G.pl.find(q => q._sx != null && Math.hypot(q._sx - cx, q._sy - cy) < 10);
  return p ? { x: p.x, y: p.y } : { x: (cx - G.ox) / G.sc, y: (cy - G.oy) / G.sc };
}
function toolClick(e) {
  const pt = toolPoint(e);
  if (!G.toolA) {
    G.toolA = pt;
    G.measure = null;
  } else {
    if (G.tool == 'measure') G.measure = { a: G.toolA, b: pt };
    else {
      G.marks = G.marks || [];
      if (G.tool == 'line') G.marks.push({ t: 'line', a: G.toolA, b: pt });
      else G.marks.push({ t: 'circle', c: G.toolA, r: Math.round(dist(G.toolA, pt)) });
    }
    G.toolA = null;
  }
  render();
}
// The speed travel times are given at: the selected fleet's (if yours), else your fastest
// ship class's. Returns [speed, what it is].
function toolSpeed() {
  const f = G.focus == 'fleet' && G.fl.find(x => x.id == G.fsel && x.o == 0);
  if (f) return [fs(f).spd, esc(fname(f))];
  const P = G.P[0];
  const best = Math.max(...P.ds.filter(d => !d.arch).map(d => ds(P, d).spd));
  return [best, 'your fastest ship'];
}

// Tap on the map: select a fleet, select a world, or set the selected fleet's destination.
// Shift+click (while previewing a course) sends the selected fleet there, like a right-click.
$('#cv').addEventListener('click', e => {
  hideMenu();
  if (!G || G.over) return;
  if (e.shiftKey && G.focus == 'fleet' && fl() && !G.nc) {
    const r = e.target.getBoundingClientRect();
    const wx = (e.clientX - r.left - G.ox) / G.sc;
    const wy = (e.clientY - r.top - G.oy) / G.sc;
    const tgt = snapTarget({ x: wx, y: wy });
    sendFleet(fl(), tgt.n ? tgt : null, wx, wy);
    return render();
  }
  if (G.nc) {
    // This "click" was the end of a drag.
    G.nc = 0;
    return;
  }
  if (G.tool) return toolClick(e);
  const r = e.target.getBoundingClientRect();
  const cx = e.clientX - r.left;
  const cy = e.clientY - r.top;
  const wx = (cx - G.ox) / G.sc;
  const wy = (cy - G.oy) / G.sc;

  // A deep-space battle marker opens that battle's summary (battles at worlds are reached from
  // the world's card).
  if (!G.arm) {
    const bm = G.bat.find(b => b._x != null && Math.hypot(b._x - cx, b._y - cy) < 9);
    if (bm) {
      G.bview = bm.id;
      return render();
    }
  }

  // Not right on a planet? Try the nearest fleet marker. A marker can stand for several fleets
  // in one place: tapping it again selects the next one.
  const nearestPlanetPx = G.pl.reduce((m, p) => Math.min(m, Math.hypot(p.x - wx, p.y - wy)), 1e9) * G.sc;
  if (!G.arm && nearestPlanetPx > 7) {
    const hit = G.fl
      .filter(f => f._x != null)
      .map(f => [Math.hypot(f._x - cx, f._y - cy), f])
      .sort((a, b) => a[0] - b[0])[0];
    if (hit && hit[0] < 12) {
      const group = G.fl.filter(f => f._x == hit[1]._x && f._y == hit[1]._y);
      const i = group.findIndex(f => f.id == G.fsel);
      const pick = G.focus == 'fleet' && i >= 0 ? group[(i + 1) % group.length] : group[0];
      // Select the fleet (closing any open drawer).
      Object.assign(G, { fsel: pick.id, focus: 'fleet', drawer: null });
      return render();
    }
  }

  // Nearest planet; taps within a few pixels of one count as tapping it.
  const b = G.pl.map(p => [Math.hypot(p.x - wx, p.y - wy), p]).sort((a, b) => a[0] - b[0])[0];
  const onPlanet = b[0] <= (G.arm ? 14 : 24) / G.sc;
  const p = b[1];

  if (G.arm) {
    // Picking a destination: a planet, or (tapping empty space) that point in deep space.
    // Tapping the fleet's own world cancels its move.
    const f = fl();
    if (f) sendFleet(f, onPlanet ? p : null, wx, wy);
    G.arm = false;
    G.hover = null;
    G.focus = 'fleet';
  } else {
    // Tapping empty space deselects (and closes any drawer): the panel, scanner range and
    // route label go away.
    if (!onPlanet) {
      if (G.focus == 'none' && !G.drawer) return;
      Object.assign(G, { focus: 'none', drawer: null });
      return render();
    }
    Object.assign(G, { sel: p.id, focus: 'planet', drawer: null });
  }
  render();
});

// ---------- Hover cards ----------

// What you know about world p, for its hover card.
function worldTip(p) {
  const k = p.k;
  const owner = p.o == 0 ? 0 : k && k.o >= 0 ? k.o : -1;
  let s = `<b style="color:${owner >= 0 ? mc(COL[owner]) : mc('--tx')}">${p.n}</b>`;
  if (p.o == 0) {
    s += `<br>${Math.round(p.pop)}k people \u00b7 ${res(p)} goods \u00b7 ${p.q.length ? 'building ' + p.q[0].l : 'queue empty'}`;
  } else {
    s += `<br>${owner > 0 ? NAMEP[owner] : k ? 'Unclaimed' : 'Not scanned yet'}` + (owner > 0 && k.pop != null ? ` \u00b7 pop ${k.approx ? 'about ' : ''}${k.pop}k` : '');
  }
  const kh = p.o == 0 ? 2 : (k && k.h) || 0;
  if (kh == 2) s += `<br>${hab(0, p)}% habitable \u00b7 minerals ${p.c.map(Math.round).join('/')}`;
  else if (kh == 1) s += `<br>looks ${habBand(hab(0, p))[0]} (not surveyed)`;
  return s;
}

// ---------- Fleet tooltips ----------

// Fuel range of your fleet f in ly: how far it can fly before running out (on full tanks if it
// is at one of your worlds, as it refuels before leaving), or null if fuel doesn't limit it.
function fuelRange(f) {
  const s = fs(f);
  if (!isFinite(s.months)) return null;
  const home = f.at != null && G.pl[f.at].o == f.o;
  return s.spd * (home ? s.fuelCap / s.fuelUse : s.months);
}

// The fuel line of the course preview from fleet f to tgt (a world or point): [text, colour].
function fuelPreview(f, tgt) {
  const s = fs(f);
  if (!isFinite(s.months)) return null;
  const have = f.at != null && G.pl[f.at].o == f.o ? s.fuelCap / s.fuelUse : s.months;
  const out = Math.ceil(dist(f, tgt) / s.spd - 1e-9);
  if (out > have + 1e-9) return [`not enough fuel: runs out after ${monthsText(have)}`, mc('--bad')];
  if (tgt.n && tgt.o == 0) return ['fuel: enough, refuels there', mc('--mu')];
  const left = have - out;
  if (fuelMonths(f, tgt, true) <= have + 1e-9) return [`fuel: ${monthsText(left)} left there, enough to get home`, mc('--mu')];
  return [`fuel: ${monthsText(left)} left there, not enough to get home`, mc('--p1')];
}

function fleetTip(f) {
  const P = G.P[f.o];
  const own = f.o == 0;
  const full = own || detFleet(f) == 2;
  const head = `<b style="color:${mc(COL[f.o])}">${own ? esc(fname(f)) : NAMEP[f.o] + ' fleet'}</b>`;
  if (!full) return head + `<br>${shipCountText(f)}, ship types unknown`;
  const lines = Object.entries(f.sh)
    .filter(e => e[1] > 0)
    .map(([d, n]) => `${n}\u00d7 ${esc(designTip(P, P.ds[d]))}`);
  if (own && isFinite(fs(f).months)) lines.push('Fuel: ' + fuelText(f, fs(f)));
  return head + '<br>' + lines.join('<br>');
}

function showTip(cx, cy, html) {
  let t = $('#tip');
  if (!t) {
    t = document.createElement('div');
    t.id = 'tip';
    document.body.appendChild(t);
  }
  t.innerHTML = html;
  t.style.display = 'block';
  const w = t.offsetWidth;
  const h = t.offsetHeight;
  t.style.left = Math.min(innerWidth - w - 8, cx + 14) + 'px';
  t.style.top = Math.min(innerHeight - h - 8, cy + 14) + 'px';
}
const hideTip = () => {
  const t = $('#tip');
  if (t) t.style.display = 'none';
};

// Closest zoom: about ZOOM_CLOSE_LY light years across the map's shorter side, enough for a
// world and its immediate neighbours (bigger galaxies zoom further, so it's the same in each).
const ZOOM_CLOSE_LY = 100;
const zoomMax = () => Math.max(8, Math.max(GW, GH) / ZOOM_CLOSE_LY);

// Set zoom to z, keeping the galaxy point under screen position (sx, sy) where it is.
// Zooming all the way out re-centres the map.
function zoomAt(sx, sy, z) {
  const r = $('#cv').getBoundingClientRect();
  const px = sx - r.left;
  const py = sy - r.top;
  // The view as it stands (worked out here rather than taken from the last frame drawn, since
  // several zoom steps can come before the next frame).
  const v = mapView(r);
  const fit = Math.min(v.w / GW, v.h / GH);
  const sc0 = fit * (G.z || 1);
  const wx = (G.cx == null ? GW / 2 : G.cx) + (px - v.x) / sc0; // galaxy point under the cursor
  const wy = (G.cy == null ? GH / 2 : G.cy) + (py - v.y) / sc0;
  G.z = Math.max(1, Math.min(zoomMax(), z));
  // Keep the point under the cursor in place (even at full zoom-out, so the view never jumps
  // back to the centre; the Fit button does that).
  const sc = fit * G.z;
  setCentre(wx - (px - v.x) / sc, wy - (py - v.y) / sc);
  updateStatus(); // the zoom shown in the status line
  drawSoon();
}

// Redraw the map on the next frame, once, however many times it's asked for before then (a
// trackpad sends dozens of wheel events a second).
let drawQueued = false;
function drawSoon() {
  if (drawQueued) return;
  drawQueued = true;
  requestAnimationFrame(() => {
    drawQueued = false;
    if (G) draw();
  });
}

// Move the view's centre, keeping it within the galaxy so you can't lose the map off-screen.
function setCentre(x, y) {
  G.cx = Math.max(0, Math.min(GW, x));
  G.cy = Math.max(0, Math.min(GH, y));
}

// Drag to pan, pinch or mouse wheel to zoom.
{
  const cv = $('#cv');
  const pts = {}; // active pointers
  let dr = null; // current drag

  // Track the mouse: the status line describes what's under it, and while Shift is held (or
  // while picking a destination) the map previews the selected fleet's course to it.
  cv.addEventListener('pointermove', e => {
    if (!G || e.pointerType != 'mouse') return;
    const r = cv.getBoundingClientRect();
    G.mouse = { x: (e.clientX - r.left - G.ox) / G.sc, y: (e.clientY - r.top - G.oy) / G.sc };
    G.shift = e.shiftKey;
    updateStatus();
    if (G.tool && G.toolA && !dr) draw(); // preview the shape being drawn
    if (G.arm || G.shift) {
      G.hover = G.mouse;
      if (!dr) draw();
    } else if (G.hover) {
      G.hover = null;
      if (!dr) draw();
    }
  });
  cv.addEventListener('pointerleave', () => {
    hideTip();
    if (!G) return;
    G.mouse = null;
    updateStatus();
    if (G.hover) {
      G.hover = null;
      draw();
    }
  });
  // Pressing or releasing Shift with the mouse still: start or stop the preview straight away.
  const shiftKey = e => {
    if (e.key != 'Shift' || !G) return;
    G.shift = e.type == 'keydown';
    G.hover = G.shift && G.mouse ? G.mouse : G.arm ? G.hover : null;
    draw();
  };
  addEventListener('keydown', shiftKey);
  addEventListener('keyup', shiftKey);

  // Hovering a fleet marker shows a tooltip: whose fleets they are and, as far as you can see,
  // what's in them, one line per ship class.
  cv.addEventListener('pointermove', e => {
    if (!G || dr || e.pointerType != 'mouse') return hideTip();
    const r = cv.getBoundingClientRect();
    const mx = e.clientX - r.left;
    const my = e.clientY - r.top;
    const hit = G.fl.filter(f => f._x != null && Math.hypot(f._x - mx, f._y - my) < 10);
    if (!hit.length) {
      // A world under the cursor gets a hover card instead.
      const p = G.pl.find(q => q._sx != null && Math.hypot(q._sx - mx, q._sy - my) < 8);
      return p ? showTip(e.clientX, e.clientY, worldTip(p)) : hideTip();
    }
    const group = G.fl.filter(f => f._x == hit[0]._x && f._y == hit[0]._y);
    showTip(e.clientX, e.clientY, group.map(fleetTip).join('<hr>'));
  });

  cv.addEventListener('pointerdown', e => {
    if (!G) return;
    pts[e.pointerId] = [e.clientX, e.clientY];
    dr = { x: e.clientX, y: e.clientY, cx: G.cx == null ? GW / 2 : G.cx, cy: G.cy == null ? GH / 2 : G.cy, m: 0 };
    cv.setPointerCapture(e.pointerId);
  });

  // Forget any drag in progress (e.g. if the window changed size and the button release was
  // missed), so a later mouse move can't jump the view from a stale starting point.
  const reset = () => {
    for (const k in pts) delete pts[k];
    dr = null;
  };
  addEventListener('resize', reset);
  addEventListener('blur', reset);

  cv.addEventListener('pointermove', e => {
    if (!dr || !G || !pts[e.pointerId]) return;
    if (e.pointerType == 'mouse' && e.buttons == 0) return reset(); // no button held: not a drag
    pts[e.pointerId] = [e.clientX, e.clientY];
    const k = Object.keys(pts);
    if (k.length == 2) {
      // Pinch zoom.
      const d = Math.hypot(pts[k[0]][0] - pts[k[1]][0], pts[k[0]][1] - pts[k[1]][1]);
      if (!dr.d0) {
        dr.d0 = d;
        dr.z0 = G.z || 1;
      }
      dr.m = 1;
      // Zoom around the midpoint between the two fingers.
      zoomAt((pts[k[0]][0] + pts[k[1]][0]) / 2, (pts[k[0]][1] + pts[k[1]][1]) / 2, (dr.z0 * d) / dr.d0);
    } else if (dr.m || Math.hypot(e.clientX - dr.x, e.clientY - dr.y) > 6) {
      // Pan (only once the pointer has moved more than 6px, so taps still work).
      dr.m = 1;
      setCentre(dr.cx - (e.clientX - dr.x) / G.sc, dr.cy - (e.clientY - dr.y) / G.sc);
      draw();
    }
  });

  const up = e => {
    delete pts[e.pointerId];
    if (dr && dr.m) {
      // Swallow the click that follows a drag.
      G.nc = 1;
      setTimeout(() => (G.nc = 0), 60);
    }
    if (!Object.keys(pts).length) dr = null;
  };
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', up);

  cv.addEventListener(
    'wheel',
    e => {
      if (!G) return;
      e.preventDefault();
      // Zoom in proportion to how far the wheel/trackpad moved, capped so one flick isn't huge.
      const step = Math.max(-0.25, Math.min(0.25, -e.deltaY * 0.0012));
      zoomAt(e.clientX, e.clientY, (G.z || 1) * Math.exp(step));
    },
    { passive: false }
  );
}
