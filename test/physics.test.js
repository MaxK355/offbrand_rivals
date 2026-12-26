import test from 'node:test';
import assert from 'node:assert/strict';
import { COLLIDERS, MAP, RAY_COLLIDERS, spawnPoint } from '../shared/map.js';
import {
  makeBody, stepMovement, viewDir, rayAABB, rayWorld, bodyHitbox, headHitbox,
  stepGrenade, raySphere, PLAYER_RADIUS, PLAYER_HEIGHT, JUMP_SPEED, GRAVITY,
} from '../shared/physics.js';
import { SIM_DT } from '../shared/constants.js';

const idle = (over = {}) => ({
  yaw: 0, pitch: 0, up: false, down: false, left: false, right: false,
  jump: false, sprint: false, aim: false, ...over,
});

test('map geometry is 180-degree rotationally symmetric and spawns are clear', () => {
  assert.equal(MAP.spawns.length, 2);
  for (const b of MAP.boxes) {
    if (b.id === 'high-ground') continue;
    const twin = MAP.boxes.find((o) => o.id !== b.id &&
      Math.abs(o.x + b.x) < 1e-6 && Math.abs(o.z + b.z) < 1e-6 &&
      o.w === b.w && o.d === b.d && o.h === b.h && (o.base ?? 0) === (b.base ?? 0));
    assert.ok(twin, `missing rotational twin for ${b.id}`);
  }
  for (const ramp of MAP.ramps) {
    const twin = MAP.ramps.find((o) => o.id !== ramp.id &&
      Math.abs(o.x + ramp.x) < 1e-6 &&
      Math.abs(o.zLow + ramp.zLow) < 1e-6 &&
      Math.abs(o.zHigh + ramp.zHigh) < 1e-6 &&
      o.w === ramp.w && o.h === ramp.h);
    assert.ok(twin, `missing rotational twin for ${ramp.id}`);
  }
  const r = PLAYER_RADIUS + 0.05;
  for (const [i, s] of MAP.spawns.entries()) {
    for (const box of COLLIDERS) {
      const overlap = s.x + r > box.minX && s.x - r < box.maxX &&
                      s.z + r > box.minZ && s.z - r < box.maxZ && box.minY < 2;
      assert.equal(overlap, false, `spawn ${i} overlaps ${box.id}`);
    }
  }
});

test('walking forward from the south spawn stops at the spawn wall', () => {
  const s = spawnPoint(0);
  const body = makeBody(s.x, 0, s.z, s.yaw);
  for (let i = 0; i < 120; i++) stepMovement(body, idle({ up: true }), COLLIDERS, SIM_DT, MAP.ramps);
  assert.ok(body.z > 5.5 && body.z < 5.6, `stopped at the wall, z=${body.z}`);
  assert.ok(Math.abs(body.x) < 0.01);
  assert.ok(body.grounded);
});

test('strafing right moves east when facing north', () => {
  const body = makeBody(0, 0, 8, 0);
  for (let i = 0; i < 30; i++) stepMovement(body, idle({ right: true }), COLLIDERS, SIM_DT);
  assert.ok(body.x > 1.5);
  assert.ok(Math.abs(body.z - 8) < 0.01);
});

test('players cannot walk through the high ground or perimeter walls', () => {
  const body = makeBody(0, 0, 7, 0);
  for (let i = 0; i < 120; i++) stepMovement(body, idle({ up: true }), COLLIDERS, SIM_DT, MAP.ramps);
  assert.ok(body.z >= 1.5 + PLAYER_RADIUS - 1e-3, `stopped at z=${body.z}`);

  const wall = makeBody(0, 0, 9, 0);
  for (let i = 0; i < 120; i++) stepMovement(wall, idle({ down: true }), COLLIDERS, SIM_DT, MAP.ramps);
  assert.ok(wall.z <= MAP.half - PLAYER_RADIUS + 1e-3, `stopped at z=${wall.z}`);
});

test('jump reaches ~1.4m and returns to the ground', () => {
  const body = makeBody(0, 0, 8, 0);
  stepMovement(body, idle({ jump: true }), COLLIDERS, SIM_DT);
  let peak = 0;
  let landed = false;
  for (let i = 0; i < 120; i++) {
    stepMovement(body, idle(), COLLIDERS, SIM_DT);
    peak = Math.max(peak, body.y);
    if (i > 5 && body.grounded) { landed = true; break; }
  }
  const expected = (JUMP_SPEED * JUMP_SPEED) / (2 * GRAVITY);
  assert.ok(Math.abs(peak - expected) < 0.12, `peak=${peak} expected≈${expected}`);
  assert.ok(landed);
  assert.equal(body.y, 0);
});

test('the boundary ramp is steep, standalone, and a running jump can reach the high ground', () => {
  // Walk up the steep ramp against the east boundary.
  const body = makeBody(8.5, 0, 8.8, 0);
  let atTop = false;
  for (let i = 0; i < 180; i++) {
    stepMovement(body, idle({ up: body.z > 3.6 }), COLLIDERS, SIM_DT, MAP.ramps);
    if (body.z <= 3.9 && body.z > 3.2) {
      atTop = Math.abs(body.y - 5.2) < 0.01 && body.grounded;
      break;
    }
  }
  assert.ok(atTop, `should stand on the ramp top, y=${body.y} z=${body.z}`);
  assert.ok(body.x > 2.5, 'ramp is separated from the high ground');

  // Walking straight off the lip drops into the gap.
  const walker = makeBody(8.5, 5.2, 3.6, 0);
  for (let i = 0; i < 40; i++) stepMovement(walker, idle({ up: true }), COLLIDERS, SIM_DT, MAP.ramps);
  assert.ok(walker.y < 3.0, `no walkable connection; walker y=${walker.y} z=${walker.z}`);

  // A sprinting jump from the ramp lip toward the high ground lands on it.
  const yaw = Math.atan2(6.8, 3.6); // face the platform centre from the lip
  const jumper = makeBody(6.8, 5.2, 3.6, yaw);
  jumper.grounded = true;
  jumper.vx = -Math.sin(yaw) * 8.6;
  jumper.vz = -Math.cos(yaw) * 8.6;
  stepMovement(jumper, idle({ up: true, sprint: true, jump: true, yaw }), COLLIDERS, SIM_DT, MAP.ramps);
  let landed = false;
  for (let i = 0; i < 90; i++) {
    stepMovement(jumper, idle({ up: true, sprint: true, yaw }), COLLIDERS, SIM_DT, MAP.ramps);
    if (jumper.grounded && jumper.y > 5.15 && jumper.x < 2.4 && jumper.z < 1.9) { landed = true; break; }
  }
  assert.ok(landed, `running jump should reach the high ground, x=${jumper.x} z=${jumper.z} y=${jumper.y}`);
});

test('ramp levels out at its full 5.2m height on the flat top lip', () => {
  const body = makeBody(8.5, 0, 8.8, 0);
  let leveled = false;
  for (let i = 0; i < 120; i++) {
    stepMovement(body, idle({ up: body.z > 3.6 }), COLLIDERS, SIM_DT, MAP.ramps);
    if (body.z <= 3.9 && body.z > 3.2) {
      leveled = Math.abs(body.y - 5.2) < 0.01 && body.grounded;
      break;
    }
  }
  assert.ok(leveled, `expected full height on the ramp top, y=${body.y} z=${body.z}`);
});

test('ramps block entry from the high side', () => {
  const body = makeBody(4.0, 0, 6, 0);
  for (let i = 0; i < 90; i++) stepMovement(body, idle({ right: true }), COLLIDERS, SIM_DT, MAP.ramps);
  assert.ok(body.x > 6.6, `blocked at the ramp side, x=${body.x}`);
  assert.ok(body.x < 6.8, `blocked at the ramp side, x=${body.x}`);
});

test('ray helpers hit boxes and stop at the nearest surface', () => {
  const box = { minX: -1, maxX: 1, minY: 0, maxY: 2, minZ: -3, maxZ: -1 };
  assert.equal(rayAABB([0, 1, 0], [0, 0, -1], box), 1);
  assert.equal(rayAABB([0, 3, 0], [0, 0, -1], box), Infinity);
  assert.equal(rayAABB([0, 1, -5], [0, 0, -1], box), Infinity);
  const t = rayWorld([0, 1.2, 3], viewDir(0, 0), RAY_COLLIDERS);
  assert.ok(Number.isFinite(t));
  // Looking north from just south of the high ground: its face at z=1.5 is hit first.
  assert.ok(Math.abs(t - (3 - 1.5)) < 0.01, `platform t=${t}`);
});

test('raySphere returns the near intersection', () => {
  assert.equal(raySphere([0, 0, 5], [0, 0, -1], [0, 0, 0], 1), 4);
  assert.equal(raySphere([0, 2, 5], [0, 0, -1], [0, 0, 0], 1), Infinity);
  assert.equal(raySphere([0, 0, -5], [0, 0, -1], [0, 0, 0], 1), Infinity);
});

test('hitboxes cover body and head', () => {
  const p = { x: 2, y: 0, z: -3 };
  const body = bodyHitbox(p);
  const head = headHitbox(p);
  assert.ok(body.minY <= 0 && body.maxY >= 1.5);
  assert.ok(head.minY > 1.4 && head.maxY <= PLAYER_HEIGHT + 0.1);
  assert.ok(head.minX > body.minX);
});

test('grenades bounce off walls, the floor and crates, then settle', () => {
  const g = { x: 0, y: 1.2, z: 8, vx: 0, vy: 6, vz: -14 };
  let totalBounces = 0;
  for (let i = 0; i < 300; i++) {
    totalBounces += stepGrenade(g, SIM_DT, RAY_COLLIDERS, MAP.half);
    assert.ok(g.y >= 0.13, `grenade went below floor: ${g.y}`);
    assert.ok(Math.abs(g.x) <= MAP.half && Math.abs(g.z) <= MAP.half);
  }
  assert.ok(totalBounces > 0);
  assert.ok(Math.hypot(g.vx, g.vz) < 2, 'should have slowed down');
});

test('fists grant one mid-air jump; other slots cannot double jump', () => {
  const base = { jump: false, doubleJump: false };
  const step = (body, over) => stepMovement(body, idle({ ...base, ...over }), COLLIDERS, SIM_DT, MAP.ramps);

  // Fists: ground jump, release, then press again near the apex.
  const f = makeBody(6, 0, 8, 0);
  step(f, { jump: true, doubleJump: true });
  step(f, { jump: false, doubleJump: true });
  let peak1 = f.y;
  for (let i = 0; i < 18; i++) { step(f, {}); peak1 = Math.max(peak1, f.y); }
  assert.ok(f.y > 1.0, `should still be airborne near apex, y=${f.y}`);
  step(f, { jump: true, doubleJump: true });
  assert.equal(f.airJumps, 1);
  // Holding jump must not grant another air jump.
  step(f, { jump: true, doubleJump: true });
  let peak2 = f.y;
  let landed = false;
  for (let i = 0; i < 120; i++) {
    step(f, { jump: false });
    peak2 = Math.max(peak2, f.y);
    if (f.grounded) { landed = true; break; }
  }
  assert.ok(peak2 > peak1 + 0.7, `double jump should add height: ${peak1} -> ${peak2}`);
  assert.ok(landed);
  assert.equal(f.airJumps, 0, 'air jump resets on landing');

  // Rifle equipped: a mid-air jump press does nothing.
  const g = makeBody(6, 0, 8, 0);
  step(g, { jump: true, doubleJump: false });
  step(g, { jump: false, doubleJump: false });
  for (let i = 0; i < 10; i++) step(g, {});
  step(g, { jump: true, doubleJump: false });
  let peakG = g.y;
  for (let i = 0; i < 120; i++) {
    step(g, {});
    peakG = Math.max(peakG, g.y);
    if (g.grounded) break;
  }
  assert.ok(peakG < 1.5, `no double jump without fists, peak=${peakG}`);
});


test('slide gives a forward burst on the ground and is rate limited', () => {
  const body = makeBody(12, 0, 15, 0);
  for (let i = 0; i < 30; i++) stepMovement(body, idle({ up: true }), COLLIDERS, SIM_DT, MAP.ramps);
  stepMovement(body, idle({ up: true, slide: true }), COLLIDERS, SIM_DT, MAP.ramps);
  assert.equal(body.sliding, true);
  const startSpeed = Math.hypot(body.vx, body.vz);
  assert.ok(startSpeed > 9.5, `slide burst speed=${startSpeed}`);

  // Slide lasts about 0.65s, then normal movement resumes.
  for (let i = 0; i < 50; i++) stepMovement(body, idle({}), COLLIDERS, SIM_DT, MAP.ramps);
  assert.equal(body.sliding, false);
  assert.ok(body.slideCooldown > 0, 'slide cooldown is still running');

  // A slide pressed during the cooldown does nothing.
  stepMovement(body, idle({ slide: true }), COLLIDERS, SIM_DT, MAP.ramps);
  assert.equal(body.sliding, false);

  // Once the cooldown expires, sliding works again while moving.
  for (let i = 0; i < 30; i++) stepMovement(body, idle({}), COLLIDERS, SIM_DT, MAP.ramps);
  for (let i = 0; i < 20; i++) stepMovement(body, idle({ up: true }), COLLIDERS, SIM_DT, MAP.ramps);
  stepMovement(body, idle({ up: true, slide: true }), COLLIDERS, SIM_DT, MAP.ramps);
  assert.equal(body.sliding, true);
});

test('jumping out of a slide keeps the slide alive in the air', () => {
  const body = makeBody(6, 0, 8, 0);
  for (let i = 0; i < 30; i++) stepMovement(body, idle({ up: true }), COLLIDERS, SIM_DT, MAP.ramps);
  stepMovement(body, idle({ up: true, slide: true }), COLLIDERS, SIM_DT, MAP.ramps);
  assert.equal(body.sliding, true);
  stepMovement(body, idle({ jump: true, doubleJump: false }), COLLIDERS, SIM_DT, MAP.ramps);
  assert.equal(body.sliding, true, 'slide continues after jumping');
  assert.equal(body.grounded, false);
  assert.ok(body.vy > 7, 'jump velocity applied');
  assert.ok(Math.hypot(body.vx, body.vz) > 8, 'slide momentum kept');
});

test('a slide keeps its momentum through the air after leaving the ground', () => {
  const body = makeBody(6, 0, 8, 0);
  for (let i = 0; i < 30; i++) stepMovement(body, idle({ up: true }), COLLIDERS, SIM_DT, MAP.ramps);
  stepMovement(body, idle({ up: true, slide: true }), COLLIDERS, SIM_DT, MAP.ramps);
  assert.equal(body.sliding, true);
  // Simulate sliding off a ledge: no ground under the player any more.
  body.grounded = false;
  body.y = 2.0;
  body.vy = 0;
  for (let i = 0; i < 15; i++) stepMovement(body, idle({}), COLLIDERS, SIM_DT, MAP.ramps);
  assert.equal(body.sliding, true, 'still sliding in the air');
  assert.ok(Math.hypot(body.vx, body.vz) > 6, `air slide speed=${Math.hypot(body.vx, body.vz)}`);
  for (let i = 0; i < 50; i++) stepMovement(body, idle({}), COLLIDERS, SIM_DT, MAP.ramps);
  assert.equal(body.sliding, false, 'slide ends on its timer');
});

test('double jump redirects horizontal momentum toward where the cursor faces', () => {
  const body = makeBody(6, 3, 8, 0); // yaw 0 faces north (-Z)
  body.grounded = false;
  body.vx = 6; body.vz = 0;
  body.prevJump = false; body.airJumps = 0;
  stepMovement(body, idle({ jump: true, doubleJump: true }), COLLIDERS, SIM_DT, MAP.ramps);
  assert.equal(body.airJumps, 1);
  assert.ok(body.vz < -8, `redirected north, vz=${body.vz}`);
  assert.ok(Math.abs(body.vx) < 0.1, `sideways momentum replaced, vx=${body.vx}`);
});


test('sliding downhill on a ramp is faster and lasts longer than a flat slide', () => {
  // Flat-ground reference slide.
  const flat = makeBody(6, 0, 8, 0);
  for (let i = 0; i < 20; i++) stepMovement(flat, idle({ up: true }), COLLIDERS, SIM_DT, MAP.ramps);
  stepMovement(flat, idle({ up: true, slide: true }), COLLIDERS, SIM_DT, MAP.ramps);
  for (let i = 0; i < 10; i++) stepMovement(flat, idle({ up: true }), COLLIDERS, SIM_DT, MAP.ramps);
  const flatTime = flat.slideTime;
  const flatSpeed = Math.hypot(flat.vx, flat.vz);

  // Downhill slide on the south-east ramp (facing +Z, toward the low edge).
  const surface = 5.2 * (8.4 - 6.5) / 4.5;
  const ramp = makeBody(8.5, surface, 6.5, Math.PI);
  ramp.grounded = true;
  stepMovement(ramp, idle({ up: true, slide: true, yaw: Math.PI }), COLLIDERS, SIM_DT, MAP.ramps);
  for (let i = 0; i < 10; i++) stepMovement(ramp, idle({ up: true, yaw: Math.PI }), COLLIDERS, SIM_DT, MAP.ramps);
  const rampTime = ramp.slideTime;
  const rampSpeed = Math.hypot(ramp.vx, ramp.vz);

  assert.ok(ramp.slideBoost > 0.5, `gravity boost missing: ${ramp.slideBoost}`);
  assert.ok(rampSpeed > flatSpeed + 1, `ramp slide should be faster: ${rampSpeed} vs ${flatSpeed}`);
  assert.ok(rampTime > flatTime + 0.05, `ramp slide should last longer: ${rampTime} vs ${flatTime}`);

  // It still ends eventually.
  for (let i = 0; i < 120; i++) stepMovement(ramp, idle({ yaw: Math.PI }), COLLIDERS, SIM_DT, MAP.ramps);
  assert.equal(ramp.sliding, false);
  assert.equal(ramp.slideBoost, 0);
});


test('double jump follows movement keys relative to the cursor', () => {
  // Facing north: W = -Z, S = +Z, A = -X, D = +X.
  const body = makeBody(6, 3, 8, 0);
  body.grounded = false;
  body.prevJump = false; body.airJumps = 0;
  stepMovement(body, idle({ down: true, left: true, jump: true, doubleJump: true }), COLLIDERS, SIM_DT, MAP.ramps);
  const inv = 1 / Math.sqrt(2);
  assert.ok(Math.abs(body.vx - (-8.5 * inv)) < 0.05, `backward+left vx=${body.vx}`);
  assert.ok(Math.abs(body.vz - (8.5 * inv)) < 0.05, `backward+left vz=${body.vz}`);
  assert.equal(body.airJumps, 1);

  // Forward+right while facing north goes north-east.
  const body2 = makeBody(6, 3, 8, 0);
  body2.grounded = false; body2.prevJump = false; body2.airJumps = 0;
  stepMovement(body2, idle({ up: true, right: true, jump: true, doubleJump: true }), COLLIDERS, SIM_DT, MAP.ramps);
  assert.ok(Math.abs(body2.vx - (8.5 * inv)) < 0.05, `forward+right vx=${body2.vx}`);
  assert.ok(Math.abs(body2.vz - (-8.5 * inv)) < 0.05, `forward+right vz=${body2.vz}`);

  // No movement keys: keep the cursor-facing redirect.
  const body3 = makeBody(6, 3, 8, Math.PI / 2); // facing west (-X)
  body3.grounded = false; body3.prevJump = false; body3.airJumps = 0;
  stepMovement(body3, idle({ jump: true, doubleJump: true, yaw: Math.PI / 2 }), COLLIDERS, SIM_DT, MAP.ramps);
  assert.ok(body3.vx < -8, `no-key redirect vx=${body3.vx}`);
  assert.ok(Math.abs(body3.vz) < 0.1, `no-key redirect vz=${body3.vz}`);
});

test('a fists double jump from the ramp top cannot leave the arena', () => {
  const lim = MAP.half - PLAYER_RADIUS;
  // East ramp top lip sits against the east perimeter wall. Face the wall (+X).
  const run = (startX, startZ, yaw, forwardKey) => {
    const body = makeBody(startX, 5.2, startZ, yaw);
    body.grounded = true;
    let maxY = 0;
    let maxAbsX = 0;
    let maxAbsZ = 0;
    for (let i = 0; i < 300; i++) {
      // Jump, then press jump again around the apex for the double jump.
      const jump = i === 1 || (i >= 26 && i < 33);
      stepMovement(body, idle({ [forwardKey]: true, sprint: true, jump, doubleJump: true }), COLLIDERS, SIM_DT, MAP.ramps, MAP.half);
      maxY = Math.max(maxY, body.y);
      maxAbsX = Math.max(maxAbsX, Math.abs(body.x));
      maxAbsZ = Math.max(maxAbsZ, Math.abs(body.z));
      assert.ok(body.x >= -lim - 1e-6 && body.x <= lim + 1e-6, `frame ${i}: x=${body.x.toFixed(3)} left the arena`);
      assert.ok(body.z >= -lim - 1e-6 && body.z <= lim + 1e-6, `frame ${i}: z=${body.z.toFixed(3)} left the arena`);
    }
    return { body, maxY, maxAbsX, maxAbsZ };
  };

  // The jump really does clear the 7m perimeter wall height (this is the bug).
  const east = run(8.6, 3.6, -Math.PI / 2, 'up');
  assert.ok(east.maxY > MAP.wallHeight, `jump peaked at ${east.maxY.toFixed(2)}m, expected > ${MAP.wallHeight}m`);
  assert.ok(east.maxAbsX <= lim + 1e-6, `east: max |x| = ${east.maxAbsX}`);

  // Mirrored north-west ramp against the west wall.
  const west = run(-8.6, -3.6, Math.PI / 2, 'up');
  assert.ok(west.maxY > MAP.wallHeight);
  assert.ok(west.maxAbsX <= lim + 1e-6, `west: max |x| = ${west.maxAbsX}`);

  // Straight off the 5.2m high ground toward the north wall (double jump, no ramp).
  const north = run(0, -1.4, 0, 'up');
  assert.ok(north.maxAbsZ <= lim + 1e-6, `north: max |z| = ${north.maxAbsZ}`);
  assert.ok(north.body.z >= -lim - 1e-6);
});

test('the 0.42m ledge step-up still works as designed', () => {
  // Walk into a box whose top is within RAMP_STEP of the player's feet: the
  // player steps up onto it instead of being blocked.
  const ledge = {
    id: 'ledge', minX: 1, maxX: 3, minY: 0, maxY: 0.36, minZ: -1, maxZ: 1,
  };
  const body = makeBody(0, 0, 0, -Math.PI / 2); // facing +X
  body.grounded = true;
  for (let i = 0; i < 30; i++) stepMovement(body, idle({ up: true, yaw: -Math.PI / 2 }), [ledge], SIM_DT);
  assert.ok(body.x > 1.3, `walked onto the ledge (x=${body.x.toFixed(2)})`);
  assert.equal(body.y, 0.36, 'feet are on top of the ledge');
  assert.equal(body.grounded, true);
});
