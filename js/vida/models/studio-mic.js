// Large-diaphragm studio condenser microphone in an elastic shock mount, on a stand adapter and pole.
// Origin = centre of the mesh head capsule, address side faces +Z, units metres.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const V2 = THREE.Vector2, V3 = THREE.Vector3;

// ---- key dimensions (fitted to the reference front view, 3690 px/m) ----
const HEAD_R = .0284, HEAD_TOP = .0372, HEAD_BOT = -.0374, DOME_H = .019; // round p=2 dome fitted to the front-view silhouette widths
const BAND_R = .0285, BAND_BOT = -.0482;
const BODY_R = .0274, BODY_BOT = -.1300;
const TAPER_BOT = -.1385, COLLAR_BOT = -.1442, STEP_BOT = -.1480;
const ADAPTER_R = .0095, ADAPTER_BOT = -.1745, KNURL_BOT = -.1808;
const POLE_R = .0070, FLOOR = -1.05;
const RING_TOP_Y = -.0918, RING_BOT_Y = -.1255, RING_R = .0436, RING_BOT_R = .0417; // the reference's lower ring is the smaller one
const POST_R = .0427, EYE_Y = -.0664, KNOB_Y = -.1615;
const CORD_R = .0007;
const BODY_EXT = .0023; // the reference body is this much longer between band and mount: everything below the band drops by it


// round superellipse dome profile of the head, sampled by arc length so the weave UVs stay square
function headProfile(r, yBot, yTop, domeH, n = 64) {
  const raw = [new V2(r, yBot), new V2(r, yTop - domeH)];
  const p = 2.0;
  for (let i = 1; i <= 24; i++) {
    const t = (i / 24) * Math.PI / 2;
    raw.push(new V2(r * Math.pow(Math.cos(t), 2 / p), yTop - domeH + domeH * Math.pow(Math.sin(t), 2 / p)));
  }
  raw[raw.length - 1].x = 0;
  const curve = new THREE.SplineCurve(raw);
  return curve.getSpacedPoints(n);
}

// closed rounded-rectangle profile in (radius, y) for lathing bevelled rings and discs
function roundedRectProfile(r0, r1, y0, y1, b, seg = 3) {
  const pts = [];
  const corner = (cx, cy, a0) => { for (let i = 0; i <= seg; i++) { const a = a0 + (i / seg) * Math.PI / 2; pts.push(new V2(cx + b * Math.cos(a), cy + b * Math.sin(a))); } };
  corner(r1 - b, y0 + b, -Math.PI / 2);
  corner(r1 - b, y1 - b, 0);
  corner(r0 + b, y1 - b, Math.PI / 2);
  corner(r0 + b, y0 + b, Math.PI);
  pts.push(pts[0].clone());
  return pts;
}

// solid of revolution with a rounded outer edge: from the axis at y0 out to r, up to y1 and back in
function roundedDiscProfile(r, y0, y1, b, seg = 3) {
  const pts = [new V2(0, y0)];
  for (let i = 0; i <= seg; i++) { const a = -Math.PI / 2 + (i / seg) * Math.PI / 2; pts.push(new V2(r - b + b * Math.cos(a), y0 + b + b * Math.sin(a))); }
  for (let i = 0; i <= seg; i++) { const a = (i / seg) * Math.PI / 2; pts.push(new V2(r - b + b * Math.cos(a), y1 - b + b * Math.sin(a))); }
  pts.push(new V2(0, y1));
  return pts;
}

// knurled cylinder: a toothed outline extruded along its axis, bevelled
function knurlGeometry(rOut, rIn, teeth, height, bevel = .0004) {
  const s = new THREE.Shape(), n = teeth * 4;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2, r = rIn + (rOut - rIn - bevel) * (.5 + .5 * Math.cos(a * teeth));
    i ? s.lineTo(r * Math.cos(a), r * Math.sin(a)) : s.moveTo(r * Math.cos(a), r * Math.sin(a));
  }
  const geo = new THREE.ExtrudeGeometry(s, { depth: height - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 1 });
  geo.translate(0, 0, bevel);
  return geo; // axis along +Z from 0 to height
}

// deterministic PRNG (mulberry32)
function prng(seed) {
  return () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const newCanvas = N => { const c = document.createElement('canvas'); c.width = c.height = N; return c; };
// one GPU upload per canvas and colour space: per-use repeats are clones sharing the same Source
const texBase = new WeakMap();
const canvasTex = (c, srgb, rx = 1, ry = 1) => {
  const bases = texBase.get(c) || {}; texBase.set(c, bases);
  let b = bases[srgb];
  if (!b) {
    b = bases[srgb] = new THREE.CanvasTexture(c);
    b.wrapS = b.wrapT = THREE.RepeatWrapping; b.anisotropy = 8;
    b.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  }
  const t = b.clone(); t.repeat.set(rx, ry);
  return t;
};

// plain-weave wire cloth tile (2x2 cells): RGB = wire shading / height, alpha = wire coverage
function weaveCanvas(wireFrac = .4) {
  const N = 64, cell = N / 2, w = cell * wireFrac, c = newCanvas(N);
  const ctx = c.getContext('2d'), img = ctx.createImageData(N, N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const ci = Math.floor(i / cell), cj = Math.floor(j / cell);
    const fx = (i % cell) + .5 - cell / 2, fy = (j % cell) + .5 - cell / 2;
    const onV = Math.abs(fx) < w / 2, onH = Math.abs(fy) < w / 2;
    // each wire undulates over/under its crossings: height along the wire follows a cosine
    const hv = onV ? Math.sqrt(1 - (2 * fx / w) ** 2) * (.8 + .2 * Math.cos(Math.PI * (j / cell + ci))) : -1;
    const hh = onH ? Math.sqrt(1 - (2 * fy / w) ** 2) * (.8 + .2 * Math.cos(Math.PI * (i / cell + cj + 1))) : -1;
    const h = Math.max(hv, hh), k = (j * N + i) * 4;
    const v = h < 0 ? 110 : Math.round(255 * (.35 + .65 * h)); // holes mid-grey: they fill in at grazing angles
    img.data[k] = img.data[k + 1] = img.data[k + 2] = v; img.data[k + 3] = h < 0 ? 0 : 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

// crinkled inner cloth: K x K cells with jittered, wiggling wires of varying width (tileable, no regular
// grating, so it does not beat against the outer weave into moire bands)
function crinkleWeaveCanvas(seed, K = 8, N = 256) {
  const cell = N / K, rnd = prng(seed), c = newCanvas(N), ctx = c.getContext('2d'), img = ctx.createImageData(N, N);
  const wires = () => Array.from({ length: K }, (_, i) => ({ c: (i + .5) * cell + (rnd() - .5) * cell * .45, w: cell * (.3 + rnd() * .18),
    a: cell * (.06 + rnd() * .14), m: 1 + (rnd() * 3 | 0), ph: rnd() * 6.283 }));
  const V = wires(), Hz = wires();
  const along = (ws, p, q) => { // height of the nearest wire of a family at across-position p, along-position q
    let best = -1;
    for (const w of ws) {
      let d = p - (w.c + w.a * Math.sin(6.283 * w.m * q / N + w.ph)); d -= N * Math.round(d / N);
      if (Math.abs(d) < w.w / 2) best = Math.max(best, Math.sqrt(1 - (2 * d / w.w) ** 2) * (.8 + .2 * Math.cos(Math.PI * q / cell)));
    }
    return best;
  };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const h = Math.max(along(V, x, y), along(Hz, y, x + cell / 2)), k = (y * N + x) * 4;
    const v = h < 0 ? 100 : Math.round(255 * (.35 + .65 * h));
    img.data[k] = img.data[k + 1] = img.data[k + 2] = v; img.data[k + 3] = h < 0 ? 0 : 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

// brushed satin finish: streaks along u (circumferential on lathed parts) -> tangent-space normal map + roughness map
function brushedCanvases(seed) {
  const N = 256, h = new Float32Array(N * N), rnd = prng(seed);
  for (let y = 0; y < N; y++) { const b = (rnd() - .5) * .5; for (let x = 0; x < N; x++) h[y * N + x] = b; }
  for (let i = 0; i < 1600; i++) {
    const y = rnd() * N | 0, x0 = rnd() * N | 0, len = N * (.15 + rnd() * .85) | 0, a = (rnd() - .5) * 2;
    for (let x = 0; x < len; x++) h[y * N + (x0 + x) % N] += a * Math.sin(Math.PI * x / len);
  }
  const H = (x, y) => h[((y + N) % N) * N + (x + N) % N];
  const nrm = newCanvas(N), rgh = newCanvas(N), ni = nrm.getContext('2d').createImageData(N, N), ri = rgh.getContext('2d').createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = (H(x + 1, y) - H(x - 1, y)) * .08, dy = (H(x, y + 1) - H(x, y - 1)) * .5, l = Math.hypot(dx, dy, 1), k = (y * N + x) * 4;
    ni.data[k] = (-dx / l * .5 + .5) * 255; ni.data[k + 1] = (dy / l * .5 + .5) * 255; ni.data[k + 2] = (1 / l * .5 + .5) * 255; ni.data[k + 3] = 255;
    ri.data[k] = ri.data[k + 1] = ri.data[k + 2] = Math.max(0, Math.min(255, 215 + H(x, y) * 22 + (rnd() - .5) * 14)); ri.data[k + 3] = 255;
  }
  nrm.getContext('2d').putImageData(ni, 0, 0); rgh.getContext('2d').putImageData(ri, 0, 0);
  return { nrm, rgh };
}

// fine sandy powder-coat grain (bump)
function grainCanvas(seed, N = 256) {
  const c = newCanvas(N), ctx = c.getContext('2d'), img = ctx.createImageData(N, N), rnd = prng(seed);
  for (let k = 0; k < N * N; k++) { const v = 110 + rnd() * 110 | 0; img.data[k * 4] = img.data[k * 4 + 1] = img.data[k * 4 + 2] = v; img.data[k * 4 + 3] = 255; }
  ctx.putImageData(img, 0, 0);
  return c;
}

// powder-coat speckle: soft ~2 px noise grains with sparse light/dark flecks, values centred near white so it can
// double as a subtle colour map
function speckleCanvas(seed, N = 256) {
  const s = newCanvas(N / 2), sx = s.getContext('2d'), si = sx.createImageData(N / 2, N / 2), rnd = prng(seed);
  for (let k = 0; k < N * N / 4; k++) { const f = rnd(), v = f < .04 ? 255 : f > .97 ? 170 : 212 + rnd() * 36 | 0; si.data[k * 4] = si.data[k * 4 + 1] = si.data[k * 4 + 2] = v; si.data[k * 4 + 3] = 255; }
  sx.putImageData(si, 0, 0);
  const c = newCanvas(N), ctx = c.getContext('2d'); ctx.imageSmoothingEnabled = true;
  for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) ctx.drawImage(s, ox, oy, N, N); // wrap-safe upscale
  return c;
}

// isotropic UVs on a lathe of radius ~R: K whole tiles around, the same tile size up (no stretched grain)
function metricLatheUV(geo, segs, K, R) {
  const pos = geo.attributes.position, uv = geo.attributes.uv, n = pos.count / (segs + 1), C = 2 * Math.PI * R;
  for (let i = 0; i <= segs; i++) for (let j = 0; j < n; j++) { const k = i * n + j; uv.setXY(k, K * i / segs, pos.getY(k) * K / C); }
  return geo;
}

// roughness variation: soft handling smudges, micro-scratches and fine noise, tileable
function smudgeCanvas(seed, N = 256) {
  const c = newCanvas(N), ctx = c.getContext('2d'), rnd = prng(seed);
  ctx.fillStyle = 'rgb(212,212,212)'; ctx.fillRect(0, 0, N, N);
  for (let i = 0; i < 70; i++) {
    const x = rnd() * N, y = rnd() * N, r = 8 + rnd() * 50, v = 150 + rnd() * 105 | 0;
    for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) {
      const gr = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      gr.addColorStop(0, `rgba(${v},${v},${v},.35)`); gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
      ctx.fillStyle = gr; ctx.fillRect(x + ox - r, y + oy - r, 2 * r, 2 * r);
    }
  }
  for (let i = 0; i < 90; i++) {
    const x = rnd() * N, y = rnd() * N, a = rnd() * Math.PI, l = 6 + rnd() * 30, v = rnd() < .5 ? 255 : 150;
    ctx.strokeStyle = `rgba(${v},${v},${v},.25)`; ctx.lineWidth = .5 + rnd() * .6;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
  }
  const img = ctx.getImageData(0, 0, N, N);
  for (let k = 0; k < N * N; k++) { const d = (rnd() - .5) * 18; for (let ch = 0; ch < 3; ch++) img.data[k * 4 + ch] = Math.max(0, Math.min(255, img.data[k * 4 + ch] + d)); }
  ctx.putImageData(img, 0, 0);
  return c;
}

// braided elastic cord: two crossing diagonal strand families (u along the cord, v around it)
function braidCanvas(N = 64) {
  const c = newCanvas(N), ctx = c.getContext('2d'), img = ctx.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const a = Math.cos(2 * Math.PI * (4 * x / N + 2 * y / N)), b = Math.cos(2 * Math.PI * (4 * x / N - 2 * y / N));
    const v = 128 + 120 * Math.max(a, b) * (((4 * x / N + 2 * y / N) % 1 < .5) ? 1 : .8), k = (y * N + x) * 4;
    img.data[k] = img.data[k + 1] = img.data[k + 2] = v; img.data[k + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

// Woven head shell: wires follow the meridians (u = arc length around) and the profile (v = arc length up), so the
// square grid runs straight up the sides and continues over the crown, as in the reference. The tile count around is
// rounded to an integer so the wrap (at the +X side seam) is invisible. pu/pv = wire pitch around / up.
function weaveShell(profile, pu, pv, segs, wobble = 0) {
  const n = profile.length, R = profile[0].x, K = Math.round(2 * Math.PI * R / (2 * pu));
  const arc = [0]; for (let j = 1; j < n; j++) arc.push(arc[j - 1] + profile[j].distanceTo(profile[j - 1]));
  const geo = new THREE.LatheGeometry(profile, segs, Math.PI / 2, Math.PI * 2), uv = geo.attributes.uv;
  for (let i = 0; i <= segs; i++) for (let j = 0; j < n; j++) {
    let u = K * i / segs, v = arc[j] / (2 * pv);
    // wobble: the loose inner cloth is not perfectly straight, which gives the crinkled double-layer look
    if (wobble) { const du = wobble * Math.sin(v * .6 + Math.sin(u * .3) * 1.5), dv = wobble * Math.sin(u * .55 + Math.cos(v * .33) * 1.5); u += du; v += dv; }
    uv.setXY(i * n + j, u, v);
  }
  return geo;
}

export function createStudioMic() {
  const g = new THREE.Group();
  g.name = 'studio-mic';

  const weave = weaveCanvas(.28), weaveIn = crinkleWeaveCanvas(31);
  const PITCH = .0021, PITCH_V = .0022, PITCH_IN = .004; // wire pitch of the outer and inner cloth (inner far from outer: no large moire bands)
  const brushed = brushedCanvases(7), grain = grainCanvas(11), smudge = smudgeCanvas(23), braid = braidCanvas(), speckle = speckleCanvas(41);
  const wireMat = (canvas, color, rough, metal = 1) => {
    const m = new THREE.MeshStandardMaterial({
      color, metalness: metal, roughness: rough, map: canvasTex(canvas, true), bumpMap: canvasTex(canvas, false), bumpScale: 1.5,
      roughnessMap: canvasTex(smudge, false, .25, .25), alphaTest: .35, alphaToCoverage: true,
    });
    // real wire cloth closes up at grazing angles (the wires have depth), so the silhouette reads solid
    m.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <alphatest_fragment>',
      'diffuseColor.a = max(diffuseColor.a, smoothstep(.5, .86, 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)))));\n#include <alphatest_fragment>'); };
    return m;
  };
  // satin steel: circumferential brushed-line normal map + anisotropy, roughness streaks
  const brushedMat = (color, rough, rx, ry) => new THREE.MeshPhysicalMaterial({
    color, metalness: 1, roughness: rough, roughnessMap: canvasTex(brushed.rgh, false, rx, ry),
    normalMap: canvasTex(brushed.nrm, false, rx, ry), normalScale: new V2(.45, .45), anisotropy: .8, anisotropyRotation: Math.PI / 2, // grooves run around: roughness rises across them (axially)
  });
  // satin-black painted metal / plastic parts: smudged roughness + fine grain bump; rx/ry fit each part's UV scale
  const blackMat = (rx, ry, rough = .46) => new THREE.MeshPhysicalMaterial({
    color: 0x343436, metalness: .3, roughness: rough, roughnessMap: canvasTex(smudge, false, rx, ry),
    bumpMap: canvasTex(grain, false, rx * 2, ry * 2), bumpScale: .18,
  });
  const M = {
    meshOuter: wireMat(weave, 0xebe7e3, .4, .6),
    meshInner: wireMat(weaveIn, 0x55514e, .55, .7),
    core: new THREE.MeshStandardMaterial({ color: 0x141415, roughness: .9, roughnessMap: canvasTex(smudge, false, 2, 1), bumpMap: canvasTex(grain, false, 4, 2), bumpScale: .3 }),
    band: brushedMat(0xcac4bf, .4, 3, 1),
    steel: brushedMat(0x8e8a86, .26, 6, 1),
    // polished steel (eyelets) and the raised head seam: smooth, bright, only a faint scratch normal
    polish: new THREE.MeshPhysicalMaterial({ color: 0xc8c4c0, metalness: 1, roughness: .16, roughnessMap: canvasTex(smudge, false, 1, 1), normalMap: canvasTex(brushed.nrm, false, 1, 1), normalScale: new V2(.05, .05) }),
    seam: new THREE.MeshPhysicalMaterial({ color: 0xd6d2ce, metalness: 1, roughness: .24, roughnessMap: canvasTex(smudge, false, .3, 2), normalMap: canvasTex(brushed.nrm, false, .3, 2), normalScale: new V2(.08, .08) }),
    // powder-coat body (metric UVs: 4 tiles around): speckle colour + grain bump, soft broad highlight
    body: new THREE.MeshPhysicalMaterial({ color: 0x4a4a4c, metalness: .15, roughness: .52, map: canvasTex(speckle, true, 1, 1), roughnessMap: canvasTex(speckle, false, 1, 1), bumpMap: canvasTex(speckle, false, 1, 1), bumpScale: .3 }),
    black: blackMat(3, 2),          // lathed / rounded-box parts (UV 0..1)
    blackX: blackMat(50, 50),       // extruded parts (UVs in metres)
    pole: blackMat(1, 24, .4),
    base: blackMat(6, 2, .5),
    groove: new THREE.MeshStandardMaterial({ color: 0x080808, roughness: .7, roughnessMap: canvasTex(smudge, false, 2, 1), bumpMap: canvasTex(grain, false, 4, 2), bumpScale: .2 }),
    cord: new THREE.MeshStandardMaterial({ color: 0x161616, roughness: .8, roughnessMap: canvasTex(smudge, false, 1, 1), bumpMap: canvasTex(braid, false, 6, 1), bumpScale: .12 }),
  };

  const add = (geo, mat, name, parent = g) => { const m = new THREE.Mesh(geo, mat); m.name = name; m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };
  const lathe = (pts, seg = 96) => new THREE.LatheGeometry(pts, seg);

  // ---- head: woven mesh (outer cloth, inset inner cloth) over a dark capsule ----
  const head = new THREE.Group(); head.name = 'head'; g.add(head);
  add(weaveShell(headProfile(HEAD_R, HEAD_BOT, HEAD_TOP, DOME_H, 48), PITCH, PITCH_V, 96), M.meshOuter, 'headMeshOuter', head);
  add(weaveShell(headProfile(HEAD_R - .0013, HEAD_BOT, HEAD_TOP - .0013, DOME_H - .0009, 40), PITCH_IN * 4, PITCH_IN * 4, 96, .015), M.meshInner, 'headMeshInner', head);
  add(lathe(headProfile(HEAD_R - .0026, HEAD_BOT, HEAD_TOP - .0024, DOME_H - .0018, 32), 64), M.core, 'capsuleCore', head);
  // side seam: one raised polished strip from the band up the +X side, over the crown and down the -X side
  {
    const prof = headProfile(HEAD_R + .0003, HEAD_BOT, HEAD_TOP + .0003, DOME_H + .0003, 48).map(p => new V3(p.x, p.y, 0));
    const pts = prof.concat(prof.slice(0, -1).reverse().map(p => new V3(-p.x, p.y, 0)));
    add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 160, .0006, 8), M.seam, 'headSeam', head);
  }

  // ---- band, body, base ----
  for (const sx of [-1, 1]) {
    const gv = add(new THREE.BoxGeometry(.0005, HEAD_BOT - BAND_BOT - .0006, .00045), M.seam, 'bandSeam'); // light raised seam line
    gv.position.set(sx * (BAND_R + .0001), (HEAD_BOT + BAND_BOT) / 2, 0);
  }
  add(lathe(roundedDiscProfile(BAND_R, BAND_BOT, HEAD_BOT, .0009, 5)), M.band, 'band');
  // lathe points run bottom -> top so faces point outward
  add(metricLatheUV(lathe([new V2(0, TAPER_BOT), new V2(.0186, TAPER_BOT), new V2(.0191, TAPER_BOT + .0004), new V2(.0240, BODY_BOT - .0008),
    new V2(.0246, BODY_BOT - .0004), new V2(BODY_R - .0004, BODY_BOT - .0002), new V2(BODY_R, BODY_BOT + .0003),
    new V2(BODY_R, BAND_BOT + BODY_EXT - .0004), new V2(BODY_R - .0008, BAND_BOT + BODY_EXT + .001), new V2(0, BAND_BOT + BODY_EXT + .001)]), 96, 4, BODY_R), M.body, 'body');
  const collar = add(knurlGeometry(.0182, .0175, 90, TAPER_BOT - COLLAR_BOT), M.blackX, 'collarKnurl');
  collar.rotation.x = Math.PI / 2; collar.position.y = TAPER_BOT;

  // ---- stand adapter ----
  // chamfered step from the mic's threaded collar down to the adapter tube
  add(lathe([new V2(0, STEP_BOT), new V2(.0112, STEP_BOT), new V2(.0118, STEP_BOT + .0004), new V2(.0150, COLLAR_BOT - .0012),
    new V2(.0152, COLLAR_BOT - .0006), new V2(.0150, COLLAR_BOT), new V2(0, COLLAR_BOT)], 64), M.black, 'adapterStep');
  add(lathe([new V2(0, ADAPTER_BOT), new V2(ADAPTER_R, ADAPTER_BOT), new V2(ADAPTER_R, -.1572), new V2(.0099, -.1570),
    new V2(.0099, -.1640), new V2(ADAPTER_R, -.1638), new V2(ADAPTER_R, STEP_BOT), new V2(0, STEP_BOT)], 48), M.black, 'adapterBody');
  add(lathe(roundedRectProfile(0, .0099, ADAPTER_BOT - .0014, ADAPTER_BOT, .0003, 2), 48), M.black, 'adapterFlange');
  const lk = add(knurlGeometry(.0103, .0095, 48, ADAPTER_BOT - .0014 - KNURL_BOT, .0003), M.blackX, 'adapterKnurl');
  lk.rotation.x = Math.PI / 2; lk.position.y = ADAPTER_BOT - .0014;
  for (const y of [-.1572, -.1640]) { const gr = add(new THREE.TorusGeometry(.0097, .0004, 6, 48), M.groove, 'adapterGroove'); gr.rotation.x = Math.PI / 2; gr.position.y = y; }
  const fk = add(lathe(roundedDiscProfile(.0066, 0, .0052, .0016, 4), 40), M.black, 'adapterKnob');
  fk.rotation.x = Math.PI / 2; fk.position.set(0, KNOB_Y, ADAPTER_R - .0008);
  const fr = add(new THREE.TorusGeometry(.0052, .0007, 8, 40), M.steel, 'adapterKnobRim'); // satin steel rim round the dark knob face
  fr.position.set(0, KNOB_Y, ADAPTER_R - .0008 + .0049);

  // ---- pole and base ----
  const F = FLOOR + BODY_EXT; // local floor inside the dropped assembly
  const pole = add(new THREE.CylinderGeometry(POLE_R, POLE_R, KNURL_BOT - (F + .012), 32), M.pole, 'pole');
  pole.position.y = (KNURL_BOT + F + .012) / 2;
  add(lathe(roundedDiscProfile(.055, F, F + .012, .004, 4), 64), M.base, 'base');

  // ---- shock mount rings, posts, eyelets ----
  for (const [y, r, n] of [[RING_TOP_Y, RING_R, 'mountRingTop'], [RING_BOT_Y, RING_BOT_R, 'mountRingBottom']])
    add(lathe(roundedRectProfile(r - .0023, r + .0023, y - .0026, y + .0026, .0019, 3), 96), M.steel, n);
  const postGeo = new THREE.CylinderGeometry(.0011, .0011, EYE_Y - RING_BOT_Y, 12);
  const eyeGeo = new THREE.TorusGeometry(.0021, .0008, 8, 20);
  // clamp sleeves: short bevelled tubes wrapped round the bottom ring at each post (lathe axis -> ring tangent)
  const clampGeo = lathe(roundedRectProfile(.0029, .0046, -.0042, .0042, .0009, 3), 24);
  const posts = [];
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + k * Math.PI / 2, x = Math.sin(a) * POST_R, z = Math.cos(a) * POST_R;
    const p = add(postGeo, M.steel, `mountPost${k}`); p.position.set(x, (EYE_Y + RING_BOT_Y) / 2, z);
    const e = add(eyeGeo, M.polish, `mountEyelet${k}`); e.position.set(x, EYE_Y + .0016, z); e.rotation.y = a;
    const c = add(clampGeo, M.steel, `mountClamp${k}`); c.position.set(Math.sin(a) * RING_BOT_R, RING_BOT_Y, Math.cos(a) * RING_BOT_R); c.rotation.set(0, a, Math.PI / 2);
    posts.push({ a, top: new V3(x, EYE_Y, z), bot: new V3(x, RING_BOT_Y + .0035, z) });
  }

  // ---- braided elastic cords (one merged mesh, one thin strand per path): body tabs to eyelets / lower posts, plus the outer lattice ----
  const tabGeo = new RoundedBoxGeometry(.0075, .0055, .003, 2, .001);
  const cordPts = [];
  const TAB_Y = RING_TOP_Y - .0045;
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2, tab = new V3(Math.sin(a) * (BODY_R + .0015), TAB_Y, Math.cos(a) * (BODY_R + .0015));
    const t = add(tabGeo, M.black, `cordTab${k}`); t.position.copy(tab); t.rotation.y = a;
    for (const p of [posts[k], posts[(k + 3) % 4]]) { cordPts.push([tab, p.top], [tab, p.bot]); }
  }
  for (const p of posts) for (const s of [-1, 1]) {
    // each lattice cord runs from the post out over the top ring and back down to the clamp
    const a = p.a + s * .45, ringPt = new V3(Math.sin(a) * (RING_R + .0012), RING_TOP_Y + .0032, Math.cos(a) * (RING_R + .0012));
    cordPts.push([p.top, ringPt], [ringPt, p.bot]);
  }
  const cords = mergeGeometries(cordPts.map(([a, b]) => new THREE.TubeGeometry(new THREE.LineCurve3(a, b), 1, CORD_R, 6)));
  add(cords, M.cord, 'shockCords');

  // ---- swivel arm: slim L bracket behind the mic (-Z) with a large bend under the lower ring, pivot block, knurled knob ----
  const ARM_Z = -.0485, PIVOT_Y = -.0985; // bracket centreline: as close as the lower ring allows (1 mm clearance)
  {
    const t = .007, R = .016, sV = -ARM_Z, yTop = PIVOT_Y - .005, yH = -.1415, sEnd = .012;
    const s = new THREE.Shape();
    s.moveTo(sV + t / 2, yTop); s.lineTo(sV + t / 2, yH + R);
    s.absarc(sV - R, yH + R, R + t / 2, 0, -Math.PI / 2, true);
    s.lineTo(sEnd, yH - t / 2); s.lineTo(sEnd, yH + t / 2); s.lineTo(sV - R, yH + t / 2);
    s.absarc(sV - R, yH + R, R - t / 2, -Math.PI / 2, 0, false);
    s.lineTo(sV - t / 2, yTop); s.lineTo(sV + t / 2, yTop);
    const geo = new THREE.ExtrudeGeometry(s, { depth: .009, bevelEnabled: true, bevelThickness: .0008, bevelSize: .0008, bevelSegments: 2, curveSegments: 20 });
    geo.translate(0, 0, -.0045);
    const arm = add(geo, M.blackX, 'swivelArm'); arm.rotation.y = Math.PI / 2;
  }
  const block = add(new RoundedBoxGeometry(.012, .0145, .011, 2, .0014), M.black, 'pivotBlock'); // clamps the top ring end
  block.position.set(0, PIVOT_Y, ARM_Z + .0005);
  const cap = add(lathe(roundedDiscProfile(.0026, 0, .001, .0003), 24), M.black, 'pivotScrew');
  cap.rotation.z = -Math.PI / 2; cap.position.set(.006, PIVOT_Y, ARM_Z);
  const hub = add(new THREE.CylinderGeometry(.0045, .0045, .0025, 24), M.black, 'knobHub');
  hub.rotation.x = Math.PI / 2; hub.position.set(0, PIVOT_Y, ARM_Z - .0062);
  const knob = add(knurlGeometry(.0098, .0092, 32, .0075, .0006), M.blackX, 'swivelKnob');
  knob.rotation.y = Math.PI; knob.position.set(0, PIVOT_Y, ARM_Z - .0068);

  // body, mount, adapter and stand drop by BODY_EXT as one assembly (the pole still ends at FLOOR)
  const low = new THREE.Group(); low.name = 'bodyMountStand'; low.position.y = -BODY_EXT;
  for (const m of g.children.slice()) if (m !== head && !m.name.startsWith('band')) low.add(m);
  g.add(low);

  g.userData.anchors = { capsule: new V3(0, 0, 0), cableIn: new V3(0, COLLAR_BOT - BODY_EXT, 0) };
  return g;
}
export default createStudioMic;
