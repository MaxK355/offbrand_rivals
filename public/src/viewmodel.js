import * as THREE from 'three';

const MAT = {
  // Warm tan rifle body, black hardware, bright green sleeves like the reference.
  gun: new THREE.MeshStandardMaterial({ color: 0xd89a52, roughness: 0.62, metalness: 0.16 }),
  gunDark: new THREE.MeshStandardMaterial({ color: 0x1b1e23, roughness: 0.55, metalness: 0.35 }),
  gunLight: new THREE.MeshStandardMaterial({ color: 0xe6b36b, roughness: 0.55, metalness: 0.18 }),
  grip: new THREE.MeshStandardMaterial({ color: 0x23262c, roughness: 0.82, metalness: 0.1 }),
  accent: new THREE.MeshBasicMaterial({ color: 0x7de8ff, toneMapped: false }),
  accentWarm: new THREE.MeshBasicMaterial({ color: 0xffb43c, toneMapped: false }),
  steel: new THREE.MeshStandardMaterial({ color: 0xb8c0c7, roughness: 0.35, metalness: 0.75 }),
  glove: new THREE.MeshStandardMaterial({ color: 0x67c554, roughness: 0.82, metalness: 0.04 }),
  glovePlate: new THREE.MeshStandardMaterial({ color: 0x4ea33f, roughness: 0.74, metalness: 0.06 }),
  fist: new THREE.MeshStandardMaterial({ color: 0x262a31, roughness: 0.82, metalness: 0.05 }),
  wrap: new THREE.MeshStandardMaterial({ color: 0xd89a58, roughness: 0.8, metalness: 0.05 }),
  grenade: new THREE.MeshStandardMaterial({ color: 0x5f9440, roughness: 0.66, metalness: 0.22 }),
  // Burst rifle: matte black, like the reference screenshot.
  brBody: new THREE.MeshStandardMaterial({ color: 0x1f2228, roughness: 0.52, metalness: 0.38 }),
  brDark: new THREE.MeshStandardMaterial({ color: 0x101216, roughness: 0.46, metalness: 0.5 }),
  brEdge: new THREE.MeshStandardMaterial({ color: 0x2e323a, roughness: 0.5, metalness: 0.42 }),
  glass: new THREE.MeshBasicMaterial({
    color: 0x9fe9ff, transparent: true, opacity: 0.26, toneMapped: false,
    depthWrite: false, side: THREE.DoubleSide,
  }),
};

function box(w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
}
function cyl(rt, rb, h, seg, mat, x = 0, y = 0, z = 0, axis = 'z') {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
  m.position.set(x, y, z);
  if (axis === 'z') m.rotation.x = Math.PI / 2;
  else if (axis === 'x') m.rotation.z = Math.PI / 2;
  return m;
}
function glowSprite(color, scale) {
  const canvas = document.createElement('canvas');
  canvas.width = 64; canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.22, color);
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex, color: 0xffffff, transparent: true, opacity: 0, toneMapped: false,
    blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
  }));
  sprite.scale.setScalar(scale);
  return sprite;
}
function addArm(group, side) {
  // Forearms reaching in from below the screen.
  const arm = box(0.09, 0.09, 0.27, MAT.glove, side * 0.035, -0.16, 0.25);
  arm.rotation.x = -0.52;
  arm.rotation.z = side * 0.12;
  const cuff = box(0.1, 0.1, 0.05, MAT.glovePlate, side * 0.035, -0.105, 0.14);
  cuff.rotation.x = -0.52;
  const stripe = box(0.012, 0.012, 0.18, MAT.accentWarm, side * 0.035 + side * 0.045, -0.12, 0.24);
  stripe.rotation.x = -0.52;
  group.add(arm, cuff, stripe);
  return [arm, cuff, stripe];
}
function addGlove(group, x, y, z, rx = 0, ry = 0, rz = 0) {
  const glove = box(0.085, 0.075, 0.13, MAT.glove, x, y, z);
  glove.rotation.set(rx, ry, rz);
  const knuckle = box(0.07, 0.035, 0.035, MAT.glovePlate, x, y + 0.035, z - 0.045);
  knuckle.rotation.set(rx, ry, rz);
  const thumb = box(0.03, 0.03, 0.06, MAT.glove, x - 0.045, y + 0.005, z - 0.02);
  thumb.rotation.set(rx, ry + 0.4, rz);
  group.add(glove, knuckle, thumb);
}

const POSES = [
  {
    hip: new THREE.Vector3(0.275, -0.255, -0.53),
    ads: new THREE.Vector3(0.0, -0.2, -0.92),
    hipRot: new THREE.Euler(-0.02, -0.045, 0.015),
  },
  {
    hip: new THREE.Vector3(0.2, -0.115, -0.43),
    ads: new THREE.Vector3(0.0, -0.082, -0.55),
    hipRot: new THREE.Euler(-0.01, -0.03, 0.01),
  },
  {
    hip: new THREE.Vector3(0.0, -0.05, -0.42),
    ads: new THREE.Vector3(0.0, -0.05, -0.42),
    hipRot: new THREE.Euler(0, 0, 0),
  },
  {
    hip: new THREE.Vector3(0.14, -0.07, -0.46),
    ads: new THREE.Vector3(0.13, -0.065, -0.45),
    hipRot: new THREE.Euler(-0.04, 0.12, -0.1),
  },
];

function buildRifle() {
  const g = new THREE.Group();
  g.add(box(0.09, 0.11, 0.44, MAT.gun, 0, 0, 0));
  g.add(box(0.072, 0.085, 0.23, MAT.gunLight, 0, -0.002, -0.32));
  g.add(cyl(0.019, 0.019, 0.3, 10, MAT.gunDark, 0, 0.028, -0.5));
  g.add(cyl(0.03, 0.03, 0.075, 10, MAT.gunDark, 0, 0.028, -0.67));
  g.add(cyl(0.012, 0.012, 0.02, 8, MAT.accentWarm, 0, 0.028, -0.712));
  const stock = box(0.07, 0.1, 0.19, MAT.gun, 0, -0.008, 0.315);
  const butt = box(0.075, 0.125, 0.03, MAT.grip, 0, -0.012, 0.42);
  const cheek = box(0.05, 0.03, 0.12, MAT.grip, 0, 0.07, 0.3);
  g.add(stock, butt, cheek);
  const grip = box(0.052, 0.15, 0.078, MAT.grip, 0, -0.105, 0.12);
  grip.rotation.x = -0.24;
  g.add(grip);
  const mag = box(0.06, 0.17, 0.095, MAT.gunDark, 0, -0.13, -0.02);
  mag.rotation.x = 0.16;
  g.add(mag);
  const rearGlow = box(0.045, 0.012, 0.008, MAT.accentWarm, 0, 0.015, 0.222);
  g.add(rearGlow);
  const rearPort = box(0.03, 0.05, 0.012, MAT.gunDark, 0, -0.01, 0.222);
  g.add(rearPort);
  const foregrip = box(0.046, 0.1, 0.062, MAT.grip, 0, -0.078, -0.25);
  foregrip.rotation.x = -0.12;
  g.add(foregrip);
  g.add(box(0.036, 0.02, 0.35, MAT.gunDark, 0, 0.065, -0.03));
  // raised holo sight on a riser, so the receiver sits low in the ADS view
  g.add(box(0.032, 0.1, 0.042, MAT.gunDark, 0, 0.108, 0.015));
  g.add(box(0.042, 0.022, 0.065, MAT.gunDark, 0, 0.166, 0.015));
  g.add(box(0.008, 0.075, 0.022, MAT.gunDark, -0.028, 0.2, 0.015));
  g.add(box(0.008, 0.075, 0.022, MAT.gunDark, 0.028, 0.2, 0.015));
  g.add(box(0.064, 0.01, 0.022, MAT.gunDark, 0, 0.24, 0.015));
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.048, 0.062), MAT.glass);
  glass.position.set(0, 0.2, 0.015);
  g.add(glass);
  const reticle = new THREE.Mesh(new THREE.SphereGeometry(0.0045, 6, 6), MAT.accent);
  reticle.position.set(0, 0.2, 0.018);
  g.add(reticle);
  g.add(box(0.006, 0.022, 0.2, MAT.accentWarm, -0.048, 0.012, -0.04));
  g.add(box(0.006, 0.022, 0.2, MAT.accentWarm, 0.048, 0.012, -0.04));
  const port = box(0.01, 0.035, 0.08, MAT.gunDark, 0.047, 0.02, 0.02);
  g.add(port);
  addGlove(g, 0.01, -0.088, 0.14, -0.24);
  addGlove(g, -0.008, -0.065, -0.25, -0.12, 0.2);
  const armParts = addArm(g, 1);
  const flash = glowSprite('rgba(140,240,255,0.95)', 0.5);
  flash.position.set(0, 0.028, -0.73);
  g.add(flash);
  return {
    group: g, flash, muzzle: new THREE.Vector3(0, 0.028, -0.73),
    pose: POSES[0],
    adsHide: [stock, butt, cheek, mag, grip, rearGlow, rearPort, ...armParts],
  };
}

// Black burst rifle modeled on the reference image: long thin barrel, ribbed
// handguard, tall triangular front sight with a hole, carry-handle rear sight,
// curved magazine, pistol grip and fixed stock.
function buildBurstRifle() {
  const g = new THREE.Group();
  const body = MAT.brBody, dark = MAT.brDark, edge = MAT.brEdge;

  // Receiver + dust cover.
  g.add(box(0.068, 0.098, 0.4, body, 0, 0.005, 0.0));
  g.add(box(0.074, 0.03, 0.16, dark, 0, 0.045, 0.03));

  // Carry handle: a raised frame with an opening, crowned at the back by a
  // peep ring. The ring and the front sight aperture share one sight line
  // (y = 0.155) so the scoped view looks straight through both.
  const SIGHT_Y = 0.155;
  const handleTop = box(0.04, 0.02, 0.26, body, 0, SIGHT_Y - 0.062, 0.05);
  const handleRear = box(0.04, 0.085, 0.05, body, 0, SIGHT_Y - 0.105, 0.16);
  const handleFront = box(0.04, 0.07, 0.045, body, 0, SIGHT_Y - 0.108, -0.06);
  handleRear.rotation.x = -0.22;
  const rearBase = box(0.03, 0.022, 0.035, dark, 0, SIGHT_Y - 0.036, 0.168);
  const rearRing = new THREE.Mesh(new THREE.TorusGeometry(0.017, 0.0055, 6, 16), dark);
  rearRing.position.set(0, SIGHT_Y, 0.168);
  g.add(handleTop, handleRear, handleFront, rearBase, rearRing);

  // Ribbed handguard.
  const guard = cyl(0.038, 0.038, 0.27, 12, body, 0, 0.022, -0.335);
  g.add(guard);
  for (let i = 0; i < 7; i++) {
    const ring = cyl(0.044, 0.044, 0.02, 12, edge, 0, 0.022, -0.225 - i * 0.036);
    g.add(ring);
  }

  // Long barrel with muzzle collar.
  g.add(cyl(0.015, 0.015, 0.4, 10, dark, 0, 0.022, -0.6));
  g.add(cyl(0.022, 0.022, 0.035, 10, body, 0, 0.022, -0.805));
  g.add(cyl(0.017, 0.017, 0.02, 10, dark, 0, 0.022, -0.825));

  // Triangular front sight with a round aperture (extruded shape).
  const tri = new THREE.Shape();
  const sightBaseY = 0.045;
  const holeY = SIGHT_Y - sightBaseY;
  tri.moveTo(-0.052, 0); tri.lineTo(0.052, 0); tri.lineTo(0.0, holeY + 0.055); tri.closePath();
  const hole = new THREE.Path();
  hole.absarc(0, holeY, 0.027, 0, Math.PI * 2, true);
  tri.holes.push(hole);
  const sightGeo = new THREE.ExtrudeGeometry(tri, { depth: 0.024, bevelEnabled: false });
  sightGeo.translate(0, 0, -0.012);
  const frontSight = new THREE.Mesh(sightGeo, body);
  frontSight.position.set(0, sightBaseY, -0.53);
  const sightBase = cyl(0.03, 0.034, 0.05, 10, dark, 0, 0.038, -0.53);
  g.add(frontSight, sightBase);

  // Curved magazine (segments fan forward toward the muzzle).
  const mag = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const seg = box(0.048, 0.085, 0.082, dark, 0, 0, 0);
    seg.position.set(0, -0.035 - i * 0.066, -0.004 - i * i * 0.017);
    seg.rotation.x = 0.12 + i * 0.22;
    mag.add(seg);
    if (i < 3) {
      const rib = box(0.05, 0.02, 0.09, edge, 0, 0, 0);
      rib.position.copy(seg.position);
      rib.rotation.copy(seg.rotation);
      mag.add(rib);
    }
  }
  mag.position.set(0, -0.04, -0.035);
  g.add(mag);

  // Trigger group, pistol grip, stock.
  g.add(box(0.03, 0.012, 0.09, dark, 0, -0.088, 0.02));
  g.add(box(0.012, 0.05, 0.016, dark, 0, -0.065, 0.035));
  const grip = box(0.048, 0.125, 0.062, dark, 0, -0.1, 0.125);
  grip.rotation.x = -0.3;
  g.add(grip);
  const stock = box(0.052, 0.088, 0.19, body, 0, -0.008, 0.3);
  const butt = box(0.058, 0.118, 0.03, dark, 0, -0.014, 0.405);
  butt.rotation.x = -0.05;
  const cheek = box(0.044, 0.026, 0.1, dark, 0, 0.05, 0.3);
  g.add(stock, butt, cheek);
  g.add(box(0.05, 0.018, 0.1, edge, 0, -0.052, 0.24));

  addGlove(g, 0.01, -0.09, 0.14, -0.28);
  addGlove(g, -0.008, -0.05, -0.3, -0.1, 0.2);
  const armParts = addArm(g, 1);
  const flash = glowSprite('rgba(255,214,150,0.95)', 0.46);
  flash.position.set(0, 0.022, -0.845);
  g.add(flash);
  return {
    group: g, flash, muzzle: new THREE.Vector3(0, 0.022, -0.845),
    pose: {
      hip: new THREE.Vector3(0.25, -0.245, -0.62),
      ads: new THREE.Vector3(0.0, -SIGHT_Y, -1.0),
      hipRot: new THREE.Euler(-0.02, -0.045, 0.015),
    },
    adsHide: [stock, butt, cheek, mag, grip, handleTop, handleRear, handleFront, ...armParts],
  };
}

function buildPistol() {
  const g = new THREE.Group();
  g.add(box(0.06, 0.055, 0.25, MAT.gunDark, 0, 0.045, -0.02));
  g.add(box(0.055, 0.05, 0.18, MAT.gunDark, 0, -0.008, -0.005));
  g.add(cyl(0.016, 0.016, 0.075, 8, MAT.steel, 0, 0.045, -0.165));
  g.add(cyl(0.022, 0.022, 0.025, 8, MAT.gunDark, 0, 0.045, -0.2));
  const grip = box(0.052, 0.15, 0.072, MAT.grip, 0, -0.095, 0.072);
  grip.rotation.x = -0.24;
  g.add(grip);
  g.add(box(0.062, 0.022, 0.084, MAT.gun, 0, -0.172, 0.087));
  g.add(box(0.012, 0.02, 0.09, MAT.gunDark, 0, -0.045, 0.015));
  g.add(box(0.018, 0.014, 0.018, MAT.gunDark, -0.017, 0.082, 0.085));
  g.add(box(0.018, 0.014, 0.018, MAT.gunDark, 0.017, 0.082, 0.085));
  const frontSight = box(0.008, 0.014, 0.012, MAT.accentWarm, 0, 0.082, -0.125);
  g.add(frontSight);
  g.add(box(0.005, 0.012, 0.11, MAT.gun, -0.032, 0.048, -0.03));
  addGlove(g, 0.0, -0.078, 0.085, -0.24);
  addGlove(g, -0.045, -0.055, 0.02, -0.1, 0.35);
  const armParts = addArm(g, 1);
  const flash = glowSprite('rgba(150,240,255,0.95)', 0.36);
  flash.position.set(0, 0.045, -0.225);
  g.add(flash);
  return {
    group: g, flash, muzzle: new THREE.Vector3(0, 0.045, -0.225),
    pose: POSES[1],
    adsHide: armParts,
  };
}

function makeFist(side, withArm = true) {
  const fist = new THREE.Group();
  const glove = box(0.085, 0.075, 0.13, MAT.fist, 0, 0, 0);
  const knuckle = box(0.075, 0.032, 0.038, MAT.wrap, 0, 0.038, -0.048);
  const thumb = box(0.03, 0.032, 0.06, MAT.fist, -side * 0.048, 0.004, -0.02);
  fist.add(glove, knuckle, thumb);
  for (let i = -1; i <= 1; i++) {
    fist.add(box(0.019, 0.034, 0.052, MAT.wrap, i * 0.026, -0.012, -0.062));
  }
  if (withArm) {
    const forearm = box(0.082, 0.082, 0.22, MAT.glove, 0, -0.125, 0.14);
    forearm.rotation.x = -0.72;
    forearm.rotation.z = side * 0.1;
    const cuff = box(0.094, 0.094, 0.045, MAT.glovePlate, 0, -0.05, 0.03);
    cuff.rotation.x = -0.72;
    const stripe = box(0.012, 0.012, 0.14, MAT.accentWarm, side * 0.044, -0.085, 0.13);
    stripe.rotation.x = -0.72;
    fist.add(forearm, cuff, stripe);
  } else {
    // Compact wrist for the quick-melee overlay so it stays small on screen.
    fist.add(box(0.09, 0.085, 0.05, MAT.glove, 0, -0.005, 0.078));
    fist.add(box(0.094, 0.088, 0.03, MAT.glovePlate, 0, -0.01, 0.1));
    fist.add(box(0.012, 0.012, 0.08, MAT.accentWarm, side * 0.044, -0.02, 0.075));
  }
  fist.scale.setScalar(0.92);
  return fist;
}

function buildFists() {
  const g = new THREE.Group();
  // Mirrored pair: same height, depth, scale and opposite angles.
  const right = makeFist(1);
  right.position.set(0.085, -0.035, -0.1);
  right.rotation.y = -0.12;
  const left = makeFist(-1);
  left.position.set(-0.085, -0.035, -0.1);
  left.rotation.y = 0.12;
  g.add(right, left);
  return { group: g, flash: null, pose: POSES[2] };
}

function buildGrenade() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.082, 16, 12), MAT.grenade);
  body.scale.set(1, 1.12, 1);
  g.add(body);
  g.add(cyl(0.035, 0.04, 0.055, 10, MAT.gunDark, 0, 0.105, 0, 'y'));
  g.add(cyl(0.048, 0.048, 0.014, 12, MAT.gunDark, 0, 0.078, 0, 'y'));
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.084, 0.012, 6, 20), MAT.accentWarm);
  band.rotation.x = Math.PI / 2;
  band.position.y = 0.012;
  g.add(band);
  const lever = box(0.018, 0.014, 0.13, MAT.gunLight, 0.038, 0.1, -0.035);
  lever.rotation.x = -0.18;
  g.add(lever);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.005, 6, 12), MAT.steel);
  ring.position.set(-0.045, 0.112, 0.01);
  ring.rotation.y = Math.PI / 2;
  g.add(ring);
  addGlove(g, 0.0, -0.11, 0.015, 0.1);
  addArm(g, 1);
  g.scale.setScalar(0.52);
  return { group: g, flash: null, pose: POSES[3] };
}

export class ViewModel {
  constructor() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(54, 1, 0.01, 10);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7762, 2.0));
    const key = new THREE.DirectionalLight(0xfff1d6, 2.6);
    key.position.set(-2.2, 3.4, 2.6);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0xcfe6ff, 0.85);
    rim.position.set(2.4, 1.4, -2.2);
    this.scene.add(rim);

    this.root = new THREE.Group();
    this.scene.add(this.root);

    // Slot 0 can be either primary rifle; the rest of the slots are fixed.
    this.primaries = { ar9: buildRifle(), br3: buildBurstRifle() };
    for (const p of Object.values(this.primaries)) {
      p.group.visible = false;
      p.group.position.copy(p.pose.hip);
      p.group.rotation.copy(p.pose.hipRot);
      this.root.add(p.group);
    }
    this.primaryId = 'ar9';
    this.models = [this.primaries.ar9, buildPistol(), buildFists(), buildGrenade()];
    for (let i = 0; i < this.models.length; i++) {
      const m = this.models[i].group;
      m.visible = i === 0;
      m.position.copy(this.models[i].pose.hip);
      m.rotation.copy(this.models[i].pose.hipRot);
      if (i > 0) this.root.add(m);
    }
    // Quick-melee fist (F key) that punches in from the right over any weapon.
    this.quickFist = makeFist(1, false);
    this.quickFist.scale.setScalar(1.1);
    this.quickFist.visible = false;
    this.root.add(this.quickFist);
    this.quickMeleeTime = -1;
    this.slideBlend = 0;

    this.slot = 0;
    this.adsBlend = 0;
    this.raise = 1;
    this.bobPhase = 0;
    this.moveBlend = 0;
    this.swayX = 0; this.swayY = 0;
    this.swayTX = 0; this.swayTY = 0;
    this.kick = 0;
    this.flashTime = 0;
    this.slashTime = -1;
    this.throwTime = -1;
    this.sprintBlend = 0;
    this.reloadBlend = 0;
    this.grenadeCount = 2;
    this.visible = true;
    this.ads = false;
    this.lastSlot = 0;
    this._v = new THREE.Vector3();
    this._e = new THREE.Euler();
  }

  setSize(w, h) {
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setPrimary(primaryId) {
    const id = this.primaries[primaryId] ? primaryId : 'ar9';
    if (id === this.primaryId) return;
    this.primaries[this.primaryId].group.visible = false;
    this.primaryId = id;
    this.models[0] = this.primaries[id];
    const m = this.models[0];
    m.group.visible = this.slot === 0;
    m.flash.material.opacity = 0;
    m.group.position.copy(m.pose.hip);
    m.group.rotation.copy(m.pose.hipRot);
    if (this.slot === 0) this.raise = 0;
  }

  setSlot(slot, instant = false) {
    if (slot === this.slot && !instant) return;
    this.slot = slot;
    for (let i = 0; i < this.models.length; i++) this.models[i].group.visible = i === slot;
    if (!instant) this.raise = 0;
    this.slashTime = -1;
    this.throwTime = -1;
  }

  setGrenadeCount(n) {
    this.grenadeCount = n;
    const model = this.models[3].group;
    // The grenade body is the first child; hide it once the slot is empty.
    if (model.children[0]) model.children[0].visible = n > 0;
    for (let i = 1; i < model.children.length; i++) {
      if (i <= 5) model.children[i].visible = n > 0;
    }
  }

  addSway(dx, dy) {
    this.swayTX = THREE.MathUtils.clamp(this.swayTX - dx * 0.00045, -0.022, 0.022);
    this.swayTY = THREE.MathUtils.clamp(this.swayTY - dy * 0.0004, -0.018, 0.018);
  }

  triggerFire(slot = this.slot) {
    if (slot === 0) this.kick = 1;
    else if (slot === 1) this.kick = 0.85;
    const model = this.models[slot];
    if (model?.flash) {
      model.flash.material.opacity = 1;
      model.flash.scale.setScalar((slot === 0 ? 0.48 : 0.34) * (0.8 + Math.random() * 0.5));
      this.flashTime = 0.045;
    }
  }

  triggerSlash() { this.slashTime = 0; }
  triggerThrow() { this.throwTime = 0; }
  triggerQuickMelee() {
    this.quickMeleeTime = 0;
    this.quickFist.visible = true;
  }

  update(dt, state) {
    this.visible = state.alive;
    this.root.visible = this.visible;
    if (!this.visible) return;

    const slot = state.slot ?? 0;
    if (slot !== this.slot) this.setSlot(slot);
    this.setGrenadeCount(state.grenades ?? 0);

    const speed = Math.min(state.speed || 0, 12);
    const adsTarget = state.ads && slot < 2 ? 1 : 0;
    this.adsBlend += (adsTarget - this.adsBlend) * Math.min(1, dt * 12);
    for (const model of this.models) {
      if (!model.adsHide) continue;
      for (const part of model.adsHide) part.visible = true;
    }
    if (this.models[slot].adsHide && this.adsBlend > 0.55) {
      for (const part of this.models[slot].adsHide) part.visible = false;
    }
    this.ads = this.adsBlend > 0.55;
    this.raise = Math.min(1, this.raise + dt * 8);

    const moveTarget = speed > 0.4 ? Math.min(1, speed / 6.5) : 0;
    this.moveBlend += (moveTarget - this.moveBlend) * Math.min(1, dt * 8);
    this.bobPhase += dt * (4.4 + speed * 1.15);
    const bobScale = (1 - this.adsBlend * 0.72) * this.moveBlend;
    const bobX = Math.sin(this.bobPhase) * 0.013 * bobScale;
    const bobY = -Math.abs(Math.cos(this.bobPhase)) * 0.014 * bobScale + Math.sin(this.bobPhase * 2) * 0.003 * bobScale;

    // Sway follows recent mouse movement and relaxes back to zero.
    this.swayX += (this.swayTX - this.swayX) * Math.min(1, dt * 14);
    this.swayY += (this.swayTY - this.swayY) * Math.min(1, dt * 14);
    this.swayTX *= Math.exp(-9 * dt);
    this.swayTY *= Math.exp(-9 * dt);

    this.kick *= Math.exp(-13 * dt);
    const kickScale = slot === 1 ? 0.9 : 1;
    const recoilZ = this.kick * 0.075 * kickScale;
    const recoilRot = this.kick * 0.045 * kickScale;

    const sprintTarget = state.sprinting ? 1 : 0;
    this.sprintBlend += (sprintTarget - this.sprintBlend) * Math.min(1, dt * 8);
    const sprintY = -0.06 * this.sprintBlend;
    const sprintRotX = 0.12 * this.sprintBlend;
    const sprintRotZ = -0.18 * this.sprintBlend;

    const slideTarget = state.sliding ? 1 : 0;
    this.slideBlend += (slideTarget - this.slideBlend) * Math.min(1, dt * 12);
    const slideY = -0.1 * this.slideBlend;
    const slideRotX = 0.08 * this.slideBlend;
    const slideRotZ = 0.16 * this.slideBlend;

    // Quick-melee punch animation (independent of the equipped weapon).
    let quickPunch = 0;
    if (this.quickMeleeTime >= 0) {
      this.quickMeleeTime += dt;
      const t = Math.min(1, this.quickMeleeTime / 0.26);
      const s = Math.sin(Math.PI * t);
      quickPunch = s;
      this.quickFist.position.set(
        THREE.MathUtils.lerp(0.3, 0.09, s),
        THREE.MathUtils.lerp(-0.24, -0.09, s),
        THREE.MathUtils.lerp(-0.52, -0.8, s),
      );
      this.quickFist.rotation.set(
        THREE.MathUtils.lerp(0.15, -0.08, s),
        THREE.MathUtils.lerp(0.45, 0.12, s),
        THREE.MathUtils.lerp(-0.25, 0, s),
      );
      if (t >= 1) {
        this.quickMeleeTime = -1;
        this.quickFist.visible = false;
      }
    }

    const reload01 = state.reload01 || 0;
    this.reloadBlend = reload01;
    const reloadSwing = Math.sin(Math.PI * reload01);
    const reloadY = -0.13 * reloadSwing;
    const reloadRotZ = 0.55 * reloadSwing;
    const reloadRotX = 0.22 * reloadSwing;

    let slashX = 0, slashRotZ = 0, slashRotY = 0, slashRotX = 0;
    if (this.slashTime >= 0) {
      this.slashTime += dt;
      const t = Math.min(1, this.slashTime / 0.24);
      const s = Math.sin(Math.PI * t);
      slashX = -0.26 * s;
      slashRotZ = -0.9 * s;
      slashRotY = 0.5 * s;
      slashRotX = -0.35 * s;
      if (t >= 1) this.slashTime = -1;
    }
    let throwZ = 0, throwY = 0, throwRotX = 0;
    if (this.throwTime >= 0) {
      this.throwTime += dt;
      const t = Math.min(1, this.throwTime / 0.26);
      const s = Math.sin(Math.PI * t);
      throwZ = -0.16 * s;
      throwY = 0.04 * s;
      throwRotX = -0.5 * s;
      if (t >= 1) this.throwTime = -1;
    }

    const pose = this.models[slot].pose ?? POSES[slot];
    const px = THREE.MathUtils.lerp(pose.hip.x, pose.ads.x, this.adsBlend);
    const py = THREE.MathUtils.lerp(pose.hip.y, pose.ads.y, this.adsBlend);
    const pz = THREE.MathUtils.lerp(pose.hip.z, pose.ads.z, this.adsBlend);

    const m = this.models[slot].group;
    m.position.set(
      px + bobX + this.swayX + slashX,
      py + bobY + this.swayY + sprintY + slideY + reloadY + throwY - quickPunch * 0.05 - (1 - this.raise) * 0.32 + (1 - this.raise) * 0.1,
      pz + recoilZ + throwZ,
    );
    const baseRotX = THREE.MathUtils.lerp(pose.hipRot.x, 0, this.adsBlend);
    const baseRotY = THREE.MathUtils.lerp(pose.hipRot.y, 0, this.adsBlend);
    const baseRotZ = THREE.MathUtils.lerp(pose.hipRot.z, 0, this.adsBlend);
    m.rotation.set(
      baseRotX + recoilRot + sprintRotX + slideRotX + reloadRotX + slashRotX + throwRotX + this.swayY * 0.8,
      baseRotY + this.swayX * 1.3 + slashRotY,
      baseRotZ + sprintRotZ + slideRotZ + reloadRotZ + slashRotZ,
    );

    // muzzle flash fade
    if (this.flashTime > 0) {
      this.flashTime -= dt;
      const model = this.models[this.slot];
      if (model?.flash) model.flash.material.opacity = Math.max(0, this.flashTime / 0.045);
    }
  }

  render(renderer) {
    if (!this.root.visible) return;
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
  }
}