import {
  COUNTDOWN_TIME, END_TIME, GRENADE_COOLDOWN, KILL_TARGET, MAX_HEALTH, MAX_PLAYERS, QUICK_MELEE_HOLD,
  PLAYER_COLORS, RESPAWN_TIME, ROUND_END_TIME, ROUND_TIME, SIM_DT, SPAWN_PROTECTION, TICK_RATE,
} from '../shared/constants.js';
import { COLLIDERS, MAP, RAY_COLLIDERS } from '../shared/map.js';
import {
  bodyHitbox, eyePosition, headHitbox, pointInAABB, rayAABB,
  rayWorld, stepGrenade, stepMovement, viewDir,
} from '../shared/physics.js';
import { DEFAULT_PRIMARY, isPrimaryId, WEAPONS, damageAtDistance, weaponBySlot } from '../shared/weapons.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const round = (v, digits = 3) => {
  const m = 10 ** digits;
  return Math.round(v * m) / m;
};
const dist2D = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// Slot 0 holds whichever primary the player chose; the rest are fixed.
function slotWeapons(primaryId) {
  return [weaponBySlot(0, primaryId), ...WEAPONS.slice(1)];
}

export function initialAmmo(primaryId = null) {
  return slotWeapons(primaryId).map((w) => (w.type === 'gun' ? w.mag : 0));
}

export function initialReserve(primaryId = null) {
  return slotWeapons(primaryId).map((w) => (w.type === 'gun' ? w.reserve : 0));
}

export function freshColorIndex(room) {
  const used = new Set([...room.players.values()].map((p) => p.colorIndex));
  for (let i = 0; i < PLAYER_COLORS.length; i++) if (!used.has(i)) return i;
  return 0;
}

export class Room {
  constructor(code, { isPublic = false, rng = Math.random } = {}) {
    this.code = code;
    this.isPublic = isPublic;
    this.rng = rng;
    this.players = new Map();
    this.state = 'waiting';
    this.phaseEndsAt = 0;
    this.winnerId = null;
    this.roundWinnerId = null;
    this.roundNumber = 0;
    this.roundEndsAt = 0;
    this.roundEndReason = null;
    this.roundTiebreak = false;
    this.matchId = 0;
    this.grenades = [];
    this.nextGrenadeId = 1;
    this.events = [];
    this.spawnCursor = 0;
    this.tickCount = 0;
    this.createdAt = Date.now() / 1000;
  }

  // ---------------------------------------------------------------- players

  makePlayer(id, name, now, colorIndex, { primary: primaryId = DEFAULT_PRIMARY } = {}) {
    const primary = isPrimaryId(primaryId) ? primaryId : DEFAULT_PRIMARY;
    const p = {
      primary,
      burstLeft: 0, nextBurstShotAt: 0, aiming: false,
      id,
      name,
      colorIndex,
      x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, grounded: true,
      alive: true, health: MAX_HEALTH, slot: 0, ammo: initialAmmo(primary), reserve: initialReserve(primary), grenades: 2,
      kills: 0, deaths: 0,
      respawnAt: 0, invulnUntil: Infinity, engaged: false, airJumps: 0, prevJump: false,
      sliding: false, slideTime: 0, slideDirX: 0, slideDirZ: 0, slideCooldown: 0, slideBoost: 0,
      nextFireAt: 0, switchEndAt: 0, reloadEndAt: 0, reloadTotal: 0,
      nextQuickMeleeAt: 0, nextQuickUtilityAt: 0, nextGrenadeAt: 0,
      quickReturnSlot: null, quickMeleeEndAt: 0,
      prevSlide: false, prevQuickMelee: false, prevQuickUtility: false,
      lastSeq: 0, prevTrigger: false,
      tokens: 20, tokenRefillAt: now,
      joinedAt: now,
    };
    const spawn = this.chooseSpawn(p, false);
    this.placeAtSpawn(p, spawn);
    return p;
  }

  addPlayer(id, name, now, options = {}) {
    if (this.players.size >= MAX_PLAYERS) return null;
    const colorIndex = freshColorIndex(this);
    const player = this.makePlayer(id, name, now, colorIndex, options);
    this.players.set(id, player);
    this.events.push({ type: 'joined', playerId: id, name: player.name });

    if (this.state === 'waiting' && this.players.size >= 2) {
      this.startCountdown(now);
    }
    return player;
  }

  setReady(player, now) {
    if (!player || player.engaged) return;
    player.engaged = true;
    if (player.alive) player.invulnUntil = now + SPAWN_PROTECTION;
  }

  removePlayer(id, now) {
    const player = this.players.get(id);
    if (!player) return;
    this.players.delete(id);
    this.events.push({ type: 'left', playerId: id, name: player.name });
    if (this.players.size === 0) return;

    if ((this.state === 'live' || this.state === 'countdown' || this.state === 'roundEnd') && this.players.size < 2) {
      this.toWaiting(now);
    }
  }

  chooseSpawn(player, avoidEnemies = true) {
    const spawns = MAP.spawns;
    const others = [...this.players.values()].filter((p) => p !== player && p.alive);
    if (!avoidEnemies || others.length === 0) {
      const idx = this.spawnCursor % spawns.length;
      this.spawnCursor++;
      return spawns[idx];
    }
    let best = [];
    let bestScore = -Infinity;
    for (const s of spawns) {
      let minDist = Infinity;
      for (const o of others) minDist = Math.min(minDist, dist2D(s, o));
      if (minDist > bestScore + 0.5) { bestScore = minDist; best = [s]; }
      else if (Math.abs(minDist - bestScore) <= 0.5) best.push(s);
    }
    return best[Math.floor(this.rng() * best.length) % best.length];
  }

  weaponOf(player) {
    return weaponBySlot(player.slot, player.primary);
  }

  cancelBurst(p) {
    p.burstLeft = 0;
    p.nextBurstShotAt = 0;
  }

  placeAtSpawn(p, spawn) {
    p.x = spawn.x; p.y = 0; p.z = spawn.z;
    p.vx = 0; p.vy = 0; p.vz = 0;
    p.yaw = spawn.yaw; p.pitch = 0; p.grounded = true;
    p.airJumps = 0; p.prevJump = false;
    p.sliding = false; p.slideTime = 0; p.slideDirX = 0; p.slideDirZ = 0; p.slideCooldown = 0; p.slideBoost = 0;
  }

  resetPlayerLoadout(p, { slot = 0, refillGrenades = true } = {}) {
    p.slot = slot;
    p.ammo = initialAmmo(p.primary);
    p.reserve = initialReserve(p.primary);
    this.cancelBurst(p);
    if (refillGrenades) p.grenades = weaponBySlot(3).maxCarry;
    p.reloadEndAt = 0;
    p.reloadTotal = 0;
    p.switchEndAt = 0;
    p.nextFireAt = 0;
    p.nextQuickMeleeAt = 0;
    p.nextQuickUtilityAt = 0;
    p.nextGrenadeAt = 0;
    p.quickReturnSlot = null;
    p.quickMeleeEndAt = 0;
  }

  respawn(p, now) {
    this.placeAtSpawn(p, this.chooseSpawn(p, true));
    p.alive = true;
    p.health = MAX_HEALTH;
    p.invulnUntil = p.engaged ? now + SPAWN_PROTECTION : Infinity;
    this.resetPlayerLoadout(p);
    this.events.push({ type: 'respawn', playerId: p.id, pos: [p.x, p.y, p.z] });
  }

  // ---------------------------------------------------------------- phases

  startCountdown(now) {
    this.state = 'countdown';
    this.phaseEndsAt = now + COUNTDOWN_TIME;
    this.winnerId = null;
    this.roundWinnerId = null;
    this.roundNumber = 1;
    this.roundEndsAt = 0;
    this.roundEndReason = null;
    this.roundTiebreak = false;
    this.matchId++;
    this.grenades = [];
    const list = [...this.players.values()];
    list.forEach((p, i) => {
      const spawn = MAP.spawns[i % MAP.spawns.length];
      this.placeAtSpawn(p, spawn);
      p.alive = true;
      p.health = MAX_HEALTH;
      p.kills = 0;
      p.deaths = 0;
      p.respawnAt = 0;
      p.invulnUntil = p.engaged ? 0 : Infinity;
      this.resetPlayerLoadout(p);
    });
    this.events.push({ type: 'countdown' });
  }

  beginLive(now) {
    this.state = 'live';
    this.phaseEndsAt = 0;
    this.roundEndsAt = now + ROUND_TIME;
    this.roundWinnerId = null;
    this.roundEndReason = null;
    this.roundTiebreak = false;
    for (const p of this.players.values()) { p.nextFireAt = 0; this.cancelBurst(p); }
    this.events.push({ type: 'live', roundNumber: this.roundNumber });
  }

  // An elimination ends the round. Both players stay frozen briefly, then the
  // next round starts with everyone back on their spawn point.
  beginRoundEnd(winnerId, now, { reason = 'elimination', tiebreak = false } = {}) {
    if (this.state !== 'live') return;
    this.state = 'roundEnd';
    this.roundWinnerId = winnerId ?? null;
    this.roundEndReason = reason;
    this.roundTiebreak = !!tiebreak;
    this.roundEndsAt = 0;
    this.phaseEndsAt = now + ROUND_END_TIME;
    this.grenades = [];
    for (const p of this.players.values()) {
      p.reloadEndAt = 0;
      p.reloadTotal = 0;
      this.cancelBurst(p);
    }
    this.events.push({
      type: 'roundEnd', winnerId: this.roundWinnerId, roundNumber: this.roundNumber,
      reason: this.roundEndReason, tiebreak: this.roundTiebreak,
    });
  }

  // Called when the 90-second round clock runs out with nobody eliminated.
  // More health wins; a tie is decided randomly between the players.
  resolveTimeoutRound(now) {
    if (this.state !== 'live') return;
    const list = [...this.players.values()];
    if (list.length < 2) { this.toWaiting(now); return; }
    const alive = list.filter((p) => p.alive);
    let winner = null;
    let tiebreak = false;
    if (alive.length === 1) {
      winner = alive[0];
    } else if (alive.length === 0) {
      winner = list[Math.floor(this.rng() * list.length) % list.length];
      tiebreak = true;
    } else {
      const [a, b] = alive;
      if (a.health > b.health) winner = a;
      else if (b.health > a.health) winner = b;
      else { winner = this.rng() < 0.5 ? a : b; tiebreak = true; }
    }
    if (!winner) return;
    winner.kills++;
    this.events.push({
      type: 'roundTimeout', winnerId: winner.id, roundNumber: this.roundNumber, tiebreak,
      healths: Object.fromEntries(list.map((p) => [p.id, p.health])),
    });
    if (winner.kills >= KILL_TARGET) this.endMatch(winner.id, now);
    else this.beginRoundEnd(winner.id, now, { reason: 'time', tiebreak });
  }

  startRound(now) {
    if (this.state !== 'roundEnd') return;
    this.roundNumber++;
    this.roundWinnerId = null;
    this.roundEndReason = null;
    this.roundTiebreak = false;
    this.phaseEndsAt = 0;
    this.roundEndsAt = now + ROUND_TIME;
    this.grenades = [];
    const list = [...this.players.values()];
    list.forEach((p, i) => {
      this.placeAtSpawn(p, MAP.spawns[i % MAP.spawns.length]);
      p.alive = true;
      p.health = MAX_HEALTH;
      p.respawnAt = 0;
      p.invulnUntil = p.engaged ? 0 : Infinity;
      this.resetPlayerLoadout(p);
    });
    this.state = 'live';
    this.events.push({ type: 'roundStart', roundNumber: this.roundNumber, roundTimeLeft: ROUND_TIME });
  }

  endMatch(winnerId, now) {
    if (this.state !== 'live') return;
    this.state = 'ended';
    this.winnerId = winnerId ?? null;
    this.roundWinnerId = null;
    this.roundEndsAt = 0;
    this.roundEndReason = null;
    this.roundTiebreak = false;
    this.phaseEndsAt = now + END_TIME;
    this.grenades = [];
    for (const p of this.players.values()) {
      p.reloadEndAt = 0;
      p.reloadTotal = 0;
      this.cancelBurst(p);
    }
    this.events.push({ type: 'matchEnd', winnerId: this.winnerId });
  }

  toWaiting(now) {
    this.state = 'waiting';
    this.phaseEndsAt = 0;
    this.winnerId = null;
    this.roundWinnerId = null;
    this.roundNumber = 0;
    this.roundEndsAt = 0;
    this.roundEndReason = null;
    this.roundTiebreak = false;
    this.grenades = [];
    for (const p of this.players.values()) {
      p.kills = 0;
      p.deaths = 0;
      p.health = MAX_HEALTH;
      p.respawnAt = 0;
      p.invulnUntil = p.engaged ? 0 : Infinity;
      if (!p.alive) {
        this.placeAtSpawn(p, this.chooseSpawn(p, false));
        p.alive = true;
      }
      this.resetPlayerLoadout(p);
    }
    this.events.push({ type: 'waiting' });
  }

  // ---------------------------------------------------------------- input

  handleInput(player, msg, now) {
    const seq = Number(msg.seq);
    if (!Number.isFinite(seq)) return;
    const seqInt = Math.floor(seq);
    if (seqInt <= player.lastSeq) return;
    player.lastSeq = seqInt;

    // Token bucket: protects the sim from clients that send faster than 60 Hz.
    const refill = Math.min(20, player.tokens + (now - player.tokenRefillAt) * 65);
    player.tokenRefillAt = now;
    let allowed = true;
    if (refill < 1) allowed = false;
    player.tokens = allowed ? refill - 1 : refill;

    const yaw = Number.isFinite(Number(msg.yaw)) ? Number(msg.yaw) : player.yaw;
    const pitch = Number.isFinite(Number(msg.pitch)) ? clamp(Number(msg.pitch), -1.5, 1.5) : player.pitch;
    player.yaw = yaw;
    player.pitch = pitch;

    const slidePressed = !!msg.slide && !player.prevSlide;
    const quickMeleePressed = !!msg.quickMelee && !player.prevQuickMelee;
    const quickUtilityPressed = !!msg.quickUtility && !player.prevQuickUtility;
    const moveSlot = player.quickReturnSlot != null ? player.quickReturnSlot : player.slot;
    const input = {
      yaw,
      pitch,
      // Rifles slow you down while equipped (Rivals "Move Speed" stat).
      speedMult: weaponBySlot(moveSlot, player.primary).speedMult ?? 1,
      up: !!msg.up,
      down: !!msg.down,
      left: !!msg.left,
      right: !!msg.right,
      jump: !!msg.jump,
      sprint: !!msg.sprint,
      aim: !!msg.aim,
      fire: !!msg.fire,
      trigger: !!msg.trigger,
      reload: !!msg.reload,
      slide: slidePressed,
      quickMelee: quickMeleePressed,
      quickUtility: quickUtilityPressed,
      doubleJump: player.slot === 2 || quickMeleePressed,
    };

    player.aiming = input.aim;

    const movable = player.engaged && player.alive && (this.state === 'live' || this.state === 'waiting');
    if (allowed && movable) {
      stepMovement(player, input, COLLIDERS, SIM_DT, MAP.ramps, MAP.half);
    }
    // Shots queued by a burst fire on their own timer, not on the trigger.
    this.advanceBurst(player, now);

    // Weapons can be tested while waiting for a challenger; damage is only
    // applied while a match is live (see applyDamage).
    if (player.engaged && (this.state === 'live' || this.state === 'waiting') && player.alive) {
      this.handleAction(player, input, now);
      if (quickMeleePressed) this.tryQuickMelee(player, now);
      if (quickUtilityPressed) this.tryQuickUtility(player, now);
    }
    player.prevTrigger = input.trigger;
    player.prevSlide = !!msg.slide;
    player.prevQuickMelee = !!msg.quickMelee;
    player.prevQuickUtility = !!msg.quickUtility;
  }

  // F: instantly equip the fists, punch, and swap back to the previous slot
  // after a short hold. While the fists are out, the player can double jump.
  tryQuickMelee(player, now) {
    if (now < player.nextQuickMeleeAt) return;
    player.nextQuickMeleeAt = now + 0.65;
    this.cancelBurst(player);
    if (player.slot !== 2) {
      player.quickReturnSlot = player.slot;
      player.quickMeleeEndAt = now + QUICK_MELEE_HOLD;
      player.slot = 2;
      player.reloadEndAt = 0;
      player.reloadTotal = 0;
      player.switchEndAt = 0;
      // Replace any previous weapon cooldown timer for the brief fist window.
      player.nextFireAt = 0;
    }
    this.swingKnife(player, weaponBySlot(2), null, now, { quick: true });
  }

  // G: throw a grenade from the shared utility count without switching slots.
  tryQuickUtility(player, now) {
    const w = weaponBySlot(3);
    if (now < player.nextQuickUtilityAt) return;
    if (now < (player.nextGrenadeAt || 0)) {
      player.nextQuickUtilityAt = now + 0.3;
      this.events.push({ type: 'dryfire', playerId: player.id, slot: w.slot });
      return;
    }
    player.nextQuickUtilityAt = now + 0.9;
    this.throwGrenade(player, w, null, now, { quick: true });
  }

  handleAction(player, input, now) {
    this.finishReloadIfDue(player, now);

    if (input.reload) this.tryReload(player, now);

    const w = this.weaponOf(player);
    // Automatic weapons fire while the trigger is held. Everything else only
    // fires on the rising edge of a click, so holding LMB cannot auto-repeat.
    const wantsUse = (w.type === 'gun' && w.auto)
      ? input.fire
      : (input.trigger && !player.prevTrigger);
    if (!wantsUse) return;

    if (player.reloadEndAt > now) return;
    if (now < player.nextFireAt || now < player.switchEndAt) return;

    if (w.type === 'gun') {
      // A burst that is already running finishes on its own timer.
      if (player.burstLeft > 0) return;
      if (player.ammo[w.slot] <= 0) {
        // Out of rounds: reload if any are left, otherwise stay silent (the
        // client plays its own dry-fire click).
        this.tryReload(player, now);
        return;
      }
      if (w.burst) player.burstLeft = w.burst;
      this.fireGun(player, w, input, now);
    } else if (w.type === 'melee') {
      this.swingKnife(player, w, input, now);
    } else if (w.type === 'grenade') {
      if (now < (player.nextGrenadeAt || 0)) {
        player.nextFireAt = now + 0.3;
        this.events.push({ type: 'dryfire', playerId: player.id, slot: w.slot });
        return;
      }
      this.throwGrenade(player, w, input, now);
    }
  }

  setSlot(player, slot, now) {
    slot = Number(slot);
    if (!Number.isInteger(slot) || slot < 0 || slot >= WEAPONS.length) return;
    if (!player.alive) return;
    if (slot === player.slot) {
      // Manually choosing fists while a quick-melee swap-back is pending keeps
      // the fists equipped instead of auto-returning.
      if (slot === 2 && player.quickReturnSlot != null) {
        player.quickReturnSlot = null;
        player.quickMeleeEndAt = 0;
      }
      return;
    }
    if (this.state !== 'live' && this.state !== 'waiting') return;
    player.quickReturnSlot = null;
    player.quickMeleeEndAt = 0;
    const w = weaponBySlot(slot, player.primary);
    player.slot = slot;
    this.cancelBurst(player);
    player.reloadEndAt = 0;
    player.reloadTotal = 0;
    player.switchEndAt = now + w.switchTime;
    player.nextFireAt = Math.max(player.nextFireAt, player.switchEndAt);
    this.events.push({ type: 'switch', playerId: player.id, slot });
  }

  tryReload(player, now) {
    const w = this.weaponOf(player);
    if (w.type !== 'gun') return;
    if (player.reloadEndAt > now) return;
    if (player.ammo[w.slot] >= w.mag) return;
    if (player.reserve[w.slot] <= 0) return; // no spare rounds left
    this.cancelBurst(player);
    if (now < player.switchEndAt) return;
    player.reloadEndAt = now + w.reloadTime;
    player.reloadTotal = w.reloadTime;
    this.events.push({ type: 'reload', playerId: player.id, slot: w.slot });
  }

  finishReloadIfDue(player, now) {
    if (!player.reloadEndAt || now < player.reloadEndAt) return;
    const w = this.weaponOf(player);
    if (w.type === 'gun') {
      // Refill the magazine from the spare rounds.
      const take = Math.min(w.mag - player.ammo[w.slot], player.reserve[w.slot]);
      player.ammo[w.slot] += take;
      player.reserve[w.slot] -= take;
    }
    player.reloadEndAt = 0;
    player.reloadTotal = 0;
    this.events.push({ type: 'reloaded', playerId: player.id, slot: player.slot });
  }

  // ---------------------------------------------------------------- combat

  // Fires the queued shots of a burst rifle. Called from input handling and
  // the server tick, so the burst completes even if the trigger was released.
  advanceBurst(player, now) {
    if (player.burstLeft <= 0 || now < player.nextBurstShotAt) return;
    const w = this.weaponOf(player);
    const active = player.alive && player.engaged && w.type === 'gun' && !!w.burst &&
      (this.state === 'live' || this.state === 'waiting') &&
      player.reloadEndAt <= now && now >= player.switchEndAt;
    if (!active || player.ammo[w.slot] <= 0) {
      this.cancelBurst(player);
      return;
    }
    this.fireGun(player, w, { aim: player.aiming }, now);
  }

  spreadDirection(dir, spread, rng) {
    if (spread <= 0) return dir;
    const [dx, dy, dz] = dir;
    // Right and up vectors from the view direction.
    const rl = Math.hypot(dx, dz) || 1;
    const rx = -dz / rl, rz = dx / rl;           // right = normalize(forward x up)
    const ux = -rz * dy, uy = rl, uz = rx * dy;  // up    = right x forward
    const radius = Math.tan(spread) * Math.sqrt(rng());
    const angle = rng() * Math.PI * 2;
    const a = Math.cos(angle) * radius;
    const b = Math.sin(angle) * radius;
    const nx = dx + rx * a + ux * b;
    const ny = dy + uy * b;
    const nz = dz + rz * a + uz * b;
    const len = Math.hypot(nx, ny, nz) || 1;
    return [nx / len, ny / len, nz / len];
  }

  raycastPlayers(origin, dir, maxDist, excludeId) {
    let best = null;
    for (const p of this.players.values()) {
      if (!p.alive || p.id === excludeId) continue;
      const bodyT = rayAABB(origin, dir, bodyHitbox(p), maxDist);
      const headT = rayAABB(origin, dir, headHitbox(p), maxDist);
      let t = bodyT;
      let headshot = false;
      if (headT <= bodyT + 1e-6) { t = headT; headshot = true; }
      if (!Number.isFinite(t) || t > maxDist) continue;
      if (!best || t < best.t) best = { player: p, t, headshot };
    }
    return best;
  }

  fireGun(shooter, w, input, now) {
    shooter.ammo[w.slot]--;
    shooter.nextFireAt = now + w.fireInterval;
    if (w.burst) {
      // Inside a burst the shots follow each other quickly; the weapon's
      // cooldown starts after the last shot of the burst.
      shooter.burstLeft = Math.max(0, shooter.burstLeft - 1);
      if (shooter.burstLeft > 0) {
        shooter.nextBurstShotAt = now + w.burstDelay;
        shooter.nextFireAt = shooter.nextBurstShotAt + w.fireInterval;
      }
    }

    const origin = eyePosition(shooter);
    const spread = input.aim ? w.spreadAds : w.spreadHip;
    const dir = this.spreadDirection(viewDir(shooter.yaw, shooter.pitch), spread, this.rng);
    const wallT = rayWorld(origin, dir, RAY_COLLIDERS, w.range);
    const target = this.raycastPlayers(origin, dir, Math.min(w.range, wallT), shooter.id);

    let endT = Math.min(w.range, wallT);
    let hitKind = Number.isFinite(wallT) && wallT < w.range ? 'wall' : null;
    if (target && target.t < endT) {
      endT = target.t;
      hitKind = 'player';
    }
    const to = [origin[0] + dir[0] * endT, origin[1] + dir[1] * endT, origin[2] + dir[2] * endT];

    let result = null;
    if (hitKind === 'player') {
      const raw = damageAtDistance(w, target.t, target.headshot);
      result = this.applyDamage(target.player, shooter, raw, w.id, target.headshot, now);
    }

    this.events.push({
      type: 'shot',
      shooterId: shooter.id,
      weaponId: w.id,
      slot: w.slot,
      from: [round(origin[0], 3), round(origin[1], 3), round(origin[2], 3)],
      to: [round(to[0], 3), round(to[1], 3), round(to[2], 3)],
      hit: hitKind,
      targetId: target?.player.id ?? null,
      headshot: !!target?.headshot,
      damage: result?.damage ?? 0,
      killed: result?.killed ?? false,
      protected: result?.protected ?? false,
    });
  }

  swingKnife(shooter, w, input, now, { quick = false } = {}) {
    if (!quick) shooter.nextFireAt = now + w.fireInterval;
    const origin = eyePosition(shooter);
    const dir = viewDir(shooter.yaw, shooter.pitch);
    const wallT = rayWorld(origin, dir, RAY_COLLIDERS, w.range);
    const target = this.raycastPlayers(origin, dir, Math.min(w.range, wallT), shooter.id);

    let result = null;
    let headshot = false;
    if (target) {
      // Fists are flat 30 damage: a head hit gets no bonus and is not counted
      // as a headshot. Slots with a real head multiplier still use it.
      headshot = target.headshot && w.headDamage > w.damage;
      const raw = headshot ? w.headDamage : w.damage;
      result = this.applyDamage(target.player, shooter, raw, w.id, headshot, now);
    }
    this.events.push({
      type: 'melee',
      shooterId: shooter.id,
      weaponId: w.id,
      quick: !!quick,
      hit: !!target,
      targetId: target?.player.id ?? null,
      headshot,
      damage: result?.damage ?? 0,
      killed: result?.killed ?? false,
      protected: result?.protected ?? false,
    });
  }

  throwGrenade(player, w, input, now, { quick = false } = {}) {
    // Grenades are unlimited; the 30-second cooldown is the only gate.
    player.nextGrenadeAt = now + (w.cooldown ?? GRENADE_COOLDOWN);
    if (!quick) player.nextFireAt = now + w.fireInterval;
    const dir = viewDir(player.yaw, player.pitch);
    const eye = eyePosition(player);
    const g = {
      id: this.nextGrenadeId++,
      ownerId: player.id,
      x: eye[0] + dir[0] * 0.45,
      y: eye[1] + dir[1] * 0.45 - 0.12,
      z: eye[2] + dir[2] * 0.45,
      vx: dir[0] * w.throwSpeed + player.vx * 0.45,
      vy: dir[1] * w.throwSpeed + 2.2 + player.vy * 0.2,
      vz: dir[2] * w.throwSpeed + player.vz * 0.45,
      explodeAt: now + w.fuse,
      ownerTeam: null,
    };
    // Never spawn a grenade inside a crate if the player is hugging a wall.
    for (const box of COLLIDERS) {
      if (pointInAABB([g.x, g.y, g.z], {
        minX: box.minX - 0.14, maxX: box.maxX + 0.14,
        minY: box.minY - 0.14, maxY: box.maxY + 0.14,
        minZ: box.minZ - 0.14, maxZ: box.maxZ + 0.14,
      })) {
        g.x = eye[0] + dir[0] * 0.15;
        g.y = eye[1] - 0.15;
        g.z = eye[2] + dir[2] * 0.15;
        break;
      }
    }
    this.grenades.push(g);
    this.events.push({
      type: 'throw', id: g.id, ownerId: player.id, quick: !!quick,
      pos: [g.x, g.y, g.z], vel: [g.vx, g.vy, g.vz], fuse: w.fuse,
    });
  }

  applyDamage(target, attacker, rawDamage, weaponId, headshot, now) {
    if (!target.alive) return { applied: false, killed: false, protected: false, damage: 0 };
    if (this.state !== 'live' && this.state !== 'ended') {
      return { applied: false, killed: false, protected: false, damage: 0 };
    }
    const damage = Math.max(0, Math.round(rawDamage));
    if (now < target.invulnUntil) {
      this.events.push({ type: 'protected', targetId: target.id, attackerId: attacker?.id ?? null });
      return { applied: false, killed: false, protected: true, damage: 0 };
    }

    target.health = Math.max(0, target.health - damage);
    this.events.push({
      type: 'hurt', targetId: target.id, attackerId: attacker?.id ?? null,
      damage, health: target.health,
    });

    let killed = false;
    if (target.health <= 0) {
      killed = true;
      target.alive = false;
      this.cancelBurst(target);
      target.deaths++;
      target.respawnAt = now + RESPAWN_TIME;
      target.reloadEndAt = 0;
      target.reloadTotal = 0;
      target.invulnUntil = 0;

      const killer = attacker && attacker !== target ? attacker : null;
      // A self-elimination (e.g. your own grenade) hands the round to the other player.
      const roundWinner = killer || [...this.players.values()].find((p) => p !== target) || null;
      if (roundWinner && this.players.has(roundWinner.id)) roundWinner.kills++;
      this.events.push({
        type: 'kill',
        killerId: killer?.id ?? null,
        killerName: killer?.name ?? null,
        victimId: target.id,
        victimName: target.name,
        roundWinnerId: roundWinner?.id ?? null,
        weaponId,
        headshot: !!headshot,
      });
      if (roundWinner && roundWinner.kills >= KILL_TARGET) this.endMatch(roundWinner.id, now);
      else this.beginRoundEnd(roundWinner?.id ?? null, now, { reason: 'elimination' });
    }
    return { applied: true, killed, protected: false, damage };
  }

  updateGrenades(dt, now) {
    const w = weaponBySlot(3);
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      let bounces = 0;
      for (let s = 0; s < 2; s++) bounces += stepGrenade(g, dt / 2, RAY_COLLIDERS, MAP.half);
      if (bounces > 0) {
        this.events.push({
          type: 'bounce', id: g.id,
          pos: [round(g.x, 2), round(g.y, 2), round(g.z, 2)],
          strength: Math.min(1, Math.abs(g.vy) / 6 + Math.hypot(g.vx, g.vz) / 14 + 0.25),
        });
      }
      if (now >= g.explodeAt) {
        this.grenades.splice(i, 1);
        this.explodeGrenade(g, w, now);
      }
    }
  }

  explodeGrenade(g, w, now) {
    const owner = this.players.get(g.ownerId) ?? null;
    this.events.push({
      type: 'explode', id: g.id, ownerId: g.ownerId,
      pos: [round(g.x, 3), round(g.y, 3), round(g.z, 3)],
    });

    const center = [g.x, g.y + 0.1, g.z];
    for (const target of this.players.values()) {
      if (!target.alive) continue;
      const chest = [target.x, target.y + 1.0, target.z];
      const dx = chest[0] - center[0];
      const dy = chest[1] - center[1];
      const dz = chest[2] - center[2];
      const dist = Math.hypot(dx, dy, dz);
      if (dist > w.radius) continue;

      const inv = dist > 1e-4 ? 1 / dist : 0;
      const dir = [dx * inv, dy * inv, dz * inv];
      if (dist > 0.01) {
        const wallT = rayWorld(center, dir, RAY_COLLIDERS, dist - 0.2);
        if (wallT < dist - 0.2) continue;
      }
      // Boost everyone in range (including the thrower) with the same impulse
      // magnitude anywhere in the radius, but only damage other players.
      const len = Math.hypot(dx, dy, dz) || 1;
      target.vx += (dx / len) * w.boostSpeed;
      target.vy += (dy / len) * w.boostSpeed;
      target.vz += (dz / len) * w.boostSpeed;
      target.grounded = false;
      target.sliding = false;
      target.slideTime = 0;
      target.slideBoost = 0;
      if (target !== owner) this.applyDamage(target, owner, w.maxDamage, w.id, false, now);
    }
  }

  // ---------------------------------------------------------------- tick

  tick(now) {
    this.tickCount++;

    for (const p of this.players.values()) this.advanceBurst(p, now);

    // Finish pending quick-melee swaps (fists → previous weapon).
    for (const p of this.players.values()) {
      if (p.quickReturnSlot != null && now >= p.quickMeleeEndAt) {
        const back = p.quickReturnSlot;
        p.quickReturnSlot = null;
        p.quickMeleeEndAt = 0;
        p.slot = back;
        p.reloadEndAt = 0;
        p.reloadTotal = 0;
        p.switchEndAt = 0;
        this.cancelBurst(p);
        this.events.push({ type: 'switch', playerId: p.id, slot: back, quickReturn: true });
      }
    }

    if (this.state === 'countdown') {
      if (now >= this.phaseEndsAt) this.beginLive(now);
    } else if (this.state === 'ended') {
      if (now >= this.phaseEndsAt) {
        if (this.players.size >= 2) this.startCountdown(now);
        else this.toWaiting(now);
      }
    } else if (this.state === 'roundEnd') {
      if (this.players.size < 2) this.toWaiting(now);
      else if (now >= this.phaseEndsAt) this.startRound(now);
    } else if (this.state === 'waiting') {
      // Let practice grenades cook and boost in the waiting room too.
      this.updateGrenades(1 / TICK_RATE, now);
    } else if (this.state === 'live') {
      if (this.players.size < 2) {
        this.toWaiting(now);
      } else if (now >= this.roundEndsAt) {
        this.resolveTimeoutRound(now);
      } else {
        for (const p of this.players.values()) {
          this.finishReloadIfDue(p, now);
        }
        if (this.state === 'live') this.updateGrenades(1 / TICK_RATE, now);
      }
    }
  }

  takeEvents() {
    const events = this.events;
    this.events = [];
    return events;
  }

  makeSnapshot(now, events = []) {
    const players = [];
    for (const p of this.players.values()) {
      const w = this.weaponOf(p);
      players.push({
        id: p.id,
        name: p.name,
        primaryId: p.primary,
        color: p.colorIndex,
        x: round(p.x), y: round(p.y), z: round(p.z),
        yaw: round(p.yaw, 4), pitch: round(p.pitch, 4),
        vx: round(p.vx, 3), vy: round(p.vy, 3), vz: round(p.vz, 3), grounded: p.grounded,
        airJumps: p.airJumps || 0, prevJump: !!p.prevJump,
        sliding: !!p.sliding, slideTime: round(p.slideTime || 0, 3), slideDirX: round(p.slideDirX || 0, 3), slideDirZ: round(p.slideDirZ || 0, 3), slideCooldown: round(p.slideCooldown || 0, 3), slideBoost: round(p.slideBoost || 0, 3),
        grenadeCooldown: Math.max(0, round((p.nextGrenadeAt || 0) - now, 2)),
        alive: p.alive,
        health: p.health,
        slot: p.slot,
        ammo: w.type === 'gun' ? p.ammo[w.slot] : 0,
        reserve: w.type === 'gun' ? p.reserve[w.slot] : 0,
        ammoLeft: [p.ammo[0] + p.reserve[0], p.ammo[1] + p.reserve[1]],
        speedMult: w.speedMult ?? 1,
        grenades: p.grenades,
        reloading: p.alive && p.reloadEndAt > now,
        reloadLeft: p.alive && p.reloadEndAt > now ? round(p.reloadEndAt - now, 3) : 0,
        reloadTotal: p.reloadTotal,
        switchLeft: Math.max(0, round(p.switchEndAt - now, 3)),
        kills: p.kills,
        deaths: p.deaths,
        respawnIn: 0,
        protected: p.alive && now < p.invulnUntil,
      });
    }
    const phaseLeft = (this.state === 'countdown' || this.state === 'roundEnd' || this.state === 'ended')
      ? Math.max(0, round(this.phaseEndsAt - now, 2)) : 0;
    return {
      t: 'snapshot',
      tick: this.tickCount,
      state: this.state,
      matchId: this.matchId,
      winnerId: this.winnerId,
      roundWinnerId: this.roundWinnerId,
      roundNumber: this.roundNumber,
      roundTimeLeft: this.state === 'live' ? Math.max(0, round(this.roundEndsAt - now, 2))
        : (this.state === 'countdown' ? ROUND_TIME : 0),
      roundEndReason: this.roundEndReason,
      roundTiebreak: this.roundTiebreak,
      phaseLeft,
      targetKills: KILL_TARGET,
      map: MAP.name,
      players,
      grenades: this.grenades.map((g) => ({
        id: g.id, x: round(g.x), y: round(g.y), z: round(g.z),
        ownerId: g.ownerId, fuseLeft: Math.max(0, round(g.explodeAt - now, 2)),
      })),
      events,
    };
  }
}
