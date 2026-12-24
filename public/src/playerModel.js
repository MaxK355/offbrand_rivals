import * as THREE from 'three';
import { MAX_HEALTH, PLAYER_COLORS } from '/shared/constants.js';

const INTERP_DELAY = 0.09;

function lerp(a, b, t) { return a + (b - a) * t; }
function lerpAngle(a, b, t) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

function makeNameTag(name, colorHex) {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.9, 0.725, 1);
  sprite.position.y = 2.34;

  function draw(health) {
    ctx.clearRect(0, 0, 512, 128);
    // background pill
    const r = 20;
    ctx.beginPath();
    ctx.moveTo(r + 12, 8);
    ctx.lineTo(512 - r - 12, 8);
    ctx.quadraticCurveTo(504, 8, 504, 8 + r);
    ctx.lineTo(504, 90 - r);
    ctx.quadraticCurveTo(504, 90, 504 - r, 90);
    ctx.lineTo(8 + r, 90);
    ctx.quadraticCurveTo(8, 90, 8, 90 - r);
    ctx.lineTo(8, 8 + r);
    ctx.quadraticCurveTo(8, 8, 8 + r, 8);
    ctx.closePath();
    ctx.fillStyle = 'rgba(5, 11, 19, 0.8)';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = colorHex;
    ctx.globalAlpha = 0.75;
    ctx.stroke();
    ctx.globalAlpha = 1;

    // name
    ctx.font = '700 46px "Avenir Next Condensed", "Arial Narrow", "Helvetica Neue", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f2fbff';
    ctx.fillText(String(name).toUpperCase().slice(0, 14), 256, 48, 448);

    // health bar
    const bx = 42, by = 100, bw = 428, bh = 12;
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(bx, by, bw, bh);
    const pct = Math.max(0, Math.min(1, health / MAX_HEALTH));
    ctx.fillStyle = pct > 0.55 ? colorHex : pct > 0.28 ? '#ffad5a' : '#ff5268';
    ctx.fillRect(bx, by, bw * pct, bh);
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.fillRect(bx, by, bw * pct, 3);
    tex.needsUpdate = true;
  }
  draw(100);
  return { sprite, draw };
}

function box(w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

export class RemotePlayer {
  constructor(scene, { id, name, colorIndex }) {
    this.id = id;
    this.scene = scene;
    this.samples = [];
    this.current = null;
    this.phase = 0;
    this.moveBlend = 0;
    this.lastHealth = -1;
    this.lastName = null;
    this.lastProtected = null;
    this.lastSlot = -1;
    this.lastGun = -1;

    const colorHex = (PLAYER_COLORS[colorIndex] || PLAYER_COLORS[0]).hex;
    this.colorHex = colorHex;
    const color = new THREE.Color(colorHex);

    this.root = new THREE.Group();
    this.root.rotation.order = 'YXZ';
    this.root.visible = false;
    scene.add(this.root);

    const armorMat = new THREE.MeshStandardMaterial({ color: 0x1c2836, roughness: 0.48, metalness: 0.55 });
    const armorDark = new THREE.MeshStandardMaterial({ color: 0x0e1622, roughness: 0.55, metalness: 0.6 });
    const accentMat = new THREE.MeshStandardMaterial({ color, roughness: 0.38, metalness: 0.45, emissive: color.clone().multiplyScalar(0.14) });
    const visorMat = new THREE.MeshBasicMaterial({ color: color.clone().offsetHSL(0, 0, 0.18), toneMapped: false });
    const gunMat = new THREE.MeshStandardMaterial({ color: 0xd89a52, roughness: 0.6, metalness: 0.18 });
    const bladeMat = new THREE.MeshStandardMaterial({ color: 0xc7d6e2, roughness: 0.25, metalness: 0.9 });

    // ---- legs (pivot at the hips so they can swing) ----
    this.legL = new THREE.Group(); this.legL.position.set(-0.16, 0.93, 0);
    this.legR = new THREE.Group(); this.legR.position.set(0.16, 0.93, 0);
    for (const [leg, side] of [[this.legL, -1], [this.legR, 1]]) {
      const thigh = box(0.2, 0.5, 0.24, armorMat, 0, -0.25, 0);
      const shin = box(0.17, 0.42, 0.2, armorDark, 0, -0.64, 0.01);
      const knee = box(0.21, 0.15, 0.1, accentMat, 0, -0.47, -0.12);
      const boot = box(0.22, 0.15, 0.34, armorDark, 0, -0.855, -0.05);
      leg.add(thigh, shin, knee, boot);
      this.root.add(leg);
      void side;
    }

    // ---- torso ----
    this.torso = new THREE.Group();
    this.root.add(this.torso);
    this.torso.add(box(0.42, 0.22, 0.3, armorDark, 0, 0.99, 0));
    this.torso.add(box(0.6, 0.58, 0.34, armorMat, 0, 1.36, 0));
    this.torso.add(box(0.46, 0.28, 0.08, accentMat, 0, 1.43, -0.19));   // chest plate
    this.torso.add(box(0.34, 0.08, 0.03, visorMat, 0, 1.36, -0.235));  // chest light
    this.torso.add(box(0.24, 0.18, 0.32, accentMat, -0.4, 1.57, 0));    // shoulder pads
    this.torso.add(box(0.24, 0.18, 0.32, accentMat, 0.4, 1.57, 0));
    this.torso.add(box(0.38, 0.44, 0.2, armorDark, 0, 1.37, 0.25));     // backpack
    this.torso.add(box(0.16, 0.3, 0.03, visorMat, 0, 1.4, 0.365));      // back spine light
    // simple arms reaching to the weapon
    const armR = box(0.15, 0.15, 0.46, armorDark, 0.32, 1.34, -0.25);
    armR.rotation.x = -0.3;
    const armL = box(0.14, 0.14, 0.48, armorDark, -0.16, 1.26, -0.3);
    armL.rotation.x = -0.5; armL.rotation.y = 0.32;
    this.torso.add(armR, armL);

    // ---- head ----
    this.head = new THREE.Group();
    this.head.position.set(0, 1.7, 0);
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.215, 18, 14), armorMat);
    helmet.scale.set(1, 0.95, 1.04);
    helmet.position.y = 0.07;
    helmet.castShadow = true;
    this.head.add(helmet);
    this.head.add(box(0.32, 0.085, 0.08, visorMat, 0, 0.085, -0.175));  // visor
    this.head.add(box(0.08, 0.16, 0.2, armorDark, -0.215, 0.06, 0.01)); // ear modules
    this.head.add(box(0.08, 0.16, 0.2, armorDark, 0.215, 0.06, 0.01));
    this.head.add(box(0.05, 0.1, 0.26, accentMat, 0, 0.27, 0.02));      // crest
    this.torso.add(this.head);

    // ---- weapons (toggled by active slot) ----
    this.gunRig = new THREE.Group();
    this.gunRig.position.set(0.24, 1.34, -0.42);
    this.torso.add(this.gunRig);
    const guns = [];
    // rifle
    const rifle = new THREE.Group();
    rifle.add(box(0.08, 0.11, 0.5, gunMat, 0, 0, 0));
    rifle.add(box(0.05, 0.08, 0.22, gunMat, 0, 0.03, 0.33));
    rifle.add(box(0.06, 0.16, 0.1, armorDark, 0, -0.11, 0.04));
    rifle.add(box(0.05, 0.14, 0.08, gunMat, 0, -0.1, -0.08));
    const rBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.26, 8), gunMat);
    rBarrel.rotation.x = Math.PI / 2; rBarrel.position.set(0, 0.02, -0.38);
    rifle.add(rBarrel);
    rifle.add(box(0.085, 0.03, 0.14, visorMat, 0, 0.035, -0.12));
    guns.push(rifle);
    // sidearm
    const pistol = new THREE.Group();
    pistol.add(box(0.06, 0.09, 0.26, gunMat, 0, 0.02, -0.04));
    const grip = box(0.055, 0.16, 0.07, armorDark, 0, -0.08, 0.05);
    grip.rotation.x = -0.18;
    pistol.add(grip);
    pistol.position.set(0.0, 0.02, 0.1);
    guns.push(pistol);
    // knife
    const knife = new THREE.Group();
    const handle = box(0.045, 0.055, 0.15, armorDark, 0, 0, 0.06);
    const blade = box(0.016, 0.07, 0.34, bladeMat, 0, 0.005, -0.18);
    blade.rotation.x = 0.04;
    knife.add(handle, blade);
    knife.position.set(0, 0.02, 0.04);
    knife.rotation.set(0.4, 0.35, -0.3);
    guns.push(knife);
    // grenade
    const grenade = new THREE.Group();
    const gBody = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), new THREE.MeshStandardMaterial({ color: 0x334233, roughness: 0.6, metalness: 0.4 }));
    gBody.castShadow = true;
    grenade.add(gBody);
    grenade.add(box(0.035, 0.05, 0.035, bladeMat, 0, 0.09, 0));
    grenade.position.set(0.02, -0.02, 0.08);
    guns.push(grenade);
    // burst rifle (slot 0 when the BR-3 loadout is chosen): matte black, long
    // thin barrel, carry handle and a tall front sight.
    const brMat = new THREE.MeshStandardMaterial({ color: 0x1f2228, roughness: 0.55, metalness: 0.4 });
    const burst = new THREE.Group();
    burst.add(box(0.07, 0.1, 0.44, brMat, 0, 0, 0));
    burst.add(box(0.045, 0.09, 0.24, brMat, 0, 0.12, 0.05));
    burst.add(box(0.05, 0.14, 0.085, brMat, 0, -0.115, -0.02));
    burst.add(box(0.05, 0.13, 0.08, brMat, 0, -0.095, -0.09));
    const bBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.44, 8), brMat);
    bBarrel.rotation.x = Math.PI / 2; bBarrel.position.set(0, 0.022, -0.5);
    burst.add(bBarrel);
    const bSight = box(0.02, 0.09, 0.05, brMat, 0, 0.085, -0.4);
    burst.add(bSight);
    burst.add(box(0.05, 0.095, 0.2, brMat, 0, -0.01, 0.32));
    guns.push(burst);
    for (const g of guns) { g.visible = false; this.gunRig.add(g); }
    this.guns = guns;

    // Fists replace the weapon rig when the melee slot is active.
    this.fists = new THREE.Group();
    for (const side of [-1, 1]) {
      const arm = box(0.1, 0.1, 0.28, armorDark, side * 0.32, 1.25, -0.26);
      arm.rotation.x = -0.45;
      const fist = box(0.11, 0.1, 0.16, armorDark, side * 0.33, 1.31, -0.42);
      const knuckle = box(0.09, 0.04, 0.05, accentMat, side * 0.33, 1.35, -0.49);
      this.fists.add(arm, fist, knuckle);
    }
    this.fists.visible = false;
    this.torso.add(this.fists);

    // spawn shield bubble
    const shieldMat = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.3, wireframe: true, depthWrite: false, toneMapped: false,
      blending: THREE.AdditiveBlending,
    });
    this.shield = new THREE.Mesh(new THREE.IcosahedronGeometry(0.95, 1), shieldMat);
    this.shield.position.y = 1.05;
    this.shield.visible = false;
    this.root.add(this.shield);

    // name tag
    this.tag = makeNameTag(name, colorHex);
    this.lastName = name;
    this.root.add(this.tag.sprite);
  }

  push(snapshot, t) {
    const prev = this.samples[this.samples.length - 1];
    if (prev) {
      const jump = Math.hypot(snapshot.x - prev.x, snapshot.z - prev.z, snapshot.y - prev.y);
      // Teleport (respawn / round reset) or long network gap: start fresh.
      if (jump > 3.2 || t - prev.t > 0.6) this.samples = [];
    }
    const sample = {
      t,
      x: snapshot.x, y: snapshot.y, z: snapshot.z,
      yaw: snapshot.yaw, pitch: snapshot.pitch,
      health: snapshot.health, protected: !!snapshot.protected,
      slot: snapshot.slot, alive: snapshot.alive, primaryId: snapshot.primaryId,
    };
    this.samples.push(sample);
    if (this.samples.length > 24) this.samples.shift();
    if (!this.current) this.current = { ...sample };
    if (snapshot.health !== this.lastHealth) {
      this.lastHealth = snapshot.health;
      this.tag.draw(snapshot.health);
    }
  }

  sampleAt(t) {
    const s = this.samples;
    if (s.length === 0) return null;
    if (s.length === 1 || t <= s[0].t) return s[0];
    const last = s[s.length - 1];
    if (t >= last.t) return last;
    for (let i = s.length - 1; i > 0; i--) {
      const b = s[i], a = s[i - 1];
      if (t >= a.t && t <= b.t) {
        const f = (t - a.t) / Math.max(1e-5, b.t - a.t);
        return {
          t, alive: b.alive, slot: b.slot, primaryId: b.primaryId, health: b.health, protected: b.protected,
          x: lerp(a.x, b.x, f), y: lerp(a.y, b.y, f), z: lerp(a.z, b.z, f),
          yaw: lerpAngle(a.yaw, b.yaw, f), pitch: lerp(a.pitch, b.pitch, f),
        };
      }
    }
    return last;
  }

  update(now, dt) {
    const cur = this.sampleAt(now - INTERP_DELAY);
    if (!cur) return;
    const prev = this.current;
    const alive = cur.alive;
    this.root.visible = alive;
    if (!alive) { this.current = cur; return; }

    // snap if we've been hidden or jumped
    const dx = cur.x - prev.x, dz = cur.z - prev.z;
    const moved = Math.hypot(dx, dz);
    if (!this.wasAlive || moved > 3) {
      this.phase = 0; this.moveBlend = 0;
    }
    this.wasAlive = true;

    this.root.position.set(cur.x, cur.y, cur.z);
    this.root.rotation.y = cur.yaw;
    this.head.rotation.x = cur.pitch * 0.7;

    // Slot 0 shows the BR-3 model (index 4) when that primary is equipped.
    const gunIndex = cur.slot === 0 && cur.primaryId === 'br3' ? 4 : cur.slot;
    if (cur.slot !== this.lastSlot || gunIndex !== this.lastGun) {
      this.lastSlot = cur.slot;
      this.lastGun = gunIndex;
      for (let i = 0; i < this.guns.length; i++) this.guns[i].visible = i === gunIndex;
      this.gunRig.visible = cur.slot !== 2;
      this.fists.visible = cur.slot === 2;
    }
    if (cur.protected !== this.lastProtected) {
      this.lastProtected = cur.protected;
      this.shield.visible = cur.protected;
    }

    const speed = dt > 1e-4 ? Math.min(moved / dt, 12) : 0;
    const targetBlend = Math.min(1, speed / 4.5);
    this.moveBlend = lerp(this.moveBlend, targetBlend, Math.min(1, dt * 10));
    this.phase += speed * dt * 2.2;
    const swing = Math.sin(this.phase) * 0.55 * this.moveBlend;
    this.legL.rotation.x = swing;
    this.legR.rotation.x = -swing;
    this.torso.position.y = Math.abs(Math.sin(this.phase * 2)) * 0.025 * this.moveBlend;
    this.torso.rotation.z = Math.sin(this.phase) * 0.025 * this.moveBlend;
    if (this.shield.visible) {
      this.shield.rotation.y += dt * 0.9;
      this.shield.rotation.x += dt * 0.4;
    }
    if (prev) { /* keep reference for future extensions */ }
    this.current = cur;
  }

  dispose() {
    this.scene.remove(this.root);
    this.root.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        if (obj.material.map) obj.material.map.dispose();
        obj.material.dispose();
      }
    });
  }
}