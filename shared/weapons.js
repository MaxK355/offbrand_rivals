// One loadout, four slots. Every value here is authoritative on the server
// and mirrored on the client for HUD / viewmodel / prediction.
//
// Gun numbers follow the Rivals stat cards. Rivals measures distance in studs
// and spread in degrees; both are converted here (1 stud = 0.28 m).
export const SLOT_COUNT = 4;

const STUD = 0.28;
const DEG = Math.PI / 180;

// Rivals damage dropoff: "damage close → damage far" over "start → end" studs.
function dropoff(close, far, startStuds, endStuds, headClose, headFar) {
  return {
    damage: close,
    headMult: headClose / close,
    falloffStart: startStuds * STUD,
    falloffEnd: endStuds * STUD,
    minDamageMult: far / close,
    headMinDamageMult: headFar / headClose,
  };
}

const AR9 = {
  slot: 0,
  id: 'ar9',
  slotName: 'PRIMARY',
  name: 'AR-9 ASSAULT RIFLE',
  short: 'AR-9',
  type: 'gun',
  auto: true,
  ...dropoff(12, 6, 50, 150, 15, 7.5),
  fireInterval: 0.10,
  mag: 20,
  reserve: 100,
  reloadTime: 1.56,
  spreadHip: 1.0 * DEG,
  spreadAds: 0.0,
  switchTime: 0.65,
  speedMult: 0.9,
  range: 140,
  adsFov: 58,
  kick: 0.034,
};

const BR3 = {
  slot: 0,
  id: 'br3',
  slotName: 'PRIMARY',
  name: 'BR-3 BURST RIFLE',
  short: 'BR-3',
  type: 'gun',
  auto: true,
  burst: 3,
  burstDelay: 0.08,
  ...dropoff(20, 10, 60, 200, 25, 12.5),
  fireInterval: 0.6,
  mag: 12,
  reserve: 60,
  reloadTime: 1.6,
  spreadHip: 2.0 * DEG,
  spreadAds: 1.0 * DEG,
  switchTime: 0.75,
  speedMult: 0.9,
  range: 140,
  adsFov: 58,
  kick: 0.05,
};

// The primary slot can hold any of these; the others are fixed.
export const PRIMARY_OPTIONS = [AR9, BR3];
export const DEFAULT_PRIMARY = AR9.id;

export const WEAPONS = [
  AR9,
  {
    slot: 1,
    id: 'p9',
    slotName: 'SECONDARY',
    name: 'P9 HANDGUN',
    short: 'P9',
    type: 'gun',
    auto: false,
    ...dropoff(12, 6, 50, 100, 15, 6),
    fireInterval: 0.13,
    mag: 13,
    reserve: 91,
    reloadTime: 1.06,
    spreadHip: 0.5 * DEG,
    spreadAds: 0.25 * DEG,
    switchTime: 0.2,
    speedMult: 1,
    range: 90,
    adsFov: 68,
    kick: 0.05,
  },
  {
    slot: 2,
    id: 'fists',
    slotName: 'MELEE',
    name: 'FISTS',
    short: 'FISTS',
    type: 'melee',
    damage: 30,
    headDamage: 30,
    fireInterval: 0.48,
    range: 2.3,
    switchTime: 0.2,
    speedMult: 1,
    adsFov: 86,
    kick: 0,
  },
  {
    slot: 3,
    id: 'frag',
    slotName: 'UTILITY',
    name: 'FRAG GRENADE',
    short: 'FRAG',
    type: 'grenade',
    fireInterval: 0.8,
    maxCarry: 2,
    cooldown: 30,
    fuse: 1.65,
    radius: 3.5,
    maxDamage: 75,
    boostSpeed: 12,
    throwSpeed: 16.5,
    switchTime: 0.3,
    speedMult: 1,
    adsFov: 86,
    kick: 0,
  },
];

export function isPrimaryId(id) {
  return PRIMARY_OPTIONS.some((w) => w.id === id);
}

// Weapon in a slot for a given primary choice (defaults to the AR-9).
export function weaponBySlot(slot, primaryId = null) {
  if (slot === 0 && primaryId) {
    const primary = PRIMARY_OPTIONS.find((w) => w.id === primaryId);
    if (primary) return primary;
  }
  return WEAPONS[slot] ?? WEAPONS[0];
}

export const LOADOUT_NAME = 'VANGUARD';

export function startingAmmo() {
  return WEAPONS.map((w) => (w.type === 'gun' ? w.mag : 0));
}

// Spare rounds per slot, drawn from when reloading.
export function startingReserve() {
  return WEAPONS.map((w) => (w.type === 'gun' ? w.reserve : 0));
}

export function startingGrenades() {
  const w = WEAPONS.find((entry) => entry.type === 'grenade');
  return [w ? w.maxCarry : 0];
}


// Damage falloff for guns: full damage up to falloffStart, then a linear ramp
// down to minDamageMult at falloffEnd. Headshot damage uses the same ramp.
export function falloffMultiplier(weapon, distance, headshot = false) {
  if (!weapon.falloffStart || distance <= weapon.falloffStart) return 1;
  const end = weapon.falloffEnd ?? weapon.falloffStart;
  const min = (headshot ? weapon.headMinDamageMult : null) ?? weapon.minDamageMult ?? 1;
  if (distance >= end) return min;
  const t = (distance - weapon.falloffStart) / Math.max(1e-6, end - weapon.falloffStart);
  return 1 + (min - 1) * t;
}

export function damageAtDistance(weapon, distance, headshot = false) {
  if (weapon.type !== 'gun') return headshot ? (weapon.headDamage ?? weapon.damage) : weapon.damage;
  const base = headshot ? weapon.damage * (weapon.headMult ?? 1) : weapon.damage;
  return Math.max(1, Math.round(base * falloffMultiplier(weapon, distance, headshot)));
}
