// Fountain pen (uncapped). Units metres, tip at origin, axis +Y, nib face +Z, feed -Z.
// Proportions measured from work/vida/refs/pen.png (length 0.145; radial scaled to the ~0.0115 contract diameter).
import * as THREE from 'three';

const ZA = -0.0012;              // body axis sits below the tip (nib rides on top of the feed)
const SEG = 40;                  // lathe segments
const RS = 1.05;                 // radial scale of the body lathes (barrel diameter 0.0124, closer to the reference proportion)

// ---------- helpers ----------
const V2 = (r, y) => new THREE.Vector2(r, y);
function rng(seed) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296); }
function cnv(W, H) { const c = document.createElement('canvas'); c.width = W; c.height = H; return [c, c.getContext('2d')]; }

// Replace each interior corner of a profile with a small fillet (quadratic arc) so edges catch light.
function fillet(pts, radius, steps = 3) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i], a = pts[i - 1], b = pts[i + 1];
    const r = Array.isArray(radius) ? radius[i] : radius;
    if (!r) { out.push(p); continue; }
    const da = a.clone().sub(p), db = b.clone().sub(p);
    const ra = Math.min(r, da.length() / 2), rb = Math.min(r, db.length() / 2);
    const p0 = p.clone().add(da.normalize().multiplyScalar(ra)), p2 = p.clone().add(db.normalize().multiplyScalar(rb));
    for (let k = 0; k <= steps; k++) {
      const t = k / steps, u = 1 - t;
      out.push(new THREE.Vector2(u * u * p0.x + 2 * u * t * p.x + t * t * p2.x, u * u * p0.y + 2 * u * t * p.y + t * t * p2.y));
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

// Piecewise-linear lookup over [[x, y], ...] (x ascending), smoothstepped between knots.
function table(rows) {
  return x => {
    if (x <= rows[0][0]) return rows[0][1];
    for (let i = 1; i < rows.length; i++) if (x <= rows[i][0]) {
      const [x0, y0] = rows[i - 1], [x1, y1] = rows[i]; let t = (x - x0) / (x1 - x0);
      t = t * t * (3 - 2 * t) * 0.5 + t * 0.5;
      return y0 + (y1 - y0) * t;
    }
    return rows[rows.length - 1][1];
  };
}

function lathe(name, profile, mat) {
  profile = profile.map(p => V2(p.x * RS, p.y));
  const geo = new THREE.LatheGeometry(profile, SEG), uv = geo.attributes.uv, n = profile.length;
  // v by arc length (0.02 m per tile) so surface maps are not smeared along long profile segments
  const cum = [0]; for (let j = 1; j < n; j++) cum.push(cum[j - 1] + profile[j].distanceTo(profile[j - 1]));
  for (let i = 0; i < uv.count; i++) uv.setY(i, cum[i % n] / 0.02);
  const m = new THREE.Mesh(geo, mat);
  m.name = name; m.position.z = ZA; m.castShadow = m.receiveShadow = true;
  return m;
}

// ---------- shared procedural surface maps (deterministic) ----------
// Tileable value noise; octaves = [[cells, amplitude], ...]; result roughly in [0, sum(amp)].
function fbm(r, N, octaves) {
  const out = new Float32Array(N * N);
  for (const [cells, amp] of octaves) {
    const g = new Float32Array(cells * cells); for (let i = 0; i < g.length; i++) g[i] = r();
    const step = N / cells, G = (x, y) => g[(y % cells) * cells + (x % cells)];
    for (let y = 0; y < N; y++) {
      const fy = y / step, y0 = Math.floor(fy), ty = fy - y0, sy = ty * ty * (3 - 2 * ty);
      for (let x = 0; x < N; x++) {
        const fx = x / step, x0 = Math.floor(fx), tx = fx - x0, sx = tx * tx * (3 - 2 * tx);
        out[y * N + x] += amp * ((G(x0, y0) * (1 - sx) + G(x0 + 1, y0) * sx) * (1 - sy) + (G(x0, y0 + 1) * (1 - sx) + G(x0 + 1, y0 + 1) * sx) * sy);
      }
    }
  }
  return out;
}

// Tangent-space normal map (OpenGL convention, canvas row 0 = v 1) from a wrapping height field.
function normalCanvas(h, N, k) {
  const [c, x] = cnv(N, N), img = x.createImageData(N, N), d = img.data;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const L = h[j * N + (i + N - 1) % N], R = h[j * N + (i + 1) % N], U = h[((j + N - 1) % N) * N + i], D = h[((j + 1) % N) * N + i];
    const nx = (L - R) * k, ny = (D - U) * k, l = Math.hypot(nx, ny, 1), o = (j * N + i) * 4;
    d[o] = (nx / l * 0.5 + 0.5) * 255; d[o + 1] = (ny / l * 0.5 + 0.5) * 255; d[o + 2] = (1 / l * 0.5 + 0.5) * 255; d[o + 3] = 255;
  }
  x.putImageData(img, 0, 0); return c;
}

function dataCanvas(N, rF, gF) {
  const [c, x] = cnv(N, N), img = x.createImageData(N, N), d = img.data;
  for (let i = 0; i < N * N; i++) { d[i * 4] = rF(i); d[i * 4 + 1] = gF(i); d[i * 4 + 2] = 0; d[i * 4 + 3] = 255; }
  x.putImageData(img, 0, 0); return c;
}

function tex(c, rx = 1, ry = 1, srgb = false) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

function surfaceMaps() {
  const N = 512, r = rng(11);
  // polished metal: circumferential lathe-polish lines (u) + a few random micro-scratches; grooves are negative height
  const [sc, sx] = cnv(N, N); sx.fillStyle = '#000'; sx.fillRect(0, 0, N, N); sx.lineCap = 'round';
  const line = (x0, y0, x1, y1) => { for (const o of [0, -N]) { sx.beginPath(); sx.moveTo(x0 + o, y0); sx.lineTo(x1 + o, y1); sx.stroke(); } };
  for (let i = 0; i < 650; i++) {
    const y = r() * N, x0 = r() * N, len = N * (0.15 + r() * 0.85);
    sx.strokeStyle = `rgba(255,255,255,${0.04 + r() * 0.16})`; sx.lineWidth = 0.6 + r() * 0.9; line(x0, y, x0 + len, y + (r() - 0.5) * 3);
  }
  for (let i = 0; i < 70; i++) {
    const x0 = r() * N, y0 = r() * N, a = r() * Math.PI, len = 8 + r() * 60;
    sx.strokeStyle = `rgba(255,255,255,${0.2 + r() * 0.35})`; sx.lineWidth = 0.6 + r() * 0.5; line(x0, y0, x0 + Math.cos(a) * len, y0 + Math.sin(a) * len);
  }
  const sd = sx.getImageData(0, 0, N, N).data, scratch = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) scratch[i] = sd[i * 4] / 255;
  const smudge = fbm(r, N, [[4, 0.5], [8, 0.3], [32, 0.2]]);
  const metalNormal = normalCanvas(scratch, N, -1.6);
  const metalData = dataCanvas(N, i => 128 - scratch[i] * 60, i => Math.min(255, 255 * (0.7 + 0.35 * smudge[i] + 0.1 * scratch[i])));  // scratches kept faint: strong ones read as streaks
  // lacquer: orange peel (clearcoat normal), smudges (roughness); R = fine grain (bump for ebonite)
  const peel = fbm(r, N, [[32, 0.45], [64, 0.35], [128, 0.2]]);
  const grain = fbm(r, N, [[256, 1]]);
  const smudge2 = fbm(r, N, [[3, 0.5], [6, 0.3], [24, 0.2]]);
  const peelNormal = normalCanvas(peel, N, 9);
  const lacData = dataCanvas(N, i => grain[i] * 255, i => 255 * (0.45 + 0.55 * smudge2[i]));
  return { metalNormal, metalData, peelNormal, lacData };
}

// Soft studio reflection environment (equirect, procedural, low contrast): dim room, gaussian softboxes.
// phi = atan2(z, x): 168 = upper band in the front view, 40 = lower fill; strips = [phi, width deg, intensity].
function studioEnv(strips, base = 0.10) {
  const W = 512, H = 256, [c, x] = cnv(W, H), img = x.createImageData(W, H), d = img.data;
  for (let j = 0; j < H; j++) {
    const el = (0.5 - (j + 0.5) / H) * Math.PI, se = Math.sin(el);
    const tall = Math.exp(-Math.pow(el / 0.9, 4));
    for (let i = 0; i < W; i++) {
      const phi = ((i + 0.5) / W - 0.5) * 360;
      let L = el < 0 ? base * (1 + 0.6 * Math.min(1, -se * 2)) : base * (1 - 0.5 * se);
      for (const [p, w, I] of strips) { const dp = Math.abs(((phi - p + 540) % 360) - 180) / w; L += I * tall * Math.exp(-dp * dp); }
      if (el > 1.0) L += 0.35 * Math.min(1, (el - 1.0) / 0.3);
      const o = (j * W + i) * 4, v = Math.round(255 * Math.pow(Math.min(1, L), 1 / 2.2));
      d[o] = d[o + 1] = d[o + 2] = v; d[o + 3] = 255;
    }
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------- nib outline (flattened arc half-width s, crown height h, bend radius R along y) ----------
const NIB_Y0 = 0.00030, NIB_Y1 = 0.0310, NIB_T = 0.00034, BEV_D = 0.00016;
// projected half-width, matched to the reference front view: full convex shoulders peaking ~45% along, wide rear entering the section
const projHalf = table([[0.0003, 0.00012], [0.0012, 0.00040], [0.0021, 0.00070], [0.0031, 0.00100], [0.0041, 0.00130], [0.0051, 0.00165],
  [0.0062, 0.00205], [0.0072, 0.00245], [0.0082, 0.00285], [0.0093, 0.00330], [0.0103, 0.00380], [0.0113, 0.00425], [0.0123, 0.00452],
  [0.0134, 0.00452], [0.0144, 0.00432], [0.0154, 0.00405], [0.0165, 0.00378], [0.0175, 0.00355], [0.0185, 0.00340], [0.0195, 0.00328],
  [0.0206, 0.00320], [0.0216, 0.00314], [0.0226, 0.00310], [0.0237, 0.00307], [0.0310, 0.00305]]);
// crown (top-centre height) and bend radius measured on the reference side view (scaled to this barrel):
// tip lifts, the top rises to ~0.0022, the sides wrap down to a belly near y 0.014 and a tall gold wall at the back
const crown = table([[0.0003, 0.00003], [0.0012, 0.00022], [0.0020, 0.00045], [0.0045, 0.00100], [0.0072, 0.00144], [0.0102, 0.00180],
  [0.0143, 0.00205], [0.0205, 0.00217], [0.0310, 0.00217]]);
const bendR = table([[0.0003, 0.0012], [0.0020, 0.0017], [0.0045, 0.0027], [0.0072, 0.0033], [0.0102, 0.0045], [0.0143, 0.0047],
  [0.0205, 0.00330], [0.0310, 0.00312]]);
const halfArc = y => { const R = bendR(y), p = projHalf(y); return R * Math.asin(Math.min(p / R, 1)); };
const bevW = y => Math.min(0.00045, halfArc(y) * 0.3);
const SU = 0.0140, TEX_Y1 = 0.0275;  // texture u spans s in [-SU/2, SU/2]; v spans y in [NIB_Y0, TEX_Y1] (rest is inside the section)

function nibGeometry() {
  const NV = 40, NU = 18;
  const pos = [], uv = [], idx = [];
  const ys = []; for (let i = 0; i <= NV; i++) { const t = i / NV; ys.push(NIB_Y0 + (NIB_Y1 - NIB_Y0) * (t * t * 0.35 + t * 0.65)); }
  const vert = (y, s, depth) => { const R = bendR(y), th = s / R, rr = R - depth; return [rr * Math.sin(th), y, crown(y) - depth - rr * (1 - Math.cos(th))]; };
  // one grid strip: cols = [(y, e, b) => [s, depth], ...]; flip reverses winding. Separate strips keep facet creases sharp.
  const strip = (cols, flip) => {
    const base = pos.length / 3, n = cols.length;
    for (const y of ys) { const e = halfArc(y), b = bevW(y); for (const f of cols) { const [s, dp] = f(y, e, b); pos.push(...vert(y, s, dp)); uv.push(0.5 + s / SU, (y - NIB_Y0) / (TEX_Y1 - NIB_Y0)); } }
    for (let i = 0; i < NV; i++) for (let j = 0; j < n - 1; j++) {
      const a = base + i * n + j, b = a + 1, c = a + n, d = c + 1;
      if (flip) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
    }
  };
  const span = (k, n, w, dp) => (y, e, b) => [(k / n * 2 - 1) * (w === 'top' ? e - b : e), dp];
  strip(Array.from({ length: NU + 1 }, (_, k) => span(k, NU, 'top', 0)), false);           // top face
  strip(Array.from({ length: NU + 1 }, (_, k) => span(k, NU, 'all', NIB_T)), true);        // underside
  strip([(y, e) => [-e, BEV_D], (y, e, b) => [-(e - b), 0]], false);                      // gold edge facets
  strip([(y, e, b) => [e - b, 0], (y, e) => [e, BEV_D]], false);
  strip([(y, e) => [-e, NIB_T], (y, e) => [-e, BEV_D]], false);                            // edge walls (metal thickness)
  strip([(y, e) => [e, BEV_D], (y, e) => [e, NIB_T]], false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// ---------- procedural nib texture (gold / steel plate / scroll engraving / slit / breather hole) ----------
function nibTextures() {
  const W = 512, H = 1024;
  const [cc, col] = cnv(W, H), [dc, dat] = cnv(W, H), [ac, alp] = cnv(W, H);
  const PX = W / SU, PY = H / (TEX_Y1 - NIB_Y0);
  const P = (s, y) => [(0.5 + s / SU) * W, (1 - (y - NIB_Y0) / (TEX_Y1 - NIB_Y0)) * H];
  // steel plate (outer) and polished leaf centre (inner) as fractions of the nib half-width, measured on the reference
  const PLATE_Y0 = 0.0056, PLATE_Y1 = 0.0248, PLATE_TIP = 0.0254;
  const fO = table([[0.0056, 0], [0.0080, 0.39], [0.0125, 0.85], [0.0180, 0.85], [0.0236, 0.74], [0.0248, 0.70]]);
  const fI = table([[0.0100, 0], [0.0125, 0.31], [0.0145, 0.56], [0.0180, 0.52], [0.0225, 0.30], [0.0243, 0]]);
  const arcOf = (f, y) => { const R = bendR(y); return R * Math.asin(Math.min(1, f * projHalf(y) / R)); };  // projected fraction -> arc length
  const outerHalf = y => y < PLATE_Y0 ? 0 : y <= PLATE_Y1 ? arcOf(fO(y), y) : arcOf(fO(PLATE_Y1), PLATE_Y1) * Math.max(0, 1 - (y - PLATE_Y1) / (PLATE_TIP - PLATE_Y1));
  const innerHalf = y => (y < 0.0100 || y > 0.0243) ? 0 : arcOf(fI(y), y);
  const loop = (hf, y0, y1, inset = 0) => {
    const L = [], R = [];
    for (let y = y0; y <= y1 + 1e-9; y += 0.00004) { const h = hf(y) - inset; if (h <= 0) continue; R.push(P(h, y)); L.unshift(P(-h, y)); }
    return [...R, ...L];
  };
  const path = (ctx, pts, keep) => { if (!keep) ctx.beginPath(); pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.closePath(); };
  const pen = (ctx, style, w) => { ctx.strokeStyle = style; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; };
  const outer = loop(outerHalf, PLATE_Y0, PLATE_TIP), inner = loop(innerHalf, 0.0100, 0.0243);

  // colour: polished gold; data: R = bump height, G = roughness (x material roughness 1)
  const r = rng(7);
  col.fillStyle = '#f0c46a'; col.fillRect(0, 0, W, H);
  dat.fillStyle = 'rgb(128,24,0)'; dat.fillRect(0, 0, W, H);
  for (let i = 0; i < 260; i++) {             // faint polishing marks / wear on the gold
    const x = r() * W, y = r() * H, a = r() * Math.PI, l = 10 + r() * 50;
    dat.strokeStyle = `rgba(128,${40 + r() * 30},0,0.35)`; dat.lineWidth = 0.8; dat.beginPath(); dat.moveTo(x, y); dat.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); dat.stroke();
  }
  // steel plate: satin-bright silver, faint longitudinal brushing
  path(col, outer); col.fillStyle = '#cfd1d4'; col.fill();
  path(dat, outer); dat.fillStyle = 'rgb(122,40,0)'; dat.fill();
  col.save(); path(col, outer); col.clip();
  for (let i = 0; i < 700; i++) { const x = r() * W, a = 0.02 + r() * 0.04; col.strokeStyle = r() < 0.5 ? `rgba(255,255,255,${a})` : `rgba(90,90,96,${a})`; col.lineWidth = 0.7; col.beginPath(); col.moveTo(x, 0); col.lineTo(x + (r() - 0.5) * 4, H); col.stroke(); }
  col.restore();
  // polished leaf centre: brighter, smoother, slightly proud
  path(col, inner); col.fillStyle = '#cdd0d4'; col.fill();
  path(dat, inner); dat.fillStyle = 'rgb(134,16,0)'; dat.fill();

  // engraved band = plate minus centre: fine, light scrolls (bright silver on silver, low contrast)
  const band = ctx => { ctx.beginPath(); path(ctx, outer, true); path(ctx, inner, true); };
  col.save(); band(col); col.clip('evenodd');
  for (let i = 0; i < 900; i++) { const y = r() * H, x = r() * W; col.strokeStyle = 'rgba(120,122,128,0.12)'; col.lineWidth = 0.6; col.beginPath(); col.moveTo(x, y); col.lineTo(x + 5, y - 5); col.stroke(); }
  col.restore();
  dat.save(); band(dat); dat.clip('evenodd'); dat.fillStyle = 'rgb(112,52,0)'; dat.fillRect(0, 0, W, H); dat.restore();

  // running scroll in metre space: wave along a centre line, a spiral curl in every crest, a leaf flick opposite
  const vine = (ctx, pts, amp, period) => {
    const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const total = cum[cum.length - 1];
    const at = t => { let i = 1; while (i < cum.length - 1 && cum[i] < t) i++; const f = (t - cum[i - 1]) / Math.max(1e-9, cum[i] - cum[i - 1]);
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], tx = x1 - x0, ty = y1 - y0, l = Math.hypot(tx, ty) || 1; return [x0 + tx * f, y0 + ty * f, tx / l, ty / l]; };
    ctx.beginPath();
    for (let t = 0, k = 0; t <= total; t += period / 48, k++) { const [x, y, tx, ty] = at(t), o = amp * Math.sin(t / period * Math.PI * 2); const q = P(x - ty * o, y + tx * o); k ? ctx.lineTo(...q) : ctx.moveTo(...q); }
    ctx.stroke();
    for (let k = 0; (k + 0.5) * period / 2 < total - period * 0.25; k++) {
      const t = (k + 0.5) * period / 2, sg = k % 2 ? -1 : 1, [x, y, tx, ty] = at(t);
      const rad = amp * 0.95, cx = x - ty * sg * amp * 0.15 + tx * period * 0.17, cy = y + tx * sg * amp * 0.15 + ty * period * 0.17;
      ctx.beginPath();
      for (let j = 0; j <= 40; j++) { const u = j / 40, a = Math.atan2(-ty, -tx) + sg * u * Math.PI * 2.6, rr = rad * (1 - u * 0.75); const q = P(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); j ? ctx.lineTo(...q) : ctx.moveTo(...q); }
      ctx.stroke();
      ctx.beginPath(); ctx.moveTo(...P(x, y));
      ctx.quadraticCurveTo(...P(x + ty * sg * amp * 1.1, y - tx * sg * amp * 1.1), ...P(x + tx * period * 0.24 + ty * sg * amp * 0.6, y + ty * period * 0.24 - tx * sg * amp * 0.6));
      ctx.stroke();
    }
  };
  // band centre lines (top / bottom), joined at the front point and the back point
  const mid = sg => { const pts = []; for (let y = PLATE_Y0 + 0.0009; y <= PLATE_Y1 - 0.0002; y += 0.00005) { const h = (outerHalf(y) + innerHalf(y)) / 2; pts.push([sg * h, y]); } return pts; };
  const amp = 0.00056, period = 0.0040;
  for (const [ctx, style, lw] of [[col, 'rgba(66,68,74,0.85)', 0.00019 * PX], [dat, 'rgb(60,110,0)', 0.00019 * PX], [col, 'rgba(250,251,252,0.95)', 0.00008 * PX], [dat, 'rgb(155,30,0)', 0.00008 * PX]]) {
    ctx.save(); band(ctx); ctx.clip('evenodd'); pen(ctx, style, lw);
    vine(ctx, mid(1), amp, period); vine(ctx, mid(-1), amp, period);
    ctx.restore();
  }
  // thin raised border lines: bright ridge just inside the plate edge and just outside the leaf centre, hairline cut beside each
  const ridge = (pts, w, cut) => {
    for (const [ctx, style, lw] of [[col, 'rgba(70,72,78,0.6)', w * 1.9], [dat, `rgb(${cut},120,0)`, w * 1.9], [col, '#f5f6f8', w], [dat, 'rgb(168,18,0)', w]]) { pen(ctx, style, lw * PX); path(ctx, pts); ctx.stroke(); }
  };
  ridge(loop(outerHalf, PLATE_Y0, PLATE_TIP, 0.00012), 0.00006, 80);
  ridge(loop(innerHalf, 0.0100, 0.0243, -0.00012), 0.00006, 80);
  // plate inlay step against the gold
  for (const [ctx, style] of [[col, 'rgba(40,40,44,0.8)'], [dat, 'rgb(40,160,0)']]) { pen(ctx, style, 0.00004 * PX); path(ctx, outer); ctx.stroke(); }

  // slit (tip -> breather hole) and breather hole
  const HOLE_Y = 0.0142, HOLE_R = 0.00062;
  for (const [ctx, style] of [[col, '#030303'], [dat, 'rgb(0,230,0)']]) {
    ctx.strokeStyle = style; ctx.lineWidth = 0.00011 * PX; ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.moveTo(...P(0, NIB_Y0 - 0.001)); ctx.lineTo(...P(0, HOLE_Y)); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(...P(0, HOLE_Y), HOLE_R * PX * 1.12, HOLE_R * PY * 1.12, 0, 0, Math.PI * 2); ctx.fillStyle = style; ctx.fill();
  }
  alp.fillStyle = '#fff'; alp.fillRect(0, 0, W, H);
  alp.beginPath(); alp.ellipse(...P(0, HOLE_Y), HOLE_R * PX, HOLE_R * PY, 0, 0, Math.PI * 2); alp.fillStyle = '#000'; alp.fill();

  const t = (c, srgb) => { const x = new THREE.CanvasTexture(c); if (srgb) x.colorSpace = THREE.SRGBColorSpace; x.anisotropy = 8; return x; };
  return { map: t(cc, true), data: t(dc, false), alpha: t(ac, false) };
}

// ---------- materials ----------
function materials() {
  const S = surfaceMaps();
  // one broad soft key reflection (top of the grip in the front view), dark mid band, faint low fill
  // canvas clamps at 1, so strip peaks stay <= 1 and envMapIntensity sets the absolute level
  const env = studioEnv([[152, 13, 1.0], [-174, 8, 0.3], [72, 9, 0.5], [-40, 24, 0.45], [-100, 30, 0.08]], 0.02);  // 75 = side-view top band
  const lacEnv = studioEnv([[170, 3, 1.0], [137, 13, 0.8], [38, 14, 0.2]], 0.01);  // thin crisp line + broad grey band, faint low line
  const mN = tex(S.metalNormal, 2, 1), mD = tex(S.metalData, 2, 1);
  const metal = (name, color) => new THREE.MeshPhysicalMaterial({ name, color, metalness: 1, roughness: 0.10, roughnessMap: mD,
    normalMap: mN, normalScale: new THREE.Vector2(0.035, 0.035), anisotropy: 0.04, envMap: env, envMapIntensity: 2.3 });
  const chrome = metal('polishedSteel', 0xc6c9ce);
  const gold = metal('polishedGold', 0xf2c467);
  const satin = metal('satinSteelCap', 0xc6c9ce); satin.roughness = 0.30; satin.anisotropy = 0; satin.normalScale.set(0.02, 0.02);
  satin.roughnessMap = tex(S.metalData, 6, 3); satin.normalMap = tex(S.metalNormal, 6, 3);  // end cap: soft satin dome, finer grain so no streaks
  const lD = tex(S.lacData, 2, 1), lN = tex(S.peelNormal, 2, 1);
  const lacquer = new THREE.MeshPhysicalMaterial({ name: 'blackLacquer', color: 0x040404, metalness: 0, roughness: 0.3, roughnessMap: lD, specularIntensity: 0.3,
    clearcoat: 1, clearcoatRoughness: 0.055, clearcoatRoughnessMap: lD, clearcoatNormalMap: lN, clearcoatNormalScale: new THREE.Vector2(0.012, 0.012), envMap: lacEnv, envMapIntensity: 4.5 });
  const fD = tex(S.lacData, 40, 40);
  const feed = new THREE.MeshPhysicalMaterial({ name: 'feedEbonite', color: 0x0b0b0c, metalness: 0, roughness: 0.5, roughnessMap: fD,
    bumpMap: fD, bumpScale: 0.6, clearcoat: 0.3, clearcoatRoughness: 0.3 });
  const t = nibTextures();
  const nib = new THREE.MeshPhysicalMaterial({ name: 'nibTwoTone', color: 0xffffff, map: t.map, metalness: 1, roughness: 1, roughnessMap: t.data,
    bumpMap: t.data, bumpScale: 4.5, alphaMap: t.alpha, alphaTest: 0.5, side: THREE.DoubleSide, envMap: env, envMapIntensity: 2.8 });
  const cavity = new THREE.MeshStandardMaterial({ name: 'cavity', color: 0x050505, roughness: 0.6, roughnessMap: lD });
  return { chrome, gold, satin, lacquer, feed, nib, cavity };
}

// ---------- build ----------
export function createPen() {
  const M = materials();
  const g = new THREE.Group(); g.name = 'pen';

  // nib + iridium tip
  const nib = new THREE.Mesh(nibGeometry(), M.nib); nib.name = 'nib'; g.add(nib);
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.00042, 14, 10), M.chrome);  // elongated iridium pellet, writing point at the origin
  tip.name = 'nibTip'; tip.scale.set(0.95, 1.25, 0.88); tip.position.set(0, 0.000525, -0.00003); g.add(tip);

  // feed: core (extruded side profile) + comb fins
  const fs = new THREE.Shape();
  // narrow pointed tongue under the nib, diagonal underside down to the first fin; core hidden behind the deep fins
  const fp = [[0.0030, 0.0003], [0.0040, -0.0001], [0.0115, -0.0026], [0.0123, -0.0016], [0.0310, -0.0016], [0.0310, 0.0004], [0.0120, 0.0008], [0.0060, 0.0005]];
  fs.moveTo(...fp[0]); fp.slice(1).forEach(p => fs.lineTo(...p)); fs.closePath();
  const fg = new THREE.ExtrudeGeometry(fs, { depth: 0.0012, bevelEnabled: true, bevelThickness: 0.00018, bevelSize: 0.00012, bevelSegments: 2, curveSegments: 4 });
  fg.translate(0, 0, -0.0006);
  fg.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)));
  const feed = new THREE.Mesh(fg, M.feed); feed.name = 'feed'; g.add(feed);
  const finGeo = new THREE.CylinderGeometry(1, 1, 1, 12, 1, false, Math.PI / 2, Math.PI);
  const FINS = 12, fins = new THREE.InstancedMesh(finGeo, M.feed, FINS); fins.name = 'feedFins';
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < FINS; i++) {  // deep comb teeth, the first three follow the tongue's slope
    const y = 0.0123 + i * 0.00125, rf = [0.0018, 0.0022, 0.0026][i] || 0.0028;
    m4.compose(new THREE.Vector3(0, y, ZA), new THREE.Quaternion(), new THREE.Vector3(Math.min(rf, 0.0023), 0.00070, rf));
    fins.setMatrixAt(i, m4);
  }
  g.add(fins);

  // gold trim ring at the nib
  g.add(lathe('goldRing', fillet([V2(0.0035, 0.0261), V2(0.0040, 0.0261), V2(0.00425, 0.02665), V2(0.0040, 0.0272), V2(0.0035, 0.0272)], 0.00025, 2), M.gold));

  // polished steel grip section: full rounded lip bead, concave waist, strong flare into the rings
  const bead = []; for (let k = 0; k <= 8; k++) { const a = -Math.PI / 2 + k / 8 * Math.PI; bead.push(V2(0.00410 + 0.00082 * Math.cos(a), 0.02825 + 0.00112 * Math.sin(a))); }
  const grip = [V2(0.0033, 0.0345), V2(0.0035, 0.0272), V2(0.0040, 0.02710), ...bead, V2(0.00398, 0.0301),
    V2(0.00398, 0.0340), V2(0.00426, 0.0390), V2(0.00462, 0.0425), V2(0.00502, 0.0451), V2(0.00504, 0.0458), V2(0.0046, 0.0460)];
  const gr = grip.map((_, i) => i < 3 + bead.length ? (i === 1 || i === 2 ? 0.0003 : 0) : [0.0003, 0.004, 0.004, 0.004, 0.0006, 0.0002, 0][i - 3 - bead.length]);
  g.add(lathe('grip', fillet(grip, gr, 3), M.chrome));
  // three trim rings with grooves between grip and barrel
  // flat flush bands at barrel radius split by two narrow V grooves (crisp edges, tiny fillet)
  const RB = 0.0056, GD = 0.00032, rings = [V2(0.0046, 0.0453), V2(RB - 0.0001, 0.0453), V2(RB, 0.0455)];
  for (const y of [0.04675, 0.04815]) rings.push(V2(RB, y - 0.0001), V2(RB - GD, y), V2(RB, y + 0.0001));
  rings.push(V2(RB, 0.0494), V2(RB - 0.0001, 0.0496), V2(0.0046, 0.0496));
  g.add(lathe('gripRings', fillet(rings, 0.00005, 2), M.chrome));

  // glossy black barrel, swelling then tapering to the end cap (max diameter ~0.0118)
  const bar = new THREE.SplineCurve([V2(0.00566, 0.0497), V2(0.00574, 0.0550), V2(0.00583, 0.0650), V2(0.00590, 0.0780), V2(0.00590, 0.0920),
    V2(0.00582, 0.1040), V2(0.00562, 0.1150), V2(0.00527, 0.1275), V2(0.00490, 0.1365)]).getPoints(18);
  const barPts = [V2(0.0049, 0.0496), ...bar, V2(0.00478, 0.1386), V2(0.0040, 0.1388)];
  g.add(lathe('barrel', fillet(barPts, barPts.map((_, i) => (i === 1 || i === barPts.length - 2) ? 0.00025 : 0), 3), M.lacquer));

  // polished domed end cap
  // satin domed end cap: straight to y 0.1421, then a half-ellipse dome (r ~80% at 1.3 mm from the end)
  const CR = 0.00468, CY = 0.1421, CB = 0.1450 - CY, cap = [V2(0.0040, 0.1387), V2(CR, 0.1387), V2(CR, 0.1390)];
  for (let k = 0; k <= 12; k++) { const a = k / 12 * Math.PI / 2; cap.push(V2(CR * Math.cos(a), CY + CB * Math.sin(a))); }
  cap[cap.length - 1].x = 0;
  g.add(lathe('endCap', fillet(cap, cap.map((_, i) => (i === 1 || i === 2) ? 0.00008 : 0), 2), M.satin));

  // dark interior of the section mouth (behind nib and feed)
  const mouth = new THREE.Mesh(new THREE.CircleGeometry(0.0035 * RS, 24), M.cavity);
  mouth.name = 'sectionMouth'; mouth.rotation.x = Math.PI / 2; mouth.position.set(0, 0.0290, ZA); g.add(mouth);

  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  g.userData.anchors = { tip: new THREE.Vector3(0, 0, 0) };
  return g;
}

export default createPen;
