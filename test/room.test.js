import test from 'node:test';
import assert from 'node:assert/strict';
import { Room } from '../server/game.js';
import {
  COUNTDOWN_TIME, END_TIME, GRENADE_COOLDOWN, KILL_TARGET, MAX_HEALTH, QUICK_MELEE_HOLD,
  ROUND_END_TIME, ROUND_TIME, SPAWN_PROTECTION,
} from '../shared/constants.js';
import { MAP } from '../shared/map.js';
import { damageAtDistance, weaponBySlot } from '../shared/weapons.js';

function setupRoom(n = 2, rng = () => 0.5) {
  const room = new Room('TEST', { rng });
  const now = 100;
  const players = [];
  for (let i = 0; i < n; i++) {
    const p = room.addPlayer(`p${i + 1}`, `PLAYER${i + 1}`, now);
    room.setReady(p, now);
    players.push(p);
  }
  const liveAt = now + COUNTDOWN_TIME + 0.2;
  room.tick(liveAt);
  assert.equal(room.state, 'live');
  room.takeEvents();
  return { room, players, now: liveAt };
}

function send(room, player, now, over = {}) {
  player._seq = (player._seq || 0) + 1;
  room.handleInput(player, {
    seq: player._seq,
    yaw: player.yaw,
    pitch: player.pitch,
    up: false, down: false, left: false, right: false, jump: false,
    sprint: false, aim: false, fire: false, trigger: false, reload: false,
    ...over,
  }, now);
}

function place(p, x, z, yaw = 0, pitch = 0) {
  p.x = x; p.y = 0; p.z = z;
  p.vx = 0; p.vy = 0; p.vz = 0;
  p.yaw = yaw; p.pitch = pitch;
  p.grounded = true;
  p.invulnUntil = 0;
}

// Shooter at (0, 6) facing -Z; target at (0, 3) facing +Z.
const BODY_PITCH = Math.atan2(1.0 - 1.62, 3);
const HEAD_PITCH = Math.atan2(1.64 - 1.62, 3);

function duel() {
  const { room, players, now } = setupRoom(2);
  const [shooter, target] = players;
  place(shooter, 6, 6, 0, BODY_PITCH);
  place(target, 6, 3, Math.PI, 0);
  return { room, shooter, target, now };
}

test('two players trigger a countdown and spawn at opposite ends', () => {
  const room = new Room('ABCD');
  const a = room.addPlayer('p1', 'ALPHA', 100);
  assert.equal(room.state, 'waiting');
  const b = room.addPlayer('p2', 'BRAVO', 100);
  assert.equal(room.state, 'countdown');
  assert.deepEqual([a.x, a.z], [MAP.spawns[0].x, MAP.spawns[0].z]);
  assert.deepEqual([b.x, b.z], [MAP.spawns[1].x, MAP.spawns[1].z]);
  assert.equal(a.colorIndex, 0);
  assert.equal(b.colorIndex, 1);

  room.tick(100 + COUNTDOWN_TIME + 0.01);
  assert.equal(room.state, 'live');
  const snap = room.makeSnapshot(100 + COUNTDOWN_TIME + 0.02, room.takeEvents());
  assert.equal(snap.state, 'live');
  assert.equal(snap.players.length, 2);
  assert.deepEqual(snap.players.map((p) => p.health), [MAX_HEALTH, MAX_HEALTH]);
});

test('input moves the player and locks out faster-than-60Hz spam', () => {
  const { room, players, now } = setupRoom(2);
  const p = players[0];
  // Walk forward (north, -Z) for 60 input steps at 60 Hz.
  let t = now;
  for (let i = 0; i < 60; i++) {
    send(room, p, t, { up: true });
    t += 1 / 60;
  }
  assert.ok(p.z > 5.5 && p.z < 5.6, `stopped at the spawn wall, z=${p.z}`);
  assert.ok(Math.abs(p.x) < 0.01);

  p.x = 6; p.z = 8; p.vx = 0; p.vz = 0;
  // 240 inputs with no time passing: the token bucket caps the burst at 20
  // simulation steps (~1.8m), instead of the ~25m an unthrottled client gets.
  for (let i = 0; i < 240; i++) send(room, p, t, { up: true });
  assert.ok(p.z > 8 - 2.1 && p.z < 8 - 1.4, `spam movement out of range: z=${p.z}`);
});

test('non-automatic weapons only fire on a click edge', () => {
  const { room, shooter, target, now } = duel();
  room.setSlot(shooter, 1, now);
  shooter.switchEndAt = 0;
  shooter.nextFireAt = 0;
  place(shooter, 6, 6, 0, BODY_PITCH);

  send(room, shooter, now, { fire: true });           // no trigger
  assert.equal(shooter.ammo[1], weaponBySlot(1).mag);
  send(room, shooter, now + 0.01, { fire: true, trigger: true }); // click
  assert.equal(shooter.ammo[1], weaponBySlot(1).mag - 1);
  // Holding the trigger must not auto-fire the sidearm.
  send(room, shooter, now + 0.4, { trigger: true });
  assert.equal(shooter.ammo[1], weaponBySlot(1).mag - 1);
  // Release, then click again.
  send(room, shooter, now + 0.41, { trigger: false });
  send(room, shooter, now + 0.42, { trigger: true });
  assert.equal(shooter.ammo[1], weaponBySlot(1).mag - 2);
  // 12 body damage per shot up close.
  assert.equal(target.health, MAX_HEALTH - 24);
});

test('primary rifle fires automatically, respects fire rate, and hits walls first', () => {
  const { room, shooter, target, now } = duel();
  send(room, shooter, now, { fire: true, trigger: true });
  assert.equal(shooter.ammo[0], 19);
  assert.equal(target.health, MAX_HEALTH - 12);
  send(room, shooter, now + 0.03, { fire: true }); // still cooling down (0.10s)
  assert.equal(shooter.ammo[0], 19);
  send(room, shooter, now + 0.11, { fire: true });
  assert.equal(shooter.ammo[0], 18);
  assert.equal(target.health, MAX_HEALTH - 24);

  // Put the spawn wall between them: the shot must hit the wall.
  place(shooter, 0, 7, 0, 0);
  place(target, 0, 2.5, Math.PI, 0);
  room.events = [];
  send(room, shooter, now + 0.3, { fire: true });
  const shot = room.takeEvents().find((e) => e.type === 'shot');
  assert.equal(shot.hit, 'wall');
  assert.equal(target.health, MAX_HEALTH - 24);
});

test('close-range headshots deal 15 damage with both guns', () => {
  const { room, shooter, target, now } = duel();
  place(shooter, 6, 6, 0, HEAD_PITCH);
  place(target, 6, 3, Math.PI, 0);
  send(room, shooter, now, { fire: true, trigger: true });
  const ev = room.takeEvents().find((e) => e.type === 'shot');
  assert.equal(ev.hit, 'player');
  assert.equal(ev.headshot, true);
  assert.equal(ev.damage, 15);
  assert.equal(target.health, MAX_HEALTH - 15);
});

test('reload is timed, cancels on switch, and refills the magazine', () => {
  const { room, shooter, now } = duel();
  shooter.ammo[0] = 3;
  send(room, shooter, now, { fire: true, trigger: true });
  send(room, shooter, now + 0.2, { fire: true, trigger: true });
  send(room, shooter, now + 0.4, { fire: true, trigger: true });
  assert.equal(shooter.ammo[0], 0);
  // With an empty mag and the trigger still held, the next shot starts a reload.
  send(room, shooter, now + 0.6, { fire: true });
  const w = weaponBySlot(0);
  assert.equal(shooter.reloadEndAt, now + 0.6 + w.reloadTime);

  // Firing is blocked mid-reload.
  send(room, shooter, now + 0.8, { fire: true });
  assert.ok(room.takeEvents().some((e) => e.type === 'reload'));
  room.tick(now + 0.6 + w.reloadTime + 0.05);
  assert.equal(shooter.ammo[0], w.mag);
  assert.equal(shooter.reloadEndAt, 0);

  // Switching away cancels a reload.
  shooter.ammo[0] = 5;
  send(room, shooter, now + 3, { reload: true });
  assert.ok(shooter.reloadEndAt > now + 3);
  room.setSlot(shooter, 1, now + 3.1);
  assert.equal(shooter.reloadEndAt, 0);
  assert.equal(shooter.slot, 1);
  room.tick(now + 8);
  assert.equal(shooter.ammo[0], 5);
});

test('fists always deal 30 damage (body or head) and reset to spawn after a knockout', () => {
  const { room, shooter, target, now } = duel();
  room.setSlot(shooter, 2, now);
  shooter.switchEndAt = 0;
  shooter.nextFireAt = 0;
  place(shooter, 6, 5.8, 0, Math.atan2(1.0 - 1.62, 2.2));
  place(target, 6, 3.6, Math.PI, 0);
  send(room, shooter, now, { trigger: true });
  assert.equal(target.health, MAX_HEALTH - 30);
  // Cooldown blocks the next swing.
  send(room, shooter, now + 0.2, { trigger: false });
  send(room, shooter, now + 0.25, { trigger: true });
  assert.equal(target.health, MAX_HEALTH - 30);
  // Five body hits (150) finish a 150 HP target.
  send(room, shooter, now + 0.4, { trigger: false });
  send(room, shooter, now + 0.6, { trigger: true });
  assert.equal(target.health, 90);
  send(room, shooter, now + 1.1, { trigger: false });
  send(room, shooter, now + 1.3, { trigger: true });
  assert.equal(target.health, 60);
  send(room, shooter, now + 1.9, { trigger: false });
  send(room, shooter, now + 2.0, { trigger: true });
  assert.equal(target.health, 30);
  send(room, shooter, now + 2.5, { trigger: false });
  send(room, shooter, now + 2.6, { trigger: true });
  assert.equal(target.alive, false);
  assert.equal(target.health, 0);
  assert.equal(room.state, 'roundEnd');
  assert.equal(shooter.kills, 1);

  // The next round resets both players to spawn.
  const t2 = now + 2.6 + ROUND_END_TIME + 0.1;
  room.tick(t2);
  assert.equal(room.state, 'live');
  assert.equal(target.alive, true);
  assert.equal(target.health, MAX_HEALTH);
  assert.equal(shooter.kills, 1);

  // Equip the fists again and hit the head: still only 30 damage, no one-shot.
  room.setSlot(shooter, 2, t2);
  shooter.switchEndAt = 0;
  shooter.nextFireAt = 0;
  place(shooter, 6, 5.8, 0, Math.atan2(1.64 - 1.62, 2.2));
  place(target, 6, 3.6, Math.PI, 0);
  send(room, shooter, t2 - 0.01, { trigger: false });
  send(room, shooter, t2, { trigger: true });
  assert.equal(target.alive, true);
  assert.equal(target.health, MAX_HEALTH - 30);
  assert.equal(shooter.kills, 1);
  const headMelee = room.takeEvents().find((e) => e.type === 'melee');
  assert.equal(headMelee.headshot, false, 'fists do not register headshots');
  assert.equal(headMelee.damage, 30);

  // Out of range: no damage.
  const second = duel();
  second.room.setSlot(second.shooter, 2, second.now);
  second.shooter.switchEndAt = 0;
  second.shooter.nextFireAt = 0;
  send(second.room, second.shooter, second.now, { trigger: true });
  assert.equal(second.target.health, MAX_HEALTH);
});

test('reaching five round wins ends the match and resets it', () => {
  const { room, shooter, target, now } = duel();
  shooter.kills = KILL_TARGET - 1;
  target.health = 10;
  send(room, shooter, now, { fire: true, trigger: true });
  const events = room.takeEvents();
  assert.equal(target.alive, false);
  assert.equal(shooter.kills, KILL_TARGET);
  assert.equal(target.deaths, 1);
  assert.equal(events.filter((e) => e.type === 'kill').length, 1);
  assert.equal(room.state, 'ended');
  assert.equal(room.winnerId, shooter.id);

  // No damage or firing while the result screen is up.
  const ammoBefore = shooter.ammo[0];
  place(shooter, 6, 6, 0, BODY_PITCH);
  place(target, 6, 3, Math.PI, 0);
  target.alive = true; target.health = 50; target.respawnAt = 0;
  send(room, shooter, now + 0.5, { fire: true, trigger: true });
  assert.equal(shooter.ammo[0], ammoBefore);
  assert.equal(target.health, 50);

  // After the result screen: fresh countdown → live with reset scores.
  const endAt = now + END_TIME + 0.1;
  room.tick(endAt);
  assert.equal(room.state, 'countdown');
  assert.equal(shooter.kills, 0);
  assert.equal(target.deaths, 0);
  assert.equal(target.health, MAX_HEALTH);
  room.tick(endAt + COUNTDOWN_TIME + 0.1);
  assert.equal(room.state, 'live');
  assert.equal(room.matchId, 2);
});

test('an elimination ends the round and resets both players to their spawn points', () => {
  const { room, shooter, target, now } = duel();
  target.health = 5;
  send(room, shooter, now, { fire: true, trigger: true });
  assert.equal(target.alive, false);
  assert.equal(room.state, 'roundEnd');
  assert.equal(room.roundWinnerId, shooter.id);
  assert.equal(shooter.kills, 1);
  assert.equal(target.deaths, 1);

  // Frozen while the round banner shows: shots do not fire or move anyone.
  const ammoAtEnd = shooter.ammo[0];
  const posAtEnd = { x: shooter.x, z: shooter.z };
  send(room, shooter, now + 0.3, { fire: true, up: true });
  assert.equal(shooter.ammo[0], ammoAtEnd);
  assert.equal(shooter.x, posAtEnd.x);
  assert.equal(shooter.z, posAtEnd.z);

  // Next round: both players are back on their own spawn with fresh loadouts.
  const nextAt = now + ROUND_END_TIME + 0.1;
  room.tick(nextAt);
  assert.equal(room.state, 'live');
  assert.equal(room.roundNumber, 2);
  assert.equal(room.roundWinnerId, null);
  for (const [i, p] of [shooter, target].entries()) {
    const spawn = MAP.spawns[i];
    assert.equal(p.alive, true);
    assert.equal(p.health, MAX_HEALTH);
    assert.equal(p.slot, 0);
    assert.equal(p.ammo[0], weaponBySlot(0).mag);
    assert.equal(p.grenades, 2);
    assert.ok(Math.abs(p.x - spawn.x) < 1e-6 && Math.abs(p.z - spawn.z) < 1e-6, `${p.name} should be at spawn ${i}`);
    assert.ok(Math.abs(p.yaw - spawn.yaw) < 1e-6);
  }
  // Round wins and deaths carry across rounds.
  assert.equal(shooter.kills, 1);
  assert.equal(target.deaths, 1);
});

test('your own grenade cannot eliminate you or end the match', () => {
  const { room, shooter, target, now } = duel();
  target.kills = KILL_TARGET - 1;
  room.setSlot(shooter, 3, now);
  shooter.switchEndAt = 0;
  shooter.nextFireAt = 0;
  shooter.health = 15;
  place(shooter, 6, 6, 0, 0.1);
  send(room, shooter, now, { trigger: true });
  const g = room.grenades[0];
  g.x = 6; g.y = 0.2; g.z = 6; g.vx = 0; g.vy = 0; g.vz = 0;
  g.explodeAt = now + 0.4;
  room.tick(now + 0.5);
  assert.equal(shooter.alive, true);
  assert.equal(shooter.health, 15);
  assert.equal(shooter.vy > 8, true, 'self-boost applied');
  assert.equal(target.kills, KILL_TARGET - 1, 'opponent does not gain a round');
  assert.equal(room.state, 'live');
});

test('a lone player dropping out returns the room to waiting with reset scores', () => {
  const { room, shooter, target, now } = duel();
  shooter.kills = 4;
  room.removePlayer(target.id, now + 1);
  assert.equal(room.state, 'waiting');
  assert.equal(room.players.size, 1);
  assert.equal(shooter.kills, 0);
  assert.equal(shooter.alive, true);
  assert.equal(shooter.health, MAX_HEALTH);
  // A new challenger starts a fresh countdown.
  room.addPlayer('p3', 'CHARLIE', now + 2);
  assert.equal(room.state, 'countdown');
});

test('grenades throw, bounce, explode with falloff, and respect cover', () => {
  const { room, shooter, target, now } = duel();
  place(shooter, 4.5, 8, 0, 0.15);
  place(target, 4.5, 3, Math.PI, 0);
  room.setSlot(shooter, 3, now);
  shooter.switchEndAt = 0;
  shooter.nextFireAt = 0;
  send(room, shooter, now, { trigger: true });
  assert.equal(shooter.grenades, 2, 'grenades are unlimited');
  const g = room.grenades[0];
  assert.ok(g, 'grenade spawned');
  assert.ok(g.vz < -10, 'thrown forward');
  assert.ok(g.vy > 0, 'thrown slightly upward');
  const ev = room.takeEvents();
  assert.ok(ev.some((e) => e.type === 'throw'));
  send(room, shooter, now + 0.05, { trigger: false });
  send(room, shooter, now + 0.3, { trigger: true });
  assert.equal(shooter.grenades, 2);
  assert.equal(room.grenades.length, 1, 'the 30s cooldown blocks a second throw');

  // Deterministic blast: ~3m from the target, outside the shooter's radius.
  room.grenades[0].x = 4.5; room.grenades[0].y = 0.2; room.grenades[0].z = 1;
  room.grenades[0].vx = 0; room.grenades[0].vy = 0; room.grenades[0].vz = 0;
  room.grenades[0].explodeAt = now + 1;
  room.takeEvents();
  room.tick(now + 1.05);
  const events = room.takeEvents();
  assert.ok(events.some((e) => e.type === 'explode'));
  assert.equal(target.health, MAX_HEALTH - 75);
  assert.ok(Math.hypot(target.vx, target.vy, target.vz) > 10, `enemy is boosted by the blast, speed=${Math.hypot(target.vx, target.vy, target.vz)}`);
  assert.equal(shooter.health, MAX_HEALTH, 'shooter was outside the blast radius');
  assert.equal(room.grenades.length, 0);

  // A spawn wall between the blast and the target blocks all damage.
  const second = duel();
  second.room.setSlot(second.shooter, 3, second.now);
  second.shooter.switchEndAt = 0;
  second.shooter.nextFireAt = 0;
  place(second.shooter, 6, 8, 0, 0.1);
  place(second.target, 0, 7, Math.PI, 0);
  send(second.room, second.shooter, second.now, { trigger: true });
  const g2 = second.room.grenades[0];
  g2.x = 0; g2.y = 0.2; g2.z = 3.5; g2.vx = 0; g2.vy = 0; g2.vz = 0;
  g2.explodeAt = second.now + 1;
  second.room.tick(second.now + 1.05);
  assert.equal(second.target.health, MAX_HEALTH, 'spawn wall blocked the explosion');
});

test('your own grenade boosts you without damaging you', () => {
  const { room, shooter, now } = duel();
  room.setSlot(shooter, 3, now);
  shooter.switchEndAt = 0;
  shooter.nextFireAt = 0;
  shooter.health = 20;
  place(shooter, 6, 6, 0, 0.1);
  send(room, shooter, now, { trigger: true });
  const g = room.grenades[0];
  g.x = 6; g.y = 0.2; g.z = 6; g.vx = 0; g.vy = 0; g.vz = 0;
  g.explodeAt = now + 0.5;
  room.tick(now + 0.6);
  assert.equal(shooter.alive, true, 'owner is never damaged by their own grenade');
  assert.equal(shooter.health, 20, 'owner keeps their health');
  assert.ok(shooter.vy > 8, `owner is boosted upward, vy=${shooter.vy}`);
  assert.ok(Math.hypot(shooter.vx, shooter.vy, shooter.vz) >= 11.9, 'boost magnitude is constant');
  assert.equal(shooter.grounded, false);
  assert.equal(shooter.sliding, false);
});

test('players are shielded and unable to act until they engage', () => {
  const room = new Room('READY');
  const a = room.addPlayer('p1', 'ALPHA', 100);
  const b = room.addPlayer('p2', 'BRAVO', 100);
  const liveAt = 100 + COUNTDOWN_TIME + 0.2;
  room.tick(liveAt);
  assert.equal(room.state, 'live');
  room.setReady(a, liveAt);
  place(a, 6, 6, 0, BODY_PITCH);
  place(b, 6, 3, Math.PI, 0);
  b.invulnUntil = Infinity;

  // The target has not clicked in yet: shots are absorbed by the spawn shield.
  send(room, a, liveAt, { fire: true, trigger: true });
  let shot = room.takeEvents().find((e) => e.type === 'shot');
  assert.equal(shot.protected, true);
  assert.equal(b.health, MAX_HEALTH);

  room.setReady(b, liveAt);
  send(room, a, liveAt + 0.5, { fire: true });
  shot = room.takeEvents().find((e) => e.type === 'shot');
  assert.equal(shot.protected, true);

  // After the short post-engage shield expires, damage lands.
  send(room, a, liveAt + SPAWN_PROTECTION + 0.5, { fire: true });
  shot = room.takeEvents().find((e) => e.type === 'shot');
  assert.equal(shot.protected, false);
  assert.equal(b.health, MAX_HEALTH - 12);
});

test('weapons can be tested while waiting, but deal no damage', () => {
  const room = new Room('SOLO');
  const a = room.addPlayer('p1', 'ALPHA', 100);
  room.setReady(a, 100);
  assert.equal(room.state, 'waiting');
  send(room, a, 100, { fire: true, trigger: true });
  assert.equal(a.ammo[0], 19);
  assert.equal(a.health, MAX_HEALTH);
  assert.equal(room.state, 'waiting');
});


test('guns follow the Rivals stat cards: close/far damage and headshots', () => {
  const ar = weaponBySlot(0);
  const p9 = weaponBySlot(1);
  assert.equal(ar.mag, 20);
  assert.equal(ar.reserve, 100);
  assert.equal(p9.mag, 13);
  assert.equal(p9.reserve, 91);
  assert.equal(ar.fireInterval, 0.10);
  assert.equal(p9.fireInterval, 0.13);
  assert.equal(ar.reloadTime, 1.56);
  assert.equal(p9.reloadTime, 1.06);
  assert.equal(ar.switchTime, 0.65);
  assert.equal(p9.switchTime, 0.2);
  assert.equal(ar.speedMult, 0.9);
  assert.equal(p9.speedMult, 1);
  // Falloff is given in studs: AR 50 → 150, handgun 50 → 100.
  assert.ok(Math.abs(ar.falloffStart - 14) < 1e-6);
  assert.ok(Math.abs(ar.falloffEnd - 42) < 1e-6);
  assert.ok(Math.abs(p9.falloffStart - 14) < 1e-6);
  assert.ok(Math.abs(p9.falloffEnd - 28) < 1e-6);

  // AR: 12 body / 15 crit → 6 / 7.5.
  assert.equal(damageAtDistance(ar, 5, false), 12);
  assert.equal(damageAtDistance(ar, 5, true), 15);
  assert.equal(damageAtDistance(ar, ar.falloffStart, false), 12);
  assert.equal(damageAtDistance(ar, ar.falloffStart, true), 15);
  assert.equal(damageAtDistance(ar, ar.falloffEnd, false), 6);
  assert.equal(damageAtDistance(ar, ar.falloffEnd, true), 8, '7.5 rounds to 8');
  // Handgun: 12 body / 15 crit → 6 / 6.
  assert.equal(damageAtDistance(p9, 5, false), 12);
  assert.equal(damageAtDistance(p9, 5, true), 15);
  assert.equal(damageAtDistance(p9, p9.falloffEnd, false), 6);
  assert.equal(damageAtDistance(p9, p9.falloffEnd, true), 6);
  // Mid-range sits between the two ends.
  const midAr = damageAtDistance(ar, (ar.falloffStart + ar.falloffEnd) / 2, false);
  assert.ok(midAr > 6 && midAr < 12, `AR mid damage=${midAr}`);
  const midP9 = damageAtDistance(p9, (p9.falloffStart + p9.falloffEnd) / 2, false);
  assert.ok(midP9 > 6 && midP9 < 12, `handgun mid damage=${midP9}`);
});

test('F swaps to fists, punches, enables a double jump, then swaps back', () => {
  const { room, shooter, target, now } = duel();
  place(shooter, 6, 5.8, 0, Math.atan2(1.0 - 1.62, 2.2));
  place(target, 6, 3.6, Math.PI, 0);
  room.events = [];
  const ammoBefore = shooter.ammo[0];
  send(room, shooter, now, { quickMelee: true });
  assert.equal(shooter.slot, 2, 'fists are equipped for the quick punch');
  assert.equal(shooter.quickReturnSlot, 0, 'previous slot is remembered');
  const melee = room.takeEvents().find((e) => e.type === 'melee');
  assert.ok(melee, 'melee event fired');
  assert.equal(melee.quick, true);
  assert.equal(melee.weaponId, 'fists');
  assert.equal(melee.hit, true);
  assert.equal(melee.damage, 30);
  assert.equal(target.health, MAX_HEALTH - 30);
  assert.equal(shooter.ammo[0], ammoBefore, 'AR ammo untouched');

  // While the quick-melee fists are out, a mid-air jump works.
  shooter.y = 2.0; shooter.grounded = false; shooter.vy = 0; shooter.airJumps = 0; shooter.prevJump = false;
  send(room, shooter, now + 0.05, { jump: true, doubleJump: true });
  assert.equal(shooter.airJumps, 1, 'fist double jump fired during quick melee');
  assert.ok(shooter.vy > 7, `double jump velocity=${shooter.vy}`);

  // Cooldown blocks another quick melee.
  send(room, shooter, now + 0.1, { quickMelee: false, jump: false });
  send(room, shooter, now + 0.15, { quickMelee: true });
  assert.equal(target.health, MAX_HEALTH - 30);

  // After the brief hold the previous weapon comes back automatically.
  room.tick(now + QUICK_MELEE_HOLD + 0.05);
  assert.equal(shooter.slot, 0, 'swapped back to the AR');
  assert.equal(shooter.quickReturnSlot, null);
  const evs = room.takeEvents();
  assert.ok(evs.some((e) => e.type === 'switch' && e.quickReturn === true && e.slot === 0));

  // After the cooldown, F works again.
  place(shooter, 6, 5.8, 0, Math.atan2(1.0 - 1.62, 2.2));
  place(target, 6, 3.6, Math.PI, 0);
  send(room, shooter, now + 0.7, { quickMelee: false, jump: false });
  send(room, shooter, now + 0.85, { quickMelee: true });
  assert.equal(target.health, MAX_HEALTH - 60);
  assert.equal(shooter.slot, 2);
});

test('G throws a grenade without switching slots and shares the utility count', () => {
  const { room, shooter, now } = duel();
  place(shooter, 6, 8, 0, 0.15);
  room.events = [];
  const ammoBefore = shooter.ammo[0];
  send(room, shooter, now, { quickUtility: true });
  assert.equal(shooter.grenades, 2, 'grenades are unlimited');
  assert.equal(room.grenades.length, 1);
  assert.equal(shooter.slot, 0, 'slot did not change');
  assert.equal(shooter.ammo[0], ammoBefore, 'AR ammo untouched');
  const throwEv = room.takeEvents().find((e) => e.type === 'throw');
  assert.equal(throwEv.quick, true);

  // Grenade cooldown is 30 seconds, blocking an immediate second throw.
  send(room, shooter, now + 0.1, { quickUtility: false });
  send(room, shooter, now + 0.2, { quickUtility: true });
  assert.equal(room.grenades.length, 1);
  const cooldownSnap = room.makeSnapshot(now + 0.2, []);
  assert.ok(cooldownSnap.players[0].grenadeCooldown > 29, 'snapshot carries the 30s cooldown');
  send(room, shooter, now + 25, { quickUtility: false });
  send(room, shooter, now + 25.1, { quickUtility: true });
  assert.equal(room.grenades.length, 1, 'still cooling down after 25s');
  // After 30 seconds, G throws another grenade.
  send(room, shooter, now + GRENADE_COOLDOWN + 0.05, { quickUtility: false });
  send(room, shooter, now + GRENADE_COOLDOWN + 0.1, { quickUtility: true });
  assert.equal(room.grenades.length, 2);
  // Grenades are unlimited: another 30 seconds gives another throw.
  send(room, shooter, now + GRENADE_COOLDOWN * 2 + 0.05, { quickUtility: false });
  send(room, shooter, now + GRENADE_COOLDOWN * 2 + 0.1, { quickUtility: true });
  assert.equal(room.grenades.length, 3);
  assert.equal(shooter.grenades, 2, 'inventory count is never consumed');
});

test('the 90-second round clock awards the round to whoever has more health', () => {
  const { room, players, now } = setupRoom(2);
  const [a, b] = players;
  a.health = 110;
  b.health = 60;
  // The clock starts when the match goes live.
  const live = room.makeSnapshot(now + 30, []);
  assert.ok(Math.abs(live.roundTimeLeft - (ROUND_TIME - 30)) < 0.05, `roundTimeLeft=${live.roundTimeLeft}`);
  assert.equal(live.state, 'live');

  room.tick(now + ROUND_TIME + 0.05);
  assert.equal(room.state, 'roundEnd');
  assert.equal(room.roundEndReason, 'time');
  assert.equal(room.roundTiebreak, false);
  assert.equal(room.roundWinnerId, a.id);
  assert.equal(a.kills, 1);
  assert.equal(b.kills, 0);
  const ev = room.takeEvents();
  assert.ok(ev.some((e) => e.type === 'roundTimeout' && e.winnerId === a.id && e.tiebreak === false));
  assert.ok(ev.some((e) => e.type === 'roundEnd' && e.reason === 'time'));

  // The next round restarts with a full 90-second clock and both at spawn.
  room.tick(now + ROUND_TIME + 0.05 + ROUND_END_TIME + 0.1);
  assert.equal(room.state, 'live');
  assert.equal(room.roundNumber, 2);
  assert.equal(a.kills, 1);
  assert.equal(a.health, MAX_HEALTH);
  assert.equal(b.health, MAX_HEALTH);
  assert.ok(room.roundEndsAt > now + ROUND_TIME + ROUND_END_TIME + ROUND_TIME - 1);
});

test('equal health at time is a random tiebreak', () => {
  const first = setupRoom(2, () => 0.1);
  const [a1, b1] = first.players;
  a1.health = 90; b1.health = 90;
  first.room.tick(first.now + ROUND_TIME + 0.05);
  assert.equal(first.room.state, 'roundEnd');
  assert.equal(first.room.roundEndReason, 'time');
  assert.equal(first.room.roundTiebreak, true);
  assert.equal(first.room.roundWinnerId, a1.id, 'rng below 0.5 picks the first player');
  assert.equal(a1.kills, 1);

  const second = setupRoom(2, () => 0.9);
  const [a2, b2] = second.players;
  a2.health = 90; b2.health = 90;
  second.room.tick(second.now + ROUND_TIME + 0.05);
  assert.equal(second.room.roundTiebreak, true);
  assert.equal(second.room.roundWinnerId, b2.id, 'rng above 0.5 picks the second player');
  assert.equal(b2.kills, 1);
  assert.equal(a2.kills, 0);
});

test('a round that already has an elimination ends immediately, not at the clock', () => {
  const { room, shooter, target, now } = duel();
  target.health = 5;
  send(room, shooter, now + ROUND_TIME - 2, { fire: true, trigger: true });
  assert.equal(room.state, 'roundEnd');
  assert.equal(room.roundEndReason, 'elimination');
  assert.equal(room.roundWinnerId, shooter.id);
  assert.equal(shooter.kills, 1);
});

test('magazines refill from a finite reserve and run dry', () => {
  const { room, shooter, target, now } = duel();
  const ar = weaponBySlot(0);
  shooter.ammo[0] = 2;
  shooter.reserve[0] = 100;
  send(room, shooter, now, { reload: true });
  room.tick(now + ar.reloadTime + 0.01);
  assert.equal(shooter.ammo[0], ar.mag, 'mag refilled');
  assert.equal(shooter.reserve[0], 100 - (ar.mag - 2), 'only the missing rounds were drawn');

  // Draining most of the reserve: an empty mag reload takes only what is left.
  shooter.ammo[0] = 0;
  shooter.reserve[0] = 7;
  shooter.reloadEndAt = 0;
  room.tick(now + ar.reloadTime + 0.02);
  send(room, shooter, now + ar.reloadTime + 0.05, { reload: true });
  room.tick(now + ar.reloadTime * 2 + 0.1);
  assert.equal(shooter.ammo[0], 7);
  assert.equal(shooter.reserve[0], 0, 'reserve is empty');

  // Empty mag and empty reserve: no reload and no shot.
  shooter.ammo[0] = 0;
  shooter.nextFireAt = 0;
  room.takeEvents();
  send(room, shooter, now + ar.reloadTime * 2 + 0.3, { reload: true, fire: true, trigger: true });
  assert.equal(shooter.reloadEndAt, 0, 'cannot reload with no spare rounds');
  assert.equal(shooter.ammo[0], 0);
  assert.ok(!room.takeEvents().some((e) => e.type === 'shot'));

  // The handgun keeps its own reserve.
  const p9 = weaponBySlot(1);
  assert.equal(shooter.reserve[1], p9.reserve);

  // A new round restores both magazine and reserve.
  target.health = 1;
  shooter.ammo[0] = 1;
  shooter.nextFireAt = 0;
  place(shooter, 6, 6, 0, BODY_PITCH);
  place(target, 6, 3, Math.PI, 0);
  send(room, shooter, now + ar.reloadTime * 2 + 0.4, { fire: true, trigger: true });
  assert.equal(room.state, 'roundEnd');
  room.tick(now + ar.reloadTime * 2 + 0.4 + ROUND_END_TIME + 0.1);
  assert.equal(shooter.ammo[0], ar.mag);
  assert.equal(shooter.reserve[0], ar.reserve);
  assert.equal(shooter.reserve[1], p9.reserve);
});

test('burst rifle fires three shots 0.08s apart, then waits 0.60s', () => {
  const room = new Room('BURST');
  const a = room.addPlayer('p1', 'ALPHA', 100, { primary: 'br3' });
  const b = room.addPlayer('p2', 'BRAVO', 100);
  room.setReady(a, 100);
  room.setReady(b, 100);
  const now = 100 + COUNTDOWN_TIME + 0.2;
  room.tick(now);
  assert.equal(room.state, 'live');
  place(a, 6, 6, 0, BODY_PITCH);
  place(b, 6, 3, Math.PI, 0);
  b.invulnUntil = 0;
  room.takeEvents();
  const br = weaponBySlot(0, 'br3');
  assert.equal(br.id, 'br3');
  assert.equal(br.mag, 12);
  assert.equal(br.reserve, 60);
  assert.equal(br.reloadTime, 1.6);
  assert.equal(br.switchTime, 0.75);
  assert.equal(br.speedMult, 0.9);
  assert.equal(br.burst, 3);
  assert.equal(br.burstDelay, 0.08);
  assert.equal(br.fireInterval, 0.6);
  assert.ok(Math.abs(br.falloffStart - 16.8) < 1e-6);
  assert.ok(Math.abs(br.falloffEnd - 56) < 1e-6);
  assert.equal(a.ammo[0], 12);
  assert.equal(a.reserve[0], 60);

  // One trigger pull = one full burst, even if the trigger is released.
  send(room, a, now, { fire: true, trigger: true, aim: true });
  assert.equal(a.ammo[0], 11, 'first shot is immediate');
  assert.equal(a.burstLeft, 2);
  send(room, a, now + 0.04, {});
  assert.equal(a.ammo[0], 11, 'second shot waits for the 0.08s burst delay');
  send(room, a, now + 0.08, {});
  assert.equal(a.ammo[0], 10);
  send(room, a, now + 0.16, {});
  assert.equal(a.ammo[0], 9, 'third shot lands');
  assert.equal(a.burstLeft, 0);
  assert.equal(b.health, MAX_HEALTH - 60, '3 × 20 damage');

  // Holding the trigger before the 0.60s cooldown does nothing.
  send(room, a, now + 0.5, { fire: true, trigger: true, aim: true });
  room.tick(now + 0.70);
  assert.equal(a.ammo[0], 9, 'still cooling down from the last burst shot');
  // 0.16 + 0.60 = 0.76 after the first trigger: next burst starts.
  send(room, a, now + 0.77, { fire: true, trigger: true, aim: true });
  assert.equal(a.ammo[0], 8);
  assert.equal(a.burstLeft, 2);

  // Switching weapons cancels a burst in progress.
  room.setSlot(a, 1, now + 0.8);
  assert.equal(a.burstLeft, 0);
  room.tick(now + 1.0);
  assert.equal(a.ammo[0], 8, 'cancelled burst fires no more shots');
});

test('burst rifle damage falls off from 20/25 up close to 10/12.5 at range', () => {
  const br = weaponBySlot(0, 'br3');
  assert.equal(damageAtDistance(br, 4, false), 20);
  assert.equal(damageAtDistance(br, 4, true), 25);
  assert.equal(damageAtDistance(br, br.falloffStart, false), 20);
  assert.equal(damageAtDistance(br, br.falloffEnd, false), 10);
  assert.equal(damageAtDistance(br, br.falloffEnd, true), 13, '12.5 rounds to 13');
  const mid = damageAtDistance(br, (br.falloffStart + br.falloffEnd) / 2, false);
  assert.ok(mid > 10 && mid < 20, `burst mid damage=${mid}`);
});

test('rifles slow movement by 10%; the handgun is normal speed', () => {
  const room = new Room('SPEED');
  const a = room.addPlayer('p1', 'ALPHA', 100);
  room.setReady(a, 100);
  room.takeEvents();
  // Walk east for 2 seconds with the AR equipped.
  a.x = -8; a.z = 6; a.yaw = 0;
  let t = 100;
  for (let i = 0; i < 120; i++) { t += 1 / 60; send(room, a, t, { right: true }); }
  const arDist = a.x + 8;
  // Same walk with the handgun.
  room.setSlot(a, 1, t + 1);
  a.x = -8; a.z = 6; a.vx = 0; a.vz = 0; a.switchEndAt = 0;
  t += 2;
  for (let i = 0; i < 120; i++) { t += 1 / 60; send(room, a, t, { right: true }); }
  const p9Dist = a.x + 8;
  assert.ok(arDist > 5, `AR moved ${arDist.toFixed(2)}m`);
  assert.ok(Math.abs(p9Dist / arDist - 1 / 0.9) < 0.02, `p9=${p9Dist.toFixed(2)} ar=${arDist.toFixed(2)}`);
});
