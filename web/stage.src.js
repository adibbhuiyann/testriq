/* Testriq on the web: the website's 3D stage, the objects of test day floating around one centrepiece.
   Copied from the website (testriq-app.github.io, src/stage.src.js) and changed in one way: the app shows
   one stage at a time (the welcome screen, the dashboard, a course page), so one renderer moves between them.
   This is the source of web/stage.js; rebuild with web/README.md (esbuild bundles three.js, MIT licence).

   Every colour comes from the --color-* tokens in web/web.src.css, read at run time.
   The scene only runs while its host is on screen and no test is open, stops when motion is paused,
   and draws one still frame when the visitor prefers reduced motion. */
import {
  WebGLRenderer, Scene, PerspectiveCamera, Group, Mesh, Color, CanvasTexture, SRGBColorSpace,
  MeshPhysicalMaterial, MeshStandardMaterial, SphereGeometry, CylinderGeometry, TorusGeometry,
  ConeGeometry, BoxGeometry, LatheGeometry, ExtrudeGeometry, CircleGeometry, Shape, Vector2, Vector3,
  PMREMGenerator, ACESFilmicToneMapping, DirectionalLight, HemisphereLight, RepeatWrapping,
  TubeGeometry, CatmullRomCurve3, Box3
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

const root = document.documentElement;
const style = getComputedStyle(root);
const raw = (name) => style.getPropertyValue(name).trim();

/* oklch tokens become sRGB through a 1 x 1 canvas, so three.js can use them */
const probe = document.createElement('canvas');
probe.width = probe.height = 1;
const pctx = probe.getContext('2d', { willReadFrequently: true });
function rgb(name) {
  pctx.clearRect(0, 0, 1, 1);
  pctx.fillStyle = raw(name);
  pctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = pctx.getImageData(0, 0, 1, 1).data;
  return new Color(`rgb(${r}, ${g}, ${b})`);
}

const C = {
  paper: rgb('--color-paper'), paper2: rgb('--color-paper-2'), ink: rgb('--color-ink'), ink2: rgb('--color-ink-2'),
  accent: rgb('--color-accent'), easy: rgb('--color-easy'), medium: rgb('--color-medium'), hard: rgb('--color-hard'),
  advanced: rgb('--color-advanced'), expert: rgb('--color-expert'), wood: rgb('--color-wood'), steel: rgb('--color-steel'),
};
const CSS = (name) => raw(name);
const DISPLAY = raw('--font-display');
const BODY = raw('--font-body');

/* ---------- materials ---------- */
const plastic = (color, o = {}) => new MeshPhysicalMaterial({ color, roughness: 0.3, metalness: 0, clearcoat: 0.85, clearcoatRoughness: 0.16, ...o });
const matte = (color, o = {}) => new MeshStandardMaterial({ color, roughness: 0.78, metalness: 0, ...o });
const metal = (color, roughness = 0.26, o = {}) => new MeshStandardMaterial({ color, roughness, metalness: 1, ...o });

function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}

/* a face with one glyph on it: tiles, keys, the band cube */
function glyphTex(text, bg, fg, { face = DISPLAY, scale = 0.62, weight = 400, sub } = {}) {
  return canvasTex(512, 512, (x, w, h) => {
    x.fillStyle = CSS(bg); x.fillRect(0, 0, w, h);
    x.fillStyle = CSS(fg); x.textAlign = 'center'; x.textBaseline = 'middle';
    let size = h * scale;
    x.font = `${weight} ${size}px ${face}`;
    while (x.measureText(text).width > w * 0.78 && size > 40) { size -= 8; x.font = `${weight} ${size}px ${face}`; }
    x.fillText(text, w / 2, sub ? h * 0.47 : h * 0.53);
    if (sub) { x.font = `600 ${h * 0.09}px ${BODY}`; x.fillText(sub, w / 2, h * 0.8); }
  });
}

/* the microphone grille: a field of perforations, used as a bump map */
const grilleBump = () => canvasTex(256, 256, (x, w, h) => {
  x.fillStyle = CSS('--color-steel'); x.fillRect(0, 0, w, h);
  x.fillStyle = CSS('--color-ink');
  const step = 16;
  for (let r = 0; r < h / step; r++) for (let c = 0; c < w / step; c++) {
    x.beginPath(); x.arc(c * step + (r % 2 ? step / 2 : 0) + 4, r * step + 8, 4.2, 0, Math.PI * 2); x.fill();
  }
}, [10, 5]);

/* page edges of a closed book */
const pageEdges = () => canvasTex(64, 256, (x, w, h) => {
  x.fillStyle = CSS('--color-paper'); x.fillRect(0, 0, w, h);
  x.strokeStyle = CSS('--color-paper-3'); x.lineWidth = 1;
  for (let i = 3; i < w; i += 3) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, h); x.stroke(); }
});

/* a ruled notebook page with a few corrections in the margin */
const ruledPage = (marks) => canvasTex(512, 640, (x, w, h) => {
  x.fillStyle = CSS('--color-paper'); x.fillRect(0, 0, w, h);
  x.strokeStyle = CSS('--color-accent-hi'); x.lineWidth = 3;
  for (let y = 90; y < h - 30; y += 44) { x.beginPath(); x.moveTo(30, y); x.lineTo(w - 30, y); x.stroke(); }
  x.strokeStyle = CSS('--color-expert'); x.lineWidth = 3;
  x.beginPath(); x.moveTo(84, 40); x.lineTo(84, h - 30); x.stroke();
  x.fillStyle = CSS('--color-ink'); x.textBaseline = 'alphabetic';
  marks.forEach(([text, row, colour]) => {
    x.fillStyle = CSS(colour || '--color-ink');
    x.font = `400 34px ${DISPLAY}`;
    x.fillText(text, 104, 82 + row * 44);
  });
});

/* a stopwatch dial: sixty ticks and four figures */
const dial = () => canvasTex(512, 512, (x, w, h) => {
  const cx = w / 2, cy = h / 2;
  x.fillStyle = CSS('--color-paper'); x.fillRect(0, 0, w, h);
  x.strokeStyle = CSS('--color-ink');
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2, long = i % 5 === 0;
    x.lineWidth = long ? 7 : 3;
    const r1 = 232, r2 = long ? 196 : 212;
    x.beginPath(); x.moveTo(cx + Math.sin(a) * r1, cy - Math.cos(a) * r1); x.lineTo(cx + Math.sin(a) * r2, cy - Math.cos(a) * r2); x.stroke();
  }
  x.fillStyle = CSS('--color-ink'); x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = `400 64px ${DISPLAY}`;
  [['60', 0], ['15', 1], ['30', 2], ['45', 3]].forEach(([t, q]) => {
    const a = q * Math.PI / 2; x.fillText(t, cx + Math.sin(a) * 150, cy - Math.cos(a) * 150 + 4);
  });
});

/* ---------- the objects ---------- */
function microphone() {
  const g = new Group();
  const bump = grilleBump();
  const head = new Mesh(new SphereGeometry(0.8, 72, 48), metal(C.steel, 0.32, { bumpMap: bump, bumpScale: 3 }));
  head.position.y = 1.1;
  const ring = new Mesh(new TorusGeometry(0.81, 0.075, 24, 96), plastic(C.accent));
  ring.rotation.x = Math.PI / 2; ring.position.y = 1.1;
  const collar = new Mesh(new CylinderGeometry(0.52, 0.47, 0.3, 64), metal(C.steel, 0.18));
  collar.position.y = 0.33;
  const body = new Mesh(new CylinderGeometry(0.46, 0.33, 2.1, 64), plastic(C.ink));
  body.position.y = -0.77;
  const sw = new Mesh(new RoundedBoxGeometry(0.17, 0.46, 0.14, 3, 0.06), plastic(C.expert));
  sw.position.set(0, -0.35, 0.42); sw.rotation.x = -0.06;
  const foot = new Mesh(new CylinderGeometry(0.34, 0.3, 0.16, 48), metal(C.steel, 0.2));
  foot.position.y = -1.88;
  g.add(head, ring, collar, body, sw, foot);
  return g;
}

function headphones(colour, boom = false) {
  const g = new Group();
  const shell = plastic(colour);
  const soft = matte(C.ink, { roughness: 0.92 });
  const band = new Mesh(new TorusGeometry(1.05, 0.1, 24, 96, Math.PI), shell);
  const pad = new Mesh(new TorusGeometry(0.98, 0.075, 20, 64, Math.PI * 0.5), soft);
  pad.rotation.z = Math.PI * 0.25;
  g.add(band, pad);
  for (const side of [-1, 1]) {
    const yoke = new Mesh(new CylinderGeometry(0.05, 0.05, 0.36, 16), metal(C.steel));
    yoke.position.set(side * 1.05, -0.12, 0);
    const cup = new Mesh(new CylinderGeometry(0.4, 0.4, 0.3, 48), shell);
    cup.rotation.z = Math.PI / 2; cup.position.set(side * 1.08, -0.42, 0);
    const cushion = new Mesh(new TorusGeometry(0.29, 0.11, 20, 48), soft);
    cushion.rotation.y = Math.PI / 2; cushion.position.set(side * 0.9, -0.42, 0);
    g.add(yoke, cup, cushion);
  }
  if (boom) {
    const path = new CatmullRomCurve3([new Vector3(-1.2, -0.42, 0.05), new Vector3(-1.15, -0.85, 0.35), new Vector3(-0.7, -1.12, 0.75), new Vector3(-0.25, -1.1, 0.9)]);
    const arm = new Mesh(new TubeGeometry(path, 48, 0.045, 12, false), plastic(C.ink));
    const tip = new Mesh(new SphereGeometry(0.13, 32, 24), matte(C.ink, { roughness: 0.95 }));
    tip.position.set(-0.22, -1.1, 0.9);
    g.add(arm, tip);
  }
  return g;
}

function pencil() {
  const g = new Group();
  const body = new Mesh(new CylinderGeometry(0.14, 0.14, 2.5, 6), plastic(C.hard));
  const wood = new Mesh(new ConeGeometry(0.14, 0.4, 6), matte(C.wood));
  wood.position.y = 1.45;
  const lead = new Mesh(new ConeGeometry(0.05, 0.13, 16), matte(C.ink));
  lead.position.y = 1.6;
  const ferrule = new Mesh(new CylinderGeometry(0.15, 0.15, 0.24, 32), metal(C.steel, 0.2));
  ferrule.position.y = -1.37;
  const eraser = new Mesh(new CylinderGeometry(0.14, 0.14, 0.22, 32), matte(C.expert, { roughness: 0.6 }));
  eraser.position.y = -1.6;
  g.add(body, wood, lead, ferrule, eraser);
  return g;
}

function book(colour) {
  const g = new Group();
  const cover = plastic(colour, { roughness: 0.55, clearcoat: 0.3 });
  const edges = pageEdges();
  const paper = matte(C.paper);
  const pagesMat = [matte(C.paper, { map: edges }), paper, paper, paper, paper, paper];
  const pages = new Mesh(new BoxGeometry(1.42, 1.92, 0.3), pagesMat);
  pages.position.x = 0.04;
  const front = new Mesh(new RoundedBoxGeometry(1.56, 2.04, 0.07, 3, 0.03), cover);
  front.position.z = 0.185;
  const back = front.clone(); back.position.z = -0.185;
  const spine = new Mesh(new RoundedBoxGeometry(0.12, 2.04, 0.44, 3, 0.05), cover);
  spine.position.x = -0.74;
  g.add(pages, front, back, spine);
  return g;
}

function notebook() {
  const g = new Group();
  const cover = plastic(C.medium, { roughness: 0.5, clearcoat: 0.3 });
  const halves = [
    [-1, ruledPage([['an', 1, '--color-expert'], ['a  better word', 3], ['since 2019', 5, '--color-easy']])],
    [1, ruledPage([['affect', 2, '--color-expert'], ['effect', 2.9, '--color-easy'], ['review in 4 days', 6]])],
  ];
  for (const [side, tex] of halves) {
    const half = new Group();
    const board = new Mesh(new RoundedBoxGeometry(1.7, 2.24, 0.07, 3, 0.03), cover);
    board.position.set(side * 0.85, 0, -0.06);
    const sheetMats = [matte(C.paper), matte(C.paper), matte(C.paper), matte(C.paper), matte(C.paper, { map: tex }), matte(C.paper)];
    const sheet = new Mesh(new BoxGeometry(1.6, 2.12, 0.1), sheetMats);
    sheet.position.set(side * 0.82, 0, 0.03);
    half.add(board, sheet);
    half.rotation.y = side * -0.22;
    g.add(half);
  }
  const ribbon = new Mesh(new BoxGeometry(0.1, 1.2, 0.02), matte(C.expert));
  ribbon.position.set(0.05, -1.4, 0.08);
  g.add(ribbon);
  return g;
}

function tile(text, colour) {
  const ink = colour === 'medium' || colour === 'expert' ? '--color-paper' : '--color-ink';
  const side = plastic(C[colour]);
  const tex = glyphTex(text, `--color-${colour}`, ink, { scale: 0.66 });
  const face = plastic(new Color(1, 1, 1), { map: tex });
  return new Mesh(new RoundedBoxGeometry(0.96, 0.96, 0.32, 4, 0.14), [side, side, side, side, face, face]);
}

function key(text) {
  const g = new Group();
  const tex = glyphTex(text, '--color-paper', '--color-ink', { face: BODY, weight: 600, scale: 0.42 });
  const capSide = plastic(C.paper);
  const cap = new Mesh(new RoundedBoxGeometry(0.86, 0.86, 0.36, 4, 0.12), [capSide, capSide, capSide, capSide, plastic(new Color(1, 1, 1), { map: tex }), capSide]);
  const base = new Mesh(new RoundedBoxGeometry(0.96, 0.96, 0.2, 4, 0.08), plastic(C.ink2));
  base.position.z = -0.22;
  g.add(cap, base);
  return g;
}

function bandCube(size = 1) {
  const faces = ['9', '4', '7', '5', '8', '6'].map((n) => plastic(new Color(1, 1, 1), { map: glyphTex(n, '--color-paper', '--color-ink', { scale: 0.62, sub: 'band' }) }));
  return new Mesh(new RoundedBoxGeometry(size, size, size, 5, size * 0.16), faces);
}

function stopwatch(colour) {
  const g = new Group();
  const shell = plastic(colour);
  const body = new Mesh(new CylinderGeometry(1, 1, 0.36, 72), shell);
  body.rotation.x = Math.PI / 2;
  const face = new Mesh(new CircleGeometry(0.86, 72), matte(C.paper, { map: dial(), roughness: 0.5 }));
  face.position.z = 0.182;
  const rim = new Mesh(new TorusGeometry(0.9, 0.06, 16, 72), metal(C.steel, 0.2));
  rim.position.z = 0.19;
  const crown = new Mesh(new CylinderGeometry(0.11, 0.11, 0.26, 24), metal(C.steel, 0.2));
  crown.position.y = 1.1;
  const button = new Mesh(new CylinderGeometry(0.21, 0.21, 0.14, 32), shell);
  button.position.y = 1.28;
  const hand = new Group();
  const needle = new Mesh(new BoxGeometry(0.05, 0.72, 0.02), matte(C.expert));
  needle.position.y = 0.28;
  const hub = new Mesh(new CylinderGeometry(0.07, 0.07, 0.05, 24), matte(C.expert));
  hub.rotation.x = Math.PI / 2;
  hand.add(needle, hub); hand.position.z = 0.2;
  g.add(body, face, rim, crown, button, hand);
  g.userData.hand = hand;
  return g;
}

function triangle() {
  /* the isosceles triangle from SAT Math, test 1: 20 degrees between the equal sides */
  const half = Math.tan((10 * Math.PI) / 180) * 2.4;
  const s = new Shape([new Vector2(0, 1.2), new Vector2(-half, -1.2), new Vector2(half, -1.2)]);
  const geo = new ExtrudeGeometry(s, { depth: 0.18, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.05, bevelSegments: 4 });
  geo.center();
  return new Mesh(geo, plastic(C.easy));
}

function bell() {
  const g = new Group();
  const profile = [[0, 1.0], [0.18, 0.98], [0.34, 0.88], [0.46, 0.62], [0.54, 0.2], [0.66, -0.25], [0.86, -0.52], [0.9, -0.6], [0.0, -0.6]].map(([x, y]) => new Vector2(x, y));
  const dome = new Mesh(new LatheGeometry(profile, 72), metal(C.hard, 0.24));
  const knob = new Mesh(new SphereGeometry(0.14, 32, 24), metal(C.hard, 0.2));
  knob.position.y = 1.08;
  const clapper = new Mesh(new SphereGeometry(0.16, 32, 24), metal(C.steel, 0.2));
  clapper.position.y = -0.72;
  g.add(dome, knob, clapper);
  return g;
}

const MAKE = {
  mic: () => microphone(),
  headphones: () => headphones(C.medium),
  headset: () => headphones(C.medium, true),
  pencil: () => pencil(),
  book: () => book(C.advanced),
  notebook: () => notebook(),
  die: () => bandCube(1),
  stopwatch: () => stopwatch(C.expert),
  watch: () => stopwatch(C.ink),
  triangle: () => triangle(),
  bell: () => bell(),
};
function make(spec) {
  const [kind, arg, colour] = spec.split(':');
  if (kind === 'tile') return tile(arg, colour || 'easy');
  if (kind === 'key') return key(arg);
  return MAKE[kind]();
}

/* each page names its centrepiece and the ring around it */
const PRESETS = {
  home: { centre: 'mic', tilt: -0.3, ring: ['headphones', 'tile:A:easy', 'pencil', 'die', 'tile:B:expert', 'book', 'tile:C:hard', 'watch', 'tile:D:advanced'] },
  ielts: { centre: 'die', tilt: 0, ring: ['headphones', 'book', 'tile:A:easy', 'pencil', 'mic', 'tile:B:advanced', 'watch', 'tile:C:hard'] },
  sat: { centre: 'stopwatch', tilt: 0.12, ring: ['tile:A:easy', 'triangle', 'tile:B:hard', 'pencil', 'tile:C:advanced', 'tile:π:medium:paper', 'tile:D:expert', 'tile:√:hard'] },
  pte: { centre: 'headset', tilt: 0.1, ring: ['key:Q', 'mic', 'key:W', 'watch', 'tile:A:easy', 'key:E', 'pencil', 'key:R'] },
  features: { centre: 'notebook', tilt: 0.08, ring: ['bell', 'die', 'tile:A:easy', 'pencil', 'watch', 'mic', 'tile:B:advanced', 'headphones'] },
};

/* a small seeded random, so the layout is the same on every visit */
function seeded(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

/* ---------- one renderer, one scene, a rig per preset ---------- */
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
let renderer = null, scene = null, camera = null, canvas = null;
const rigs = {};
let rig = null, host = null, t = 0, last = 0, raf = 0, visible = false;
let rx = 4.4, rz = 1.9, scale = 1, flat = 9;

function setup() {
  if (renderer) return true;
  try {
    renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance', preserveDrawingBuffer: /poster/.test(location.search) });
  } catch (e) { return false; }
  canvas = renderer.domElement;
  canvas.setAttribute('aria-hidden', 'true');
  canvas.className = 'stage-canvas';
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, matchMedia('(max-width: 40rem)').matches ? 1.5 : 2));
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  scene = new Scene();
  const pmrem = new PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.75;
  const keyLight = new DirectionalLight(new Color(1, 1, 1), 1.7);
  keyLight.position.set(-4, 7, 6);
  scene.add(keyLight, new HemisphereLight(C.paper, C.ink2, 0.55));
  camera = new PerspectiveCamera(28, 1, 0.1, 100);
  camera.position.set(0, 1.4, 15);
  camera.lookAt(0, 0, 0);
  document.addEventListener('visibilitychange', sync);
  return true;
}

function build(name) {
  const preset = PRESETS[name] || PRESETS.home;
  const world = new Group();
  /* the centrepiece turns about the middle of its own shape */
  const piece = make(preset.centre);
  piece.position.sub(new Box3().setFromObject(piece).getCenter(new Vector3()));
  const centre = new Group();
  centre.add(piece);
  world.add(centre);
  centre.rotation.set(0, -0.35, preset.tilt);
  centre.updateMatrixWorld(true);
  const centreH = new Box3().setFromObject(centre).getSize(new Vector3()).y || 1;
  const rnd = seeded(preset.ring.length * 977 + preset.centre.length);
  const ring = preset.ring.map((spec, i, all) => {
    const obj = make(spec);
    const n = all.length;
    world.add(obj);
    return {
      obj, spec,
      phase: (i / n) * Math.PI * 2 + (rnd() - 0.5) * 0.35,
      lift: ((((i * 0.618034) + rnd() * 0.15) % 1) - 0.5) * 3.3,
      bob: 0.16 + rnd() * 0.16,
      bobT: 6 + rnd() * 5,
      bobP: rnd() * Math.PI * 2,
      spin: new Vector3((rnd() - 0.5) * 0.5, (rnd() - 0.5) * 0.7, (rnd() - 0.5) * 0.4),
      rot0: new Vector3(rnd() * 6, rnd() * 6, rnd() * 6),
      size: spec.startsWith('tile') || spec.startsWith('key') ? 0.72 : spec === 'die' ? 0.78 : 0.62,
    };
  });
  return { preset, world, centre, piece, centreH, ring };
}

function layout() {
  const r = host.getBoundingClientRect();
  const w = Math.max(1, r.width), h = Math.max(1, r.height);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  const dist = camera.position.length();
  const visH = 2 * Math.tan((camera.fov * Math.PI) / 360) * dist;
  const visW = visH * camera.aspect;
  const narrow = camera.aspect < 0.9;
  const wide = camera.aspect > 2.4;
  scale = narrow ? Math.max(0.62, Math.min(0.85, visW / 7.5)) : Math.min(1.05, Math.max(0.62, visH / 7.6));
  rx = Math.min(5.6, Math.max(2.2, visW * (narrow ? 0.36 : wide ? 0.4 : 0.33)));
  rz = narrow ? 1.4 : 1.9;
  /* a stage host holds no text, so the ring is free to rise and fall across the middle */
  flat = 9;
  rig.world.position.y = 0;
  rig.world.scale.setScalar(scale);
  const band = visH * (wide ? 0.62 : 0.5);
  rig.centre.scale.setScalar(Math.min(1.1, Math.max(0.5, (band * 0.9) / (rig.centreH * scale))));
}

function pose(time) {
  const { centre, piece, ring, preset } = rig;
  centre.rotation.set(0.05 * Math.sin((time * Math.PI * 2) / 9), -0.35 + 0.5 * Math.sin((time * Math.PI * 2) / 16), preset.tilt + 0.05 * Math.sin((time * Math.PI * 2) / 11));
  centre.position.y = 0.1 * Math.sin((time * Math.PI * 2) / 7);
  const sw = (o) => o.userData.hand && (o.userData.hand.rotation.z = -((time % 60) / 60) * Math.PI * 2);
  sw(piece);
  for (const it of ring) {
    const a = it.phase + (time * Math.PI * 2) / 56;
    const x = Math.cos(a) * rx / scale;
    const z = Math.sin(a) * rz;
    const side = Math.cos(a) ** 2;
    const free = it.lift * 1.05 + Math.sin(a) * 0.35 + it.bob * Math.sin((time * Math.PI * 2) / it.bobT + it.bobP);
    const y = side * free + (1 - side) * Math.max(-flat, Math.min(flat, free * 0.4));
    it.obj.position.set(x, y, z);
    it.obj.rotation.set(it.rot0.x + it.spin.x * time, it.rot0.y + it.spin.y * time, it.rot0.z + it.spin.z * time);
    it.obj.scale.setScalar(it.size * (0.85 + 0.15 * ((z / rz) + 1) / 2));
    sw(it.obj);
  }
}

const motion = () => window.testriqMotion || { paused: false };
const testOpen = () => !!document.querySelector('dialog#practice[open]');
const running = () => host && visible && !motion().paused && !reduced && !document.hidden && !testOpen();
function draw() { if (!rig) return; pose(t); renderer.render(scene, camera); host && host.classList.add('is-live'); }
function frame(now) {
  const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
  last = now; t += dt;
  draw();
  raf = running() ? requestAnimationFrame(frame) : 0;
}
function sync() { if (running() && !raf) { last = 0; raf = requestAnimationFrame(frame); } }

let io = null, ro = null;
/* show the stage in a host element, with the named preset (home, ielts, sat, pte, features) */
async function show(el, name) {
  if (!el) return;
  try { await Promise.all([document.fonts.load(`400 64px ${DISPLAY}`), document.fonts.load(`600 64px ${BODY}`)]); } catch (e) { /* fonts are a nicety here */ }
  if (!el.isConnected || !setup()) return;
  const next = rigs[name] || (rigs[name] = build(name));
  if (rig !== next) { if (rig) scene.remove(rig.world); rig = next; scene.add(rig.world); }
  if (host !== el) {
    if (host) host.classList.remove('is-live');
    host = el;
    host.appendChild(canvas);
    if (io) io.disconnect();
    if (ro) ro.disconnect();
    visible = false;
    io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; sync(); });
    io.observe(host);
    ro = new ResizeObserver(() => { layout(); draw(); });
    ro.observe(host);
  }
  layout(); draw(); sync();
}

/* ---------- spot stills: one object, drawn once, for the empty screens ---------- */
const POSES = { die: [0.5, -0.7, 0.08], notebook: [0.55, -0.32, 0.06], stopwatch: [0.12, -0.38, 0.06], mic: [0.1, -0.35, -0.3], headphones: [0.18, 0.5, 0.05], headset: [0.18, 0.5, 0.05], book: [0.35, -0.55, 0.12], pencil: [0.2, -0.3, 0.75], triangle: [0.25, -1.2, 0.08] };
const stills = {};
function still(spec, px = 320) {
  if (stills[spec]) return stills[spec];
  stills[spec] = (async () => {
    try { await Promise.all([document.fonts.load(`400 64px ${DISPLAY}`), document.fonts.load(`600 64px ${BODY}`)]); } catch (e) { /* fonts are a nicety here */ }
    let r;
    try { r = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); } catch (e) { return ''; }
    r.setPixelRatio(1);
    r.setSize(px, px, false);
    r.toneMapping = ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    const sc = new Scene();
    const pm = new PMREMGenerator(r);
    sc.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    sc.environmentIntensity = 0.75;
    const keyLight = new DirectionalLight(new Color(1, 1, 1), 1.7);
    keyLight.position.set(-4, 7, 6);
    sc.add(keyLight, new HemisphereLight(C.paper, C.ink2, 0.55));
    const obj = make(spec);
    obj.position.sub(new Box3().setFromObject(obj).getCenter(new Vector3()));
    const g = new Group();
    g.add(obj);
    const [ax, ay, az] = POSES[spec] || [0.3, -0.5, 0.1];
    g.rotation.set(ax, ay, az);
    sc.add(g);
    g.updateMatrixWorld(true);
    const size = new Box3().setFromObject(g).getSize(new Vector3());
    const cam = new PerspectiveCamera(28, 1, 0.1, 100);
    const dist = (Math.max(size.x, size.y) / 2) / Math.tan((14 * Math.PI) / 180) + size.z;
    cam.position.set(0, dist * 0.1, dist * 1.08);
    cam.lookAt(0, 0, 0);
    r.render(sc, cam);
    const url = r.domElement.toDataURL('image/png');
    pm.dispose();
    r.dispose();
    r.forceContextLoss();
    return url;
  })();
  return stills[spec];
}

/* ---------- small stages inside a test ----------
   One object turning slowly on a test's start card, and the band die that tumbles in and lands on the
   score when the results appear. Each has its own small renderer (the big stage sleeps while a test is
   open), draws only while its element is on screen, and lets go of everything once the element leaves.
   With reduced motion each draws one still frame in its final pose. */
function shadowDisc(radius) {
  const tex = canvasTex(128, 128, (x, w, h) => {
    const g = x.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(10, 16, 40, 0.42)');
    g.addColorStop(0.55, 'rgba(10, 16, 40, 0.16)');
    g.addColorStop(1, 'rgba(10, 16, 40, 0)');
    x.fillStyle = g; x.fillRect(0, 0, w, h);
  });
  const m = new Mesh(new CircleGeometry(radius, 40), new MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: 1 }));
  m.rotation.x = -Math.PI / 2;
  return m;
}
function miniStage(el, make3d, animate) {
  let r;
  try { r = new WebGLRenderer({ antialias: true, alpha: true }); } catch (e) { return null; }
  r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  r.toneMapping = ACESFilmicToneMapping;
  r.toneMappingExposure = 1.05;
  const sc = new Scene();
  const pm = new PMREMGenerator(r);
  sc.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  sc.environmentIntensity = 0.75;
  const keyLight = new DirectionalLight(new Color(1, 1, 1), 1.7);
  keyLight.position.set(-4, 7, 6);
  sc.add(keyLight, new HemisphereLight(C.paper, C.ink2, 0.55));
  const cam = new PerspectiveCamera(28, 1, 0.1, 100);
  const c = r.domElement;
  c.setAttribute('aria-hidden', 'true');
  c.className = 'stage-canvas';
  el.appendChild(c);
  const it = make3d(sc, cam);
  let t = 0, last = 0, raf = 0, seen = true, gone = false;
  const still = () => reduced || motion().paused || root.classList.contains('rm');
  const size = () => {
    const b = el.getBoundingClientRect();
    const w = Math.max(1, b.width), h = Math.max(1, b.height);
    r.setSize(w, h, false);
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
  };
  const paint = () => { animate(it, still() ? 1000 : t); r.render(sc, cam); el.classList.add('is-live'); };
  const frame = (now) => {
    raf = 0;
    if (!el.isConnected) { dispose(); return; }
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now; t += dt;
    paint();
    if (seen && !document.hidden && !still()) raf = requestAnimationFrame(frame);
  };
  const go = () => { if (!raf && !gone && !still()) { last = 0; raf = requestAnimationFrame(frame); } };
  const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; go(); });
  const ro = new ResizeObserver(() => { size(); paint(); });
  const onVis = () => go();
  const watch = setInterval(() => { if (!el.isConnected) dispose(); }, 1500);
  function dispose() {
    if (gone) return;
    gone = true;
    cancelAnimationFrame(raf);
    clearInterval(watch);
    io.disconnect(); ro.disconnect();
    document.removeEventListener('visibilitychange', onVis);
    sc.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      mats.forEach((m) => { Object.values(m).forEach((v) => v && v.isTexture && v.dispose()); m.dispose(); });
    });
    if (sc.environment) sc.environment.dispose();
    pm.dispose();
    r.dispose();
    r.forceContextLoss();
    c.remove();
  }
  io.observe(el);
  ro.observe(el);
  document.addEventListener('visibilitychange', onVis);
  size();
  paint();
  go();
  return { dispose };
}

const ease = (p) => 1 - Math.pow(1 - Math.min(1, Math.max(0, p)), 3);

/* one object of test day, turning slowly: headphones for listening, a book for reading, and so on */
function spin(el, spec) {
  if (!el || !MAKE[spec] && !/^(tile|key):/.test(spec)) return null;
  return miniStage(el, (sc, cam) => {
    const obj = make(spec);
    obj.position.sub(new Box3().setFromObject(obj).getCenter(new Vector3()));
    const g = new Group();
    g.add(obj);
    const [ax, ay, az] = POSES[spec] || [0.3, -0.5, 0.1];
    g.rotation.set(ax, ay, az);
    const holder = new Group();
    holder.add(g);
    sc.add(holder);
    g.updateMatrixWorld(true);
    const box = new Box3().setFromObject(g);
    const radius = box.getSize(new Vector3()).length() / 2;
    const floor = shadowDisc(radius * 0.7);
    floor.position.y = -radius * 0.86;
    sc.add(floor);
    const dist = radius / Math.sin((14 * Math.PI) / 180) * 1.18;
    cam.position.set(0, dist * 0.16, dist);
    cam.lookAt(0, -radius * 0.08, 0);
    return { holder, floor, radius, rest: [ax, ay, az], g };
  }, ({ holder, floor, radius, rest, g }, t) => {
    const enter = ease(t / 1.1);
    holder.scale.setScalar(0.72 + 0.28 * enter);
    holder.position.y = radius * (0.06 * Math.sin((t * Math.PI * 2) / 5.5) + 0.25 * (1 - enter));
    g.rotation.set(rest[0] + 0.08 * Math.sin((t * Math.PI * 2) / 7), rest[1] + (1 - enter) * -1.4 + 0.35 * Math.sin((t * Math.PI * 2) / 10), rest[2] + 0.05 * Math.sin((t * Math.PI * 2) / 9));
    floor.material.opacity = 0.85 - 0.25 * Math.max(0, holder.position.y / radius);
    floor.scale.setScalar(1 - 0.15 * Math.max(0, holder.position.y / radius));
  });
}

/* the band die: it tumbles in, bounces twice and settles with the score on the face toward you */
function die(el, value, { sub = 'band' } = {}) {
  if (!el) return null;
  value = String(value || '').trim();
  if (!value) return null;
  return miniStage(el, (sc, cam) => {
    const band = sub === 'band';
    const others = band ? ['9', '4', '7', '5', '6', '8'].filter((n) => n !== value.split('.')[0]) : ['A', 'B', 'C', 'D', '✓'];
    const fill = (n) => plastic(new Color(1, 1, 1), { map: glyphTex(n, '--color-paper', '--color-ink', { scale: 0.62, sub: band ? 'band' : '' }) });
    const front = plastic(new Color(1, 1, 1), { map: glyphTex(value, '--color-paper', '--color-ink', { scale: value.length > 3 ? 0.44 : value.length > 2 ? 0.52 : 0.62, sub }) });
    const mats = [fill(others[0]), fill(others[1]), fill(others[2]), fill(others[3]), front, fill(others[4] || others[0])];
    const cube = new Mesh(new RoundedBoxGeometry(1.6, 1.6, 1.6, 6, 0.26), mats);
    const holder = new Group();
    holder.add(cube);
    sc.add(holder);
    const floor = shadowDisc(1.35);
    floor.position.y = -1.32;
    sc.add(floor);
    cam.position.set(0, 1.1, 8.2);
    cam.lookAt(0, -0.1, 0);
    const rnd = seeded(value.length * 131 + value.charCodeAt(0));
    return { holder, cube, floor, kick: [-Math.PI * 2 * 1.25 - rnd(), Math.PI * 2 * 1.5 + rnd(), 0.8 + rnd() * 0.6] };
  }, ({ holder, cube, floor, kick }, t) => {
    const fall = 0.6, settle = 1.9;
    let y;
    if (t < fall) y = 3.2 * (1 - (t / fall) ** 2);
    else { const b = t - fall; y = 0.55 * Math.exp(-b * 4.2) * Math.abs(Math.sin(b * 7.5)); }
    const after = Math.max(0, t - settle);
    holder.position.y = y + 0.06 * Math.sin(after * 1.3) * Math.min(1, after);
    const left = 1 - ease(t / settle);
    const idle = Math.min(1, after);
    cube.rotation.set(0.36 + kick[0] * left + 0.04 * Math.sin(after * 0.8) * idle, -0.5 + kick[1] * left + 0.08 * Math.sin(after * 0.6) * idle, kick[2] * left);
    const land = t > fall ? Math.exp(-(t - fall) * 12) : 0;
    cube.scale.set(1 + 0.08 * land, 1 - 0.12 * land, 1 + 0.08 * land);
    const h = Math.max(0, holder.position.y);
    floor.material.opacity = Math.max(0.15, 0.9 - h * 0.22);
    floor.scale.setScalar(Math.max(0.45, 1 - h * 0.14));
  });
}

window.testriqStage = {
  show,
  sync,
  still,
  spin,
  die,
  get host() { return host; },
  /* ?poster: a still of the current host, for checks */
  snap: () => { draw(); return canvas ? canvas.toDataURL('image/webp', 0.86) : ''; },
};
document.dispatchEvent(new Event('testriq-stage-ready'));
