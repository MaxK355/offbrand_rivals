import {
  EYE_HEIGHT,
  PLAYER_HEIGHT,
  PLAYER_RADIUS,
} from './constants.js';

export { EYE_HEIGHT, PLAYER_HEIGHT, PLAYER_RADIUS };

export const MOVE_SPEED = 6.4;
export const SPRINT_SPEED = 8.6;
export const ADS_SPEED = 4.1;
export const GROUND_ACCEL = 58;
export const AIR_ACCEL = 15;
export const GRAVITY = 24;
export const JUMP_SPEED = 8.2;
export const EPS = 1e-4;
export const RAMP_STEP = 0.42;
export const SLIDE_DURATION = 0.65;
export const SLIDE_SPEED_START = 9.8;
export const SLIDE_SPEED_END = 5.0;
export const SLIDE_COOLDOWN = 1.0;
export const DOUBLE_JUMP_SPEED = 8.5;

function rampSurface(ramp, z) {
  const zEnd = ramp.zSlopeEnd ?? ramp.zHigh;
  if (ramp.zLow > zEnd) {
    if (z <= zEnd) return ramp.h;
    const t = (ramp.zLow - z) / (ramp.zLow - zEnd);
    return ramp.h * Math.max(0, Math.min(1, t));
  }
  if (z >= zEnd) return ramp.h;
  const t = (z - ramp.zLow) / (zEnd - ramp.zLow);
  return ramp.h * Math.max(0, Math.min(1, t));
}

function rampOverlap(ramp, x, z, r) {
  const zMin = Math.min(ramp.zLow, ramp.zHigh);
  const zMax = Math.max(ramp.zLow, ramp.zHigh);
  return x + r > ramp.x - ramp.w / 2 && x - r < ramp.x + ramp.w / 2 &&
         z + r > zMin && z - r < zMax;
}

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export function makeBody(x, y, z, yaw = 0) {
  return {
    x, y, z, vx: 0, vy: 0, vz: 0, yaw, pitch: 0, grounded: true,
    airJumps: 0, prevJump: false,
    sliding: false, slideTime: 0, slideDirX: 0, slideDirZ: 0, slideCooldown: 0, slideBoost: 0,
  };
}

export function copyBody(dst, src) {
  dst.x = src.x; dst.y = src.y; dst.z = src.z;
  dst.vx = src.vx; dst.vy = src.vy; dst.vz = src.vz;
  dst.yaw = src.yaw; dst.pitch = src.pitch;
  dst.grounded = src.grounded;
  dst.airJumps = src.airJumps ?? 0;
  dst.prevJump = !!src.prevJump;
  dst.sliding = !!src.sliding;
  dst.slideTime = src.slideTime ?? 0;
  dst.slideDirX = src.slideDirX ?? 0;
  dst.slideDirZ = src.slideDirZ ?? 0;
  dst.slideCooldown = src.slideCooldown ?? 0;
  dst.slideBoost = src.slideBoost ?? 0;
  return dst;
}

// Horizontal forward / right vectors for a yaw where 0 looks down -Z.
export function yawBasis(yaw) {
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  return { fx: -s, fz: -c, rx: c, rz: -s };
}

export function viewDir(yaw, pitch) {
  const cp = Math.cos(pitch);
  return [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
}

function overlapsHorizontally(x, z, r, box) {
  return x + r > box.minX + EPS && x - r < box.maxX - EPS &&
         z + r > box.minZ + EPS && z - r < box.maxZ - EPS;
}

// Axis-separated AABB collision. The body position is at the player's feet.
// `bounds` (the arena half-size) is a hard horizontal limit so that jumping
// or being blasted over a perimeter wall can never put a player outside the map.
export function stepMovement(body, input, colliders, dt, ramps = [], bounds = null) {
  body.yaw = input.yaw;
  body.pitch = clamp(input.pitch, -1.5, 1.5);

  const fwd = (input.up ? 1 : 0) - (input.down ? 1 : 0);
  const strafe = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  const basis = yawBasis(body.yaw);
  let wishX = basis.fx * fwd + basis.rx * strafe;
  let wishZ = basis.fz * fwd + basis.rz * strafe;
  const wishLen = Math.hypot(wishX, wishZ);
  if (wishLen > 0) {
    wishX /= wishLen;
    wishZ /= wishLen;
  }

  let speed = MOVE_SPEED;
  if (input.aim) speed = ADS_SPEED;
  else if (input.sprint && fwd > 0) speed = SPRINT_SPEED;
  if (wishLen === 0 && input.aim) speed = ADS_SPEED;
  // Heavier weapons (e.g. a rifle) slow the operator down while equipped.
  speed *= input.speedMult ?? 1;

  const targetX = wishX * speed;
  const targetZ = wishZ * speed;

  if (body.slideCooldown > 0) body.slideCooldown = Math.max(0, body.slideCooldown - dt);

  // A slide keeps its momentum even after leaving the ground (ledge, ramp lip,
  // or a jump). It only ends when its timer runs out. Sliding downhill on a
  // ramp adds gravity acceleration and stretches the slide timer.
  if (body.sliding) {
    body.slideTime -= dt;
    let ramp = null;
    if (body.grounded) {
      for (const r of ramps) {
        if (!rampOverlap(r, body.x, body.z, PLAYER_RADIUS)) continue;
        if (Math.abs(body.y - rampSurface(r, body.z)) > 0.2) continue;
        ramp = r;
        break;
      }
    }
    if (ramp) {
      const slopeEnd = ramp.zSlopeEnd ?? ramp.zHigh;
      const onSlope = ramp.zLow > ramp.zHigh ? body.z >= slopeEnd : body.z <= slopeEnd;
      const downZ = Math.sign(ramp.zLow - ramp.zHigh);
      const downhill = onSlope ? body.slideDirZ * downZ : 0;
      if (downhill > 0) {
        const run = Math.abs(ramp.zLow - slopeEnd);
        const slopeAccel = GRAVITY * (ramp.h / Math.hypot(ramp.h, run));
        body.slideBoost = Math.min(7, (body.slideBoost || 0) + slopeAccel * downhill * dt);
        body.slideTime = Math.min(SLIDE_DURATION * 1.5, body.slideTime + dt * 1.25 * downhill);
      } else {
        body.slideBoost = Math.max(0, (body.slideBoost || 0) - 6 * dt);
      }
    } else {
      body.slideBoost = Math.max(0, (body.slideBoost || 0) - 4 * dt);
    }
    if (body.slideTime <= 0) {
      body.sliding = false;
      body.slideTime = 0;
      body.slideBoost = 0;
    }
  }
  // Start a slide only from the ground, with a movement direction or momentum.
  if (!body.sliding && input.slide && body.grounded && body.slideCooldown <= 0) {
    const spd = Math.hypot(body.vx, body.vz);
    let dx, dz;
    if (wishLen > 0) { dx = wishX; dz = wishZ; }
    else if (spd > 0.5) { dx = body.vx / spd; dz = body.vz / spd; }
    else { dx = basis.fx; dz = basis.fz; }
    if (spd > 1.5 || wishLen > 0) {
      body.sliding = true;
      body.slideTime = SLIDE_DURATION;
      body.slideDirX = dx;
      body.slideDirZ = dz;
      body.slideCooldown = SLIDE_COOLDOWN;
      body.slideBoost = 0;
    }
  }

  if (body.sliding) {
    const t = Math.max(0, body.slideTime / SLIDE_DURATION);
    const spd = SLIDE_SPEED_END + (SLIDE_SPEED_START - SLIDE_SPEED_END) * t + (body.slideBoost || 0);
    if (body.grounded) body.airJumps = 0;
    // Jumping out of a slide keeps the slide alive in the air.
    if (body.grounded && input.jump) {
      body.vy = JUMP_SPEED;
      body.grounded = false;
    } else if (!body.grounded && input.doubleJump && input.jump && !body.prevJump && (body.airJumps || 0) === 0) {
      // Double jump while sliding: redirect the slide using the movement keys
      // relative to the cursor (or straight ahead if none are held).
      const basis = yawBasis(body.yaw);
      body.slideDirX = wishLen > 0 ? wishX : basis.fx;
      body.slideDirZ = wishLen > 0 ? wishZ : basis.fz;
      body.vy = JUMP_SPEED * 0.95;
      body.airJumps = 1;
    }
    body.vx = body.slideDirX * spd;
    body.vz = body.slideDirZ * spd;
  } else if (body.grounded) {
    body.airJumps = 0;
    if (wishLen > 0) {
      const maxDelta = GROUND_ACCEL * dt;
      body.vx += clamp(targetX - body.vx, -maxDelta, maxDelta);
      body.vz += clamp(targetZ - body.vz, -maxDelta, maxDelta);
    } else {
      // Snappy stop, never overshooting through zero.
      const maxDelta = GROUND_ACCEL * dt;
      body.vx += clamp(-body.vx, -maxDelta, maxDelta);
      body.vz += clamp(-body.vz, -maxDelta, maxDelta);
    }
    if (input.jump) {
      body.vy = JUMP_SPEED;
      body.grounded = false;
    }
  } else {
    if (wishLen > 0) {
      // Air control: steer toward the wish velocity without accelerating past it.
      const accel = AIR_ACCEL * dt;
      const cap = Math.max(speed, Math.hypot(body.vx, body.vz));
      body.vx += wishX * accel;
      body.vz += wishZ * accel;
      const newSpeed = Math.hypot(body.vx, body.vz);
      if (newSpeed > cap && newSpeed > 0) {
        body.vx = (body.vx / newSpeed) * cap;
        body.vz = (body.vz / newSpeed) * cap;
      }
    }
    // Fists grant one mid-air jump. It needs a fresh jump press so holding
    // the key from the ground jump does not burn it immediately. The jump
    // redirects horizontal momentum using the movement keys relative to the
    // cursor (or straight ahead if none are held).
    if (input.doubleJump && input.jump && !body.prevJump && (body.airJumps || 0) === 0) {
      const basis = yawBasis(body.yaw);
      const dirX = wishLen > 0 ? wishX : basis.fx;
      const dirZ = wishLen > 0 ? wishZ : basis.fz;
      body.vx = dirX * DOUBLE_JUMP_SPEED;
      body.vz = dirZ * DOUBLE_JUMP_SPEED;
      body.vy = JUMP_SPEED * 0.95;
      body.airJumps = 1;
    }
  }

  const wasGrounded = body.grounded;
  const fallSpeed = body.vy;
  body.vy -= GRAVITY * dt;
  if (body.vy < -38) body.vy = -38;

  const r = PLAYER_RADIUS;
  const h = PLAYER_HEIGHT;

  // --- X axis ---
  const prevX = body.x;
  body.x += body.vx * dt;
  for (const box of colliders) {
    if (!overlapsHorizontally(body.x, body.z, r, box)) continue;
    if (body.y >= box.maxY - EPS || body.y + h <= box.minY + EPS) continue;
    // Small ledges (ramp landings, low steps) can be walked up without jumping.
    if (box.maxY - body.y > EPS && box.maxY - body.y <= RAMP_STEP) {
      body.y = box.maxY;
      body.vy = Math.max(0, body.vy);
      body.grounded = true;
      continue;
    }
    if (body.vx > 0) body.x = box.minX - r;
    else if (body.vx < 0) body.x = box.maxX + r;
    else body.x = body.x < (box.minX + box.maxX) * 0.5 ? box.minX - r : box.maxX + r;
    body.vx = 0;
  }
  // Ramps are solid wedges: block entry from the high side or from below,
  // while letting a player walk up the slope from the low side.
  for (const ramp of ramps) {
    if (!rampOverlap(ramp, body.x, body.z, r)) continue;
    if (body.y < rampSurface(ramp, body.z) - RAMP_STEP) {
      body.x = prevX;
      body.vx = 0;
      break;
    }
  }

  // --- Z axis ---
  const prevZ = body.z;
  body.z += body.vz * dt;
  for (const box of colliders) {
    if (!overlapsHorizontally(body.x, body.z, r, box)) continue;
    if (body.y >= box.maxY - EPS || body.y + h <= box.minY + EPS) continue;
    if (box.maxY - body.y > EPS && box.maxY - body.y <= RAMP_STEP) {
      body.y = box.maxY;
      body.vy = Math.max(0, body.vy);
      body.grounded = true;
      continue;
    }
    if (body.vz > 0) body.z = box.minZ - r;
    else if (body.vz < 0) body.z = box.maxZ + r;
    else body.z = body.z < (box.minZ + box.maxZ) * 0.5 ? box.minZ - r : box.maxZ + r;
    body.vz = 0;
  }
  for (const ramp of ramps) {
    if (!rampOverlap(ramp, body.x, body.z, r)) continue;
    if (body.y < rampSurface(ramp, body.z) - RAMP_STEP) {
      body.z = prevZ;
      body.vz = 0;
      break;
    }
  }

  // --- Arena bounds ---
  // The perimeter walls are 7m tall, but a double jump (or grenade boost) from
  // the 5.2m ramp/high ground clears them. Clamp horizontally at the inner
  // face of the walls after collision so nobody can leave the arena, at any
  // height. The ledge step-up (RAMP_STEP) still works as designed, including
  // onto the wall's top edge.
  if (bounds != null) {
    const lim = bounds - r;
    if (body.x > lim) { body.x = lim; if (body.vx > 0) body.vx = 0; }
    else if (body.x < -lim) { body.x = -lim; if (body.vx < 0) body.vx = 0; }
    if (body.z > lim) { body.z = lim; if (body.vz > 0) body.vz = 0; }
    else if (body.z < -lim) { body.z = -lim; if (body.vz < 0) body.vz = 0; }
  }

  // --- Y axis ---
  const prevY = body.y;
  body.y += body.vy * dt;
  body.grounded = false;

  if (body.y <= 0) {
    body.y = 0;
    body.vy = 0;
    body.grounded = true;
  }

  for (const box of colliders) {
    if (!overlapsHorizontally(body.x, body.z, r, box)) continue;
    if (body.y >= box.maxY - EPS || body.y + h <= box.minY + EPS) continue;
    if (body.vy <= 0 && prevY >= box.maxY - 0.02) {
      body.y = box.maxY;
      body.vy = 0;
      body.grounded = true;
    } else if (body.vy > 0) {
      body.y = box.minY - h;
      body.vy = 0;
    } else {
      // Safety net for numerical edge cases: push out to the nearest face.
      body.y = box.maxY;
      body.vy = 0;
      body.grounded = true;
    }
  }

  // --- ramp ground ---
  for (const ramp of ramps) {
    if (!rampOverlap(ramp, body.x, body.z, r)) continue;
    const surface = rampSurface(ramp, body.z);
    if (body.vy <= 0 && prevY >= surface - RAMP_STEP && body.y <= surface) {
      body.y = surface;
      body.vy = 0;
      body.grounded = true;
    } else if (wasGrounded && body.vy <= 0 && prevY >= surface && prevY - surface <= 0.4) {
      // Walking down the slope: stay attached instead of bouncing off it.
      body.y = surface;
      body.vy = 0;
      body.grounded = true;
    }
  }

  if (body.grounded) body.airJumps = 0;
  body.prevJump = !!input.jump;
  return { landed: body.grounded && !wasGrounded && fallSpeed < -2 };
}

export function eyePosition(body) {
  return [body.x, body.y + EYE_HEIGHT, body.z];
}

// Slab ray/AABB test. Returns the entry distance (>= 0) or Infinity.
export function rayAABB(origin, dir, box, maxDist = Infinity) {
  let tmin = 0;
  let tmax = maxDist;
  for (let axis = 0; axis < 3; axis++) {
    const o = origin[axis];
    const d = dir[axis];
    const lo = axis === 0 ? box.minX : axis === 1 ? box.minY : box.minZ;
    const hi = axis === 0 ? box.maxX : axis === 1 ? box.maxY : box.maxZ;
    if (Math.abs(d) < 1e-9) {
      if (o < lo || o > hi) return Infinity;
    } else {
      let t1 = (lo - o) / d;
      let t2 = (hi - o) / d;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return Infinity;
    }
  }
  return tmin;
}

export function rayWorld(origin, dir, colliders, maxDist = Infinity) {
  let best = maxDist;
  for (const box of colliders) {
    const t = rayAABB(origin, dir, box, best);
    if (t < best) best = t;
  }
  return best;
}

export function raySphere(origin, dir, center, radius, maxDist = Infinity) {
  const ox = origin[0] - center[0];
  const oy = origin[1] - center[1];
  const oz = origin[2] - center[2];
  const b = ox * dir[0] + oy * dir[1] + oz * dir[2];
  const c = ox * ox + oy * oy + oz * oz - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return Infinity;
  const t = -b - Math.sqrt(disc);
  if (t < 0 || t > maxDist) return Infinity;
  return t;
}

// Hitboxes are computed from the feet position.
export function bodyHitbox(p) {
  return {
    minX: p.x - 0.34, maxX: p.x + 0.34,
    minY: p.y, maxY: p.y + 1.52,
    minZ: p.z - 0.34, maxZ: p.z + 0.34,
  };
}

export function headHitbox(p) {
  return {
    minX: p.x - 0.25, maxX: p.x + 0.25,
    minY: p.y + 1.42, maxY: p.y + 1.86,
    minZ: p.z - 0.25, maxZ: p.z + 0.25,
  };
}

export function pointInAABB(point, box) {
  return point[0] >= box.minX && point[0] <= box.maxX &&
         point[1] >= box.minY && point[1] <= box.maxY &&
         point[2] >= box.minZ && point[2] <= box.maxZ;
}

// Grenade: a small bouncing sphere. Returns the number of bounces this step.
export function stepGrenade(g, dt, colliders, half, radius = 0.14, rest = 0.42) {
  let bounces = 0;
  const limit = half - radius;
  const damp = 0.72;

  // X
  g.x += g.vx * dt;
  for (const box of colliders) {
    if (g.x + radius <= box.minX || g.x - radius >= box.maxX) continue;
    if (g.z + radius <= box.minZ || g.z - radius >= box.maxZ) continue;
    if (g.y + radius <= box.minY || g.y - radius >= box.maxY) continue;
    if (g.vx > 0) g.x = box.minX - radius; else g.x = box.maxX + radius;
    g.vx = -g.vx * rest;
    g.vz *= damp; g.vy *= damp;
    bounces++;
  }
  if (g.x > limit) { g.x = limit; g.vx = -Math.abs(g.vx) * rest; bounces++; }
  else if (g.x < -limit) { g.x = -limit; g.vx = Math.abs(g.vx) * rest; bounces++; }

  // Z
  g.z += g.vz * dt;
  for (const box of colliders) {
    if (g.x + radius <= box.minX || g.x - radius >= box.maxX) continue;
    if (g.z + radius <= box.minZ || g.z - radius >= box.maxZ) continue;
    if (g.y + radius <= box.minY || g.y - radius >= box.maxY) continue;
    if (g.vz > 0) g.z = box.minZ - radius; else g.z = box.maxZ + radius;
    g.vz = -g.vz * rest;
    g.vx *= damp; g.vy *= damp;
    bounces++;
  }
  if (g.z > limit) { g.z = limit; g.vz = -Math.abs(g.vz) * rest; bounces++; }
  else if (g.z < -limit) { g.z = -limit; g.vz = Math.abs(g.vz) * rest; bounces++; }

  // Y
  g.vy -= 18 * dt;
  g.y += g.vy * dt;
  if (g.y < radius) {
    g.y = radius;
    if (g.vy < -0.9) bounces++;
    g.vy = -g.vy * rest;
    g.vx *= 0.8; g.vz *= 0.8;
    if (Math.abs(g.vy) < 0.9) g.vy = 0;
  }
  for (const box of colliders) {
    if (g.x + radius <= box.minX || g.x - radius >= box.maxX) continue;
    if (g.z + radius <= box.minZ || g.z - radius >= box.maxZ) continue;
    if (g.y + radius <= box.minY || g.y - radius >= box.maxY) continue;
    if (g.vy < 0) g.y = box.maxY + radius; else g.y = box.minY - radius;
    if (g.vy < -0.9) bounces++;
    g.vy = -g.vy * rest;
    g.vx *= 0.8; g.vz *= 0.8;
    if (Math.abs(g.vy) < 0.9) g.vy = 0;
  }

  // Horizontal drag so grenades settle instead of sliding forever.
  if (g.y <= radius + 0.002) {
    const drag = Math.exp(-2.2 * dt);
    g.vx *= drag; g.vz *= drag;
  }
  return bounces;
}
