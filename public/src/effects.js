import * as THREE from 'three';
import { makeGlowTexture } from './textures.js';

const UP = new THREE.Vector3(0, 1, 0);

function randRange(a, b) { return a + Math.random() * (b - a); }

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.effects = [];
    this.glowTex = makeGlowTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0)');
    this.tracerGeo = new THREE.CylinderGeometry(1, 1, 1, 5, 1, true);
    this.tracerPool = [];
    this.sparkPool = [];
    this.grenades = new Map();
    this._tmpA = new THREE.Vector3();
    this._tmpB = new THREE.Vector3();
  }

  addEffect(effect) {
    this.effects.push(effect);
  }

  // -------------------------------------------------------------- tracers --
  spawnTracer(from, to, colorHex, thin = false) {
    const start = this._tmpA.set(from[0], from[1], from[2]);
    const end = this._tmpB.set(to[0], to[1], to[2]);
    const dir = end.clone().sub(start);
    const len = dir.length();
    if (len < 0.2) return;
    dir.normalize();

    let mesh = this.tracerPool.pop();
    if (!mesh) {
      mesh = new THREE.Mesh(this.tracerGeo, new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0.9, toneMapped: false,
        depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      }));
      mesh.frustumCulled = false;
    }
    mesh.visible = true;
    mesh.position.copy(start).add(end).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(UP, dir);
    const radius = thin ? 0.018 : 0.028;
    mesh.scale.set(radius, len, radius);
    mesh.material.color.set(colorHex || '#ffffff');
    mesh.material.opacity = 0.62;
    this.scene.add(mesh);

    const life = 0.06;
    this.addEffect({
      life, max: life,
      update(dt) {
        mesh.material.opacity = Math.max(0, mesh.material.opacity - dt * 18);
      },
      release: () => {
        this.scene.remove(mesh);
        this.tracerPool.push(mesh);
      },
    });
  }

  acquireSprite(blending = THREE.AdditiveBlending) {
    let sprite = this.sparkPool.pop();
    if (!sprite) {
      sprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map: this.glowTex, transparent: true, depthWrite: false, toneMapped: false,
        blending, color: 0xffffff, opacity: 1,
      }));
      sprite.frustumCulled = false;
    }
    sprite.material.blending = blending;
    sprite.material.color.set(0xffffff);
    sprite.material.opacity = 1;
    sprite.visible = true;
    sprite.scale.set(1, 1, 1);
    this.scene.add(sprite);
    return sprite;
  }

  releaseSprite(sprite) {
    this.scene.remove(sprite);
    sprite.visible = false;
    this.sparkPool.push(sprite);
  }

  muzzleFlash(point, colorHex) {
    const flash = this.acquireSprite();
    flash.position.set(point[0], point[1], point[2]);
    flash.material.color.set(colorHex || '#bfefff');
    flash.scale.setScalar(0.26);
    const life = 0.055;
    this.addEffect({
      life, max: life,
      update(dt) {
        flash.material.opacity = Math.max(0, this.life / this.max);
        flash.scale.setScalar(0.26 + (1 - this.life / this.max) * 0.16);
      },
      release: () => this.releaseSprite(flash),
    });
  }

  // -------------------------------------------------------------- impacts --
  impact(point, colorHex, big = false) {
    const p = new THREE.Vector3(point[0], point[1], point[2]);
    const flash = this.acquireSprite();
    flash.position.copy(p);
    flash.material.color.set(colorHex || '#ffe0ad');
    flash.scale.setScalar(big ? 1.0 : 0.55);

    const sparks = [];
    const count = big ? 10 : 6;
    for (let i = 0; i < count; i++) {
      const s = this.acquireSprite();
      s.position.copy(p);
      s.material.color.set(colorHex || '#ffd9a3');
      s.scale.setScalar(randRange(0.06, 0.14));
      sparks.push({
        sprite: s,
        vel: new THREE.Vector3(randRange(-3, 3), randRange(0.5, 4.2), randRange(-3, 3)),
        life: randRange(0.18, 0.42),
        max: 0.42,
      });
    }

    const life = big ? 0.7 : 0.5;
    this.addEffect({
      life, max: life,
      update(dt) {
        const t = Math.max(0, 1 - this.life / this.max);
        flash.scale.setScalar((big ? 1.0 : 0.55) * (1 - t * 0.4));
        flash.material.opacity = Math.max(0, 1 - t * 2.4);
        for (const spark of sparks) {
          spark.life -= dt;
          if (spark.life <= 0) { spark.sprite.visible = false; continue; }
          spark.sprite.visible = true;
          spark.vel.y -= 11 * dt;
          spark.sprite.position.addScaledVector(spark.vel, dt);
          spark.sprite.material.opacity = Math.min(1, spark.life / 0.25);
          const sc = 0.07 + (spark.life / spark.max) * 0.08;
          spark.sprite.scale.setScalar(sc);
        }
      },
      release: () => {
        this.releaseSprite(flash);
        for (const spark of sparks) this.releaseSprite(spark.sprite);
      },
    });
  }

  // ------------------------------------------------------------ explosion --
  explosion(point) {
    const p = new THREE.Vector3(point[0], point[1], point[2]);
    const group = new THREE.Group();
    group.position.copy(p);
    this.scene.add(group);

    const sphereMat = new THREE.MeshBasicMaterial({
      color: 0xffa64d, transparent: true, opacity: 0.95, toneMapped: false,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), sphereMat);
    sphere.scale.setScalar(0.5);
    group.add(sphere);

    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xfff3d8, transparent: true, opacity: 1, toneMapped: false,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const core = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), coreMat);
    core.scale.setScalar(0.25);
    group.add(core);

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffb96b, transparent: true, opacity: 0.8, toneMapped: false,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(1, 1.1, 48), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = Math.max(0.03, 0.02 - p.y);
    group.add(ring);

    const light = new THREE.PointLight(0xff8a3a, 180, 22, 2);
    light.position.set(0, 0.5, 0);
    group.add(light);

    const sparks = [];
    for (let i = 0; i < 24; i++) {
      const s = this.acquireSprite();
      s.position.copy(p);
      s.material.color.set(i % 3 === 0 ? '#fff2c8' : '#ff9b45');
      s.scale.setScalar(randRange(0.1, 0.26));
      sparks.push({
        sprite: s,
        vel: new THREE.Vector3(randRange(-10, 10), randRange(1, 10), randRange(-10, 10)),
        life: randRange(0.3, 0.85),
        max: 0.85,
      });
    }

    const smokes = [];
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.glowTex, color: 0x252c36, transparent: true, opacity: 0.32,
        depthWrite: false, blending: THREE.NormalBlending, toneMapped: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.position.set(randRange(-0.5, 0.5), randRange(0.2, 1.1), randRange(-0.5, 0.5));
      sprite.scale.setScalar(randRange(1.5, 2.5));
      group.add(sprite);
      smokes.push({ sprite, drift: randRange(0.6, 1.4) });
    }

    const life = 0.9;
    this.addEffect({
      life, max: life,
      update(dt) {
        const t = 1 - this.life / this.max;
        const grow = 0.3 + t * 3.2;
        sphere.scale.setScalar(grow);
        sphereMat.opacity = Math.max(0, 0.95 - t * 1.6);
        core.scale.setScalar(0.25 + t * 1.6);
        coreMat.opacity = Math.max(0, 1 - t * 2.4);
        ring.scale.setScalar(0.25 + t * 3.4);
        ringMat.opacity = Math.max(0, 0.8 - t * 1.4);
        light.intensity = Math.max(0, 180 * (1 - t * 2.2));
        for (const spark of sparks) {
          spark.life -= dt;
          spark.sprite.visible = spark.life > 0;
          if (spark.life <= 0) continue;
          spark.vel.y -= 16 * dt;
          spark.sprite.position.addScaledVector(spark.vel, dt);
          spark.sprite.material.opacity = Math.max(0, spark.life / spark.max);
          spark.sprite.scale.multiplyScalar(0.985);
        }
        for (const s of smokes) {
          s.sprite.scale.addScalar(dt * s.drift * 1.8);
          s.sprite.position.y += dt * s.drift * 0.6;
          s.sprite.material.opacity = Math.max(0, 0.32 * (1 - t * 1.1));
        }
      },
      release: () => {
        this.scene.remove(group);
        sphere.geometry.dispose(); core.geometry.dispose(); ring.geometry.dispose();
        sphereMat.dispose(); coreMat.dispose(); ringMat.dispose();
        light.dispose();
        for (const spark of sparks) this.releaseSprite(spark.sprite);
        for (const s of smokes) s.sprite.material.dispose();
      },
    });
  }

  // ------------------------------------------------------------- grenades --
  createGrenadeMesh() {
    const group = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0x34452f, roughness: 0.55, metalness: 0.45 }),
    );
    body.castShadow = true;
    group.add(body);
    const band = new THREE.Mesh(
      new THREE.TorusGeometry(0.145, 0.018, 6, 18),
      new THREE.MeshBasicMaterial({ color: 0xff7a3a, toneMapped: false }),
    );
    band.rotation.x = Math.PI / 2;
    group.add(band);
    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.04, 0.06, 8),
      new THREE.MeshStandardMaterial({ color: 0x1c2530, roughness: 0.4, metalness: 0.7 }),
    );
    cap.position.y = 0.15;
    group.add(cap);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.glowTex, color: 0xff7a3a, transparent: true, opacity: 0.55,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    }));
    glow.scale.setScalar(0.6);
    group.add(glow);
    this.scene.add(group);
    return { group, band, glow, target: new THREE.Vector3() };
  }

  syncGrenades(list) {
    const seen = new Set();
    for (const g of list) {
      seen.add(g.id);
      let obj = this.grenades.get(g.id);
      if (!obj) {
        obj = this.createGrenadeMesh();
        obj.group.position.set(g.x, g.y, g.z);
        obj.target.set(g.x, g.y, g.z);
        this.grenades.set(g.id, obj);
      }
      obj.target.set(g.x, g.y, g.z);
    }
    for (const [id, obj] of this.grenades) {
      if (!seen.has(id)) {
        this.scene.remove(obj.group);
        obj.group.traverse((o) => {
          if (o.geometry) o.geometry.dispose();
          if (o.material) o.material.dispose();
        });
        this.grenades.delete(id);
      }
    }
  }

  clearGrenades() {
    this.syncGrenades([]);
  }

  // --------------------------------------------------------------- update --
  update(dt, time) {
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const fx = this.effects[i];
      fx.life -= dt;
      fx.update(dt);
      if (fx.life <= 0) {
        fx.release();
        this.effects.splice(i, 1);
      }
    }
    const k = 1 - Math.exp(-22 * dt);
    for (const obj of this.grenades.values()) {
      obj.group.position.lerp(obj.target, k);
      obj.group.rotation.x += dt * 7;
      obj.group.rotation.z += dt * 5;
      const pulse = 0.5 + 0.5 * Math.sin(time * 16);
      obj.glow.material.opacity = 0.35 + pulse * 0.45;
      obj.glow.scale.setScalar(0.5 + pulse * 0.35);
      obj.band.material.color.setHex(pulse > 0.5 ? 0xffb066 : 0xff5a32);
    }
  }

  clear() {
    for (const fx of this.effects) fx.release();
    this.effects.length = 0;
    this.clearGrenades();
  }
}