// Stage microphone: vocal dynamic mic (ball grille) in a black clip on a straight stand with a round cast base.
// Units metres, +Y up, origin = floor under the stand centre, mic points +Z tilted up. Contract: work/vida/SPEC.md.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const D = Math.PI / 180;
const TILT = 12 * D;              // mic elevation toward the audience (+Z), per contract
const GR = 0.0455;                // ball grille radius (front view: ball ~0.09 m across)
const TAIL = -0.272;              // handle end, along the mic axis (grille centre = 0)
const MIC_Y = 0.060, MIC_Z = 0.168; // grille centre relative to the swivel pivot, in the tilted clip frame
const PIVOT_Y = 1.50 - (MIC_Y * Math.cos(TILT) + MIC_Z * Math.sin(TILT)); // puts the grille centre at y = 1.50
const BASE_R = 0.14;              // cast base radius (diameter 0.28: contract ~0.26, nudged toward the heavier reference base)

// Seeded PRNG (mulberry32): deterministic procedural textures.
function prng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const canvasTex = (c, srgb) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
const clamp01 = v => Math.min(1, Math.max(0, v));

// Tileable value noise (cells per side must divide nothing in particular: lattice wraps modulo cells).
function noise(n, cells, rnd) {
  const lat = Float32Array.from({ length: cells * cells }, rnd), out = new Float32Array(n * n), sm = t => t * t * (3 - 2 * t);
  const L = (a, b) => lat[(b % cells) * cells + (a % cells)];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const fx = i / n * cells, fy = j / n * cells, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = sm(fx - x0), ty = sm(fy - y0);
    out[j * n + i] = (L(x0, y0) * (1 - tx) + L(x0 + 1, y0) * tx) * (1 - ty) + (L(x0, y0 + 1) * (1 - tx) + L(x0 + 1, y0 + 1) * tx) * ty;
  }
  return out;
}
// Packs data maps into one linear texture: R = bump height (bumpMap reads .r), G = roughness factor (roughnessMap reads .g).
function packTex(n, R, G) {
  const c = document.createElement('canvas'); c.width = c.height = n;
  const x = c.getContext('2d'), img = x.createImageData(n, n);
  for (let k = 0; k < n * n; k++) img.data.set([clamp01(R[k]) * 255, clamp01(G[k]) * 255, 255, 255], k * 4);
  x.putImageData(img, 0, 0);
  return canvasTex(c, false);
}

// Shared micro-surface for paint, plastic and rubber: fine grain bump, soft smudges and a few micro-scratches in roughness.
function surfaceTexture(seed) {
  const n = 512, rnd = prng(seed), a = noise(n, 128, rnd), b = noise(n, 256, rnd), s1 = noise(n, 5, rnd), s2 = noise(n, 14, rnd);
  const R = new Float32Array(n * n), G = new Float32Array(n * n);
  for (let k = 0; k < n * n; k++) { R[k] = .5 + (a[k] * .55 + b[k] * .45 - .5) * .7; G[k] = .86 + ((s1[k] * .6 + s2[k] * .4) - .5) * .3; }
  for (let s = 0; s < 90; s++) { // short straight scratches: slightly glossier and a hair lower
    let px = rnd() * n, py = rnd() * n; const ang = rnd() * Math.PI, len = 15 + rnd() * 90, dx = Math.cos(ang), dy = Math.sin(ang);
    for (let t = 0; t < len; t++, px += dx, py += dy) { const k = ((Math.floor(py) % n + n) % n) * n + ((Math.floor(px) % n + n) % n); G[k] -= .12; R[k] -= .12; }
  }
  return packTex(n, R, G);
}

// Cast powder-coat: fine, low-contrast leathery hammertone (ridged mid octave = soft wrinkles), narrow roughness spread.
function castTexture(seed) {
  const n = 512, rnd = prng(seed), lo = noise(n, 8, rnd), w = noise(n, 24, rnd), m = noise(n, 64, rnd), f = noise(n, 160, rnd);
  const R = new Float32Array(n * n), G = new Float32Array(n * n);
  for (let k = 0; k < n * n; k++) {
    const v = lo[k] * .06 + (1 - Math.abs(2 * w[k] - 1)) * .34 + m[k] * .34 + f[k] * .26;
    R[k] = .5 + (v - .5) * .8; G[k] = .9 + (v - .5) * .22;
  }
  return packTex(n, R, G);
}

// Brushed satin: lines run along U (lathe circumference), variation only across V.
function brushTexture(seed) {
  const n = 256, rnd = prng(seed), row = Float32Array.from({ length: n }, rnd), drift = noise(n, 4, rnd);
  const R = new Float32Array(n * n), G = new Float32Array(n * n);
  for (let j = 0; j < n; j++) {
    const l = (row[j] * .6 + row[(j + 1) % n] * .2 + row[(j + n - 1) % n] * .2);
    for (let i = 0; i < n; i++) { const k = j * n + i, v = l * .8 + drift[k] * .2; R[k] = .5 + (v - .5) * .9; G[k] = .82 + (v - .5) * .3; }
  }
  return packTex(n, R, G);
}

// Ball-grille weave tile: staggered round holes (corners + centre, ~46 % open), alpha in G, plus a rounded-wire normal map.
function weaveTextures() {
  const n = 128, hr = .27 * n, half = .1 * n, H = new Float32Array(n * n);
  const ca = document.createElement('canvas'), cn = document.createElement('canvas'); ca.width = ca.height = cn.width = cn.height = n;
  const A = ca.getContext('2d').createImageData(n, n), N = cn.getContext('2d').createImageData(n, n);
  const C = [[0, 0], [n, 0], [0, n], [n, n], [n / 2, n / 2]];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const px = i + .5, py = j + .5, d = Math.min(...C.map(([cx, cy]) => Math.hypot(px - cx, py - cy))), e = d - hr, k = j * n + i;
    const a = clamp01((e + 1.5) / 3) * 255; A.data.set([a, a, a, 255], k * 4);
    const t = clamp01(e / half); H[k] = Math.sqrt(1 - (1 - t) * (1 - t));
  }
  const at = (i, j) => H[((j + n) % n) * n + ((i + n) % n)];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const nx = -(at(i + 1, j) - at(i - 1, j)) * 3, ny = (at(i, j + 1) - at(i, j - 1)) * 3, l = Math.hypot(nx, ny, 1);
    N.data.set([(nx / l * .5 + .5) * 255, (ny / l * .5 + .5) * 255, (1 / l * .5 + .5) * 255, 255], (j * n + i) * 4);
  }
  ca.getContext('2d').putImageData(A, 0, 0); cn.getContext('2d').putImageData(N, 0, 0);
  return [canvasTex(ca, false), canvasTex(cn, false)];
}

// Filleted 2D polyline: pts = [[x, y, cornerRadius], ...]; corners become quadratic arcs.
function fillet(pts, steps = 5) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const [x, y, rad = 0] = pts[i];
    if (!rad || i === 0 || i === pts.length - 1) { out.push(new THREE.Vector2(x, y)); continue; }
    const p = new THREE.Vector2(x, y), a = new THREE.Vector2(...pts[i - 1]), b = new THREE.Vector2(...pts[i + 1]);
    const da = a.clone().sub(p), db = b.clone().sub(p);
    const A = p.clone().add(da.setLength(Math.min(rad, da.length() / 2)));
    const B = p.clone().add(db.setLength(Math.min(rad, db.length() / 2)));
    for (let k = 0; k <= steps; k++) {
      const t = k / steps, u = 1 - t;
      out.push(new THREE.Vector2(u * u * A.x + 2 * u * t * p.x + t * t * B.x, u * u * A.y + 2 * u * t * p.y + t * t * B.y));
    }
  }
  return out;
}
const lathe = (pts, segs = 48, steps = 5) => new THREE.LatheGeometry(fillet(pts, steps), segs);
const axial = geo => geo.rotateX(Math.PI / 2); // lathe +Y -> mic axis +Z
const uvs = (geo, su, sv = su) => { const u = geo.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * su, u.getY(i) * sv); return geo; };

// Ball grille as a tangent-warped cube sphere (near-uniform mesh cells, no pole pinch), front pole on +Y.
// Behind the band the shell turns into the tapered lower mesh that ends at the trim ring.
function grilleGeometry(R, n, cells, th1, sTrim, rTrim) {
  const th2 = 150 * D, pos = [], uv = [], idx = [];
  const faces = [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [0, 0, 1], [1, 0, 0]],
    [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]]];
  const v = new THREE.Vector3();
  for (const [N, U, V] of faces) {
    const base = pos.length / 3;
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
      const ta = Math.tan((-1 + 2 * i / n) * Math.PI / 4), tb = Math.tan((-1 + 2 * j / n) * Math.PI / 4);
      v.set(N[0] + U[0] * ta + V[0] * tb, N[1] + U[1] * ta + V[1] * tb, N[2] + U[2] * ta + V[2] * tb).normalize();
      const th = Math.acos(THREE.MathUtils.clamp(v.y, -1, 1)), ph = Math.atan2(v.z, v.x);
      let s, r;
      if (th <= th1) { s = R * Math.cos(th); r = R * Math.sin(th); }
      else if (th <= th2) {
        const t = (th - th1) / (th2 - th1), r1 = R * Math.sin(th1), s1 = R * Math.cos(th1);
        s = s1 + (sTrim - s1) * t; r = r1 + (rTrim - r1) * (t * (2 - t) * .35 + t * .65);
      } else { s = sTrim; r = rTrim * (1 - (th - th2) / (Math.PI - th2)); }
      pos.push(r * Math.cos(ph), s, r * Math.sin(ph));
      uv.push(i / n * cells, j / n * cells);
    }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const a = base + j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1;
      idx.push(a, b, d, a, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function createStageMic() {
  const g = new THREE.Group(); g.name = 'stage-mic';

  // ---- materials: every surface carries a roughness map and a bump/normal map ----
  const surf = surfaceTexture(11), cast = castTexture(7), brush = brushTexture(5);
  const [cellA, cellN] = weaveTextures();
  const powder = new THREE.MeshPhysicalMaterial({ name: 'castPowderCoat', color: 0x2a2a2b, roughness: .52, roughnessMap: cast, bumpMap: cast, bumpScale: 1.8, clearcoat: .1, clearcoatRoughness: .5 });
  const paint = new THREE.MeshPhysicalMaterial({ name: 'polePaint', color: 0x151516, roughness: .4, roughnessMap: surf, bumpMap: surf, bumpScale: .12, clearcoat: .35, clearcoatRoughness: .3 });
  const plastic = new THREE.MeshPhysicalMaterial({ name: 'clipPlastic', color: 0x19191a, roughness: .52, roughnessMap: surf, bumpMap: surf, bumpScale: .12, sheen: .3, sheenRoughness: .6, sheenColor: 0x555555 });
  const handleMat = new THREE.MeshPhysicalMaterial({ name: 'handleMatte', color: 0x121213, roughness: .56, roughnessMap: surf, bumpMap: surf, bumpScale: .14 });
  const silver = new THREE.MeshPhysicalMaterial({ name: 'satinSilver', color: 0xd6d6d6, metalness: 1, roughness: .3, roughnessMap: brush, bumpMap: brush, bumpScale: .1, anisotropy: .8 });
  const knobMat = new THREE.MeshPhysicalMaterial({ name: 'knobGloss', color: 0x0d0d0e, roughness: .32, roughnessMap: surf, bumpMap: surf, bumpScale: .08, clearcoat: 1, clearcoatRoughness: .2 });
  const grilleMat = new THREE.MeshPhysicalMaterial({ name: 'grilleSteel', color: 0xd2d2d2, metalness: 1, roughness: .45, side: THREE.DoubleSide, roughnessMap: surf,
    alphaMap: cellA, alphaTest: .5, alphaToCoverage: true, normalMap: cellN, normalScale: new THREE.Vector2(.8, .8) });
  // inner weave layer: same tile shifted half a cell, darker (it sits in the shadow of the outer mesh)
  const innerA = cellA.clone(), innerN = cellN.clone(); innerA.offset.set(.5, 0); innerN.offset.set(.5, 0);
  const innerMat = grilleMat.clone(); Object.assign(innerMat, { side: THREE.FrontSide, name: 'grilleInner', color: new THREE.Color(0x505050), roughness: .5, alphaMap: innerA, normalMap: innerN });
  // Seen edge-on, wire thickness hides the holes: close the weave toward grazing angles so the silhouette reads as dense
  // mesh instead of a see-through fringe of sparkling pixels.
  const grazingFill = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <alphatest_fragment>',
    'diffuseColor.a = max(diffuseColor.a, smoothstep(.38, .08, abs(dot(normalize(vNormal), normalize(vViewPosition)))));\n#include <alphatest_fragment>'); };
  grilleMat.onBeforeCompile = innerMat.onBeforeCompile = grazingFill;
  // foam sits well inside the mesh and is pushed back in depth so the mesh never z-fights it at long range
  const foam = new THREE.MeshStandardMaterial({ name: 'innerFoam', color: 0x262626, roughness: .9, roughnessMap: surf, bumpMap: surf, bumpScale: .6, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 4 });

  const add = (geo, mat, name, parent = g) => { const m = new THREE.Mesh(geo, mat); m.name = name; m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };

  // ---- stand: cast base with a gently domed top and a crisp vertical-walled boss (small fillet at the dome) ----
  const baseGeo = lathe([[0, 0], [BASE_R - .004, 0, .002], [BASE_R, .004, .003], [BASE_R, .046, .006], [BASE_R - .0045, .0535, .006], [.10, .0585, .03],
    [.05, .0628, .012], [.0335, .0645, .005], [.0287, .0705, .002], [.0287, .0866, .004], [.0255, .0905, .0015], [.0172, .0905], [0, .0905]], 64, 3);
  { const P = baseGeo.attributes.position, N = baseGeo.attributes.normal, U = baseGeo.attributes.uv, k = 1 / .09;
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
      Math.abs(N.getY(i)) > .55 ? U.setXY(i, x * k, z * k) // walls: whole tiles around each ring so the texel size is uniform and there is no seam
        : U.setXY(i, Math.atan2(z, x) / (2 * Math.PI) * Math.max(1, Math.round(2 * Math.PI * Math.hypot(x, z) * k)) + .37, y * k + .21);
    } }
  add(baseGeo, powder, 'base');
  add(uvs(lathe([[.0172, .0895], [.0226, .0895, .001], [.0231, .091, .001], [.0231, .0935, .0012], [.0208, .0953, .001], [.0172, .0956]], 48, 3), 1, .3), paint, 'baseCollar');
  const lower = add(uvs(new THREE.CylinderGeometry(.0172, .0172, .765, 32, 1, true), 1, 8), paint, 'lowerPole'); lower.position.y = .08 + .765 / 2;
  // height clutch: smooth lower band, slightly barrelled sleeve with 32 fine ribs, short cylindrical top collar
  add(uvs(lathe([[0, .832], [.0204, .832, .0012], [.0215, .8345, .001], [.0215, .8505, .001], [.0208, .852], [0, .852]], 48, 3), 1, .3), plastic, 'clutchBand');
  const rib = new THREE.Shape(), NR = 32, RS = 8;
  for (let i = 0; i < NR * RS; i++) {
    const t = i / (NR * RS) * Math.PI * 2, f = THREE.MathUtils.clamp(Math.cos(NR * t) * 1.8, -1, 1) * .5 + .5, r = .0233 + .0007 * f;
    i ? rib.lineTo(r * Math.cos(t), r * Math.sin(t)) : rib.moveTo(r, 0);
  }
  const ribGeo = new THREE.ExtrudeGeometry(rib, { depth: .078, steps: 4, bevelEnabled: true, bevelThickness: .0012, bevelSize: .0006, bevelSegments: 1, curveSegments: 1 });
  ribGeo.rotateX(-Math.PI / 2);
  { const P = ribGeo.attributes.position; for (let i = 0; i < P.count; i++) { const b = 1 + .035 * (1 - ((P.getY(i) - .039) / .04) ** 2); P.setX(i, P.getX(i) * b); P.setZ(i, P.getZ(i) * b); } }
  ribGeo.translate(0, .8535, 0); ribGeo.computeVertexNormals();
  add(uvs(ribGeo, 10), plastic, 'clutchGrip');
  add(uvs(lathe([[0, .9325], [.0226, .9325, .001], [.0222, .935, .0008], [.0201, .9372, .0012], [.0201, .9515, .0022], [.0182, .9552, .0012], [.0137, .9558], [0, .9558]], 48, 3), 1, .3), plastic, 'clutchCap');
  const poleTop = PIVOT_Y - .064, upLen = poleTop - .94;
  const upper = add(uvs(new THREE.CylinderGeometry(.0135, .0135, upLen, 32, 1, true), 1, 4), paint, 'upperPole'); upper.position.y = .94 + upLen / 2;
  // clip mount: thick threaded nut on the pole top, round stem foot, flat rounded tongue up between the swivel cheeks
  add(uvs(lathe([[0, PIVOT_Y - .078], [.0188, PIVOT_Y - .078, .0015], [.0212, PIVOT_Y - .0745, .0012], [.0212, PIVOT_Y - .057, .0015], [.0196, PIVOT_Y - .0535], [0, PIVOT_Y - .0535]], 48, 3), 1, .3), plastic, 'clipThreadCollar');
  add(uvs(lathe([[0, PIVOT_Y - .055], [.0192, PIVOT_Y - .055, .001], [.0182, PIVOT_Y - .048], [.0158, PIVOT_Y - .04, .004], [.012, PIVOT_Y - .036], [0, PIVOT_Y - .036]], 40, 4), 1, .3), plastic, 'clipStem');
  const st = new THREE.Shape();
  st.moveTo(-.0086, 0); st.lineTo(.0086, 0); st.lineTo(.0086, .039); st.quadraticCurveTo(.0086, .047, 0, .047); st.quadraticCurveTo(-.0086, .047, -.0086, .039); st.lineTo(-.0086, 0);
  const stGeo = new THREE.ExtrudeGeometry(st, { depth: .022, bevelEnabled: true, bevelThickness: .002, bevelSize: .0015, bevelSegments: 2, curveSegments: 8 });
  stGeo.translate(0, PIVOT_Y - .036, -.011);
  add(uvs(stGeo, 10), plastic, 'clipTongue');

  // ---- swivel + mic ----
  const sw = new THREE.Group(); sw.name = 'swivel'; sw.position.y = PIVOT_Y; sw.rotation.x = -TILT; g.add(sw);
  // large thumb screw on +X (flanged knob with a domed cap standing proud of the clip), round nut boss on -X; both on the swivel axis
  const dome = []; { const a = .0106, h = .0034, top = .0296, rs = (a * a + h * h) / (2 * h);
    for (let k = 0; k <= 6; k++) { const r = a * (1 - k / 6); dome.push([r, top - rs + Math.sqrt(rs * rs - r * r)]); } }
  add(uvs(lathe([[0, .0195], [.0128, .0195, .001], [.0132, .021, .001], [.0132, .0242, .0012], [.0116, .0256, .0008], ...dome], 48, 3), 1, .2).rotateZ(-Math.PI / 2), knobMat, 'thumbScrew', sw);
  add(uvs(lathe([[0, .0195], [.0088, .0195, .0008], [.0088, .0228, .001], [0, .0232]], 32, 3), 1, .2).rotateZ(Math.PI / 2), plastic, 'swivelNut', sw);
  const mic = new THREE.Group(); mic.name = 'microphone'; mic.position.set(0, MIC_Y, MIC_Z); sw.add(mic);

  // Head as in the reference: dome to just past the equator, thin satin ring, short mesh section tapering into the
  // broad satin band; the black handle starts right behind that band.
  const TH1 = Math.acos(-.006 / GR), S_TRIM = -.040;
  add(axial(grilleGeometry(GR, 20, 11, TH1, S_TRIM, .0368)), grilleMat, 'ballGrille', mic).receiveShadow = false; // self-shadow through the holes reads as dirt
  add(axial(grilleGeometry(GR - .0016, 16, 11, TH1, S_TRIM + .0005, .0353)), innerMat, 'ballGrilleInner', mic).receiveShadow = false;
  add(axial(grilleGeometry(GR * .9, 10, 1, TH1, S_TRIM + .001, .032)), foam, 'grilleFoam', mic).receiveShadow = false;
  add(uvs(axial(lathe([[.042, -.0096], [.0451, -.0096, .0007], [.0462, -.0086], [.0465, -.006], [.0462, -.0034], [.0453, -.0024, .0007], [.042, -.0024], [.042, -.0096]], 56, 3)), 3, 1), silver, 'grilleRing', mic).receiveShadow = false;
  add(uvs(axial(lathe([[0, -.0508], [.0352, -.0508, .0012], [.0376, -.0485, .0015], [.0378, -.0412, .0015], [.036, -.0386, .001], [.033, -.0386], [0, -.0386]], 56, 3)), 3, 1), silver, 'grilleBand', mic).receiveShadow = false;
  add(uvs(axial(lathe([[0, -.280], [.0142, -.280], [.0147, TAIL], [.0175, TAIL, .0015], [.0179, -.2755], [.0181, -.2335, .0004], [.0207, -.2318],
    [.0213, -.215], [.0223, -.19], [.0241, -.145], [.0261, -.11], [.0283, -.08], [.0294, -.062], [.0296, -.053, .0012], [.0282, -.0508], [0, -.0508]], 64)), 1, 3), handleMat, 'handle', mic);

  // clip cradle: open-top sleeve around the handle; its front edge leans back toward the top and the rear edge
  // runs long at the bottom, so it reads as one moulded sleeve flowing into the neck rather than a cut ring
  const cr = new THREE.Shape(), a0 = 126 * D, a1 = 414 * D, Ro = .0308, Ri = .0267, cz0 = -.203, cz1 = -.112;
  cr.absarc(0, 0, Ro, a0, a1, false); cr.absarc(0, 0, Ri, a1, a0, true);
  let crGeo = new THREE.ExtrudeGeometry(cr, { depth: cz1 - cz0, bevelEnabled: true, bevelThickness: .0018, bevelSize: .0016, bevelSegments: 3, curveSegments: 48 });
  crGeo.translate(0, 0, cz0);
  { const P = crGeo.attributes.position;
    for (let i = 0; i < P.count; i++) {
      const u = clamp01((P.getY(i) + Ro) / (Ro + .02)), zf = -.112 - .02 * (1 - u), zr = -.203, t = (P.getZ(i) - cz0) / (cz1 - cz0);
      const z = zr + t * (zf - zr), k = 1 - .158 * clamp01((cz1 - z) / (cz1 - cz0)); // sleeve follows the handle taper
      P.setXYZ(i, P.getX(i) * k, P.getY(i) * k, z);
    } }
  crGeo = mergeVertices(crGeo); crGeo.computeVertexNormals();
  add(uvs(crGeo, 10), plastic, 'clipCradle', mic);
  // clip body, side profile (z along axis, y up) extruded across X: a funnel from the sleeve down to a round knuckle
  // around the pivot. Two cheeks carry the full outline; a centre web fills only the upper funnel, leaving the slot
  // the stand tongue rides in.
  const pz = -MIC_Z, py = -MIC_Y;
  const cheek = new THREE.Shape();
  cheek.moveTo(-.112, -.024); cheek.bezierCurveTo(-.122, -.034, -.140, -.046, -.150, -.058); cheek.lineTo(-.150, py - .032);
  cheek.absarc(pz, py - .032, .022, 0, Math.PI, true); cheek.lineTo(-.194, -.055); cheek.bezierCurveTo(-.196, -.042, -.201, -.034, -.203, -.024); cheek.lineTo(-.112, -.024);
  const web = new THREE.Shape();
  web.moveTo(-.112, -.024); web.bezierCurveTo(-.122, -.034, -.132, -.042, -.138, -.050); web.lineTo(-.197, -.050);
  web.bezierCurveTo(-.199, -.040, -.201, -.032, -.203, -.024); web.lineTo(-.112, -.024);
  const side = (shape, depth, x, name) => {
    const eg = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: .002, bevelSize: .002, bevelSegments: 3, curveSegments: 24 });
    eg.rotateY(-Math.PI / 2).translate(x, 0, 0);
    add(uvs(eg, 10), plastic, name, mic);
  };
  side(cheek, .007, .0185, 'clipCheekR'); side(cheek, .007, -.0115, 'clipCheekL'); side(web, .015, .0075, 'clipWeb');

  g.updateMatrixWorld(true);
  g.userData.anchors = { grille: mic.localToWorld(new THREE.Vector3()), cableIn: mic.localToWorld(new THREE.Vector3(0, 0, TAIL)) };
  return g;
}
export default createStageMic;
