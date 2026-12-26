import * as THREE from 'three';
import {
  BASE_FOV, DEFAULT_SENSITIVITY, EYE_HEIGHT, PLAYER_COLORS, QUICK_MELEE_HOLD, SIM_DT,
} from '/shared/constants.js';
import { COLLIDERS, MAP } from '/shared/map.js';
import { copyBody, makeBody, stepMovement, viewDir } from '/shared/physics.js';
import { WEAPONS, weaponBySlot } from '/shared/weapons.js';
import { Effects } from './effects.js';
import { RemotePlayer } from './playerModel.js';

const nowSeconds = () => performance.now() / 1000;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export class Game {
  constructor({ scene, camera, renderer, ui, audio, viewmodel, network }) {
    this.scene = scene;
    this.camera = camera;
    this.renderer = renderer;
    this.ui = ui;
    this.audio = audio;
    this.vm = viewmodel;
    this.net = network;
    this.effects = new Effects(scene);

    this.active = false;
    this.youId = null;
    this.pointerLocked = false;
    this.latest = null;
    this.me = null;
    this.lastState = null;
    this.lastCountdownSecond = null;

    this.local = makeBody(0, 0, 16.5, 0);
    this.pending = [];
    this.seq = 0;
    this.input = {
      up: false, down: false, left: false, right: false,
      jump: false, sprint: false, aim: false, fire: false,
      trigger: false, reload: false,
      slide: false, quickMelee: false, quickUtility: false,
    };
    this.remotes = new Map();

    this.currentFov = BASE_FOV;
    this.adsBlend = 0;
    this.recoilPitch = 0;
    this.shake = 0;
    this.landDip = 0;
    this.deathBlend = 0;
    this.bobPhase = 0;
    this.stepDist = 0;
    this.localNextFire = 0;
    this.localNextQuickMelee = 0;
    this.localNextQuickUtility = 0;
    this.localNextGrenade = 0;
    this.localQuickUntil = 0;
    this.scopeToggled = false;
    this.slideBlend = 0;
    this.deathKiller = '';
    this.accumulator = 0;
    // Client-side replay of a burst rifle's shots (sound / flash / kick).
    this.localBurstLeft = 0;
    this.localBurstAt = 0;
    this.localBurstWeapon = null;
    this._bound = [];
    this.attachInput();
  }

  attachInput() {
    const onKeyDown = (e) => {
      if (!this.active) return;
      if (e.code === 'Tab') e.preventDefault();
      if (e.code === 'Space') e.preventDefault();
      if (e.repeat) return;
      switch (e.code) {
        case 'KeyW': case 'ArrowUp': this.input.up = true; break;
        case 'KeyS': case 'ArrowDown': this.input.down = true; break;
        case 'KeyA': case 'ArrowLeft': this.input.left = true; break;
        case 'KeyD': case 'ArrowRight': this.input.right = true; break;
        case 'Space':
          this.input.jump = true;
          if (this.local.grounded) this.audio.jump();
          else if ((this.me?.slot === 2 || nowSeconds() < this.localQuickUntil) &&
                   (this.local.airJumps || 0) === 0 && !this.local.prevJump) {
            this.audio.doubleJump();
            this.addShake(0.04);
          }
          break;
        case 'ShiftLeft': case 'ShiftRight': this.input.sprint = true; break;
        case 'KeyR': this.input.reload = true; this.tryReload(); break;
        case 'Digit1': this.requestSlot(0); break;
        case 'Digit2': this.requestSlot(1); break;
        case 'Digit3': this.requestSlot(2); break;
        case 'Digit4': this.requestSlot(3); break;
        case 'KeyE': this.toggleScope(); break;
        case 'KeyC': this.trySlide(); break;
        case 'KeyF': this.input.quickMelee = true; this.predictQuickMelee(); break;
        case 'KeyG': this.input.quickUtility = true; this.predictQuickUtility(); break;
        case 'Tab': this.ui.setScoreboard(true); break;
        default: break;
      }
    };
    const onKeyUp = (e) => {
      if (!this.active) return;
      switch (e.code) {
        case 'KeyW': case 'ArrowUp': this.input.up = false; break;
        case 'KeyS': case 'ArrowDown': this.input.down = false; break;
        case 'KeyA': case 'ArrowLeft': this.input.left = false; break;
        case 'KeyD': case 'ArrowRight': this.input.right = false; break;
        case 'Space': this.input.jump = false; break;
        case 'ShiftLeft': case 'ShiftRight': this.input.sprint = false; break;
        case 'Tab': this.ui.setScoreboard(false); break;
        default: break;
      }
    };
    const onMouseDown = (e) => {
      if (!this.active || !this.pointerLocked) return;
      if (e.button === 0) { this.input.fire = true; this.input.trigger = true; }
      if (e.button === 2) this.input.aim = true;
      e.preventDefault();
    };
    const onMouseUp = (e) => {
      if (!this.active) return;
      if (e.button === 0) this.input.fire = false;
      if (e.button === 2) this.input.aim = false;
    };
    const onMouseMove = (e) => {
      if (!this.active || !this.pointerLocked) return;
      const zoom = this.currentFov / BASE_FOV;
      const sens = DEFAULT_SENSITIVITY * zoom;
      this.local.yaw -= e.movementX * sens;
      this.local.pitch = clamp(this.local.pitch - e.movementY * sens, -1.5, 1.5);
      this.vm.addSway(e.movementX, e.movementY);
    };
    const onWheel = (e) => {
      if (!this.active || !this.pointerLocked) return;
      e.preventDefault();
      const dir = e.deltaY > 0 ? 1 : -1;
      const current = this.me?.slot ?? 0;
      this.requestSlot((current + dir + WEAPONS.length) % WEAPONS.length);
    };
    const onBlur = () => this.clearInput();
    const onContext = (e) => { if (this.active) e.preventDefault(); };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('blur', onBlur);
    window.addEventListener('contextmenu', onContext);
    this._bound.push(
      ['keydown', onKeyDown], ['keyup', onKeyUp], ['mousedown', onMouseDown],
      ['mouseup', onMouseUp], ['mousemove', onMouseMove], ['wheel', onWheel],
      ['blur', onBlur], ['contextmenu', onContext],
    );
  }

  clearInput() {
    this.ui.setScoreboard(false);
    this.input.up = false; this.input.down = false; this.input.left = false; this.input.right = false;
    this.input.jump = false; this.input.sprint = false; this.input.aim = false; this.input.fire = false;
    this.input.trigger = false; this.input.reload = false;
    this.input.slide = false; this.input.quickMelee = false; this.input.quickUtility = false;
  }

  activeSlot() {
    return nowSeconds() < this.localQuickUntil ? 2 : (this.me?.slot ?? 0);
  }

  // Weapon in a slot for the local player's chosen loadout.
  wOf(slot) {
    return weaponBySlot(slot, this.me?.primaryId);
  }

  cancelLocalBurst() {
    this.localBurstLeft = 0;
    this.localBurstWeapon = null;
  }

  toggleScope() {
    if (!this.pointerLocked || !this.active) return;
    const state = this.latest?.state;
    if (!this.me?.alive || (state !== 'live' && state !== 'waiting')) return;
    if (this.activeSlot() >= 2) return; // only guns have a scope
    this.scopeToggled = !this.scopeToggled;
    this.audio.scope(this.scopeToggled);
  }

  trySlide() {
    if (!this.pointerLocked) return;
    const state = this.latest?.state;
    if (!this.me?.alive || (state !== 'live' && state !== 'waiting')) return;
    this.input.slide = true;
    const speed = Math.hypot(this.local.vx, this.local.vz);
    const moving = this.input.up || this.input.down || this.input.left || this.input.right;
    if (this.local.grounded && (this.local.slideCooldown || 0) <= 0 && (speed > 1.5 || moving)) {
      this.audio.slide();
    }
  }

  predictQuickMelee() {
    if (!this.pointerLocked) return;
    const state = this.latest?.state;
    if (!this.me?.alive || (state !== 'live' && state !== 'waiting')) return;
    const now = nowSeconds();
    if (now < this.localNextQuickMelee) return;
    this.localNextQuickMelee = now + 0.65;
    this.cancelLocalBurst();
    if ((this.me?.slot ?? 0) !== 2) {
      // Optimistically show the fists, then let the snapshots drive the swap back.
      this.localQuickUntil = now + QUICK_MELEE_HOLD;
      this.vm.setSlot(2, true);
      this.vm.raise = 1;
    }
    this.vm.triggerSlash();
    this.audio.punchSwing();
  }

  predictQuickUtility() {
    if (!this.pointerLocked) return;
    const state = this.latest?.state;
    if (!this.me?.alive || (state !== 'live' && state !== 'waiting')) return;
    const now = nowSeconds();
    if ((this.me.grenadeCooldown || 0) > 0 || now < this.localNextGrenade) return;
    if (now < this.localNextQuickUtility) return;
    this.localNextQuickUtility = now + 0.9;
    this.localNextGrenade = now + (weaponBySlot(3).cooldown ?? 30);
    this.vm.triggerThrow();
    this.audio.throwGrenade();
  }

  activate(youId) {
    this.active = true;
    this.youId = youId;
    this.latest = null;
    this.me = null;
    this.lastState = null;
    this.pending = [];
    this.seq = 0;
    this.localNextFire = 0;
    this.localNextQuickMelee = 0;
    this.localNextQuickUtility = 0;
    this.localNextGrenade = 0;
    this.slideBlend = 0;
    this.deathKiller = '';
    this.localNextQuickMelee = 0;
    this.localNextQuickUtility = 0;
    this.localNextGrenade = 0;
    this.localQuickUntil = 0;
    this.scopeToggled = false;
    this.slideBlend = 0;
    this.cancelLocalBurst();
    this.effects.clear();
    for (const remote of this.remotes.values()) remote.dispose();
    this.remotes.clear();
    this.clearInput();
  }

  deactivate() {
    this.active = false;
    this.clearInput();
  }

  setPointerLocked(locked) {
    this.pointerLocked = locked;
    if (locked) this.net.sendReady();
    if (!locked) {
      this.scopeToggled = false;
      this.clearInput();
      this.pending = [];
      this.ui.setScoreboard(false);
    }
    this.ui.setPaused(!locked);
  }

  requestSlot(slot) {
    if (!this.active || !this.me?.alive) return;
    if (slot < 0 || slot >= WEAPONS.length) return;
    if (slot === this.me.slot) return;
    this.localQuickUntil = 0;
    this.scopeToggled = false;
    this.cancelLocalBurst();
    this.net.sendSlot(slot);
    this.vm.setSlot(slot);
    this.audio.weaponSwitch();
    this.localNextFire = nowSeconds() + this.wOf(slot).switchTime + 0.04;
  }

  tryReload() {
    const me = this.me;
    if (!me?.alive || (this.latest?.state !== 'live' && this.latest?.state !== 'waiting')) return;
    const w = this.wOf(me.slot);
    if (w.type !== 'gun' || me.ammo >= w.mag || me.reloading || (me.reserve ?? 0) <= 0) return;
    this.cancelLocalBurst();
    this.audio.reloadStart(w.slot === 0);
  }

  gunFireFx(w) {
    this.vm.triggerFire(w.slot);
    this.audio.shoot(w.id, { volume: 0.9 });
    this.recoilPitch += w.kick * 0.55;
    this.addShake(w.slot === 0 ? 0.075 : 0.11);
  }

  // Finishes a burst rifle's remaining shots locally between snapshots.
  updateLocalBurst(now) {
    const me = this.me;
    if (this.localBurstLeft > 0) {
      const w = this.localBurstWeapon;
      const effSlot = now < this.localQuickUntil ? 2 : (me?.slot ?? 0);
      if (!me?.alive || !w || effSlot !== w.slot || me.reloading) {
        this.cancelLocalBurst();
      } else {
        while (this.localBurstLeft > 0 && now >= this.localBurstAt) {
          this.localBurstLeft--;
          this.localBurstAt += w.burstDelay;
          this.gunFireFx(w);
        }
      }
    }
  }

  maybePredictUse(now) {
    const me = this.me;
    if (!me?.alive || (this.latest?.state !== 'live' && this.latest?.state !== 'waiting') || !this.pointerLocked) return;
    const effSlot = now < this.localQuickUntil ? 2 : me.slot;
    const w = this.wOf(effSlot);
    const wants = w.type === 'gun' && w.auto ? this.input.fire : this.input.trigger;
    if (!wants) return;
    if (now < this.localNextFire) return;
    if (me.reloading || me.switchLeft > 0) return;
    if (w.type === 'gun') {
      if (this.localBurstLeft > 0) return; // the rest of the burst is on its own timer
      if (me.ammo <= 0) {
        // Empty magazine: a reload is about to start if any spare rounds are
        // left; otherwise click on an empty chamber.
        if ((me.reserve ?? 0) <= 0 && this.input.trigger) this.audio.dryFire();
        this.localNextFire = now + 0.25;
        return;
      }
      this.gunFireFx(w);
      if (w.burst) {
        this.localBurstWeapon = w;
        this.localBurstLeft = w.burst - 1;
        this.localBurstAt = now + w.burstDelay;
        this.localNextFire = now + w.burstDelay * (w.burst - 1) + w.fireInterval;
      } else {
        this.localNextFire = now + w.fireInterval;
      }
      return;
    }
    if (w.type === 'grenade') {
      if ((me.grenadeCooldown || 0) > 0 || now < this.localNextGrenade) {
        this.localNextFire = now + 0.25;
        return;
      }
    }
    if (w.type === 'melee') {
      this.vm.triggerSlash();
      this.audio.punchSwing();
      this.addShake(0.05);
    } else {
      this.vm.triggerThrow();
      this.audio.throwGrenade();
      this.localNextGrenade = now + (w.cooldown ?? 30);
    }
    this.localNextFire = now + w.fireInterval;
  }

  addShake(amount) {
    this.shake = Math.min(1.4, this.shake + amount);
  }

  spatial(pos) {
    const dx = pos[0] - this.camera.position.x;
    const dy = pos[1] - this.camera.position.y;
    const dz = pos[2] - this.camera.position.z;
    const dist = Math.hypot(dx, dy, dz);
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    const len = Math.hypot(dx, dz) || 1;
    const pan = clamp(((dx * right.x + dz * right.z) / len) * 0.75, -0.85, 0.85);
    const volume = clamp(1.7 / (1 + dist * 0.09), 0.04, 1);
    return { volume, pan };
  }

  muzzleStart(from, to, shooterId) {
    const origin = [from[0], from[1], from[2]];
    const hitDist = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
    if (shooterId === this.youId) {
      const q = this.camera.quaternion;
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
      const ads = this.adsBlend > 0.55;
      const ahead = Math.min(0.62, Math.max(0.04, hitDist - 0.05));
      const lateral = Math.min(1, hitDist / 0.8);
      origin[0] += fwd.x * ahead + right.x * (ads ? 0 : 0.2 * lateral) + up.x * (ads ? -0.015 : -0.14 * lateral);
      origin[1] += fwd.y * ahead + right.y * (ads ? 0 : 0.2 * lateral) + up.y * (ads ? -0.015 : -0.14 * lateral);
      origin[2] += fwd.z * ahead + right.z * (ads ? 0 : 0.2 * lateral) + up.z * (ads ? -0.015 : -0.14 * lateral);
      return origin;
    }
    const p = this.latest?.players.find((x) => x.id === shooterId);
    if (!p) return origin;
    const dir = viewDir(p.yaw, p.pitch);
    const len = Math.hypot(dir[0], dir[2]) || 1;
    const rx = -dir[2] / len;
    const rz = dir[0] / len;
    const ahead = Math.min(0.55, Math.max(0.04, hitDist - 0.05));
    const lateral = Math.min(1, hitDist / 0.8);
    origin[0] += dir[0] * ahead + rx * 0.2 * lateral;
    origin[1] += dir[1] * ahead - 0.14 * lateral;
    origin[2] += dir[2] * ahead + rz * 0.2 * lateral;
    return origin;
  }

  playerInfo(id) {
    const p = this.latest?.players.find((x) => x.id === id);
    return {
      name: p?.name || 'UNKNOWN',
      color: (PLAYER_COLORS[p?.color] || PLAYER_COLORS[0]).hex,
    };
  }

  processEvents(events) {
    for (const e of events) {
      switch (e.type) {
        case 'shot': {
          const mine = e.shooterId === this.youId;
          const info = this.playerInfo(e.shooterId);
          const start = this.muzzleStart(e.from, e.to, e.shooterId);
          this.effects.spawnTracer(start, e.to, mine ? '#c9fbff' : info.color, mine);
          this.effects.muzzleFlash(start, mine ? '#bfefff' : info.color);
          if (!mine) this.audio.shoot(e.weaponId, this.spatial(e.from));
          if (e.hit === 'player') {
            const target = this.playerInfo(e.targetId);
            this.effects.impact(e.to, target.color);
            if (mine) {
              if (e.protected) {
                this.ui.hitmarker('shield');
                this.ui.shieldFlash();
                this.audio.hitmarker('shield');
              } else {
                this.ui.hitmarker(e.headshot ? 'head' : 'body');
                this.audio.hitmarker(e.headshot ? 'head' : 'body');
              }
            }
          } else if (e.hit === 'wall') {
            this.effects.impact(e.to, '#ffd9a0');
          }
          break;
        }
        case 'melee': {
          const mine = e.shooterId === this.youId;
          if (!mine) this.audio.punchSwing();
          if (mine && e.hit) {
            if (e.protected) {
              this.ui.hitmarker('shield');
              this.ui.shieldFlash();
              this.audio.hitmarker('shield');
            } else {
              this.ui.hitmarker(e.headshot ? 'head' : 'body');
              this.audio.punchHit(e.headshot);
            }
          }
          break;
        }
        case 'hurt': {
          if (e.targetId === this.youId) {
            this.ui.damageFlash(0.65 + Math.min(0.5, e.damage / 100));
            this.audio.hurt();
            this.addShake(0.2);
          }
          break;
        }
        case 'kill': {
          const killer = e.killerName || (e.killerId ? this.playerInfo(e.killerId).name : 'SELF');
          const killerColor = e.killerId ? this.playerInfo(e.killerId).color : '#ff5268';
          const mine = e.killerId === this.youId;
          const victimMe = e.victimId === this.youId;
          const weapon = WEAPONS.find((w) => w.id === e.weaponId);
          this.ui.addFeed({
            killer,
            victim: e.victimName || 'OPERATOR',
            weapon: weapon ? (weapon.type === 'grenade' ? 'FRAG' : weapon.short) : 'UNKNOWN',
            headshot: !!e.headshot,
            killerColor,
            mine,
          });
          if (mine) {
            this.ui.showElim(e.victimName || 'TARGET', !!e.headshot);
            this.audio.hitmarker('kill');
            this.addShake(0.12);
          }
          if (victimMe) {
            this.deathKiller = killer;
            this.ui.setDeath({ visible: true, killer, respawn: 3 });
            this.ui.damageFlash(1);
            this.addShake(0.45);
          }
          break;
        }
        case 'throw': {
          if (e.ownerId !== this.youId) this.audio.throwGrenade();
          break;
        }
        case 'bounce': {
          const s = this.spatial(e.pos);
          this.audio.bounce(s.volume * (0.5 + e.strength), s.pan);
          break;
        }
        case 'explode': {
          this.effects.explosion(e.pos);
          const s = this.spatial(e.pos);
          this.audio.explosion(s.volume);
          const dx = e.pos[0] - this.local.x;
          const dy = e.pos[1] - this.local.y;
          const dz = e.pos[2] - this.local.z;
          const dist = Math.hypot(dx, dy, dz);
          this.addShake(clamp(1.8 / (1 + dist * 0.28), 0.08, 1.2));
          if (dist < 9) this.ui.flashScreen();
          break;
        }
        case 'reload': {
          if (e.playerId === this.youId) this.audio.reloadStart(e.slot === 0);
          break;
        }
        case 'reloaded': {
          if (e.playerId === this.youId) this.audio.reloadDone();
          break;
        }
        case 'switch': {
          if (e.playerId !== this.youId) this.audio.weaponSwitch();
          break;
        }
        case 'dryfire': {
          if (e.playerId === this.youId) this.audio.dryFire();
          break;
        }
        case 'protected': {
          if (e.targetId === this.youId) this.ui.shieldFlash();
          break;
        }
        case 'respawn': {
          if (e.playerId === this.youId) {
            this.cancelLocalBurst();
            this.pending = [];
            this.deathKiller = '';
            this.addShake(0.1);
          }
          break;
        }
        case 'roundEnd': {
          this.cancelLocalBurst();
          this.audio.roundEnd(e.winnerId === this.youId);
          break;
        }
        case 'roundStart': {
          this.pending = [];
          this.deathKiller = '';
          this.localNextGrenade = 0;
          this.localNextQuickUtility = 0;
          this.localNextQuickMelee = 0;
          this.localQuickUntil = 0;
          this.scopeToggled = false;
          this.cancelLocalBurst();
          this.audio.roundStart();
          break;
        }
        case 'countdown': {
          this.cancelLocalBurst();
          this.audio.countdown(false);
          break;
        }
        case 'live': {
          this.audio.countdown(true);
          this.ui.clearFeed();
          this.localNextGrenade = 0;
          this.localNextQuickUtility = 0;
          this.localQuickUntil = 0;
          this.scopeToggled = false;
          break;
        }
        case 'matchEnd': {
          this.audio.matchEnd(e.winnerId === this.youId);
          if (e.winnerId === this.youId) this.ui.flashScreen();
          break;
        }
        case 'waiting': {
          this.ui.clearFeed();
          break;
        }
        case 'joined': {
          this.ui.addFeed({ system: true, text: `${e.name} ENTERED THE RELAY` });
          break;
        }
        case 'left': {
          this.ui.addFeed({ system: true, text: `${e.name} LEFT THE RELAY` });
          break;
        }
        default: break;
      }
    }
  }

  copySlideState(me) {
    this.local.sliding = !!me.sliding;
    this.local.slideTime = me.slideTime || 0;
    this.local.slideDirX = me.slideDirX || 0;
    this.local.slideDirZ = me.slideDirZ || 0;
    this.local.slideCooldown = me.slideCooldown || 0;
    this.local.slideBoost = me.slideBoost || 0;
  }

  handleSnapshot(snapshot) {
    if (!this.active) return;
    const recv = nowSeconds();
    this.latest = snapshot;
    const me = snapshot.players.find((p) => p.id === this.youId);
    const prevMe = this.me;
    this.processEvents(snapshot.events || []);

    if (me) {
      const movable = me.alive && (snapshot.state === 'live' || snapshot.state === 'waiting');
      const respawned = prevMe && !prevMe.alive && me.alive;
      const stateChanged = this.lastState !== null && this.lastState !== snapshot.state;
      const firstSnapshot = !prevMe;

      if (!movable || respawned || stateChanged || firstSnapshot) {
        this.local.x = me.x; this.local.y = me.y; this.local.z = me.z;
        this.local.vx = me.vx; this.local.vy = me.vy; this.local.vz = me.vz;
        this.local.grounded = me.grounded;
        this.local.airJumps = me.airJumps || 0;
        this.local.prevJump = !!me.prevJump;
        this.copySlideState(me);
        if (respawned || firstSnapshot || snapshot.state === 'countdown' ||
            (snapshot.state === 'live' && this.lastState === 'roundEnd')) {
          this.local.yaw = me.yaw;
          this.local.pitch = 0;
        }
        this.pending = [];
      } else {
        while (this.pending.length && this.pending[0].seq <= snapshot.ack) this.pending.shift();
        const savedYaw = this.local.yaw;
        const savedPitch = this.local.pitch;
        this.local.x = me.x; this.local.y = me.y; this.local.z = me.z;
        this.local.vx = me.vx; this.local.vy = me.vy; this.local.vz = me.vz;
        this.local.grounded = me.grounded;
        this.local.airJumps = me.airJumps || 0;
        this.local.prevJump = !!me.prevJump;
        this.copySlideState(me);
        this.local.yaw = savedYaw;
        this.local.pitch = savedPitch;
        for (const pending of this.pending) {
          stepMovement(this.local, pending.input, COLLIDERS, SIM_DT, MAP.ramps, MAP.half);
        }
        if (this.pending.length === 0) {
          const err = Math.hypot(this.local.x - me.x, this.local.y - me.y, this.local.z - me.z);
          if (err > 0.25) {
            this.local.x = me.x; this.local.y = me.y; this.local.z = me.z;
            this.local.vx = me.vx; this.local.vy = me.vy; this.local.vz = me.vz;
            this.local.grounded = me.grounded;
            this.local.airJumps = me.airJumps || 0;
            this.local.prevJump = !!me.prevJump;
            this.copySlideState(me);
          }
        }
      }
      this.me = me;
      if (me.primaryId) this.vm.setPrimary(me.primaryId);

      // Countdown ticks.
      if (snapshot.state === 'countdown') {
        const sec = Math.max(1, Math.ceil(snapshot.phaseLeft));
        if (this.lastCountdownSecond !== sec) {
          this.lastCountdownSecond = sec;
          if (this.lastState === 'countdown') this.audio.countdown(false);
        }
      } else {
        this.lastCountdownSecond = null;
      }
    }

    // Remote players.
    const seen = new Set();
    for (const p of snapshot.players) {
      if (p.id === this.youId) continue;
      seen.add(p.id);
      let remote = this.remotes.get(p.id);
      if (!remote) {
        remote = new RemotePlayer(this.scene, { id: p.id, name: p.name, colorIndex: p.color });
        this.remotes.set(p.id, remote);
      }
      remote.push(p, recv);
    }
    for (const [id, remote] of this.remotes) {
      if (!seen.has(id)) {
        remote.dispose();
        this.remotes.delete(id);
      }
    }

    this.effects.syncGrenades(snapshot.grenades || []);
    this.ui.update(snapshot, this.youId);
    this.lastState = snapshot.state;
  }

  fixedStep() {
    if (!this.active || !this.pointerLocked) return;
    const now = nowSeconds();
    const me = this.me;
    const state = this.latest?.state;
    const movable = !!me?.alive && (state === 'live' || state === 'waiting');

    this.seq++;
    const effSlot = now < this.localQuickUntil ? 2 : (me?.slot ?? 0);
    const aiming = this.input.aim || (this.scopeToggled && effSlot < 2);
    const input = {
      seq: this.seq,
      yaw: this.local.yaw,
      pitch: this.local.pitch,
      up: this.input.up,
      down: this.input.down,
      left: this.input.left,
      right: this.input.right,
      jump: this.input.jump,
      sprint: this.input.sprint,
      aim: aiming,
      fire: this.input.fire,
      trigger: this.input.trigger,
      reload: this.input.reload,
      slide: this.input.slide,
      quickMelee: this.input.quickMelee,
      quickUtility: this.input.quickUtility,
      doubleJump: (now < this.localQuickUntil || me?.slot === 2),
      // The server echoes the speed multiplier of the equipped weapon so the
      // local prediction matches (rifles are 10% slower).
      speedMult: me?.speedMult ?? 1,
    };

    if (movable) {
      const result = stepMovement(this.local, input, COLLIDERS, SIM_DT, MAP.ramps, MAP.half);
      this.pending.push({ seq: this.seq, input });
      if (this.pending.length > 30) this.pending.shift();
      if (result.landed) {
        this.audio.land();
        this.landDip = 1;
        this.addShake(0.06);
      }
      const speed = Math.hypot(this.local.vx, this.local.vz);
      if (this.local.grounded && speed > 1.2) {
        this.stepDist += speed * SIM_DT;
        const threshold = this.input.sprint ? 2.65 : 2.15;
        if (this.stepDist >= threshold) {
          this.stepDist = 0;
          this.audio.footstep(!!this.input.sprint);
        }
      } else {
        this.stepDist = Math.min(this.stepDist, 1);
      }
      this.updateLocalBurst(now);
      this.maybePredictUse(now);
    }

    this.net.sendInput(input);
    this.input.trigger = false;
    this.input.reload = false;
    this.input.slide = false;
    this.input.quickMelee = false;
    this.input.quickUtility = false;
  }

  update(dt, elapsed) {
    if (!this.active) return;
    const me = this.me;
    const alive = !!me?.alive;
    const state = this.latest?.state;

    // Fixed-timestep simulation for local prediction.
    this.accumulator += Math.min(dt, 0.1);
    let steps = 0;
    while (this.accumulator >= SIM_DT && steps < 4) {
      this.fixedStep();
      this.accumulator -= SIM_DT;
      steps++;
    }
    if (steps === 4) this.accumulator = 0;

    // Scope can be toggled with E (trackpad friendly) or held with RMB.
    if (this.scopeToggled && (!alive || (me?.slot ?? 0) >= 2 || (state !== 'live' && state !== 'waiting'))) {
      this.scopeToggled = false;
    }
    // Camera feel.
    const adsTarget = (this.input.aim || (this.scopeToggled && (me?.slot ?? 0) < 2)) && alive && ((nowSeconds() < this.localQuickUntil ? 2 : (me?.slot ?? 0)) < 2) ? 1 : 0;
    this.adsBlend += (adsTarget - this.adsBlend) * Math.min(1, dt * 11);
    const nowT = nowSeconds();
    const displaySlot = nowT < this.localQuickUntil ? 2 : (me?.slot ?? 0);
    const sliding = !!me?.sliding && alive;
    this.slideBlend += ((sliding ? 1 : 0) - this.slideBlend) * Math.min(1, dt * 14);
    const w = this.wOf(displaySlot);
    const targetFov = THREE.MathUtils.lerp(BASE_FOV, w.adsFov, this.adsBlend) + this.slideBlend * 3;
    this.currentFov += (targetFov - this.currentFov) * Math.min(1, dt * 13);
    if (Math.abs(this.camera.fov - this.currentFov) > 0.01) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    const speed = Math.hypot(this.local.vx, this.local.vz);
    this.bobPhase += dt * (speed > 0.5 ? 6 + speed * 0.9 : 2);
    const bobAmt = (this.local.grounded ? Math.min(1, speed / 6) : 0) * (1 - this.adsBlend * 0.72);
    const bobY = Math.sin(this.bobPhase * 2) * 0.026 * bobAmt;
    const bobX = Math.cos(this.bobPhase) * 0.016 * bobAmt;
    this.landDip *= Math.exp(-8 * dt);
    this.deathBlend += ((alive ? 0 : 1) - this.deathBlend) * Math.min(1, dt * 4);

    this.shake *= Math.exp(-7 * dt);
    this.recoilPitch *= Math.exp(-11 * dt);
    const shakeYaw = Math.sin(elapsed * 47) * this.shake * 0.012;
    const shakePitch = Math.cos(elapsed * 53) * this.shake * 0.01;
    const shakeRoll = Math.sin(elapsed * 39) * this.shake * 0.018;
    const strafe = (this.input.right ? 1 : 0) - (this.input.left ? 1 : 0);
    const strafeLean = -strafe * 0.012 * Math.min(1, speed / 5) * (1 - this.adsBlend * 0.5);

    this.camera.position.set(
      this.local.x + bobX,
      this.local.y + EYE_HEIGHT + bobY - this.landDip * 0.12 - this.deathBlend * 0.42 - this.slideBlend * 0.52,
      this.local.z,
    );
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.local.yaw + shakeYaw;
    this.camera.rotation.x = this.local.pitch + this.recoilPitch + shakePitch + this.deathBlend * -0.08;
    this.camera.rotation.z = strafeLean + shakeRoll + this.deathBlend * 0.22 + this.slideBlend * 0.11;

    const reloading = !!me?.reloading && me.reloadTotal > 0;
    const reload01 = reloading ? 1 - Math.max(0, me.reloadLeft) / me.reloadTotal : 0;
    this.vm.update(dt, {
      alive,
      slot: displaySlot,
      speed,
      ads: this.adsBlend > 0.55,
      sprinting: !!this.input.sprint && speed > 4.2,
      sliding,
      reload01,
      grenades: me?.grenades ?? 0,
    });

    this.ui.setAds(this.adsBlend > 0.55 && alive);
    const baseGap = displaySlot === 2 ? 3 : 7;
    this.ui.setCrosshairGap((baseGap + Math.min(10, speed * 1.2) * (1 - this.adsBlend)).toFixed(1));

    for (const remote of this.remotes.values()) remote.update(nowSeconds(), dt);
    this.effects.update(dt, elapsed);

    // If dead, make sure the overlay carries the killer name.
    if (!alive && state === 'live' && this.deathKiller) {
      this.ui.setDeath({ visible: true, killer: this.deathKiller, respawn: me?.respawnIn ?? 3 });
    }
    void state;
  }

  render() {
    this.renderer.autoClear = true;
    this.renderer.render(this.scene, this.camera);
    this.renderer.autoClear = false;
    this.vm.render(this.renderer);
    this.renderer.autoClear = true;
  }
}
