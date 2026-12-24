import * as THREE from 'three';
import { MAP } from '/shared/map.js';
import {
  cloneRepeated, makeBlockTexture, makeSandFloorTexture, makeWhiteWallTexture,
} from './textures.js';

// Bright, block-built training arena: warm brown grid blocks with cream
// cross-studs and white caps, clean white perimeter walls, and a sunny sky.

const WHITE_CAP = new THREE.MeshStandardMaterial({ color: 0xf6f3ec, roughness: 0.78, metalness: 0.02 });
const BLUE_TRIM = new THREE.MeshBasicMaterial({ color: 0x4fb4ff, toneMapped: false });

function addCap(scene, b, overhang = 0.14, height = 0.14) {
  const cap = new THREE.Mesh(
    new THREE.BoxGeometry(b.w + overhang * 2, height, b.d + overhang * 2),
    WHITE_CAP,
  );
  cap.position.set(b.x, (b.base ?? 0) + b.h + height / 2, b.z);
  cap.castShadow = true;
  cap.receiveShadow = true;
  scene.add(cap);
}

function rampMesh(ramp, blockTex, whiteMat) {
  const depth = Math.abs(ramp.zHigh - ramp.zLow);
  const slopeLen = Math.abs(ramp.zLow - (ramp.zSlopeEnd ?? ramp.zHigh));
  const w = ramp.w;
  const h = ramp.h;
  const geo = new THREE.BufferGeometry();
  // Local ramp: low edge at +Z, flat top lip at -Z meeting the deck edge.
  const x0 = -w / 2, x1 = w / 2;
  const zLow = depth / 2, zHigh = -depth / 2;
  const zSlope = zLow - slopeLen;
  const positions = new Float32Array([
    x0, 0, zLow,  x1, 0, zLow,  x1, 0, zHigh,  x0, 0, zHigh, // bottom corners
    x0, h, zHigh, x1, h, zHigh,                               // top edge at the deck
    x0, h, zSlope, x1, h, zSlope,                             // where the slope levels out
  ]);
  // UVs follow world metres so the brown grid pattern lines up across faces.
  const uvs = new Float32Array([
    0.5 + x0 / 2, 0.5 + zLow / 2,
    0.5 + x1 / 2, 0.5 + zLow / 2,
    0.5 + x1 / 2, 0.5 + zHigh / 2,
    0.5 + x0 / 2, 0.5 + zHigh / 2,
    0.5 + x0 / 2, 0.5 + zHigh / 2,
    0.5 + x1 / 2, 0.5 + zHigh / 2,
    0.5 + x0 / 2, 0.5 + zSlope / 2,
    0.5 + x1 / 2, 0.5 + zSlope / 2,
  ]);
  const indices = [
    0, 1, 7, 0, 7, 6,       // sloped part
    6, 7, 5, 6, 5, 4,       // flat top lip
    2, 3, 4, 2, 4, 5,       // high back face
    0, 6, 4, 0, 4, 3,       // left side
    1, 2, 5, 1, 5, 7,       // right side
    0, 3, 2, 0, 2, 1,       // bottom
  ];
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    map: blockTex, roughness: 0.82, metalness: 0.04, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  // North ramps are the same mesh rotated 180 degrees.
  const group = new THREE.Group();
  group.position.set(ramp.x, 0, (ramp.zLow + ramp.zHigh) / 2);
  if (ramp.zLow < ramp.zHigh) group.rotation.y = Math.PI;
  group.add(mesh);

  // White rails along the slope edges, continuing across the flat lip.
  const slopeAngle = Math.atan2(h, slopeLen);
  const slopeRailLen = Math.hypot(h, slopeLen);
  const slopeMidZ = (zLow + zSlope) / 2;
  const flatLen = Math.abs(zSlope - zHigh);
  const flatMidZ = (zSlope + zHigh) / 2;
  for (const side of [-1, 1]) {
    const slopeRail = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.1, slopeRailLen + 0.04), whiteMat);
    slopeRail.position.set(side * (w / 2 - 0.02), h / 2 + 0.045, slopeMidZ);
    slopeRail.rotation.x = slopeAngle;
    slopeRail.castShadow = true;
    group.add(slopeRail);
    if (flatLen > 0.02) {
      const flatRail = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.1, flatLen + 0.04), whiteMat);
      flatRail.position.set(side * (w / 2 - 0.02), h + 0.045, flatMidZ);
      flatRail.castShadow = true;
      group.add(flatRail);
    }
  }
  return group;
}

function borderSegments(min, max, gaps) {
  let segs = [[min, max]];
  for (const [g0, g1] of gaps) {
    const next = [];
    for (const [a, b] of segs) {
      if (g1 <= a || g0 >= b) { next.push([a, b]); continue; }
      if (g0 > a) next.push([a, g0]);
      if (g1 < b) next.push([g1, b]);
    }
    segs = next;
  }
  return segs.filter(([a, b]) => b - a > 0.05);
}

export function createWorld(renderer) {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0xcfe4f7, 0.0045);

  const textures = {
    floor: makeSandFloorTexture(),
    block: makeBlockTexture(),
    white: makeWhiteWallTexture(),
  };
  textures.floor.repeat.set(MAP.floorSize / 4, MAP.floorSize / 4);
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  for (const t of Object.values(textures)) t.anisotropy = Math.min(8, maxAniso);

  // ------------------------------------------------------------- lights ---
  scene.add(new THREE.HemisphereLight(0xdcecff, 0xb98c62, 1.35));

  const sun = new THREE.DirectionalLight(0xfff2d8, 3.1);
  sun.position.set(18, 30, 14);
  sun.target.position.set(0, 0, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -26;
  sun.shadow.camera.right = 26;
  sun.shadow.camera.top = 26;
  sun.shadow.camera.bottom = -26;
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 100;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);

  const fill = new THREE.DirectionalLight(0xbfe0ff, 0.55);
  fill.position.set(-20, 14, -18);
  scene.add(fill);

  // --------------------------------------------------------------- floor ---
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(MAP.floorSize, MAP.floorSize),
    new THREE.MeshStandardMaterial({ map: textures.floor, roughness: 0.9, metalness: 0.02 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  // Spawn rings.
  const padMatCyan = new THREE.MeshBasicMaterial({
    color: 0x54b8ff, transparent: true, opacity: 0.7, toneMapped: false, depthWrite: false,
  });
  const padMatWhite = new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0.75, toneMapped: false, depthWrite: false,
  });
  const padGeo = new THREE.RingGeometry(1.05, 1.2, 44);
  const padGeo2 = new THREE.RingGeometry(0.62, 0.68, 36);
  for (const [i, s] of MAP.spawns.entries()) {
    for (const [geo, mat] of [[padGeo, padMatCyan], [padGeo2, padMatWhite]]) {
      const ring = new THREE.Mesh(geo, mat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(s.x, 0.015 + i * 0.001, s.z);
      scene.add(ring);
    }
  }

  // ----------------------------------------------------------- obstacles ---
  const matCache = new Map();
  const faceDims = (b, face) => {
    if (face === 0 || face === 1) return [b.d, b.h];
    if (face === 2 || face === 3) return [b.w, b.d];
    return [b.w, b.h];
  };
  const texFor = (style) => (style === 'perimeter' ? textures.white : textures.block);
  const scaleFor = (style) => (style === 'perimeter' ? 2.2 : 2.0);

  function faceMaterial(b, face) {
    const [fw, fh] = faceDims(b, face);
    const scale = scaleFor(b.style);
    const rx = Math.min(24, Math.max(1, Math.round(fw / scale)));
    const ry = Math.min(24, Math.max(1, Math.round(fh / scale)));
    const top = face === 2;
    const bottom = face === 3;
    const key = `${b.style}|${rx}|${ry}|${top ? 't' : bottom ? 'b' : 's'}`;
    if (matCache.has(key)) return matCache.get(key);

    if (b.style === 'platform' && top) {
      // The high-ground deck uses the same sandy grid as the ground.
      const tex = cloneRepeated(textures.floor, Math.max(1, b.w / 4), Math.max(1, b.d / 4));
      tex.anisotropy = Math.min(8, maxAniso);
      const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.88, metalness: 0.02 });
      matCache.set(key, mat);
      return mat;
    }
    const tex = cloneRepeated(texFor(b.style), rx, ry);
    tex.anisotropy = Math.min(8, maxAniso);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: b.style === 'perimeter' ? 0.82 : 0.8,
      metalness: 0.03,
    });
    if (top) mat.color.multiplyScalar(0.98);
    if (bottom) mat.color.multiplyScalar(0.72);
    matCache.set(key, mat);
    return mat;
  }

  for (const b of MAP.boxes) {
    const geo = new THREE.BoxGeometry(b.w, b.h, b.d);
    const mats = [0, 1, 2, 3, 4, 5].map((f) => faceMaterial(b, f));
    const mesh = new THREE.Mesh(geo, mats);
    mesh.position.set(b.x, (b.base ?? 0) + b.h / 2, b.z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }

  // White caps and trim on the blocks.
  for (const b of MAP.boxes) {
    if (b.style === 'perimeter') addCap(scene, b, 0.06, 0.16);
    else if (b.style === 'spawnwall') addCap(scene, b, 0.16, 0.14);
    else if (b.style === 'pillar') addCap(scene, b, 0.2, 0.2);
    else if (b.style === 'block') addCap(scene, b, 0.12, 0.12);
  }

  // White border around the high-ground deck, with openings where the ramps
  // merge into it so there is no curb across the ramp mouth.
  const platform = MAP.boxes.find((b) => b.id === 'high-ground');
  if (platform) {
    const y = platform.h;
    const halfW = platform.w / 2;
    const halfD = platform.d / 2;
    const southGaps = MAP.ramps
      .filter((r) => Math.abs(r.zHigh - halfD) < 0.01)
      .map((r) => [r.x - r.w / 2, r.x + r.w / 2]);
    const northGaps = MAP.ramps
      .filter((r) => Math.abs(r.zHigh + halfD) < 0.01)
      .map((r) => [r.x - r.w / 2, r.x + r.w / 2]);
    for (const [a, b] of borderSegments(-halfW, halfW, southGaps)) {
      const border = new THREE.Mesh(new THREE.BoxGeometry(b - a, 0.08, 0.22), WHITE_CAP);
      border.position.set((a + b) / 2, y + 0.04, halfD - 0.11);
      border.receiveShadow = true;
      scene.add(border);
    }
    for (const [a, b] of borderSegments(-halfW, halfW, northGaps)) {
      const border = new THREE.Mesh(new THREE.BoxGeometry(b - a, 0.08, 0.22), WHITE_CAP);
      border.position.set((a + b) / 2, y + 0.04, -halfD + 0.11);
      border.receiveShadow = true;
      scene.add(border);
    }
    for (const side of [-1, 1]) {
      const border = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, platform.d), WHITE_CAP);
      border.position.set(side * (halfW - 0.11), y + 0.04, 0);
      border.receiveShadow = true;
      scene.add(border);
    }
  }
  // Blue light strips along the white perimeter walls (no lettering).
  const H = MAP.half;
  for (const y of [0.35, 6.35]) {
    const strips = [
      [2 * H, 0.14, 0.08, 0, -H + 0.03],
      [2 * H, 0.14, 0.08, 0, H - 0.03],
      [0.08, 0.14, 2 * H, -H + 0.03, 0],
      [0.08, 0.14, 2 * H, H - 0.03, 0],
    ];
    for (const [w, h, d, x, z] of strips) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), BLUE_TRIM);
      strip.position.set(x, y, z);
      scene.add(strip);
    }
  }

  // Ramps.
  for (const ramp of MAP.ramps) scene.add(rampMesh(ramp, textures.block, WHITE_CAP));

  // ---------------------------------------------------------------- sky ----
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x2d7ed8) },
      horizonColor: { value: new THREE.Color(0xb9dcff) },
      cloudColor: { value: new THREE.Color(0xffffff) },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      varying vec3 vDir;
      uniform vec3 topColor;
      uniform vec3 horizonColor;
      uniform vec3 cloudColor;
      uniform float uTime;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
      float noise(vec2 p) {
        vec2 i = floor(p); vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i), b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0)), d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }
      float fbm(vec2 p) {
        float v = 0.0, a = 0.5;
        for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + vec2(17.3, 9.1); a *= 0.5; }
        return v;
      }
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(horizonColor, topColor, pow(h, 0.55));
        vec2 uv = d.xz / (d.y + 0.45) * 1.35 + vec2(uTime * 0.004, 0.0);
        float n = fbm(uv * 1.25);
        float cloud = smoothstep(0.47, 0.68, n) * smoothstep(0.015, 0.16, d.y);
        col = mix(col, cloudColor, cloud * 0.95);
        float shade = fbm(uv * 1.25 + vec2(0.18, -0.12));
        col = mix(col, vec3(0.78, 0.85, 0.93), smoothstep(0.55, 0.8, shade) * cloud * 0.45);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(180, 32, 20), skyMat);
  sky.frustumCulled = false;
  scene.add(sky);

  function update(t, dt) {
    skyMat.uniforms.uTime.value = t;
  }

  return { scene, update };
}