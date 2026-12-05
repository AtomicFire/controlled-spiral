// Ship icon styles: blueprint-style outline drawings of each hull, one family of shapes per
// style. Each empire draws its ships in its own style (P.style; yours is picked on the setup
// screen). A hull plan is an SVG path in a 32 x 32 box (nose at the top), plus the points where
// part markings go: e = engines (exhaust lines), w = weapons (rings), m = modules (boxes).

const SHIP_STYLES = [
  ['angular', 'Angular'],
  ['hex', 'Hex modules'],
  ['insect', 'Insectoid'],
  ['ring', 'Ringship'],
  ['crystal', 'Crystal'],
  ['truss', 'Truss frame'],
  ['manta', 'Manta'],
  ['hammer', 'Hammerhead'],
];
const DEFAULT_SHIP_STYLE = 'angular';

// Relative size of each hull (by hull index: scout, frigate, cruiser, colony, battleship,
// dreadnought), for the styles whose shapes are built up from parts.
const HULL_SIZE = [1, 2, 3, 2, 4, 5];

const f1 = v => v.toFixed(1);
const ellipsePath = (cx, cy, rx, ry) =>
  `M${f1(cx - rx)} ${f1(cy)} A${f1(rx)} ${f1(ry)} 0 1 0 ${f1(cx + rx)} ${f1(cy)} A${f1(rx)} ${f1(ry)} 0 1 0 ${f1(cx - rx)} ${f1(cy)} Z `;
const hexPath = (cx, cy, r) => {
  let s = '';
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i + Math.PI / 6;
    s += (i ? 'L' : 'M') + f1(cx + r * Math.cos(a)) + ' ' + f1(cy + r * Math.sin(a)) + ' ';
  }
  return s + 'Z ';
};

// Angular: hand-drawn plans, by hull index.
const ANGULAR = [
  { p: 'M16 3 L21 21 L18 19.5 L16 27 L14 19.5 L11 21 Z', e: [[16, 27]], w: [[16, 6]], m: [[16, 15]] },
  { p: 'M16 3 L19 12 L26 20 L26 24 L19 22 L18 27 L14 27 L13 22 L6 24 L6 20 L13 12 Z', e: [[14.8, 27], [17.2, 27]], w: [[7, 21], [25, 21]], m: [[16, 12], [16, 18]] },
  { p: 'M16 2 L19 9 L20 16 L27 22 L27 26 L20 25 L19 29 L13 29 L12 25 L5 26 L5 22 L12 16 L13 9 Z', e: [[14.5, 29], [17.5, 29]], w: [[16, 5], [6, 23], [26, 23]], m: [[16, 12], [16, 19]] },
  { p: 'M16 4 C22 4 23 10 23 15 L23 23 L19 27.5 L13 27.5 L9 23 L9 15 C9 10 10 4 16 4 Z M5 15 L9 15 L9 20 L5 20 Z M23 15 L27 15 L27 20 L23 20 Z', e: [[16, 27.5]], w: [], m: [[16, 11], [7, 17.5], [25, 17.5]] },
  { p: 'M16 2 L22 12 L28 23 L28 28 L20 27 L19 30 L13 30 L12 27 L4 28 L4 23 L10 12 Z', e: [[13.5, 30], [16, 30], [18.5, 30]], w: [[16, 5], [8, 20], [24, 20], [5, 25], [27, 25]], m: [[16, 13], [16, 20]] },
  { p: 'M16 1 L20 7 L21 13 L29 20 L30 27 L22 27 L21 31 L11 31 L10 27 L2 27 L3 20 L11 13 L12 7 Z', e: [[12.5, 31], [15, 31], [17, 31], [19.5, 31]], w: [[16, 4], [13, 9], [19, 9], [5, 22], [27, 22], [4, 26], [28, 26]], m: [[16, 12], [16, 18], [16, 24]] },
];

// The other styles build each hull from its size n (and h, the hull index; 3 = colony hull).
const SHIP_PLANS = {
  angular: h => ANGULAR[h],

  // Hex modules: a column of hexagonal sections, with side sections on bigger hulls.
  hex: h => {
    const n = HULL_SIZE[h];
    const r = 3.6;
    const dy = 6.2;
    const rows = n + 1;
    const y0 = 16 - ((rows - 1) * dy) / 2;
    const cells = [];
    for (let i = 0; i < rows; i++) {
      const y = y0 + i * dy;
      cells.push([16, y]);
      if (h == 3 && i == 1) cells.push([16 - 6.3, y], [16 + 6.3, y]);
      if (n >= 3 && i == rows - 2) cells.push([16 - 6.3, y + 3.1], [16 + 6.3, y + 3.1]);
      if (n >= 5 && i == 1) cells.push([16 - 6.3, y + 3.1], [16 + 6.3, y + 3.1]);
    }
    const spine = cells.filter(c => c[0] == 16);
    const wings = cells.filter(c => c[0] != 16);
    const last = spine[spine.length - 1];
    return {
      p: cells.map(c => hexPath(c[0], c[1], r)).join(''),
      e: n >= 4 ? [[14, last[1] + r], [18, last[1] + r]] : [[16, last[1] + r]],
      w: [[16, cells[0][1]], ...wings],
      m: spine.slice(1, -1).concat(h == 3 ? wings : []),
    };
  },

  // Insectoid: body segments with mandibles at the front and legs down the sides.
  insect: h => {
    const n = HULL_SIZE[h];
    const len = 6 + n * 4;
    const sz = [3, 3.6, 4.2, 4.8, 5.4];
    const k = Math.min(n, 3) + 1;
    const segs = [];
    let y = 16 - len / 2;
    for (let i = 0; i < k; i++) {
      const ry = len / k / 2;
      const rx = sz[Math.min(i + n - 1, 4)] * (i == 0 ? 0.7 : 1);
      segs.push([16, y + ry, rx, ry]);
      y += ry * 2;
    }
    let p = segs.map(s => ellipsePath(s[0], s[1], s[2], s[3])).join('');
    const hd = segs[0];
    const jawY = hd[1] - hd[3] - 2.5;
    p += `M${f1(16 - hd[2] * 0.6)} ${f1(hd[1] - hd[3] + 0.5)} L${f1(16 - hd[2] - 1.5)} ${f1(jawY)} M${f1(16 + hd[2] * 0.6)} ${f1(hd[1] - hd[3] + 0.5)} L${f1(16 + hd[2] + 1.5)} ${f1(jawY)} `;
    const legs = [];
    segs.slice(1).forEach(s => {
      const l = s[2] + 2 + n * 0.6;
      p += `M${f1(16 - s[2])} ${f1(s[1])} L${f1(16 - l)} ${f1(s[1] - 2)} L${f1(16 - l - 1)} ${f1(s[1] + 2.5)} M${f1(16 + s[2])} ${f1(s[1])} L${f1(16 + l)} ${f1(s[1] - 2)} L${f1(16 + l + 1)} ${f1(s[1] + 2.5)} `;
      legs.push([16 - l, s[1] - 2], [16 + l, s[1] - 2]);
    });
    const t = segs[segs.length - 1];
    return { p, e: [[16, t[1] + t[3]]], w: [[16 - hd[2] - 1.5, jawY], [16 + hd[2] + 1.5, jawY], ...legs], m: segs.slice(1).map(s => [16, s[1]]) };
  },

  // Ringship: a central spine through rings (a habitat wheel on the colony hull).
  ring: h => {
    const n = HULL_SIZE[h];
    const top = 4;
    const bot = 28;
    let p = `M16 ${top} L17 ${top + 3} L17 ${bot} L15 ${bot} L15 ${top + 3} Z `;
    const rings = [];
    for (let i = 0; i < n; i++) {
      const y = top + 6 + i * ((bot - top - 9) / Math.max(1, n - 1));
      const r = 4 + n * 1.6 - i * 0.8;
      rings.push([16, y, r]);
      p += ellipsePath(16, y, r, r * 0.38);
    }
    if (h == 3) p += ellipsePath(16, 16, 8, 8) + ellipsePath(16, 16, 5.5, 5.5);
    return {
      p,
      e: n >= 3 ? [[15, bot], [17, bot]] : [[16, bot]],
      w: [[16, top], ...rings.flatMap(r => [[16 - r[2], r[1]], [16 + r[2], r[1]]])],
      m: h == 3 ? [[16, 10.5], [8, 16], [24, 16]] : rings.map(r => [16, r[1]]),
    };
  },

  // Crystal: a faceted diamond, with shards at the sides and front on bigger hulls.
  crystal: h => {
    const n = HULL_SIZE[h];
    const L = 10 + n * 3.4;
    const W = 3 + n * 1.3;
    const top = 16 - L / 2;
    const bot = 16 + L / 2;
    const mid = top + L * 0.45;
    let p = `M16 ${f1(top)} L${f1(16 + W)} ${f1(mid)} L16 ${f1(bot)} L${f1(16 - W)} ${f1(mid)} Z M16 ${f1(top)} L16 ${f1(bot)} M${f1(16 - W)} ${f1(mid)} L${f1(16 + W)} ${f1(mid)} `;
    const tips = [];
    const tails = [];
    if (n >= 2) {
      const s = W * 0.9;
      [-1, 1].forEach(d => {
        const x = 16 + d * (W + s * 0.6);
        const y = top + L * 0.55;
        p += `M${f1(x)} ${f1(y - s * 1.5)} L${f1(x + s * 0.6)} ${f1(y)} L${f1(x)} ${f1(y + s * 1.2)} L${f1(x - s * 0.6)} ${f1(y)} Z `;
        tips.push([x, y - s * 1.5]);
        tails.push([x, y + s * 1.2]);
      });
    }
    if (n >= 4) {
      const s = W * 0.6;
      [-1, 1].forEach(d => {
        const x = 16 + d * W * 0.55;
        const y = top + L * 0.15;
        p += `M${f1(x)} ${f1(y - s)} L${f1(x + s * 0.5)} ${f1(y + s * 0.4)} L${f1(x)} ${f1(y + s * 1.2)} L${f1(x - s * 0.5)} ${f1(y + s * 0.4)} Z `;
      });
    }
    if (h == 3) p += hexPath(16, mid, 2.6);
    return {
      p,
      e: [[16, bot], ...tails],
      w: [[16, top + 1], ...tips, [16 - W, mid], [16 + W, mid]],
      m: [[16, top + L * 0.3], [16, top + L * 0.6], [16, top + L * 0.8]],
    };
  },

  // Truss frame: an open girder frame with cross-bracing and pods on struts.
  truss: h => {
    const n = HULL_SIZE[h];
    const L = 10 + n * 3.6;
    const top = 16 - L / 2;
    const bot = 16 + L / 2;
    const w = 2.2;
    let p = `M${16 - w} ${f1(top)} L${16 - w} ${f1(bot)} M${16 + w} ${f1(top)} L${16 + w} ${f1(bot)} `;
    const k = n + 2;
    for (let i = 0; i <= k; i++) {
      const y = top + (i * L) / k;
      p += `M${16 - w} ${f1(y)} L${16 + w} ${f1(y)} `;
      if (i < k) p += `M${16 - w} ${f1(y)} L${16 + w} ${f1(y + L / k)} `;
    }
    const pods = [];
    const off = w + 3 + n * 0.5;
    for (let i = 0; i < Math.min(n, 3); i++) {
      const y = top + L * (0.3 + i * 0.22);
      pods.push([16 - off, y], [16 + off, y]);
      p += `M${16 - w} ${f1(y)} L${f1(16 - off + 1.6)} ${f1(y)} M${16 + w} ${f1(y)} L${f1(16 + off - 1.6)} ${f1(y)} `;
      [16 - off, 16 + off].forEach(x => (p += `M${f1(x - 1.6)} ${f1(y - 2)} L${f1(x + 1.6)} ${f1(y - 2)} L${f1(x + 1.6)} ${f1(y + 2)} L${f1(x - 1.6)} ${f1(y + 2)} Z `));
    }
    p += `M${16 - w - 1} ${f1(top)} L16 ${f1(top - 2)} L${16 + w + 1} ${f1(top)} `;
    return {
      p,
      e: [[16 - w, bot], [16 + w, bot]],
      w: [[16, top - 1], ...pods],
      m: h == 3 ? pods : [[16, top + L * 0.3], [16, top + L * 0.55], [16, top + L * 0.8]],
    };
  },

  // Manta: a broad curved flying wing with two horns at the front.
  manta: h => {
    const n = HULL_SIZE[h];
    const span = 7 + n * 2.3;
    const top = 16 - 5 - n * 1.2;
    const bot = 16 + 3 + n * 1.2;
    let p =
      `M16 ${f1(top)} C${f1(19)} ${f1(top + 2)} ${f1(16 + span * 0.7)} ${f1(bot - 6)} ${f1(16 + span)} ${f1(bot)} ` +
      `C${f1(16 + span * 0.6)} ${f1(bot - 2.5)} ${f1(19)} ${f1(bot - 1)} 16 ${f1(bot + 1)} ` +
      `C${f1(13)} ${f1(bot - 1)} ${f1(16 - span * 0.6)} ${f1(bot - 2.5)} ${f1(16 - span)} ${f1(bot)} ` +
      `C${f1(16 - span * 0.7)} ${f1(bot - 6)} ${f1(13)} ${f1(top + 2)} 16 ${f1(top)} Z `;
    p += `M13.5 ${f1(top + 3)} L12.5 ${f1(top - 0.5)} M18.5 ${f1(top + 3)} L19.5 ${f1(top - 0.5)} `;
    if (n >= 3) p += `M16 ${f1(bot + 1)} L16 ${f1(bot + 3.5)} `;
    if (h == 3) p += ellipsePath(16, 16, 3, 2.4);
    return {
      p,
      e: n >= 3 ? [[13, bot - 1], [16, bot + 3.5], [19, bot - 1]] : [[16, bot + 1]],
      w: [[12.5, top - 0.5], [19.5, top - 0.5], [16 - span, bot], [16 + span, bot], [16 - span * 0.55, bot - 4], [16 + span * 0.55, bot - 4], [16, top + 1]],
      m: [[16, top + 5], [16, 16], [16 - span * 0.35, bot - 3.5], [16 + span * 0.35, bot - 3.5]],
    };
  },

  // Hammerhead: a long spine with a wide crossbar head; side pods on bigger hulls.
  hammer: h => {
    const n = HULL_SIZE[h];
    const top = 16 - 7 - n * 1.5;
    const bot = 16 + 7 + n * 1.5;
    const hw = 4 + n * 2.4;
    const hh = 2.2 + n * 0.4;
    const sw = 1.2 + n * 0.35;
    const tail = sw + 2 + n * 0.6;
    let p =
      `M${f1(16 - hw)} ${f1(top)} L${f1(16 + hw)} ${f1(top)} L${f1(16 + hw - 1)} ${f1(top + hh)} L${f1(16 + sw)} ${f1(top + hh)} ` +
      `L${f1(16 + sw)} ${f1(bot - 3)} L${f1(16 + tail)} ${f1(bot)} L${f1(16 - tail)} ${f1(bot)} L${f1(16 - sw)} ${f1(bot - 3)} ` +
      `L${f1(16 - sw)} ${f1(top + hh)} L${f1(16 - hw + 1)} ${f1(top + hh)} Z `;
    const pods = [];
    if (n >= 3) {
      const y = top + (bot - top) * 0.55;
      const ow = sw + 3 + n * 0.6;
      pods.push([16 - ow, y], [16 + ow, y]);
      p += `M${f1(16 - sw)} ${f1(y)} L${f1(16 - ow + 1.4)} ${f1(y)} M${f1(16 + sw)} ${f1(y)} L${f1(16 + ow - 1.4)} ${f1(y)} `;
      p += ellipsePath(16 - ow, y, 1.4, 2.6) + ellipsePath(16 + ow, y, 1.4, 2.6);
    }
    if (h == 3) p += ellipsePath(16, top + (bot - top) * 0.5, 2.6, 3.4);
    const hy = top + hh * 0.5;
    return {
      p,
      e: [[16 - sw - 1, bot], [16 + sw + 1, bot], ...pods.map(q => [q[0], q[1] + 2.6])],
      w: [[16 - hw, hy], [16 + hw, hy], [16, hy], [16 - hw * 0.5, hy], [16 + hw * 0.5, hy], ...pods.map(q => [q[0], q[1] - 2.6])],
      m: [[16, top + (bot - top) * 0.35], [16, top + (bot - top) * 0.55], [16, top + (bot - top) * 0.75]],
    };
  },
};

// Hull plans don't change, so each style's plans are worked out once.
const PLAN_CACHE = {};
function shipPlan(style, h) {
  const k = style + ':' + h;
  if (!PLAN_CACHE[k]) PLAN_CACHE[k] = (SHIP_PLANS[style] || SHIP_PLANS[DEFAULT_SHIP_STYLE])(h);
  return PLAN_CACHE[k];
}

// Which modules get a marking first when a hull has fewer module spots than modules.
const MODULE_ORDER = ['col', 'hab', 'tank2', 'tank', 'boom', 'skim', 'scoop', 'reg', 'scan2', 'scan', 'cloak2', 'cloak', 'dfl', 'shd', 'jam2', 'jam', 'neu', 'tri', 'arm'];

// SVG markup for design d (hull d.h, parts d.s) in a style, size px x px (no outer <svg>).
function shipArt(style, d, px) {
  const H = shipPlan(style, d.h);
  const parts = (d.s || []).filter(k => PARTS[k] && PARTS[k].ic);
  const eng = parts.filter(k => PARTS[k].cat == 'eng');
  const wpn = parts.filter(k => PARTS[k].cat == 'wpn');
  const mod = parts.filter(k => !PARTS[k].cat).sort((a, b) => MODULE_ORDER.indexOf(a) - MODULE_ORDER.indexOf(b));
  const sw = px < 20 ? 1.4 : px > 40 ? 0.9 : 1.1;
  let o = `<path d="${H.p}" fill="none" stroke="var(--mu)" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round"/>`;
  if (eng.length) {
    H.e.forEach((pt, i) => {
      o += `<path d="M${f1(pt[0])} ${f1(pt[1])} L${f1(pt[0])} ${f1(Math.min(32, pt[1] + 2.4))}" stroke="${PARTS[eng[i % eng.length]].ic}" stroke-width="1.6" stroke-linecap="round"/>`;
    });
  }
  H.w.slice(0, wpn.length).forEach((pt, i) => {
    o += `<circle cx="${f1(pt[0])}" cy="${f1(pt[1])}" r="1.3" fill="none" stroke="${PARTS[wpn[i]].ic}" stroke-width="1"/>`;
  });
  H.m.slice(0, mod.length).forEach((pt, i) => {
    o += `<rect x="${f1(pt[0] - 1.3)}" y="${f1(pt[1] - 1.3)}" width="2.6" height="2.6" fill="none" stroke="${PARTS[mod[i]].ic}" stroke-width="1"/>`;
  });
  return o;
}
