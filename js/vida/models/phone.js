import * as THREE from 'three';

// Flagship phone, metres, centred on the origin, display facing +Z.
const W = 0.0715, H = 0.147, D = 0.0078, R = 0.0105;
const ZT = 0.00355;          // frame front/back face (the glass stands proud of it up to D/2)
const RO = 0.001, RO_D = 0.00065; // frame front/back round-over: elliptical, 1 mm along z, 0.65 mm in plan (keeps the 0.7 mm front lip)
const LIP = 0.0009;         // outer edge -> frame inner wall (front lip width seen from the front)
const CH_T = .1;            // tilt (rad) of the polished front chamfer's normal, outward from +Z
const G_OUT = 0.00105;       // outer edge -> glass edge
const G_B = 0.00025;         // glass edge round-over
const D_IN = 0.0021;         // outer edge -> display edge (bezel)
const Z_SLAB = 0.00382, Z_SCREEN = 0.00383, Z_PILL = 0.00388, Z_COVER = D / 2; // front stack; overlapping layers also get polygonOffset
const PILL = { w: .0177, h: .0054, y: .0661 }, LENS = { x: .0060, r: .0011 };
const ANTENNA = [.0594, -.0618], ANT_HW = .0003;

// Rounded rectangle as a clean polygon (no duplicate points, which break ExtrudeGeometry bevels).
function roundRect(w, h, r, path = new THREE.Shape(), n = 14) {
  const pts = [], cx = w / 2 - r, cy = h / 2 - r;
  for (const [sx, sy, a0] of [[1, -1, -Math.PI / 2], [1, 1, 0], [-1, 1, Math.PI / 2], [-1, -1, Math.PI]])
    for (let i = 0; i <= n; i++) { const a = a0 + i / n * Math.PI / 2; pts.push(new THREE.Vector2(sx * cx + r * Math.cos(a), sy * cy + r * Math.sin(a))); }
  path.setFromPoints(pts);
  return path;
}
const inset = (d, path) => roundRect(W - 2 * d, H - 2 * d, R - d, path, 20);

function extrude(shape, depth, bevel, segs = 4, curve = 20) {
  const geo = new THREE.ExtrudeGeometry(shape, { depth: depth - 2 * bevel, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: segs, curveSegments: curve });
  geo.translate(0, 0, -depth / 2 + bevel); // centred on z
  return geo;
}
function scaleUV(geo, su, sv) { const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv); return geo; }
// Flat shape with UVs remapped 0..1 over its bounding box (u -> +X, v -> +Y).
function flatShape(shape, segs = 20) {
  const g = new THREE.ShapeGeometry(shape, segs); g.computeBoundingBox();
  const b = g.boundingBox, uv = g.attributes.uv, p = g.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (p.getX(i) - b.min.x) / (b.max.x - b.min.x), (p.getY(i) - b.min.y) / (b.max.y - b.min.y));
  return g;
}

// Side button: a stadium seen on the side face, long axis along Y, sticking out along -X (or +X).
function buttonGeo(len, wid, out) {
  const s = new THREE.Shape(), r = wid / 2, l = len / 2 - r;
  s.moveTo(-l, -r); s.lineTo(l, -r); s.absarc(l, 0, r, -Math.PI / 2, Math.PI / 2); s.lineTo(-l, r); s.absarc(-l, 0, r, Math.PI / 2, Math.PI * 1.5);
  const b = Math.min(out * .45, .0002);
  const geo = new THREE.ExtrudeGeometry(s, { depth: out - b, bevelEnabled: true, bevelThickness: b, bevelSize: b * .8, bevelSegments: 3, curveSegments: 8 });
  geo.translate(0, 0, b); geo.rotateZ(Math.PI / 2); geo.rotateY(-Math.PI / 2); // shape x -> +Y, shape y -> +Z, extrusion -> -X
  return scaleUV(geo, 1 / .05, 1 / .004); // same texel scale as the frame
}

// Frame: a closed profile swept around the rounded-rect outline. u = length along the outline (the brushing
// direction), v = length around the profile. Group 0 = flat brushed walls, group 1 = polished round-overs + lips.
function frameGeo() {
  const cx = W / 2 - R, cy = H / 2 - R, n = 24, per = [];
  const bandYs = dir => { const ys = []; for (const y0 of ANTENNA) ys.push(y0 - ANT_HW - .00005, y0 - ANT_HW, y0 + ANT_HW, y0 + ANT_HW + .00005); return ys.sort((a, b) => (a - b) * dir); };
  per.push([0, -H / 2, 0, -1]);
  [[1, -1, -Math.PI / 2], [1, 1, 0], [-1, 1, Math.PI / 2], [-1, -1, Math.PI]].forEach(([sx, sy, a0], k) => {
    for (let i = 0; i <= n; i++) { const a = a0 + i / n * Math.PI / 2, c = Math.cos(a), s = Math.sin(a); per.push([sx * cx + R * c, sy * cy + R * s, c, s]); }
    if (k === 0) for (const y of bandYs(1)) per.push([W / 2, y, 1, 0]);
    if (k === 2) for (const y of bandYs(-1)) per.push([-W / 2, y, -1, 0]);
  });
  per.push([0, -H / 2, 0, -1]);
  // profile: [d (outward offset from the outline), z, normal along outline-normal, normal z, group]. Groups: 0 brushed wall,
  // 1 polished round-over (elliptical quarter, so every view finds one soft highlight on it), 2 satin lip + inner wall, 3 back round-over,
  // 4 polished front chamfer (normal tilted CH_T outward).
  const inner = .0004, n2 = 14;
  const arc = Array.from({ length: n2 + 1 }, (_, i) => { const a = i / n2 * Math.PI / 2, c = Math.cos(a) / RO_D, s = Math.sin(a) / RO, l = Math.hypot(c, s); return [-RO_D + RO_D * Math.cos(a), ZT - RO + RO * Math.sin(a), c / l, s / l, 1]; });
  const front = [[0, ZT - RO, 1, 0, 0], ...arc, [-RO_D, ZT, Math.sin(CH_T), Math.cos(CH_T), 4], [-LIP, ZT, Math.sin(CH_T), Math.cos(CH_T), 4]];
  const back = front.map(([d, z, a, b, t]) => [d, -z, a, -b, t === 1 ? 3 : t === 4 ? 2 : t]).reverse(); // 3: back round-over, faces away from the key
  const prof = [[-LIP, -ZT + inner, -1, 0, 2], [-LIP, -ZT, -1, 0, 2], ...back, ...front, [-LIP, ZT, -1, 0, 2], [-LIP, ZT - inner, -1, 0, 2]];
  const vlen = [0]; for (let i = 1; i < prof.length; i++) vlen.push(vlen[i - 1] + Math.hypot(prof[i][0] - prof[i - 1][0], prof[i][1] - prof[i - 1][1]));
  const ulen = [0]; for (let j = 1; j < per.length; j++) ulen.push(ulen[j - 1] + Math.hypot(per[j][0] - per[j - 1][0], per[j][1] - per[j - 1][1]));
  const uS = Math.round(ulen.at(-1) / .05) / ulen.at(-1); // whole number of texture tiles around the outline: no seam
  const pos = [], nor = [], uv = [], col = [], P = prof.length;
  for (let j = 0; j < per.length; j++) {
    const [x, y, nx, ny] = per[j];
    const dark = Math.abs(x) > W / 2 - 1e-6 && ANTENNA.some(y0 => Math.abs(y - y0) <= ANT_HW + 1e-7);
    for (let i = 0; i < P; i++) {
      const [d, z, a, b] = prof[i];
      pos.push(x + nx * d, y + ny * d, z); nor.push(nx * a, ny * a, b); uv.push(ulen[j] * uS, vlen[i] / .004);
      const c = dark ? .38 : 1; col.push(c, c, c);
    }
  }
  const idx = [[], [], [], [], []];
  for (let j = 0; j < per.length - 1; j++) for (let i = 0; i < P - 1; i++) {
    if (prof[i][4] !== prof[i + 1][4]) continue; // normal/material split at a shared point, no area
    const a = j * P + i, b = (j + 1) * P + i, c = b + 1, d = a + 1;
    idx[prof[i][4]].push(a, b, d, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx.flat()); let o = 0; idx.forEach((ix, m) => { g.addGroup(o, ix.length, m); o += ix.length; });
  return g;
}

/* ---------- procedural maps (deterministic) ---------- */
function prng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
// Tileable value noise, S x S, `cells` lattice cells per side.
function tileNoise(S, cells, rnd) {
  const g = Array.from({ length: cells * cells }, rnd), out = new Float32Array(S * S), sm = t => t * t * (3 - 2 * t);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const fx = x / S * cells, fy = y / S * cells, x0 = fx | 0, y0 = fy | 0, tx = sm(fx - x0), ty = sm(fy - y0), x1 = (x0 + 1) % cells, y1 = (y0 + 1) % cells;
    const a = g[y0 * cells + x0], b = g[y0 * cells + x1], c = g[y1 * cells + x0], d = g[y1 * cells + x1];
    out[y * S + x] = (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
  }
  return out;
}
// Canvas texture from a per-pixel RGB function; data maps stay linear, colour maps get sRGB.
function canvasTex(w, h, fn, srgb = false, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d'), img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = fn(x, y), i = (y * w + x) * 4; img.data[i] = v[0]; img.data[i + 1] = v[1]; img.data[i + 2] = v[2]; img.data[i + 3] = 255; }
  ctx.putImageData(img, 0, 0); if (draw) draw(ctx);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function heightToNormal(S, h, kx, ky) {
  return (x, y) => {
    const dx = (h[y * S + (x + 1) % S] - h[y * S + (x + S - 1) % S]) * kx, dy = (h[((y + 1) % S) * S + x] - h[((y + S - 1) % S) * S + x]) * ky;
    const l = Math.hypot(dx, dy, 1);
    return [(-dx / l * .5 + .5) * 255, (dy / l * .5 + .5) * 255, (1 / l * .5 + .5) * 255];
  };
}

// Brushed titanium: fine streaks running along u (the outline), each line fading in and out along its length,
// plus a weaker set across them: the slight cross-hatch the reference's frame shows.
function brushedMaps() {
  const S = 512, rnd = prng(7), h = new Float32Array(S * S);
  const row = [], ph = [], fq = [], wide = [];
  for (let y = 0; y < S; y++) { row.push(rnd()); ph.push(rnd()); fq.push(1 + (rnd() * 3 | 0)); }
  const col = [], cph = [], cfq = []; for (let x = 0; x < S; x++) { col.push(rnd()); cph.push(rnd()); cfq.push(2 + (rnd() * 4 | 0)); }
  for (let y = 0; y < S; y++) { let s = 0; for (let k = -6; k <= 6; k++) s += row[(y + k + S) % S]; wide.push(s / 13); }
  const smudge = tileNoise(S, 4, prng(11)), smudge2 = tileNoise(S, 16, prng(12));
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const m = .5 + .5 * Math.sin(2 * Math.PI * (fq[y] * x / S + ph[y]));
    const m2 = .5 + .5 * Math.sin(2 * Math.PI * (cfq[x] * y / S + cph[x]));
    h[y * S + x] = .62 * row[y] * (.45 + .55 * m) + .3 * (wide[y] - .5) * 2 * .5 + .32 * col[x] * m2 * m2 + .08 * rnd();
  }
  const rs = prng(21);
  const scratches = ctx => { // micro-scratches: short, mostly along the brushing, a few across
    for (let i = 0; i < 70; i++) {
      const x = rs() * S, y = rs() * S, len = 20 + rs() * 90, a = (rs() < .8 ? (rs() - .5) * .25 : (rs() - .5) * 3);
      ctx.strokeStyle = `rgba(0,${rs() < .5 ? 40 : 210},0,.55)`; ctx.lineWidth = .7;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); ctx.stroke();
    }
  };
  return {
    color: canvasTex(S, S, (x, y) => { const v = Math.min(255, 190 + 62 * h[y * S + x]); return [v, v, v]; }, true),
    rough: canvasTex(S, S, (x, y) => { const v = (.5 + .48 * (h[y * S + x] - .5) + .24 * (smudge[y * S + x] - .5) + .09 * (smudge2[y * S + x] - .5)) * 255; return [0, v, 0]; }, false, scratches),
    normal: canvasTex(S, S, heightToNormal(S, h, 3.5, 7.5)),
    aniso: canvasTex(S, S, (x, y) => [255, 128, (.55 + .45 * h[y * S + x]) * 255])
  };
}

// Glass: fine orange-peel ripple (normal) and soft fingerprint smudges (roughness).
function glassMaps() {
  const S = 256, a = tileNoise(S, 32, prng(31)), b = tileNoise(S, 64, prng(32)), h = a.map((v, i) => .6 * v + .4 * b[i]);
  const s1 = tileNoise(S, 4, prng(33)), s2 = tileNoise(S, 12, prng(34));
  return {
    peel: canvasTex(S, S, heightToNormal(S, h, 3, 3)),
    smudge: canvasTex(S, S, (x, y) => { const i = y * S + x; return [0, (.65 + .5 * Math.max(0, s1[i] - .45) + .25 * (s2[i] - .5)) * 255, 0]; })
  };
}

// Cover glass sheen: the soft reflection on the upper-left of the glass is the key light's lobe on a faint haze
// there. The haze falls off exponentially across diagonal iso-lines (x + .75 y from the top-left corner, metres), the
// shape measured on the reference's front view, so there is no visible edge. Returns the haze mask as
// specular-intensity (A) and clearcoat (R) map. u -> +X, v -> +Y.
function coverMaps() {
  const w = 128, h = 256, n = tileNoise(128, 8, prng(41)), cw = W - 2 * (G_OUT + G_B), ch = H - 2 * (G_OUT + G_B);
  const haze = (x, y) => Math.min(1, 2.2 * Math.exp(-(x / w * cw + .75 * y / h * ch) / .0135)) * (.96 + .08 * n[(y % 128) * 128 + x]);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d'), img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, v = haze(x, y) * 255; img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = v; }
  ctx.putImageData(img, 0, 0);
  const mask = new THREE.CanvasTexture(c);
  const cc = canvasTex(w, h, (x, y) => { const v = haze(x, y) * 255; return [v, v, v]; });
  const rough = canvasTex(w, h, (x, y) => [0, (.9 + .1 * n[(y % 128) * 128 + x]) * 255, 0]); // faint, smooth variation
  return { mask, cc, rough };
}

// Camera pill (black) with the front lens drawn in: dark metal ring, bluish coated iris, a small catchlight.
function pillMaps() {
  const w = 512, h = Math.round(512 * PILL.h / PILL.w), lx = (LENS.x + PILL.w / 2) / PILL.w * w, ly = h / 2, lr = LENS.r / PILL.w * w;
  const lens = (ctx, ring, iris, glint) => {
    ctx.fillStyle = ring; ctx.beginPath(); ctx.arc(lx, ly, lr, 0, 7); ctx.fill();
    const g = ctx.createRadialGradient(lx - lr * .2, ly - lr * .2, 0, lx, ly, lr * .78); g.addColorStop(0, iris[0]); g.addColorStop(.6, iris[1]); g.addColorStop(1, iris[2]);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(lx, ly, lr * .78, 0, 7); ctx.fill();
    if (glint) { ctx.fillStyle = glint; ctx.beginPath(); ctx.arc(lx - lr * .3, ly - lr * .3, lr * .16, 0, 7); ctx.fill(); }
  };
  const black = () => [3, 3, 3];
  return {
    color: canvasTex(w, h, black, true, ctx => lens(ctx, '#1c1e22', ['#141d33', '#080d1a', '#020306'], '#6f7c99')),
    rough: canvasTex(w, h, () => [0, 140, 0], false, ctx => { ctx.fillStyle = 'rgb(0,18,0)'; ctx.beginPath(); ctx.arc(lx, ly, lr, 0, 7); ctx.fill(); }),
  };
}

export function createPhone() {
  const g = new THREE.Group(); g.name = 'phone';
  const br = brushedMaps(), gl = glassMaps(), pm = pillMaps();
  const peel = scale => { const t = gl.peel.clone(); t.repeat.set(scale, scale); return t; }; // texture clones share the canvas
  const smudge = scale => { const t = gl.smudge.clone(); t.repeat.set(scale, scale); return t; };

  // Brushed titanium walls; the round-overs are the same metal polished brighter and smoother.
  const tiWall = new THREE.MeshPhysicalMaterial({ name: 'titanium', color: 0xf0ebe4, map: br.color, vertexColors: true, metalness: 1, roughness: .45, roughnessMap: br.rough,
    normalMap: br.normal, normalScale: new THREE.Vector2(.6, .6), anisotropy: .4, anisotropyMap: br.aniso });
  const tiEdge = tiWall.clone(); tiEdge.name = 'titaniumPolished'; tiEdge.roughness = .5; tiEdge.color.set(0x77736e); tiEdge.normalScale.set(.03, .03); tiEdge.anisotropy = 0; // polished: no brushing, so no sparkle on the thin grazing edge
  const tiEdgeBack = tiEdge.clone(); tiEdgeBack.color.set(0xfffbf5); // the back edge only sees the dim half of the room: same metal, lifted so both edges read
  const tiLip = tiWall.clone(); tiLip.name = 'titaniumLip'; tiLip.roughness = .85; tiLip.color.set(0x6a6661); tiLip.normalScale.set(.3, .3);
  // Polished front chamfer between the round-over and the glass: the thin light line that runs all the way round the front.
  const tiChamfer = tiEdge.clone(); tiChamfer.name = 'titaniumChamfer'; tiChamfer.roughness = .45; tiChamfer.color.set(0xd2cec8); tiChamfer.normalScale.set(.02, .02);
  const tiButton = tiWall.clone(); tiButton.name = 'titaniumButton'; tiButton.vertexColors = false; tiButton.color.set(0xe4dfd8); tiButton.roughness = .5; // same brushed metal as the wall (a touch darker so the part reads)
  const tiButtonSide = tiButton.clone(); tiButtonSide.roughness = .8; tiButtonSide.color.set(0x8a857f); // satin bevel/sides: shaded, no bright rim

  const ccDim = canvasTex(4, 4, () => [72, 72, 72]), ccScreen = canvasTex(4, 4, () => [96, 96, 96]); // clearcoat weight .28: black glass in a dark studio reflects little at 3/4 angles
  const glassMat = new THREE.MeshPhysicalMaterial({ name: 'frontGlass', clearcoatMap: ccDim, color: 0x010101, roughness: .1, roughnessMap: smudge(1 / .03), normalMap: peel(1 / .008), normalScale: new THREE.Vector2(.03, .03),
    clearcoat: 1, clearcoatRoughness: .03, clearcoatNormalMap: peel(1 / .008), clearcoatNormalScale: new THREE.Vector2(.05, .05), specularIntensity: 0 }); // clearcoat is the one glass reflection
  const backMat = new THREE.MeshPhysicalMaterial({ name: 'backGlass', color: 0x2a2826, roughness: .55, roughnessMap: smudge(1 / .03), normalMap: peel(1 / .006), normalScale: new THREE.Vector2(.25, .25),
    clearcoat: .4, clearcoatRoughness: .35 });
  const rubber = new THREE.MeshStandardMaterial({ name: 'gasket', color: 0x050505, roughness: .9, roughnessMap: smudge(1 / .02), normalMap: peel(1 / .004), normalScale: new THREE.Vector2(.3, .3) });

  // Frame
  const frame = new THREE.Mesh(frameGeo(), [tiWall, tiEdge, tiLip, tiEdgeBack, tiChamfer]); frame.name = 'frame'; g.add(frame);

  // Front glass slab (its bezel area is opaque black) and back glass, both proud of the frame faces.
  const slabT = 2 * G_B + .0001, slabShape = inset(G_OUT + G_B);
  // The front slab is a ring: nothing lies under the display, so the two can never z-fight at long camera distances.
  const ringShape = inset(G_OUT + G_B); ringShape.holes.push(inset(D_IN - G_B, new THREE.Path()));
  const front = new THREE.Mesh(extrude(ringShape, slabT, G_B, 4), glassMat);
  front.position.z = Z_SLAB - slabT / 2; front.name = 'frontGlass'; g.add(front);
  const back = new THREE.Mesh(extrude(slabShape, slabT, G_B, 4), backMat);
  back.position.z = -.0038 + slabT / 2; back.name = 'backGlass'; g.add(back);
  // Matte black gasket in the groove between the frame lip and each glass edge.
  for (const s of [1, -1]) {
    const gk = inset(LIP - .00005); gk.holes.push(inset(G_OUT + .0003, new THREE.Path()));
    const m = new THREE.Mesh(new THREE.ShapeGeometry(gk, 20), rubber);
    m.position.z = s * (ZT - .00015); if (s < 0) m.rotation.y = Math.PI; m.name = s > 0 ? 'gasket' : 'gasketBack'; g.add(m);
  }

  // Display: contract mesh, rounded-rect ShapeGeometry with 0..1 UVs, just under the cover glass surface.
  const off = document.createElement('canvas'); off.width = off.height = 4; off.getContext('2d').fillStyle = '#121212'; off.getContext('2d').fillRect(0, 0, 4, 4); // screen off until the film sets its map
  const offTex = new THREE.CanvasTexture(off); offTex.colorSpace = THREE.SRGBColorSpace;
  const screen = new THREE.Mesh(flatShape(inset(D_IN)), new THREE.MeshPhysicalMaterial({ name: 'display', color: 0x000000, emissive: 0xffffff, emissiveMap: offTex, emissiveIntensity: 1, roughness: .05, clearcoat: 1, clearcoatRoughness: .03 }));
  screen.material.specularIntensity = 0; // one glass reflection (its clearcoat), not a double layer
  screen.material.clearcoatMap = ccScreen; // contract values kept (clearcoat 1); the map tones it to the dark-studio look of the reference
  screen.position.z = Z_SCREEN; screen.name = 'screen'; g.add(screen);

  // Camera pill with the front lens, in front of the display, hard-edged and nearly non-reflective.
  const pillShape = roundRect(PILL.w, PILL.h, PILL.h / 2, new THREE.Shape(), 12);
  const pill = new THREE.Mesh(flatShape(pillShape, 12), new THREE.MeshPhysicalMaterial({ name: 'pill', color: 0xffffff, specularIntensity: .08, map: pm.color, roughness: 1, roughnessMap: pm.rough,
    normalMap: peel(6), normalScale: new THREE.Vector2(.05, .05), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  pill.position.set(0, PILL.y, Z_PILL); pill.name = 'cameraPill'; g.add(pill);

  // Cover glass over bezel + display (not over the pill): additive, so it only adds reflections and never dims the display.
  const cm = coverMaps(), coverShape = inset(G_OUT + G_B); const hole = roundRect(PILL.w, PILL.h, PILL.h / 2, new THREE.Path(), 12);
  coverShape.holes.push(new THREE.Path(hole.getPoints().map(p => new THREE.Vector2(p.x, p.y + PILL.y))));
  const cover = new THREE.Mesh(flatShape(coverShape), new THREE.MeshPhysicalMaterial({ name: 'coverGlass', color: 0x000000, roughness: .6, roughnessMap: cm.rough, ior: 2.4, specularIntensityMap: cm.mask, // UVs are 0..1 here
    clearcoat: 1, clearcoatMap: cm.cc, clearcoatRoughness: .4, clearcoatNormalMap: peel(9), clearcoatNormalScale: new THREE.Vector2(.08, .08),
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  cover.position.z = Z_COVER; cover.name = 'coverGlass'; g.add(cover);

  // Side buttons: action + volume on -X, power on +X.
  const btnW = .0024, btnOut = .0005;
  const addBtn = (name, y, len, side) => {
    const geo = buttonGeo(len, btnW, btnOut); if (side > 0) geo.rotateY(Math.PI);
    const m = new THREE.Mesh(geo, [tiButton, tiButtonSide]); m.position.set(side * (W / 2 - .0001), y, 0); m.name = name; g.add(m);
    const rg = buttonGeo(len + .0005, btnW + .0005, .00012); if (side > 0) rg.rotateY(Math.PI); // dark gap around the button
    const r = new THREE.Mesh(rg, rubber); r.position.set(side * (W / 2 - .0001), y, 0); r.name = name + 'Gap'; g.add(r);
  };
  addBtn('actionButton', .0433, .0062, -1);
  addBtn('volumeUp', .0299, .0105, -1);
  addBtn('volumeDown', .0165, .0105, -1);
  addBtn('powerButton', .0274, .0142, 1);

  // Back camera plateau (rarely seen): rounded square with three lenses, kept inside the 7.8 mm depth.
  const plat = new THREE.Mesh(extrude(roundRect(.034, .034, .008), .0004, .00015, 2, 8), backMat);
  plat.position.set(.0165, .0545, -.00384 + .0002); plat.name = 'cameraPlateau'; g.add(plat);
  const lensGeo = new THREE.CylinderGeometry(.0058, .0058, .0004, 24); lensGeo.rotateX(Math.PI / 2);
  const rearLens = new THREE.MeshPhysicalMaterial({ name: 'rearLens', color: 0x06080c, roughness: .08, roughnessMap: smudge(1 / .02), clearcoat: 1, clearcoatRoughness: .03, clearcoatNormalMap: peel(1 / .006), clearcoatNormalScale: new THREE.Vector2(.04, .04) });
  for (const [x, y] of [[.0085, .0625], [.0085, .0465], [.0245, .0545]]) {
    const l = new THREE.Mesh(lensGeo, rearLens); l.position.set(x, y, -D / 2 + .0002); l.name = 'rearLens'; g.add(l);
  }

  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  g.userData.screen = screen;
  g.userData.anchors = { screenCenter: new THREE.Vector3(0, 0, screen.position.z) };
  return g;
}
export default createPhone;
