// Galaxy map: drawing, tapping, panning and zooming.
// The galaxy is GW x GH ly (see data.js). G.sc is pixels per ly; G.ox/G.oy is the screen offset.

function draw() {
  const c = $('#cv');
  const r = c.getBoundingClientRect();
  const dpr = devicePixelRatio || 1;
  c.width = r.width * dpr;
  c.height = r.height * dpr;
  const x = c.getContext('2d');
  x.setTransform(dpr, 0, 0, dpr, 0, 0);

  const L = G.ly;
  const sc = Math.min(r.width / GW, r.height / GH) * (G.z || 1);
  G.sc = sc;
  G.ox = r.width / 2 - (G.cx == null ? GW / 2 : G.cx) * sc;
  G.oy = r.height / 2 - (G.cy == null ? GH / 2 : G.cy) * sc;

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
  if (L.scan && sf && sf.o == 0) ring(X(sf.x), Y(sf.y), (fs(sf).scan || 55) * sc, css('--p1'), 0.9, [3, 3]);

  x.font = '11px sans-serif';
  x.lineWidth = 1;

  // Routes of your moving fleets, labelled with distance and turns.
  if (L.routes) {
    G.fl
      .filter(f => f.o == 0 && f.dest != null)
      .forEach(f => {
        const t = G.pl[f.dest];
        const d = Math.round(dist(f, t));
        const e = Math.ceil(d / fs(f).spd);
        x.setLineDash([4, 4]);
        x.strokeStyle = css('--p0');
        x.beginPath();
        x.moveTo(X(f.x), Y(f.y));
        x.lineTo(X(t.x), Y(t.y));
        x.stroke();
        x.setLineDash([]);
        x.fillStyle = css('--tx');
        x.fillText(d + ' ly, ' + e + 't', (X(f.x) + X(t.x)) / 2 + 4, (Y(f.y) + Y(t.y)) / 2 - 4);
      });
  }

  // Planets: filled in the owner's colour if known, hollow otherwise.
  G.pl.forEach(p => {
    const k = p.k;
    const h = hab(0, p);
    const px = X(p.x);
    const py = Y(p.y);

    if (L.hab && k && k.o < 0 && k.h) ring(px, py, 6, css(h ? '--ok' : '--bad'), 1);

    x.beginPath();
    x.arc(px, py, 3.5, 0, 7);
    if (k && k.o >= 0) {
      x.fillStyle = css(COL[k.o]);
      x.fill();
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

    x.fillStyle = css('--mu');
    if (L.labels && (p.id == G.sel || p.o == 0 || (G.z || 1) > 2)) x.fillText(p.n, px + 7, py + 3);

    // While picking a destination, label every world with distance/turns.
    if (G.arm && sf && sf.o == 0) {
      const d = Math.round(dist(sf, p));
      x.fillStyle = css('--tx');
      x.fillText(d + '/' + Math.ceil(d / fs(sf).spd) + 't', px - 12, py + 16);
    }
  });

  // Fleets: triangles above the planet (yours to the left, others to the right), offset when stacked.
  // Their screen positions are saved in f._x/f._y so taps can find them.
  G.fl.forEach(f => (f._x = null));
  const cn = {};
  const visible = L.fleets ? G.fl.filter(f => f.o == 0 || det(f.x, f.y) > 0) : [];
  visible.forEach(f => {
    const key = f.o + '|' + Math.round(f.x) + '|' + Math.round(f.y);
    const i = (cn[key] = (cn[key] || 0) + 1);
    f._x = X(f.x) + (f.o ? 8 : -8) + (i - 1) * 8 * (f.o ? 1 : -1);
    f._y = Y(f.y) - 10;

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

    x.fillStyle = css(COL[f.o]);
    x.beginPath();
    x.moveTo(f._x, f._y - 5);
    x.lineTo(f._x + 4, f._y + 3);
    x.lineTo(f._x - 4, f._y + 3);
    x.closePath();
    x.fill();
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

  // Not right on a planet? Try the nearest fleet triangle.
  const nearestPlanetPx = G.pl.reduce((m, p) => Math.min(m, Math.hypot(p.x - wx, p.y - wy)), 1e9) * G.sc;
  if (!G.arm && nearestPlanetPx > 7) {
    const f = G.fl
      .filter(f => f._x != null)
      .map(f => [Math.hypot(f._x - cx, f._y - cy), f])
      .sort((a, b) => a[0] - b[0])[0];
    if (f && f[0] < 12) {
      G.fsel = f[1].id;
      G.tab = 'fleet';
      return render();
    }
  }

  const b = G.pl.map(p => [Math.hypot(p.x - wx, p.y - wy), p]).sort((a, b) => a[0] - b[0])[0];
  if (b[0] > 24 / G.sc) return;
  const p = b[1];

  if (G.arm) {
    // Tapping the fleet's own world cancels its move.
    const f = fl();
    if (f) {
      f.dest = p.id === f.at ? null : p.id;
      f.auto = null;
    }
    G.arm = false;
    G.tab = 'fleet';
  } else {
    G.sel = p.id;
    G.tab = 'planet';
  }
  render();
});

// Drag to pan, pinch or mouse wheel to zoom.
{
  const cv = $('#cv');
  const pts = {}; // active pointers
  let dr = null; // current drag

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
      G.z = Math.max(1, Math.min(8, (dr.z0 * d) / dr.d0));
      draw();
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
      G.z = Math.max(1, Math.min(8, (G.z || 1) * (e.deltaY < 0 ? 1.2 : 1 / 1.2)));
      draw();
    },
    { passive: false }
  );
}
