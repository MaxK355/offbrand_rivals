import * as THREE from 'three';

// Procedural textures for the bright, block-built RELAY-9 arena: warm sand
// tiles, brown grid blocks with cream cross-studs, and clean white walls.
function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return { c, ctx: c.getContext('2d') };
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function toTexture(canvas, { repeat = true } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  if (repeat) { tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping; }
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function cloneRepeated(tex, rx, ry) {
  const t = tex.clone();
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.needsUpdate = true;
  return t;
}

function grain(ctx, w, h, count, rand, light = 'rgba(255,240,220,0.06)', dark = 'rgba(90,55,30,0.06)') {
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = i % 2 === 0 ? light : dark;
    const s = 1 + rand() * 3;
    ctx.fillRect(rand() * w, rand() * h, s, s);
  }
}

function drawGrid(ctx, S, tile, {
  lineColor = 'rgba(255, 235, 205, 0.55)',
  crossColor = 'rgba(255, 238, 212, 0.7)',
  lineWidth = 4,
  crossLen = 24,
  crossWidth = 7,
  shadow = 'rgba(88, 55, 30, 0.22)',
} = {}) {
  const positions = [];
  for (let p = 0; p <= S; p += tile) positions.push(p);
  // soft dark seam beside each light line for depth
  ctx.strokeStyle = shadow;
  ctx.lineWidth = lineWidth + 3;
  for (const p of positions) {
    ctx.beginPath(); ctx.moveTo(p + 2, 0); ctx.lineTo(p + 2, S); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, p + 2); ctx.lineTo(S, p + 2); ctx.stroke();
  }
  ctx.strokeStyle = lineColor;
  ctx.lineWidth = lineWidth;
  for (const p of positions) {
    ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, S); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(S, p); ctx.stroke();
  }
  // cream cross studs at intersections, repeated across the wrap seam
  ctx.fillStyle = crossColor;
  const vals = [];
  for (let p = 0; p < S; p += tile) vals.push(p);
  for (const x of vals) for (const y of vals) {
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      const cx = x + ox, cy = y + oy;
      if (cx < -crossLen || cx > S + crossLen || cy < -crossLen || cy > S + crossLen) continue;
      ctx.fillRect(cx - crossWidth / 2, cy - crossLen / 2, crossWidth, crossLen);
      ctx.fillRect(cx - crossLen / 2, cy - crossWidth / 2, crossLen, crossWidth);
    }
  }
}

// --------------------------------------------------------------- floor ----
export function makeSandFloorTexture() {
  const S = 512;
  const { c, ctx } = makeCanvas(S, S);
  const rand = mulberry32(17);
  const g = ctx.createLinearGradient(0, 0, S, S);
  g.addColorStop(0, '#c69a69');
  g.addColorStop(0.5, '#b98a5b');
  g.addColorStop(1, '#ab7c50');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  // Subtle tile-to-tile shade variation.
  for (let ty = 0; ty < 2; ty++) for (let tx = 0; tx < 2; tx++) {
    const shade = 0.05 * (rand() - 0.5);
    ctx.fillStyle = shade > 0 ? `rgba(255,235,205,${shade})` : `rgba(70,45,25,${-shade})`;
    ctx.fillRect(tx * 256 + 4, ty * 256 + 4, 248, 248);
  }
  drawGrid(ctx, S, 256, {
    lineColor: 'rgba(248, 224, 190, 0.42)',
    crossColor: 'rgba(252, 231, 201, 0.55)',
    lineWidth: 5, crossLen: 34, crossWidth: 10, shadow: 'rgba(86, 55, 30, 0.16)',
  });
  grain(ctx, S, S, 4200, rand, 'rgba(255,242,220,0.07)', 'rgba(92,58,30,0.07)');
  // Soft wind streaks
  for (let i = 0; i < 10; i++) {
    ctx.strokeStyle = `rgba(105, 70, 40, ${0.04 + rand() * 0.05})`;
    ctx.lineWidth = 1 + rand() * 3;
    const x = rand() * S, y = rand() * S;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 50 + rand() * 80, y + (rand() - 0.5) * 18); ctx.stroke();
  }
  return toTexture(c);
}

// ------------------------------------------------------ brown grid block ---
export function makeBlockTexture() {
  const S = 256;
  const { c, ctx } = makeCanvas(S, S);
  const rand = mulberry32(41);
  const g = ctx.createLinearGradient(0, 0, 0, S);
  g.addColorStop(0, '#bd8e60');
  g.addColorStop(0.55, '#ae7e52');
  g.addColorStop(1, '#9b6d45');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  // Per-tile shade variation (2 x 2 tiles per texture).
  for (let ty = 0; ty < 2; ty++) for (let tx = 0; tx < 2; tx++) {
    const shade = 0.07 * (rand() - 0.5);
    ctx.fillStyle = shade > 0 ? `rgba(255,236,208,${shade})` : `rgba(70,42,22,${-shade})`;
    ctx.fillRect(tx * 128 + 2, ty * 128 + 2, 124, 124);
  }
  drawGrid(ctx, S, 128, {
    lineColor: 'rgba(246, 222, 188, 0.55)',
    crossColor: 'rgba(249, 228, 197, 0.72)',
    lineWidth: 3, crossLen: 20, crossWidth: 6, shadow: 'rgba(74, 45, 24, 0.26)',
  });
  // Top highlight and bottom shade for a chunky bevel feel.
  const hl = ctx.createLinearGradient(0, 0, 0, 26);
  hl.addColorStop(0, 'rgba(255, 238, 210, 0.2)'); hl.addColorStop(1, 'rgba(255,238,210,0)');
  ctx.fillStyle = hl; ctx.fillRect(0, 0, S, 26);
  const sh = ctx.createLinearGradient(0, S - 28, 0, S);
  sh.addColorStop(0, 'rgba(70,42,22,0)'); sh.addColorStop(1, 'rgba(70,42,22,0.22)');
  ctx.fillStyle = sh; ctx.fillRect(0, S - 28, S, 28);
  grain(ctx, S, S, 1800, rand, 'rgba(255,238,210,0.07)', 'rgba(80,48,26,0.08)');
  return toTexture(c);
}

// --------------------------------------------------------- white wall ------
export function makeWhiteWallTexture() {
  const S = 256;
  const { c, ctx } = makeCanvas(S, S);
  const rand = mulberry32(83);
  const g = ctx.createLinearGradient(0, 0, 0, S);
  g.addColorStop(0, '#f4f1ea');
  g.addColorStop(0.6, '#e6e1d7');
  g.addColorStop(1, '#d6d0c4');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  drawGrid(ctx, S, 128, {
    lineColor: 'rgba(176, 168, 156, 0.38)',
    crossColor: 'rgba(188, 180, 166, 0.5)',
    lineWidth: 2.5, crossLen: 16, crossWidth: 5, shadow: 'rgba(120, 112, 100, 0.12)',
  });
  grain(ctx, S, S, 1400, rand, 'rgba(255,255,255,0.2)', 'rgba(120,112,100,0.06)');
  return toTexture(c);
}

// --------------------------------------------------------------- glow ------
export function makeGlowTexture(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)') {
  const S = 128;
  const { c, ctx } = makeCanvas(S, S);
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, inner);
  g.addColorStop(0.25, inner.replace(/[\d.]+\)$/, '0.7)'));
  g.addColorStop(1, outer);
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}