// A vida de uma música: curta 3D em primeira pessoa, guiado pelo scroll.
// O fio vermelho do site vira tinta, cabo, onda sonora e luz de palco, e volta a ser fio.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { createPen } from './vida/models/pen.js';
import { createStudioMic } from './vida/models/studio-mic.js';
import { createPhone } from './vida/models/phone.js';
import { createStageMic } from './vida/models/stage-mic.js';

/* ---------- Timeline: every beat in one place (scroll progress 0–1) ---------- */
const LINE_END = [.10, .24, .42, .60, .80];       // when each stretch of the line finishes: ink, writing, cable, wave, stage
const BEAM = { on: [.68, .77], narrow: [.86, .96] }; // the stage light opens, then closes into a tight red spot on the mic
const LIGHT = { desk: [-1, 0, .30, .40], mic: [.27, .36, .56, .66], phone: [.5, .57, .66, .7], stage: [.65, .75, 2, 3] }; // fade in a→b, out c→d
const WALL = [.38, .50, .55, .62];                // dot grid behind the microphone
const CAPTIONS = [[-.06, .145], [.145, .32], [.32, .52], [.52, .685], [.685, .86], [.86, 2]];
const STEPS = [[.10, .32], [.32, .52], [.52, .70], [.70, 2]];
const CAMERA = [ // [progress, eye, look]: one continuous path that only moves forward
  [0, [0, 1.75, 1.05], [0, .15, -.1]],
  [.10, [0, 1.05, .62], [-.02, 0, 0]],
  [.24, [.03, .52, .34], [.02, 0, .03]],
  [.33, [.6, .78, .5], [1.6, .8, .1]],
  [.42, [2.55, 1.32, .72], [2.95, 1.28, 0]],
  [.50, [2.95, 1.3, .5], [3, 1.29, 0]],
  [.60, [4.55, 1.24, .16], [6, 1.2, 0]],
  [.68, [5.86, 1.2, 0], [6, 1.2, 0]],
  [.72, [6.25, 1.26, 0], [9.9, 1.98, .05]],
  [.82, [8.2, 1.8, 0], [9.9, 2.04, .05]],
  [1, [8.85, 1.96, 0], [9.92, 2.0, .04]],
];
const TAGS = [ // AR labels pinned to the object they describe
  { at: [-.015, .004, -.05], r: .06, label: 'Obra', detail: 'letra e melodia', win: [.13, .17, .28, .32] },
  { at: [3, 1.305, 0], r: .062, label: 'REC', detail: 'gravação', win: [.40, .44, .53, .57], rec: true },
  { at: [6, 1.2, 0], r: .088, label: 'Lançamento', detail: 'plataformas digitais', win: [.55, .58, .64, .665] },
  { at: [9.88, 2.1, 0], r: .07, label: 'Ao vivo', detail: 'palco', win: [.78, .82, .87, .9] },
];
const SCREEN_X = 5.999; // the phone's glass: the camera passes through it into the stage

const CARMINE = new THREE.Color(0xb3161e);
const BEAM_RED = CARMINE.clone().multiplyScalar(3);
const STAGE_RED = new THREE.Color(1, .16, .18);
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const win = (x, [a, b, c, d]) => smooth(a, b, x) * (1 - smooth(c, d, x));
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const curve = pts => new THREE.CatmullRomCurve3(pts.map(p => V(...p)), false, 'centripetal');

// Monotone cubic (Fritsch–Carlson): maps scroll progress to the camera spline without speed kinks or overshoot.
function monotone(xs, ys) {
  const n = xs.length, d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (!d[i]) { m[i] = m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  return x => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0; while (x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}

/* ---------- Procedural textures ---------- */
const canvasTex = (w, h, draw, srgb = true) => {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const tex = new THREE.CanvasTexture(c);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.redraw = (...a) => { draw(c.getContext('2d'), w, h, ...a); tex.needsUpdate = true; };
  tex.redraw();
  return tex;
};
const noise = (ctx, w, h, n, alpha) => {
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = `rgba(${Math.random() < .5 ? '0,0,0' : '255,255,255'},${Math.random() * alpha})`;
    ctx.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
};

const PAPER = { w: .21, d: .297 };
const LYRICS = ['Acendi a cidade inteira', 'só com o que eu guardei,', 'cada verso que eu calei', 'hoje vira voz no ar.'];
function drawPaper(ctx, w, h) {
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#efe9de'); g.addColorStop(1, '#e4dccd');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  noise(ctx, w, h, 9000, .05);
  ctx.strokeStyle = 'rgba(120, 110, 100, .22)'; ctx.lineWidth = 2;
  for (let y = 250; y < h - 90; y += 64) { ctx.beginPath(); ctx.moveTo(60, y); ctx.lineTo(w - 60, y); ctx.stroke(); }
  ctx.strokeStyle = 'rgba(179, 22, 30, .35)';
  ctx.beginPath(); ctx.moveTo(150, 60); ctx.lineTo(150, h - 60); ctx.stroke();
  ctx.fillStyle = 'rgba(40, 34, 34, .55)';
  ctx.font = '500 30px Satoshi, "Helvetica Neue", Arial, sans-serif';
  ctx.fillText('faixa 01 · rascunho', 180, 200);
  ctx.fillStyle = 'rgba(24, 20, 20, .88)';
  ctx.font = 'italic 50px Georgia, "Times New Roman", serif';
  LYRICS.forEach((l, i) => ctx.fillText(l, 180, 300 + i * 128 - 14));
  // a faint crease where the sheet was folded
  ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(0, h * .52); ctx.lineTo(w, h * .5); ctx.stroke();
}
function drawDeskRough(ctx, w, h) { // polished where the paper and wrists rest
  ctx.fillStyle = '#9a9a9a'; ctx.fillRect(0, 0, w, h);
  const g = ctx.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w * .35);
  g.addColorStop(0, '#5a5a5a'); g.addColorStop(1, 'rgba(154,154,154,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  noise(ctx, w, h, 20000, .25);
}
function drawStageRough(ctx, w, h) { // scuffs gather at the front edge, where performers stand
  ctx.fillStyle = '#5c5c5c'; ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 900; i++) {
    const x = Math.random() * w * .55, y = Math.random() * h;
    ctx.strokeStyle = `rgba(255,255,255,${Math.random() * .25})`; ctx.lineWidth = Math.random() * 2;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.random() * 60 - 30, y + Math.random() * 14 - 7); ctx.stroke();
  }
  noise(ctx, w, h, 30000, .2);
}
function drawScreen(ctx, w, h, t = 0, level = 0) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#1a0b0d'); g.addColorStop(1, '#050304');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  const glow = ctx.createRadialGradient(w / 2, h * .42, 0, w / 2, h * .42, w * .8);
  glow.addColorStop(0, `rgba(179, 22, 30, ${.25 + level * .35})`); glow.addColorStop(1, 'rgba(179,22,30,0)');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, w, h);
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(241, 237, 230, .6)'; ctx.font = '500 26px Satoshi, "Helvetica Neue", Arial, sans-serif';
  ctx.fillText('Novo lançamento', w / 2, 150);
  ctx.fillStyle = '#f1ede6'; ctx.font = '500 64px "Clash Display", "Helvetica Neue", Arial, sans-serif';
  ctx.fillText('Faixa 01', w / 2, 230);
  const bars = 34, bw = (w - 120) / bars, cy = h * .46; // live waveform
  for (let i = 0; i < bars; i++) {
    const a = Math.abs(Math.sin(i * .9 + t * 3.1) * Math.sin(i * .37 - t * 1.7));
    const bh = 18 + a * (120 + level * 180);
    ctx.fillStyle = i < bars * .42 ? '#b3161e' : 'rgba(241, 237, 230, .28)';
    ctx.fillRect(60 + i * bw + 3, cy - bh / 2, bw - 6, bh);
  }
  const py = h * .7, x0 = 60, x1 = w - 60, k = .42;
  ctx.fillStyle = 'rgba(241, 237, 230, .18)'; ctx.fillRect(x0, py, x1 - x0, 5);
  ctx.fillStyle = '#b3161e'; ctx.fillRect(x0, py, (x1 - x0) * k, 5);
  ctx.beginPath(); ctx.arc(x0 + (x1 - x0) * k, py + 2.5, 12, 0, Math.PI * 2); ctx.fillStyle = '#f1ede6'; ctx.fill();
  ctx.fillStyle = '#f1ede6'; // pause icon: the track is playing
  ctx.fillRect(w / 2 - 22, h * .8, 14, 56); ctx.fillRect(w / 2 + 8, h * .8, 14, 56);
}

/* ---------- Shaders ---------- */
const dotWallMaterial = size => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  uniforms: { uReveal: { value: 0 }, uFade: { value: 0 }, uSize: { value: size }, uOrigin: { value: new THREE.Vector2(.5, .54) }, uColor: { value: CARMINE.clone().multiplyScalar(1.4) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform float uReveal, uFade; uniform vec2 uSize, uOrigin; uniform vec3 uColor; varying vec2 vUv;
    void main(){
      vec2 grid = vUv * uSize / 0.045;                  // one origin and spacing for the whole shot: dots never crawl
      vec2 pixel = max(fwidth(grid), vec2(0.0001));
      float radius = 0.09, d = length(fract(grid) - 0.5), aa = 0.5 * max(pixel.x, pixel.y);
      float dotMask = 1.0 - smoothstep(radius - aa, radius + aa, d);
      float unresolved = smoothstep(0.35, 1.0, max(pixel.x, pixel.y));
      dotMask = mix(dotMask, 3.14159 * radius * radius, unresolved);  // fade to average coverage: no moiré
      float r = length((vUv - uOrigin) * uSize), front = uReveal * 2.4;
      float reveal = 1.0 - smoothstep(front - 0.4, front, r);
      float edge = smoothstep(front - 0.4, front - 0.05, r) * reveal;  // brighter at the wavefront
      float falloff = 1.0 - smoothstep(0.5, 1.9, r);
      float a = dotMask * reveal * (0.25 + 0.9 * edge) * mix(0.3, 1.0, falloff) * uFade;
      gl_FragColor = vec4(uColor * (1.0 + edge * 2.0) * a, a);
    }`,
});

const pointsMaterial = (cone) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  uniforms: { uTime: { value: 0 }, uIntensity: { value: 0 }, uScale: { value: 800 }, uSize: { value: .02 }, uNarrow: { value: 1 } },
  vertexShader: `
    attribute float aSeed; attribute vec3 aColor;
    uniform float uTime, uIntensity, uScale, uSize, uNarrow;
    varying float vA; varying vec3 vC;
    void main(){
      vec3 p = position;
      ${cone ? `p.y = 0.6 + mod(p.y - 0.6 + uTime * (0.03 + aSeed * 0.05), 3.6);           // dust rises through the beam
      p.xz += vec2(sin(uTime * 0.3 + aSeed * 30.0), cos(uTime * 0.25 + aSeed * 20.0)) * 0.03;
      float coneR = 0.85 * (4.3 - p.y) / 3.6 * uNarrow;
      float inside = 1.0 - smoothstep(coneR * 0.55, coneR, length(p.xz - vec2(10.0, 0.0)));` : `float inside = 1.0;
      p += vec3(sin(uTime * 0.2 + aSeed * 50.0), sin(uTime * 0.13 + aSeed * 70.0), cos(uTime * 0.17 + aSeed * 90.0)) * 0.02;`}
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mv;
      float tw = 0.55 + 0.45 * sin(uTime * (0.6 + aSeed * 1.7) + aSeed * 40.0);
      vA = uIntensity * tw * inside;
      vC = aColor;
      gl_PointSize = max(1.5, uSize * uScale / -mv.z);
    }`,
  fragmentShader: `
    varying float vA; varying vec3 vC;
    void main(){
      float d = length(gl_PointCoord - 0.5);
      float a = smoothstep(0.5, 0.0, d) * vA;
      if (a < 0.003) discard;
      gl_FragColor = vec4(vC * a, a);
    }`,
});

// Volumetric light shaft: raymarches the spot cone through drifting haze (in-scattering, soft edges, lamp falloff).
const shaftMaterial = ({ apex, dir, tan, len, floor = -10, color = 0xffe6cc }) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, side: THREE.BackSide,
  uniforms: {
    uApex: { value: V(...apex) }, uDir: { value: V(...dir).normalize() }, uTan: { value: tan }, uLen: { value: len },
    uFloor: { value: floor }, uColor: { value: new THREE.Color(color) }, uIntensity: { value: 0 }, uTime: { value: 0 },
    uSteps: { value: 28 }, uDetail: { value: 1 },
  },
  vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
  fragmentShader: `
    uniform vec3 uApex, uDir, uColor; uniform float uTan, uLen, uFloor, uIntensity, uTime, uDetail; uniform int uSteps; varying vec3 vW;
    float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
    float vnoise(vec3 x){
      vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
                 mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
    }
    void main(){
      vec3 ro = cameraPosition, rd = vW - ro; float tEnd = length(rd); rd /= tEnd;
      // march only where the ray crosses the cylinder that bounds the cone: samples stay dense even when the beam is thin
      vec3 o = ro - uApex; vec3 op = o - uDir * dot(o, uDir), dp = rd - uDir * dot(rd, uDir);
      float Rc = uTan * uLen, A = dot(dp, dp), B = dot(op, dp), C = dot(op, op) - Rc * Rc;
      float t0 = 0.0, t1 = tEnd;
      if (A > 1e-6) { float h = B * B - A * C; if (h < 0.0) discard; h = sqrt(h); t0 = max(0.0, (-B - h) / A); t1 = min(tEnd, (-B + h) / A); }
      else if (C > 0.0) discard;
      if (t1 <= t0) discard;
      float dt = (t1 - t0) / float(uSteps); // fewer steps on weaker GPUs; the jitter hides the coarser sampling
      float j = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453); // per-pixel jitter hides banding
      float acc = 0.0;
      for (int i = 0; i < 28; i++) {
        if (i >= uSteps) break;
        vec3 p = ro + rd * (t0 + (float(i) + j) * dt);
        vec3 ap = p - uApex; float ax = dot(ap, uDir);
        if (ax <= 0.0 || ax >= uLen || p.y < uFloor) continue;
        float r = length(ap - uDir * ax), rad = ax * uTan;
        float edge = 1.0 - smoothstep(rad * 0.35, rad, r);
        float fall = 1.0 / (1.0 + ax * ax * 1.6);
        float fine = uDetail > 0.5 ? vnoise(p * 7.3 - vec3(uTime * 0.06, 0.0, 0.0)) : 0.55;
        float haze = 0.45 + 1.1 * vnoise(p * 3.1 + vec3(0.0, -uTime * 0.11, uTime * 0.04)) * fine;
        acc += edge * fall * haze;
      }
      float a = acc * dt * uIntensity;
      gl_FragColor = vec4(uColor * a, a);
    }`,
});
function makeShaft(opts) {
  const dir = V(...opts.dir).normalize();
  const geo = new THREE.ConeGeometry(opts.tan * opts.len * 1.08, opts.len, 48, 1, true);
  const mesh = new THREE.Mesh(geo, shaftMaterial(opts));
  mesh.position.copy(V(...opts.apex)).addScaledVector(dir, opts.len / 2);
  mesh.quaternion.setFromUnitVectors(V(0, -1, 0), dir); // the cone's tip (+Y) sits at the lamp
  mesh.frustumCulled = false; mesh.renderOrder = 5;
  return mesh;
}

// Studio environment for reflections: a dark room with one large warm softbox (same side as the key lights),
// a thin cool strip for edge highlights and a faint warm bounce. Metals read through these, not through glow.
function studioEnvironment(renderer) {
  const env = new THREE.Scene();
  env.background = new THREE.Color(0x030303);
  const panel = (w, h, hex, k, pos) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(...pos); m.lookAt(0, 0, 0); env.add(m);
  };
  panel(4.5, 2.6, 0xfff0e0, 6, [-3, 4.2, 3]);
  panel(.5, 5.5, 0xe6ecff, 2.4, [4.2, 1.2, -1.5]);
  panel(9, 9, 0x2a1814, .5, [0, -3.5, 0]);
  const gen = new THREE.PMREMGenerator(renderer);
  const tex = gen.fromScene(env, .015).texture;
  gen.dispose();
  return tex;
}

// Final grade in display space: lateral chromatic aberration at the edges, vignette, fine film grain.
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec2 d = vUv - 0.5; float r2 = dot(d, d);
      vec2 off = d * r2 * 0.014;
      vec3 col = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
      col *= 1.0 - smoothstep(0.12, 0.62, r2) * 0.5;
      col += (h(gl_FragCoord.xy + fract(uTime * 7.31) * 517.0) - 0.5) * 0.03;
      gl_FragColor = vec4(col, 1.0);
    }`,
};

/* Quality tiers. The start tier comes from the device; frames that run long lower it at runtime (never raised, so it cannot oscillate).
   The last tier stops the idle animation and renders only while the page scrolls. */
const TIERS = [
  { dpr: 1.75, msaa: 4, bokeh: true, shadow: 2048, steps: 28, detail: 1, fps: 60 },
  { dpr: 1.25, msaa: 0, bokeh: false, shadow: 1024, steps: 16, detail: 1, fps: 60 },
  { dpr: 1, msaa: 0, bokeh: false, shadow: 512, steps: 10, detail: 0, fps: 30 },
  { dpr: .75, msaa: 0, bokeh: false, shadow: 512, steps: 8, detail: 0, fps: 30, still: true },
];
const startTier = (gl, small) => {
  const forced = new URLSearchParams(location.search).get('vq'); // QA: ?vq=0..3 pins a tier
  if (forced !== null) return { tier: clamp(Math.round(+forced) || 0, 0, TIERS.length - 1), locked: true };
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '';
  const weakGpu = /mali-[t4]|mali-g[57]\d\b|adreno[^\d]*[2-5]\d\d|powervr|swiftshader|llvmpipe|software|intel.*hd graphics\s*\d{3,4}\b/i.test(gpu);
  const weakCpu = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4;
  let tier = small ? 1 : 0;
  if (weakCpu) tier++;
  if (weakGpu) tier = Math.max(tier, 2);
  return { tier: Math.min(tier, 2), locked: false };
};

/* ---------- Main ---------- */
export function start({ lenis } = {}) {
  const section = document.querySelector('[data-vida]');
  const stage = section.querySelector('[data-vida-stage]');
  const canvas = section.querySelector('[data-vida-canvas]');
  const flash = section.querySelector('[data-vida-flash]');
  const tagLayer = section.querySelector('[data-vida-tags]');
  const steps = [...section.querySelectorAll('[data-vida-step]')];
  const beats = [...section.querySelectorAll('[data-vida-beat]')];
  const small = matchMedia('(max-width: 760px), (pointer: coarse)').matches;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.5 : 1.75));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  scene.fog = new THREE.FogExp2(0x000000, .26);
  scene.environment = studioEnvironment(renderer);
  scene.environmentIntensity = .35;

  const camera = new THREE.PerspectiveCamera(36, 1, .01, 60);

  /* Station 1–2: desk, paper, pen */
  const loader = new THREE.TextureLoader();
  const photo = (url, repeat) => {
    const t = loader.load(url);
    t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); t.anisotropy = aniso;
    return t;
  };
  const wood = photo('assets/vida/desk-wood.jpg', [3, 2]);
  wood.offset.set(.5, .5); // keeps the tile seams away from the sheet of paper
  const deskRough = canvasTex(512, 512, drawDeskRough, false);
  const desk = new THREE.Mesh(new THREE.BoxGeometry(2.4, .04, 1.6), new THREE.MeshPhysicalMaterial({ map: wood, bumpMap: wood, bumpScale: .9, roughnessMap: deskRough, roughness: .62, clearcoat: .14, clearcoatRoughness: .55 }));
  desk.position.set(.1, -.02, -.1); desk.receiveShadow = true; scene.add(desk);
  const paperTex = canvasTex(1024, 1448, drawPaper); paperTex.anisotropy = aniso;
  const paper = new THREE.Mesh(new THREE.PlaneGeometry(PAPER.w, PAPER.d), new THREE.MeshStandardMaterial({ map: paperTex, bumpMap: paperTex, bumpScale: .35, roughness: .92 }));
  paper.rotation.x = -Math.PI / 2; paper.position.y = .0008; paper.receiveShadow = true; scene.add(paper);
  const pen = createPen(); scene.add(pen);
  const penAxis = V(.32, .88, .36).normalize();
  { // pen axis along penAxis, engraved nib face turned up toward the lens
    const face = V(0, 1, .6).addScaledVector(penAxis, -V(0, 1, .6).dot(penAxis)).normalize();
    pen.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(penAxis, face), penAxis, face));
  }

  const deskLight = new THREE.SpotLight(0xffe2c4, 0, 0, .55, .9, 2);
  deskLight.position.set(-.75, 1.55, -.45); deskLight.target.position.set(0, 0, .02);
  deskLight.castShadow = true; deskLight.shadow.mapSize.set(2048, 2048); deskLight.shadow.bias = -.0002; deskLight.shadow.normalBias = .002; deskLight.shadow.focus = .55;
  scene.add(deskLight, deskLight.target);
  const deskShaft = makeShaft({ apex: [-.75, 1.55, -.45], dir: [.75, -1.55, .47], tan: Math.tan(.5), len: 1.78, floor: 0, color: 0xffe2c4 });
  scene.add(deskShaft);

  /* Station 3: studio microphone and dot wall */
  const mic = createStudioMic(); mic.position.set(3, 1.3, 0); scene.add(mic); // capsule centre, address side toward the lens (+Z)
  mic.updateMatrixWorld(true);
  const micIn = mic.localToWorld(mic.userData.anchors.cableIn.clone());
  const wallSize = new THREE.Vector2(3.2, 2.4);
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(wallSize.x, wallSize.y), new THREE.MeshStandardMaterial({ color: 0x141111, roughness: .95 }));
  wall.position.set(3, 1.2, -.7); wall.receiveShadow = true; scene.add(wall);
  const dots = new THREE.Mesh(new THREE.PlaneGeometry(wallSize.x, wallSize.y), dotWallMaterial(wallSize));
  dots.position.set(3, 1.2, -.695); scene.add(dots);
  const micLight = new THREE.SpotLight(0xfff0e6, 0, 0, .5, .85, 2);
  micLight.position.set(2.35, 2.55, 1.25); micLight.target.position.set(3, 1.25, -.2);
  micLight.castShadow = true; micLight.shadow.mapSize.set(2048, 2048); micLight.shadow.bias = -.0002; micLight.shadow.normalBias = .002;
  scene.add(micLight, micLight.target);
  const micShaft = makeShaft({ apex: [2.35, 2.55, 1.25], dir: [.65, -1.3, -1.45], tan: Math.tan(.42), len: 2.1, color: 0xfff0e6 });
  scene.add(micShaft);

  /* Station 4: phone */
  const phone = createPhone(); scene.add(phone);
  phone.rotation.y = -Math.PI / 2; // display (+Z) faces the approaching camera (−X); screen right is world +Z
  phone.position.set(SCREEN_X + phone.userData.anchors.screenCenter.z, 1.2, 0);
  const phoneLight = new THREE.SpotLight(0xfff1e6, 0, 1.5, .32, .9, 2); // range-limited: must not reach the dark stage behind // soft key from upper left: the titanium edges catch it
  phoneLight.position.set(5.35, 1.75, .75); phoneLight.target.position.set(6.0, 1.2, 0);
  scene.add(phoneLight, phoneLight.target);
  const screenTex = canvasTex(512, 1080, drawScreen);
  const screen = phone.userData.screen;
  screen.material.emissiveMap = screenTex; screen.material.needsUpdate = true;

  /* Station 5–6: stage */
  const stageRough = canvasTex(1024, 1024, drawStageRough, false);
  const floor = new THREE.Mesh(new THREE.BoxGeometry(6, .6, 7), new THREE.MeshPhysicalMaterial({ map: photo('assets/vida/stage-floor.jpg', [3, 5]), bumpMap: stageRough, bumpScale: 1.4, roughness: .42, roughnessMap: stageRough, clearcoat: .4, clearcoatRoughness: .3 }));
  floor.material.envMap = scene.environment; floor.material.envMapIntensity = .12; // explicit envMap, or three uses scene.environmentIntensity: the stage stays dark until its own light comes on
  floor.position.set(11, .3, 0); floor.receiveShadow = true; scene.add(floor);
  const curtainGeo = new THREE.PlaneGeometry(9, 6, 320, 1); // velvet: deep folds that catch the stage light
  { const cp = curtainGeo.attributes.position; for (let i = 0; i < cp.count; i++) { const x = cp.getX(i); cp.setZ(i, .07 * Math.sin(x * 6.8) + .028 * Math.sin(x * 15.3 + 1.3)); } curtainGeo.computeVertexNormals(); }
  const curtain = new THREE.Mesh(curtainGeo, new THREE.MeshPhysicalMaterial({ color: 0x24060a, roughness: .9, sheen: 1, sheenColor: 0x8a1c22, sheenRoughness: .4 }));
  curtain.position.set(13.4, 3, 0); curtain.rotation.y = -Math.PI / 2; curtain.receiveShadow = true; scene.add(curtain);
  const stageMic = createStageMic(); scene.add(stageMic);
  stageMic.position.set(10, .6, 0); stageMic.rotation.y = -Math.PI / 2 + .6; // toward the audience, turned three-quarter to the lens so handle and clip read // on the stage floor, the mic tilted toward the audience (−X)
  stageMic.updateMatrixWorld(true);
  const stageIn = stageMic.localToWorld(stageMic.userData.anchors.cableIn.clone());
  const stageGrille = stageMic.localToWorld(stageMic.userData.anchors.grille.clone());
  const POLE_X = 10 - .03; // the line climbs the front of the pole, toward the lens
  const fixture = new THREE.Mesh(new THREE.CylinderGeometry(.13, .17, .3, 32, 1, true), new THREE.MeshStandardMaterial({ color: 0x111, metalness: .8, roughness: .4, side: THREE.DoubleSide }));
  fixture.position.set(10, 4.45, 0); scene.add(fixture);
  const stageLight = new THREE.SpotLight(0xffe6cc, 0, 0, .3, .55, 2);
  stageLight.position.set(10, 4.3, 0); stageLight.target.position.set(10, .6, 0);
  stageLight.castShadow = true; stageLight.shadow.mapSize.set(2048, 2048); stageLight.shadow.bias = -.0002; stageLight.shadow.normalBias = .002;
  scene.add(stageLight, stageLight.target);
  const stageBounce = new THREE.PointLight(0xffd8bc, 0, 1.6, 2); // light returned by the lit stage floor
  stageBounce.position.set(9.65, .95, .15); scene.add(stageBounce);
  const beam = makeShaft({ apex: [10, 4.3, 0], dir: [0, -1, 0], tan: Math.tan(.3), len: 3.72, floor: .6 });
  scene.add(beam);

  // The crowd: phone lights in the dark, a dotted grid of people
  const crowdN = small ? 700 : 1500;
  const cPos = new Float32Array(crowdN * 3), cSeed = new Float32Array(crowdN), cCol = new Float32Array(crowdN * 3);
  for (let i = 0; i < crowdN; i++) {
    const row = i % 14;
    cPos.set([6.6 + row * .1 + Math.random() * .05, .82 + Math.random() * .24, (Math.random() * 2 - 1) * 3.6], i * 3);
    cSeed[i] = Math.random();
    cCol.set(Math.random() < .16 ? [CARMINE.r * 4, CARMINE.g * 4, CARMINE.b * 4] : [1.4, 1.2, 1], i * 3);
  }
  const crowdGeo = new THREE.BufferGeometry();
  crowdGeo.setAttribute('position', new THREE.BufferAttribute(cPos, 3));
  crowdGeo.setAttribute('aSeed', new THREE.BufferAttribute(cSeed, 1));
  crowdGeo.setAttribute('aColor', new THREE.BufferAttribute(cCol, 3));
  const crowd = new THREE.Points(crowdGeo, pointsMaterial(false)); crowd.material.uniforms.uSize.value = .016; crowd.frustumCulled = false; scene.add(crowd);

  const dust = (n, center, spread, cone) => {
    const pos = new Float32Array(n * 3), seed = new Float32Array(n), col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos.set([center[0] + (Math.random() - .5) * spread[0], center[1] + (Math.random() - .5) * spread[1], center[2] + (Math.random() - .5) * spread[2]], i * 3);
      seed[i] = Math.random(); col.set([1.2, 1.05, .9], i * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    const pts = new THREE.Points(geo, pointsMaterial(cone)); pts.frustumCulled = false; scene.add(pts);
    return pts;
  };
  const deskDust = dust(small ? 120 : 220, [-.2, .45, -.1], [1.1, .9, .9], false); deskDust.material.uniforms.uSize.value = .0035;
  const beamDust = dust(small ? 160 : 320, [10, 2.4, 0], [1.7, 3.6, 1.7], true); beamDust.material.uniforms.uSize.value = .008;

  /* The red line */
  const writePts = [];
  for (let i = 0; i <= 90; i++) { // a looping cursive flourish under the lyrics
    const t = i / 90, env = Math.pow(Math.sin(Math.PI * t), .6);
    writePts.push([-.075 + .15 * t + .011 * Math.sin(t * Math.PI * 8) * env, .004, .064 + .009 * Math.cos(t * Math.PI * 8) * env - .009 * env]);
  }
  const wavePts = [];
  for (let i = 0; i <= 160; i++) {
    const t = i / 160, env = Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.15)), .7) * (1 - .45 * t);
    wavePts.push([3 + 2.62 * t, 1.3 - .1 * t + Math.sin(t * Math.PI * 22) * .055 * env, 0]);
  }
  const SEGS = [
    { c: curve([[0, 2.7, -.55], [0, 1.35, -.32], [-.05, .32, -.02], [-.072, .03, .05], writePts[0]]), r: .0026 },
    { c: curve(writePts), r: .0016 },
    { c: curve([writePts[90], [.1, .03, .07], [.32, .32, .2], [.9, .62, .3], [1.8, .55, .32], [2.55, .78, .22], [2.93, micIn.y - .2, .07], [2.99, micIn.y - .06, .02], micIn.toArray()]), r: .0035 },
    { c: curve(wavePts), r: .003 },
    { c: curve([[5.62, 1.2, 0], [5.9, 1.2, 0], [6.1, 1.19, 0], [6.6, 1.1, 0], [7.5, .92, 0], [8.3, .72, 0], [8.9, .625, 0], [9.6, .62, 0], [9.83, .62, 0], [9.86, .668, 0], [9.94, .676, 0], [9.958, .7, 0], [POLE_X, .76, 0], [POLE_X, stageIn.y - .14, 0], [POLE_X + .02, stageIn.y - .04, stageIn.z], stageIn.toArray()]), r: .0035 },
  ];
  const inkMat = new THREE.MeshBasicMaterial({ color: CARMINE.clone().multiplyScalar(2.6), toneMapped: false });
  SEGS.forEach(s => {
    s.tubular = Math.round(clamp(s.c.getLength() * 650, 80, 1400));
    s.radial = 8;
    s.mesh = new THREE.Mesh(new THREE.TubeGeometry(s.c, s.tubular, s.r, s.radial, false), inkMat);
    s.mesh.geometry.setDrawRange(0, 0);
    s.mesh.frustumCulled = false;
    scene.add(s.mesh);
  });
  const head = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.6, 3.3, 3.1), toneMapped: false }));
  scene.add(head);

  /* Camera path */
  const eyes = curve(CAMERA.map(k => k[1])), looks = curve(CAMERA.map(k => k[2]));
  const toU = monotone(CAMERA.map(k => k[0]), CAMERA.map((k, i) => i / (CAMERA.length - 1)));

  /* Post: bloom for the light in the line, shallow focus on desktop */
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: small ? 0 : 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  const bokeh = small ? null : new BokehPass(scene, camera, { focus: 1, aperture: .01, maxblur: .009 });
  if (bokeh) composer.addPass(bokeh);
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), .6, .5, .93);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);
  let { tier, locked } = startTier(renderer.getContext(), small), bokehFade = 0;

  /* HTML overlays: AR tags, captions, steps */
  TAGS[3].at = stageGrille.toArray();
  const tags = TAGS.map(t => {
    const el = document.createElement('div');
    el.className = 'vida__tag' + (t.rec ? ' vida__tag--rec' : '');
    el.innerHTML = `<i></i><span><strong>${t.label}</strong>${t.detail}</span>`;
    tagLayer.append(el);
    return { ...t, el, v: V(...t.at) };
  });
  const words = beats.map(b => {
    const p = b.querySelector('p');
    const text = p.textContent.trim();
    p.setAttribute('aria-label', text);
    p.innerHTML = text.split(/\s+/).map(w => `<span class="vw" aria-hidden="true">${w}</span>`).join(' ');
    return [...p.querySelectorAll('.vw')];
  });
  const cta = section.querySelector('.vida__cta');

  /* Resize */
  let W = 0, H = 0;
  const resize = () => {
    W = stage.clientWidth; H = stage.clientHeight;
    if (!W || !H) return;
    renderer.setSize(W, H, false);
    composer.setSize(W, H);
    camera.aspect = W / H;
    camera.fov = clamp(36 + (1 - camera.aspect) * 30, 36, 54); // portrait phones see a little wider
    camera.updateProjectionMatrix();
    const scale = H * renderer.getPixelRatio() / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    [crowd, deskDust, beamDust].forEach(o => (o.material.uniforms.uScale.value = scale));
  };
  new ResizeObserver(() => { resize(); lastP = -1; }).observe(stage); // resizing clears the canvas: the still tier must redraw
  const applyTier = () => {
    const T = TIERS[tier];
    renderer.setPixelRatio(Math.min(devicePixelRatio, T.dpr)); composer.setPixelRatio(renderer.getPixelRatio());
    [composer.renderTarget1, composer.renderTarget2].forEach(r => { if (r.samples !== T.msaa) { r.samples = T.msaa; r.dispose(); } });
    if (bokeh && T.bokeh) bokeh.enabled = true;
    if (bokeh && !T.bokeh && bokeh.enabled) bokehFade = 1; // eased out in frame(), no visible pop
    [deskLight, micLight, stageLight].forEach(l => {
      if (l.shadow.mapSize.x === T.shadow) return;
      l.shadow.mapSize.set(T.shadow, T.shadow); l.shadow.map?.dispose(); l.shadow.map = null;
    });
    [deskShaft, micShaft, beam].forEach(m => { m.material.uniforms.uSteps.value = T.steps; m.material.uniforms.uDetail.value = T.detail; });
    resize();
  };
  applyTier();

  /* One frame of the film, evaluated from scroll progress alone (seek-safe) */
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), camRight = new THREE.Vector3(), eye = new THREE.Vector3(), look = new THREE.Vector3();
  let lastScreen = -1;
  const lineFrac = (i, p) => clamp((p - (i ? LINE_END[i - 1] : 0)) / (LINE_END[i] - (i ? LINE_END[i - 1] : 0)));
  const update = (p, t) => {
    // camera
    const u = toU(p);
    eyes.getPoint(u, eye); looks.getPoint(u, look);
    camera.position.copy(eye); camera.lookAt(look); camera.updateMatrixWorld();

    // line + head
    let headSeg = 0, headF = 0;
    SEGS.forEach((s, i) => {
      const f = lineFrac(i, p);
      s.mesh.geometry.setDrawRange(0, Math.floor(f * s.tubular) * s.radial * 6);
      if (f > 0) { headSeg = i; headF = f; }
    });
    SEGS[headSeg].c.getPointAt(headF, head.position);
    head.scale.setScalar(SEGS[headSeg].r * 2.2 * (1 + .18 * Math.sin(t * 3)));
    head.visible = p < LINE_END[4] + .01;

    // pen writes the line, then lifts away along its own axis
    SEGS[1].c.getPointAt(lineFrac(1, p), tmp);
    pen.position.copy(tmp).addScaledVector(penAxis, .0005 + smooth(.24, .31, p) * .035);

    // lights: one source at a time
    deskLight.intensity = 9 * win(p, LIGHT.desk);
    micLight.intensity = 9 * win(p, LIGHT.mic);
    phoneLight.intensity = 2.2 * win(p, LIGHT.phone);
    const stageOn = smooth(...BEAM.on, p), narrow = smooth(...BEAM.narrow, p);
    const s = THREE.MathUtils.lerp(1, .13, narrow); // stage beam width: wide wash → tight spot
    stageLight.intensity = 20 * win(p, LIGHT.stage) * (1 + .6 * narrow);
    stageLight.angle = Math.atan(Math.tan(.3) * s);
    stageLight.color.setRGB(1, .9, .8).lerp(STAGE_RED, narrow);
    stageBounce.intensity = .9 * win(p, LIGHT.stage) * (1 - .6 * narrow);
    [deskLight, micLight, stageLight].forEach(l => (l.shadow.autoUpdate = l.intensity > 0)); // a dark light needs no shadow pass
    floor.material.envMapIntensity = .12 * smooth(.66, .76, p); // the stage only shows once its light comes up: no stray floor edge behind the phone
    deskDust.material.uniforms.uIntensity.value = .5 * win(p, LIGHT.desk);

    // dot grid spreads out from the microphone
    dots.material.uniforms.uReveal.value = smooth(WALL[0], WALL[1] + .04, p);
    dots.material.uniforms.uFade.value = win(p, WALL);

    // phone: the screen brightens as the camera closes in, then the glass floods the frame
    const gap = Math.abs(eye.x - SCREEN_X);
    const level = 1 - smooth(0, .9, gap);
    screen.material.emissiveIntensity = 1 + level * 5;
    flash.style.opacity = (1 - smooth(.02, .32, gap)).toFixed(3); // fully covers the frame while the camera is inside the glass
    if (p > .5 && p < .72 && t - lastScreen > 1 / 20) { screenTex.redraw(t, level); lastScreen = t; }

    // stage: the beam opens, the crowd lights up, then the light closes into a narrow red spot on the mic
    const beamI = 2.4 * stageOn * (1 + narrow * 3.5); // a thinner shaft holds less haze: brighter so it keeps its weight
    const bu = beam.material.uniforms;
    bu.uIntensity.value = beamI; bu.uTan.value = Math.tan(.3) * s;
    bu.uColor.value.setRGB(1, .86, .72).lerp(BEAM_RED, narrow);
    deskShaft.material.uniforms.uIntensity.value = .16 * win(p, LIGHT.desk);
    micShaft.material.uniforms.uIntensity.value = .3 * win(p, [.27, .36, .47, .52]); // gone once the camera has passed the mic
    [beam, deskShaft, micShaft].forEach(m => { m.visible = m.material.uniforms.uIntensity.value > .002; m.material.uniforms.uTime.value = t; });
    beamDust.material.uniforms.uIntensity.value = .9 * stageOn * (1 - narrow);
    beamDust.material.uniforms.uNarrow.value = s;
    crowd.material.uniforms.uIntensity.value = smooth(.66, .78, p) * (1 - .55 * narrow);

    [crowd, deskDust, beamDust].forEach(o => (o.material.uniforms.uTime.value = t));
    grade.uniforms.uTime.value = t;

    // focus follows the subject: background goes soft
    if (bokeh) {
      const focus = eye.distanceTo(look);
      bokeh.uniforms.focus.value = focus;
      bokeh.uniforms.aperture.value = .009 / Math.max(focus, .3) * (bokehFade > 0 ? bokehFade : 1); // eases to 0 when a tier drop turns bokeh off
    }

    // AR tags
    tags.forEach(g => {
      const a = win(p, g.win);
      tmp.copy(g.v).applyMatrix4(camera.matrixWorldInverse);
      const front = tmp.z < 0;
      tmp.copy(g.v).project(camera);
      const inView = front && Math.abs(tmp.x) <= 1.05 && Math.abs(tmp.y) <= 1.05;
      const o = inView ? a : 0;
      g.el.style.opacity = o.toFixed(3);
      if (o > 0) {
        const x = (tmp.x * .5 + .5) * W, y = (.5 - tmp.y * .5) * H;
        tmp2.copy(g.v).addScaledVector(camRight.setFromMatrixColumn(camera.matrixWorld, 0), g.r).project(camera);
        g.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
        g.el.style.setProperty('--s', `${Math.max(14, Math.abs((tmp2.x * .5 + .5) * W - x)).toFixed(1)}px`); // bracket frames the object
      }
    });

    // captions: each word rises from blur to sharp, then leaves upward
    beats.forEach((b, i) => {
      const [a, z] = CAPTIONS[i], list = words[i];
      const on = p > a - .01 && p < z + .03;
      b.classList.toggle('is-on', on);
      if (!on) return;
      list.forEach((w, j) => {
        const e = smooth(a + j * .005, a + j * .005 + .022, p);
        const o = smooth(z - .03 + j * .003, z - .008 + j * .003, p);
        w.style.opacity = (e * (1 - o)).toFixed(3);
        w.style.transform = `translate3d(0, ${((1 - e) * .38 - o * .38).toFixed(3)}em, 0)`;
        w.style.filter = `blur(${((1 - e) * 10 + o * 10).toFixed(2)}px)`;
      });
    });
    if (cta) cta.style.opacity = smooth(.9, .94, p).toFixed(3);
    section.classList.toggle('is-end', p > .9);

    // steps rail
    steps.forEach((el, i) => {
      const [a, z] = STEPS[i];
      el.classList.toggle('is-on', p >= a && p < z);
      el.style.setProperty('--fill', clamp((p - a) / (Math.min(z, 1) - a)).toFixed(3));
    });
  };

  /* Progress from the pinned section */
  const progress = () => {
    const r = section.getBoundingClientRect();
    return clamp(-r.top / Math.max(1, r.height - innerHeight));
  };

  // Keyboard users who reach the final buttons are taken to the last frame, where they are visible.
  if (cta) cta.addEventListener('focusin', () => {
    if (progress() > .9) return;
    const y = section.getBoundingClientRect().top + scrollY + section.offsetHeight - innerHeight;
    if (lenis) lenis.scrollTo(y, { immediate: true }); else scrollTo(0, y);
  });

  /* Loop: runs only while the section is on screen */
  let raf = 0, visible = false, forced = null, last = 0, lastP = -1, settle = 0, vsync = Infinity;
  const gaps = [];
  const frame = now => {
    raf = requestAnimationFrame(frame);
    if (!visible || lost) { cancelAnimationFrame(raf); raf = 0; return; }
    const T = TIERS[tier], p = forced ?? progress();
    if (T.fps < 60 && now - last < 1000 / T.fps - 4) return; // 30 fps cap on the lower tiers only (60+ Hz screens keep every frame)
    if (T.still && Math.abs(p - lastP) < 1e-5) return; // last tier: draw only while scrolling
    const gap = now - last; last = now; lastP = p;
    if (gap > 5) vsync = Math.min(vsync, gap); // fastest frame seen: a browser cap (iOS Low Power, 30 Hz) is not a slow GPU
    if (bokehFade > 0) {
      bokehFade = Math.max(0, bokehFade - .04);
      if (!bokehFade) bokeh.enabled = false;
    }
    update(p, now / 1000);
    composer.render();
    // governor: a median frame much slower than the tier's target drops one tier
    if (locked || T.still || ++settle < 20) return;
    gaps.push(Math.min(gap, 250)); // one long hitch cannot move the median; a device that is always this slow still drops
    if (gaps.length < 40) return;
    const median = gaps.sort((a, b) => a - b)[20];
    gaps.length = 0;
    if (median > Math.max(1000 / T.fps, vsync) * 1.4 && tier < TIERS.length - 1) { tier++; settle = 0; applyTier(); lastP = -1; }
  };
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible && !raf) raf = requestAnimationFrame(frame);
  }, { rootMargin: '200px 0px' }).observe(section);

  if (document.fonts) document.fonts.ready.then(() => { paperTex.redraw(); screenTex.redraw(0, 0); });

  // A lost context (GPU reset, background tab) is restored by three.js; pause instead of tearing the section down mid-scroll.
  let lost = false;
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; console.warn('vida: WebGL context lost'); });
  canvas.addEventListener('webglcontextrestored', () => { lost = false; lastP = -1; if (visible && !raf) raf = requestAnimationFrame(frame); });

  update(progress(), 0);
  composer.render();
  section.classList.add('is-ready');

  // QA hook: pin the film to one frame from the console (vidaAt(.5)); vidaAt(null) hands control back to the scroll.
  window.vidaAt = p => { forced = p; lastP = -1; };
  window.vidaAt.tier = () => tier;
  window.vidaAt.scene = scene;
}
