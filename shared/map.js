// RELAY-9 — a beginner-friendly, 180-degree symmetric 1v1 arena.
// Two spawn points, a spawn wall that breaks the direct sightline, a central
// raised platform flanked by two pillars, and one ramp on the right of each
// spawn leading onto the high ground. The map carries no text.
const H = 10;

const rawBoxes = [
  // Perimeter walls
  { id: 'wall-n', x: 0, z: -H - 0.5, w: 2 * H + 2, d: 1, h: 7, style: 'perimeter' },
  { id: 'wall-s', x: 0, z: H + 0.5, w: 2 * H + 2, d: 1, h: 7, style: 'perimeter' },
  { id: 'wall-w', x: -H - 0.5, z: 0, w: 1, d: 2 * H, h: 7, style: 'perimeter' },
  { id: 'wall-e', x: H + 0.5, z: 0, w: 1, d: 2 * H, h: 7, style: 'perimeter' },

  // Central high ground
  { id: 'high-ground', x: 0, z: 0, w: 4, d: 3, h: 5.2, style: 'platform' },

  // Two pillars flanking the high ground
  // Pillars sit midway between the high-ground edge and the arena wall.
  { id: 'pillar-west', x: -6.0, z: 0, w: 1.8, d: 1.8, h: 5.2, style: 'pillar' },
  { id: 'pillar-east', x: 6.0, z: 0, w: 1.8, d: 1.8, h: 5.2, style: 'pillar' },

  // Spawn walls: each spawn is shielded from the opposite spawn.
  { id: 'spawn-wall-s', x: 0, z: 4.8, w: 6, d: 0.8, h: 5.2, style: 'spawnwall' },
  { id: 'spawn-wall-n', x: 0, z: -4.8, w: 6, d: 0.8, h: 5.2, style: 'spawnwall' },

  // Low cover blocks on the flanks (jumpable).
  { id: 'cover-a', x: -8, z: 0, w: 2, d: 2, h: 1.2, style: 'block' },
  { id: 'cover-b', x: 8, z: 0, w: 2, d: 2, h: 1.2, style: 'block' },
];

// Ramps rise from zLow (height 0) to zHigh (height h). Both are mirrored so
// each spawn has a ramp on its right-hand side.
const rawRamps = [
  // Both ramps are standalone: they rise to 3.2m and stop 2.2m short of the
  // high ground, leaving a real gap that has to be jumped.
  // Ramps sit against the spawn-side map boundary and stop short of the
  // high ground, leaving a gap that must be jumped.
  // Steep standalone ramps against the right-hand boundary of each spawn.
  { id: 'ramp-south-east', x: 8.5, w: 3.0, zLow: 8.4, zSlopeEnd: 3.9, zHigh: 3.4, h: 5.2 },
  { id: 'ramp-north-west', x: -8.5, w: 3.0, zLow: -8.4, zSlopeEnd: -3.9, zHigh: -3.4, h: 5.2 },
];

export const MAP = {
  name: 'RELAY-9',
  subtitle: 'TRAINING RELAY // SECTOR 09',
  half: H,
  wallHeight: 7,
  floorSize: 2 * H + 2,
  boxes: rawBoxes,
  ramps: rawRamps,
  spawns: [
    { x: 0, z: 8.5, yaw: 0 },
    { x: 0, z: -8.5, yaw: Math.PI },
  ],
};

export function collidersFromBoxes(boxes) {
  return boxes.map((b) => {
    const y0 = b.base ?? 0;
    return {
      id: b.id,
      minX: b.x - b.w / 2,
      maxX: b.x + b.w / 2,
      minY: y0,
      maxY: y0 + b.h,
      minZ: b.z - b.d / 2,
      maxZ: b.z + b.d / 2,
    };
  });
}

export const COLLIDERS = collidersFromBoxes(MAP.boxes);

// A ramp is a slope to the movement code, but bullets and grenades need
// axis-aligned geometry. Approximate each ramp with thin slices that follow
// the slope closely enough for ray casts.
export function rampRayColliders(ramps, slices = 12) {
  const out = [];
  for (const r of ramps) {
    const zMin = Math.min(r.zLow, r.zHigh);
    const zMax = Math.max(r.zLow, r.zHigh);
    const dz = (zMax - zMin) / slices;
    for (let i = 0; i < slices; i++) {
      const z0 = zMin + i * dz;
      const z1 = z0 + dz;
      // Use the higher end of the slice as the top of the box.
      const surface = rampSurfaceY(r, r.zLow > r.zHigh ? z0 : z1);
      out.push({
        id: `${r.id}-${i}`,
        minX: r.x - r.w / 2,
        maxX: r.x + r.w / 2,
        minY: 0,
        maxY: Math.max(0.02, surface),
        minZ: z0,
        maxZ: z1,
      });
    }
  }
  return out;
}

// The slope rises from zLow to zSlopeEnd, then the last stretch to zHigh is a
// flat lip at full height so the ramp merges flush into the high-ground deck.
export function rampSurfaceY(ramp, z) {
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

export const RAY_COLLIDERS = COLLIDERS.concat(rampRayColliders(MAP.ramps));

export function spawnPoint(index) {
  const s = MAP.spawns[index % MAP.spawns.length];
  return { x: s.x, y: 0, z: s.z, yaw: s.yaw };
}
