// Galaxy map: drawing, tapping, panning and zooming.
// The galaxy is GW x GH ly (see data.js). G.sc is pixels per ly; G.ox/G.oy is the screen offset.

// The part of the window the map should frame: the window minus the panels around its edges
// (top bar, left rail, right column; on narrow screens the right column sits at the bottom).
// Returns the centre of that area and its size, in screen pixels.
function mapView(r) {
  const rect = id => ($('#' + id) && $('#' + id).offsetParent ? $('#' + id).getBoundingClientRect() : null);
  const top = rect('top');
  const rail = rect('rail');
  const right = rect('right');
  const narrow = innerWidth <= 700;
  let l = rail && !narrow ? rail.right + 8 : 0;
  let t = narrow && rail ? rail.bottom + 8 : top ? top.bottom + 8 : 0;
  let rr2 = r.width;
  let b = r.height;
  if (right && right.width > 0) {
    if (!narrow) rr2 = right.left - 8;
    else b = Math.min(b, right.top - 8);
  }
  // On narrow screens the empire summary and report toast also sit below the map area.
  if (narrow) for (const id of ['toast', 'stats']) { const e = rect(id); if (e && e.height) b = Math.min(b, e.top - 8); }
  const w = Math.max(100, rr2 - l);
  const h = Math.max(100, b - t);
  return { x: l + w / 2, y: t + h / 2, w, h };
}

function draw() {
  const c = $('#cv');
  const r = c.getBoundingClientRect();
  const dpr = devicePixelRatio || 1;
  c.width = r.width * dpr;
  c.height = r.height * dpr;
  const x = c.getContext('2d');
  x.setTransform(dpr, 0, 0, dpr, 0, 0);

  const L = G.ly;
  const v = mapView(r);
  const sc = Math.min(v.w / GW, v.h / GH) * (G.z || 1);
  G.sc = sc;
  G.ox = v.x - (G.cx == null ? GW / 2 : G.cx) * sc;
  G.oy = v.y - (G.cy == null ? GH / 2 : G.cy) * sc;

  const X = v => G.ox + v * sc; // galaxy -> screen
  const Y = v => G.oy + v * sc;
  const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const sf = G.fl.find(f => f.id == G.fsel);
  const sp = G.pl[G.sel];

  const ring = (px, py, rad, col, a, dash) => {
    x.globalAlpha = a;
    x.strokeStyle = col;
    x.lineWidth = 1.5;
    x.setLineDash(dash || []);
    x.beginPath();
    x.arc(px, py, rad, 0, 7);
    x.stroke();
    x.setLineDash([]);
    x.globalAlpha = 1;
  };

  // A small "x" marking a point in space.
  const cross = (px, py, col) => {
    x.strokeStyle = col;
    x.lineWidth = 1.5;
    x.beginPath();
    x.moveTo(px - 4, py - 4);
    x.lineTo(px + 4, py + 4);
    x.moveTo(px + 4, py - 4);
    x.lineTo(px - 4, py + 4);
    x.stroke();
  };

  if (L.terr) drawTerritory(x, r, sc, css);

  // Scanner coverage of your worlds, plus dashed rings for the selected world and fleet.
  if (L.scan) {
    x.fillStyle = css('--p0');
    x.globalAlpha = 0.06;
    G.pl
      .filter(p => p.o == 0)
      .forEach(p => {
        x.beginPath();
        x.arc(X(p.x), Y(p.y), psr(p) * sc, 0, 7);
        x.fill();
      });
    x.globalAlpha = 1;
  }
  if (L.scan && sp && sp.o == 0) ring(X(sp.x), Y(sp.y), psr(sp) * sc, css('--p0'), 0.8, [6, 4]);
  if (L.scan && sf && sf.o == 0) ring(X(sf.x), Y(sf.y), fleetScan(sf) * sc, css('--p1'), 0.9, [3, 3]);

  // The selected fleet's auto-intercept zone: around the fleet itself, or around the post it
  // defends (marked with an x).
  if (sf && sf.o == 0 && sf.ic) {
    const c = icCentre(sf);
    ring(X(c.x), Y(c.y), sf.ic.r * sc, css('--bad'), 0.9, [8, 4]);
    if (sf.ic.mode != 'fleet') cross(X(c.x), Y(c.y), css('--bad'));
  }

  x.font = '11px sans-serif';
  x.lineWidth = 1;

  // Routes of your moving fleets, labelled with distance and turns.
  if (L.routes) {
    G.fl
      .filter(f => f.o == 0 && moving(f))
      .forEach(f => {
        const t = target(f);
        const d = Math.round(dist(f, t));
        const e = Math.ceil(d / fs(f).spd);
        x.setLineDash([4, 4]);
        x.strokeStyle = css('--p0');
        x.beginPath();
        x.moveTo(X(f.x), Y(f.y));
        x.lineTo(X(t.x), Y(t.y));
        x.stroke();
        x.setLineDash([]);
        if (f.wp) cross(X(t.x), Y(t.y), css('--p0')); // deep-space destination marker
        x.fillStyle = css('--tx');
        x.fillText(d + ' ly, ' + e + 't', (X(f.x) + X(t.x)) / 2 + 4, (Y(f.y) + Y(t.y)) / 2 - 4);
      });
  }

  // While picking a destination with the mouse, show distance/turns to the point under the cursor.
  if (G.arm && sf && sf.o == 0 && G.hover) {
    const d = Math.round(dist(sf, G.hover));
    cross(X(G.hover.x), Y(G.hover.y), css('--tx'));
    x.fillStyle = css('--tx');
    x.fillText(d + ' ly, ' + Math.ceil(d / fs(sf).spd) + 't', X(G.hover.x) + 8, Y(G.hover.y) - 8);
  }

  // Your homeworld (if you still hold it) and your most populous world get highlighted names.
  const homeId = G.pl[G.home] && G.pl[G.home].o == 0 ? G.home : null;
  const bigId = biggestWorld();

  // Planets. Colonised worlds: filled in the owner's colour, with a ring. Surveyed unclaimed
  // worlds: green if habitable for you (brighter = better) or red if not. Others: hollow grey,
  // faintly filled once seen.
  G.pl.forEach(p => {
    const k = p.k;
    const h = hab(0, p);
    const px = X(p.x);
    const py = Y(p.y);
    const owner = p.o == 0 ? 0 : k && k.o >= 0 ? k.o : -1;

    x.beginPath();
    x.arc(px, py, 3.5, 0, 7);
    if (owner >= 0) {
      x.fillStyle = css(COL[owner]);
      x.fill();
      ring(px, py, 6.5, css(COL[owner]), 0.8);
    } else if (L.hab && k && k.h == 2) {
      x.fillStyle = css(h ? '--ok' : '--bad');
      x.globalAlpha = h ? 0.45 + (0.55 * h) / 100 : 0.8;
      x.fill();
      x.globalAlpha = 1;
    } else if (L.hab && k && k.h == 1) {
      // Scanned from a distance but not surveyed: outline in the rough habitability band's colour.
      x.strokeStyle = css(habBand(h)[1]);
      x.lineWidth = 2;
      x.stroke();
    } else {
      x.strokeStyle = css('--un');
      x.lineWidth = 2;
      x.stroke();
      if (k) {
        x.fillStyle = css('--un');
        x.globalAlpha = 0.4;
        x.fill();
        x.globalAlpha = 1;
      }
    }

    if (p.id == G.sel) ring(px, py, 9, css('--tx'), 1);

    // Names: coloured by owner (yours, each rival, unclaimed); your homeworld gold and your most
    // populous world bold, so they stand out.
    if (L.labels && (p.id == G.sel || p.o == 0 || (k && k.o > 0) || (G.z || 1) > 2)) {
      const isHome = p.id == homeId;
      const isBig = p.id == bigId;
      const owner = p.o == 0 ? 0 : k && k.o > 0 ? k.o : -1;
      x.fillStyle = css(isHome ? '--rs' : owner >= 0 ? COL[owner] : '--mu');
      x.font = (isHome || isBig ? 'bold ' : '') + '11px sans-serif';
      x.fillText(p.n, px + 7, py + 3);
      x.font = '11px sans-serif';
    }

    // While picking a destination, label every world with distance/turns. For a fleet carrying
    // colonists, show habitability and who holds the world instead of the distance.
    if (G.arm && sf && sf.o == 0) {
      const d = Math.round(dist(sf, p));
      const turns = Math.ceil(d / fs(sf).spd) + 't';
      if (fs(sf).col > 0) {
        const known = p.o == 0 || (k && k.h == 2);
        let text, col;
        if (k && k.o >= 0) {
          text = (k.o == 0 ? 'yours' : 'held') + ' ' + turns;
          col = css(COL[k.o]);
        } else if (k && k.h == 1) {
          const [band, c] = habBand(h);
          text = '~' + band + ' ' + turns;
          col = css(c);
        } else if (!known) {
          text = '?% ' + turns;
          col = css('--mu');
        } else {
          text = h + '% ' + turns;
          col = css(h ? '--ok' : '--bad');
        }
        x.fillStyle = col;
        x.fillText(text, px - 12, py + 16);
      } else {
        x.fillStyle = css('--tx');
        x.fillText(d + '/' + turns, px - 12, py + 16);
      }
    }
  });

  // Fleets: triangles. At a planet they sit above it (yours to the left, others to the right);
  // in deep space they sit right on their position (so on their route line), and yours point
  // toward their destination. Stacked fleets are spread sideways.
  // Screen positions are saved in f._x/f._y so taps can find them.
  G.fl.forEach(f => (f._x = null));
  const cn = {};
  const visible = L.fleets ? G.fl.filter(f => f.o == 0 || detFleet(f) > 0) : [];
  visible.forEach(f => {
    const key = f.o + '|' + Math.round(f.x) + '|' + Math.round(f.y);
    const i = (cn[key] = (cn[key] || 0) + 1);
    const inSpace = f.at == null;
    if (inSpace) {
      f._x = X(f.x) + (i - 1) * 8;
      f._y = Y(f.y);
    } else {
      f._x = X(f.x) + (f.o ? 8 : -8) + (i - 1) * 8 * (f.o ? 1 : -1);
      f._y = Y(f.y) - 10;
    }
    let angle = 0; // 0 = pointing up
    if (inSpace && f.o == 0 && moving(f)) {
      const t = target(f);
      angle = Math.atan2(t.y - f.y, t.x - f.x) + Math.PI / 2;
    }

    // Jamming fleets get a dotted "noise" ring; your cloaked fleets are drawn faded.
    const st = fs(f);
    if (st.noise > 0) ring(f._x, f._y, 8, css(COL[f.o]), 0.7, [1, 2]);
    const faded = f.o == 0 && st.cloak > 0.2;

    if (f.id == G.fsel) {
      ring(f._x, f._y, 9, css('--tx'), 1);
      x.strokeStyle = css(COL[f.o]);
      x.lineWidth = 3;
      x.globalAlpha = 0.6;
      x.beginPath();
      x.arc(f._x, f._y, 12, 0, 7);
      x.stroke();
      x.globalAlpha = 1;
    }

    x.save();
    x.translate(f._x, f._y);
    x.rotate(angle);
    if (faded) x.globalAlpha = 0.45;
    x.fillStyle = css(COL[f.o]);
    x.beginPath();
    x.moveTo(0, -5);
    x.lineTo(4, 3);
    x.lineTo(-4, 3);
    x.closePath();
    x.fill();
    x.restore();
  });

  // Last turn's battles you fought or saw: a red cross in a ring (tap it for the battle summary).
  G.bat.forEach(b => (b._x = null));
  G.bat
    .filter(b => b.t == G.turn)
    .forEach(b => {
      // At a world, the marker sits just below it so the world itself stays tappable.
      b._x = X(b.x);
      b._y = Y(b.y) + (b.planet != null ? 17 : 0);
      x.strokeStyle = css('--bad');
      x.lineWidth = 2.5;
      x.beginPath();
      x.moveTo(b._x - 7, b._y - 7);
      x.lineTo(b._x + 7, b._y + 7);
      x.moveTo(b._x + 7, b._y - 7);
      x.lineTo(b._x - 7, b._y + 7);
      x.stroke();
      ring(b._x, b._y, 11, css('--bad'), 0.9);
    });

  // Scale bar.
  x.strokeStyle = css('--mu');
  x.fillStyle = css('--mu');
  x.lineWidth = 2;
  x.beginPath();
  x.moveTo(10, r.height - 14);
  x.lineTo(10 + 100 * sc, r.height - 14);
  x.stroke();
  x.fillText('100 ly', 12, r.height - 20);
}

// Territory: each point of the map within TERR_RANGE ly of a world belongs to the owner of the
// nearest such world, as far as you know (your own worlds, plus rival worlds your scanners have
// seen, as of when you saw them). Drawn on a coarse screen grid: a faint fill in the owner's
// colour, and a border line wherever neighbouring cells belong to different owners.
function drawTerritory(x, r, sc, css) {
  const worlds = G.pl
    .map(p => ({ p, o: p.o == 0 ? 0 : p.k && p.k.o > 0 ? p.k.o : -1 }))
    .filter(w => w.o >= 0);
  if (!worlds.length) return;
  const cell = 4; // px
  const cols = Math.ceil(r.width / cell);
  const rows = Math.ceil(r.height / cell);
  const own = new Int8Array(cols * rows).fill(-1);
  const R2 = TERR_RANGE * TERR_RANGE;
  for (let j = 0; j < rows; j++) {
    const gy = ((j + 0.5) * cell - G.oy) / sc;
    for (let i = 0; i < cols; i++) {
      const gx = ((i + 0.5) * cell - G.ox) / sc;
      let best = R2;
      let o = -1;
      for (const w of worlds) {
        const dx = w.p.x - gx;
        const dy = w.p.y - gy;
        const d2 = dx * dx + dy * dy;
        if (d2 < best) {
          best = d2;
          o = w.o;
        }
      }
      own[j * cols + i] = o;
    }
  }
  const cols3 = [0, 1, 2].map(o => css(COL[o]));
  // Fill: your territory a little stronger than rivals'.
  for (let k = 0; k < own.length; k++) {
    if (own[k] < 0) continue;
    x.globalAlpha = own[k] == 0 ? 0.13 : 0.09;
    x.fillStyle = cols3[own[k]];
    x.fillRect((k % cols) * cell, Math.floor(k / cols) * cell, cell, cell);
  }
  // Borders: a segment on each edge between cells of different owners, in the inner owner's colour.
  x.globalAlpha = 0.6;
  x.lineWidth = 1.5;
  for (let o = 0; o < 3; o++) {
    x.strokeStyle = cols3[o];
    x.beginPath();
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        if (own[j * cols + i] != o) continue;
        const px = i * cell;
        const py = j * cell;
        if (i == cols - 1 || own[j * cols + i + 1] != o) { x.moveTo(px + cell, py); x.lineTo(px + cell, py + cell); }
        if (i == 0 || own[j * cols + i - 1] != o) { x.moveTo(px, py); x.lineTo(px, py + cell); }
        if (j == rows - 1 || own[(j + 1) * cols + i] != o) { x.moveTo(px, py + cell); x.lineTo(px + cell, py + cell); }
        if (j == 0 || own[(j - 1) * cols + i] != o) { x.moveTo(px, py); x.lineTo(px + cell, py); }
      }
    }
    x.stroke();
  }
  x.globalAlpha = 1;
}

// Tap on the map: select a fleet, select a world, or set the selected fleet's destination.
$('#cv').addEventListener('click', e => {
  if (!G || G.over) return;
  if (G.nc) {
    // This "click" was the end of a drag.
    G.nc = 0;
    return;
  }
  const r = e.target.getBoundingClientRect();
  const cx = e.clientX - r.left;
  const cy = e.clientY - r.top;
  const wx = (cx - G.ox) / G.sc;
  const wy = (cy - G.oy) / G.sc;

  // A battle marker opens that battle's summary.
  if (!G.arm) {
    const bm = G.bat.find(b => b._x != null && Math.hypot(b._x - cx, b._y - cy) < 9);
    if (bm) {
      G.bview = bm.id;
      return render();
    }
  }

  // Not right on a planet? Try the nearest fleet triangle.
  const nearestPlanetPx = G.pl.reduce((m, p) => Math.min(m, Math.hypot(p.x - wx, p.y - wy)), 1e9) * G.sc;
  if (!G.arm && nearestPlanetPx > 7) {
    const f = G.fl
      .filter(f => f._x != null)
      .map(f => [Math.hypot(f._x - cx, f._y - cy), f])
      .sort((a, b) => a[0] - b[0])[0];
    if (f && f[0] < 12) {
      // Select the fleet: the selection card shows it. The detail panel only follows along if
      // it's already showing a world or fleet.
      G.fsel = f[1].id;
      G.focus = 'fleet';
      if (G.tab == 'planet') G.tab = 'fleet';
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
    if (f) {
      setAuto(f, null);
      f.wd = null;
      if (onPlanet) {
        f.dest = p.id === f.at ? null : p.id;
        f.wp = null;
      } else {
        f.dest = null;
        f.wp = { x: Math.max(0, Math.min(GW, Math.round(wx))), y: Math.max(0, Math.min(GH, Math.round(wy))) };
      }
    }
    G.arm = false;
    G.hover = null;
    G.focus = 'fleet';
  } else {
    if (!onPlanet) return;
    G.sel = p.id;
    G.focus = 'planet';
    if (G.tab == 'fleet') G.tab = 'planet';
  }
  render();
});

// Set zoom to z, keeping the galaxy point under screen position (sx, sy) where it is.
// Zooming all the way out re-centres the map.
function zoomAt(sx, sy, z) {
  const r = $('#cv').getBoundingClientRect();
  const px = sx - r.left;
  const py = sy - r.top;
  const wx = (px - G.ox) / G.sc; // galaxy point under the cursor before zooming
  const wy = (py - G.oy) / G.sc;
  G.z = Math.max(1, Math.min(8, z));
  if (G.z == 1) {
    G.cx = G.cy = null;
  } else {
    const v = mapView(r);
    const sc = Math.min(v.w / GW, v.h / GH) * G.z;
    G.cx = wx - (px - v.x) / sc;
    G.cy = wy - (py - v.y) / sc;
  }
  draw();
}

// Drag to pan, pinch or mouse wheel to zoom.
{
  const cv = $('#cv');
  const pts = {}; // active pointers
  let dr = null; // current drag

  // While picking a destination, track the mouse so the map can show distance to the cursor.
  cv.addEventListener('pointermove', e => {
    if (!G || !G.arm || e.pointerType != 'mouse') return;
    const r = cv.getBoundingClientRect();
    G.hover = { x: (e.clientX - r.left - G.ox) / G.sc, y: (e.clientY - r.top - G.oy) / G.sc };
    if (!dr) draw();
  });
  cv.addEventListener('pointerleave', () => {
    if (G && G.hover) {
      G.hover = null;
      draw();
    }
  });

  cv.addEventListener('pointerdown', e => {
    if (!G) return;
    pts[e.pointerId] = [e.clientX, e.clientY];
    dr = { x: e.clientX, y: e.clientY, cx: G.cx == null ? GW / 2 : G.cx, cy: G.cy == null ? GH / 2 : G.cy, m: 0 };
    cv.setPointerCapture(e.pointerId);
  });

  cv.addEventListener('pointermove', e => {
    if (!dr || !G || !pts[e.pointerId]) return;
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
      G.cx = dr.cx - (e.clientX - dr.x) / G.sc;
      G.cy = dr.cy - (e.clientY - dr.y) / G.sc;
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
