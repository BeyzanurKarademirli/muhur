// A gold wax seal floating between day (the question) and night (the answer).
// It stays whole when nothing is wrong, wavers on caution, and breaks on danger.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const DAY = new THREE.Color('#2b8be6');
const NIGHT = new THREE.Color('#050d24');
const GLOW = { idle: '#ffd98c', clear: '#ffd98c', caution: '#ffb347', danger: '#ff4b33' };

// Height map of the stamped face, drawn on a canvas: rings, rays and an eye.
function drawRelief(size = 1024) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d', { willReadFrequently: true });
  c.fillStyle = '#000';
  c.fillRect(0, 0, size, size);
  c.translate(size / 2, size / 2);
  c.scale(size / 2, size / 2);
  c.strokeStyle = c.fillStyle = '#fff';
  c.filter = `blur(${size / 420}px)`;
  const ring = (r, w) => { c.lineWidth = w; c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.stroke(); };
  ring(0.74, 0.035);
  ring(0.5, 0.018);
  for (let i = 0; i < 48; i++) {
    c.save();
    c.rotate((i / 48) * Math.PI * 2);
    c.beginPath();
    const long = i % 4 === 0;
    c.moveTo(-0.012, 0.54);
    c.lineTo(0.012, 0.54);
    c.lineTo(long ? 0.022 : 0.006, long ? 0.69 : 0.63);
    c.lineTo(long ? -0.022 : -0.006, long ? 0.69 : 0.63);
    c.fill();
    c.restore();
  }
  c.lineWidth = 0.035;
  c.beginPath();
  c.moveTo(-0.4, 0);
  c.quadraticCurveTo(0, -0.4, 0.4, 0);
  c.quadraticCurveTo(0, 0.4, -0.4, 0);
  c.stroke();
  ring(0.13, 0.035);
  c.beginPath();
  c.arc(0, 0, 0.055, 0, Math.PI * 2);
  c.fill();
  const { data } = c.getImageData(0, 0, size, size);
  return (x, y) => {
    const px = Math.min(size - 1, Math.max(0, Math.round((x * 0.5 + 0.5) * size)));
    const py = Math.min(size - 1, Math.max(0, Math.round((0.5 - y * 0.5) * size)));
    return data[(py * size + px) * 4] / 255;
  };
}

function sealGeometry() {
  const relief = drawRelief();
  const rings = 200;
  const steps = 420;
  const pos = [];
  const index = [];
  const edge = (a) => 1 + 0.035 * Math.sin(a * 3 + 1) + 0.025 * Math.sin(a * 7) + 0.012 * Math.sin(a * 13 + 2);
  for (let side = 0; side < 2; side++) {
    for (let r = 0; r <= rings; r++) {
      const t = r / rings;
      for (let s = 0; s <= steps; s++) {
        const a = (s / steps) * Math.PI * 2;
        const radius = t * (1 + (edge(a) - 1) * t ** 4);
        const x = Math.cos(a) * radius;
        const y = Math.sin(a) * radius;
        const rim = t > 0.8 ? 0.075 * Math.sin(((t - 0.8) / 0.2) * Math.PI) : 0; // wax pushed out by the stamp
        const round = Math.sqrt(Math.max(0, 1 - t ** 14));
        const face = side ? 0.09 : 0.09 + rim + (t < 0.8 ? relief(x, y) * 0.05 : 0);
        pos.push(x, y, (side ? -1 : 1) * face * round);
      }
    }
  }
  const row = steps + 1;
  for (let side = 0; side < 2; side++) {
    const start = side * (rings + 1) * row;
    for (let r = 0; r < rings; r++) {
      for (let s = 0; s < steps; s++) {
        const a = start + r * row + s;
        const b = a + row;
        index.push(...(side ? [a, a + 1, b, b, a + 1, b + 1] : [a, b, a + 1, b, b + 1, a + 1]));
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

// Both halves share one geometry; each hides the other side of a jagged crack.
function halfMaterial(side) {
  const material = new THREE.MeshPhysicalMaterial({
    color: '#e2a93b', metalness: 1, roughness: 0.27, clearcoat: 0.4, clearcoatRoughness: 0.25, side: THREE.DoubleSide,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLocal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocal = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLocal;')
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
        float zig = abs(fract(vLocal.y * 2.3) - .5) * .34 + abs(fract(vLocal.y * 5.9 + .3) - .5) * .12 - .1 + vLocal.y * .18;
        if ((vLocal.x - zig) * ${side.toFixed(1)} < 0.) discard;`,
      );
  };
  material.customProgramCacheKey = () => `half${side}`;
  return material;
}

function orbit(radius, tube, tiltX, tiltY) {
  const mesh = new THREE.Mesh(
    new THREE.TorusGeometry(radius, tube, 12, 220),
    new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  mesh.rotation.set(tiltX, tiltY, 0);
  return mesh;
}

function dust(count) {
  const p = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    p[i * 3] = (Math.random() - 0.5) * 16;
    p[i * 3 + 1] = (Math.random() - 0.5) * 11;
    p[i * 3 + 2] = (Math.random() - 0.5) * 8 - 2;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  const glow = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  glow.addColorStop(0, '#fff');
  glow.addColorStop(1, '#fff0');
  x.fillStyle = glow;
  x.fillRect(0, 0, 64, 64);
  return new THREE.Points(
    g,
    new THREE.PointsMaterial({ size: 0.07, map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
}

export function createScene(canvas, { result, lesson, verify }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  const scene = new THREE.Scene();
  scene.background = DAY.clone();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.03).texture;
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 60);
  camera.position.z = 8;

  const key = new THREE.DirectionalLight('#fff3d6', 3.2);
  key.position.set(-3, 4, 5);
  const ember = new THREE.PointLight('#ff4b33', 0, 12);
  ember.position.set(0, 0, 0.6);
  scene.add(key);

  const seal = new THREE.Group();
  const geometry = sealGeometry();
  const left = new THREE.Mesh(geometry, halfMaterial(-1));
  const right = new THREE.Mesh(geometry, halfMaterial(1));
  const rings = [orbit(1.5, 0.008, 1.25, 0.25), orbit(1.75, 0.005, 1.4, -0.5), orbit(2.05, 0.004, 1.1, 0.7)];
  const stage = new THREE.Group();
  seal.add(left, right, ember);
  stage.add(seal, ...rings);
  scene.add(stage);
  const motes = dust(420);
  scene.add(motes);

  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const pointer = { x: 0, y: 0 };
  const glow = new THREE.Color(GLOW.idle);
  const glowTarget = new THREE.Color(GLOW.idle);
  let level = 'idle';
  let proof = null;
  let anchor = 0;
  let arrive = 1;
  let broken = 0;
  let night = 0;
  let narrow = false;

  addEventListener('pointermove', (e) => {
    pointer.x = (e.clientX / innerWidth) * 2 - 1;
    pointer.y = (e.clientY / innerHeight) * 2 - 1;
  }, { passive: true });

  function resize() {
    // clientWidth/Height of the fixed canvas; mobile bars do not cause jumps
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    narrow = w <= 900;
  }
  addEventListener('resize', resize);
  resize();

  let last = performance.now();
  let clock = 0;
  renderer.setAnimationLoop((now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!still.matches) clock += dt;
    const ease = still.matches ? 1 : 1 - Math.exp(-dt * 4);

    const vh = canvas.clientHeight;
    const lessonTop = lesson.offsetTop;
    const verifyTop = verify.offsetTop;
    const part = scrollY > verifyTop - vh * 0.5 ? 'verify' : scrollY > lessonTop - vh * 0.5 ? 'lesson' : 'result';

    const depth = THREE.MathUtils.smoothstep((scrollY - (result.hidden ? lessonTop : result.offsetTop)) / vh + 1, 0.5, 0.95);
    night += (depth - night) * ease;
    // The seal breaks as the answer arrives, not while it is still off screen.
    // In the lesson it cracks a little more with every step.
    const told = THREE.MathUtils.clamp((scrollY - lessonTop) / Math.max(1, lesson.offsetHeight - vh), 0, 1);
    const breakTo = {
      result: level === 'danger' ? THREE.MathUtils.smoothstep(night, 0.45, 1) : 0,
      lesson: told < 0.6 ? told * 0.55 : 0.33 + ((told - 0.6) / 0.4) * 0.67,
      verify: proof === 'changed' ? 1 : 0,
    }[part];
    const mood = { result: level, lesson: told > 0.8 ? 'danger' : told > 0.3 ? 'caution' : 'idle', verify: proof === 'changed' ? 'danger' : 'idle' }[part];
    broken += (breakTo - broken) * ease;

    scene.background.lerpColors(DAY, NIGHT, night);
    glowTarget.set(night > 0.3 ? GLOW[mood] : GLOW.idle);
    glow.lerp(glowTarget, ease);

    const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.z;
    const halfW = halfH * camera.aspect;
    if (narrow) {
      // On phones the seal belongs to the section on screen and scrolls away with it.
      // During the lesson it stays, because the lesson is about the seal itself.
      const places = [[0, 0], [lessonTop, still.matches ? lessonTop : verifyTop - vh], [verifyTop, verifyTop]];
      if (!result.hidden) places.splice(1, 0, [result.offsetTop, result.offsetTop]);
      const next = places.findLastIndex(([start]) => scrollY >= start - vh * 0.5);
      if (next !== anchor) arrive = 0;
      anchor = next;
      const [start, end] = places[next];
      const scrolled = scrollY - THREE.MathUtils.clamp(scrollY, start, Math.max(start, end));
      arrive += (1 - arrive) * ease;
      stage.position.set(0, 1.18 + (scrolled / vh) * 2 * halfH, 0);
      stage.scale.setScalar(Math.min(0.66, halfW * 0.62) * arrive);
    } else {
      stage.position.set(halfW * 0.52, night * -0.05, 0);
      stage.scale.setScalar(Math.min(1.28, halfW * 0.36));
    }

    const waver = part === 'result' && level === 'caution' ? night * 0.12 * Math.sin(clock * 5) : 0;
    seal.rotation.set(-0.16 + pointer.y * 0.14 + Math.sin(clock * 0.7) * 0.05, -0.42 + pointer.x * 0.28 + Math.sin(clock * 0.45) * 0.16 + night * 0.3, waver);
    seal.position.y = Math.sin(clock * 0.9) * 0.05;
    left.position.set(-0.2 * broken, 0.05 * broken, 0);
    left.rotation.set(0, -0.22 * broken, 0.12 * broken);
    right.position.set(0.22 * broken, -0.12 * broken, 0.1 * broken);
    right.rotation.set(0, 0.25 * broken, -0.16 * broken);
    ember.intensity = broken * 14;

    rings.forEach((ring, i) => {
      ring.rotation.z = clock * (0.1 + i * 0.05);
      ring.rotation.y += still.matches ? 0 : dt * 0.06 * (i % 2 ? -1 : 1);
      ring.material.color.copy(glow);
      ring.material.opacity = 0.55 + night * 0.45;
    });
    motes.rotation.y = clock * 0.015;
    motes.material.color.copy(glow);
    motes.material.opacity = 0.35 + night * 0.55;
    renderer.toneMappingExposure = 1.15 - night * 0.4;
    renderer.render(scene, camera);
  });

  return { setLevel: (next) => (level = next), setProof: (next) => (proof = next) };
}
