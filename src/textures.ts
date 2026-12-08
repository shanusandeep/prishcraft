import * as THREE from 'three';

export const TILE = 16;
export const TILE_COUNT = 54;

// Atlas tile layout:
// 0 meadow-top  1 meadow-side  2 earth  3 pebble  4 sand  5 water
// 6 timber-side 7 timber-top   8 leaf   9 crystal 10 lantern 11 blossom
// 12 castle brick  13 roof slate  14 plank  15 bookshelf
// 16 grass tuft (transparent)  17 willow strands (transparent)
// 18 carrot (transparent)  19 pumpkin  20 bush  21 snow  22 ice  23 glass
// 24 marble  25 night stone  26 sun stone  27 rainbow  28-30 cozy wools
// 31 chest front/side  32 chest top
// 33 bed top  34 bed side  35 painting  36 chair  37 feast top
// 38 toilet  39 sink  40 shower

export interface Atlas {
  canvas: HTMLCanvasElement;
  texture: THREE.CanvasTexture;
  /** uv rect of a tile, inset half a texel to avoid bleeding */
  uv(tile: number): { u0: number; v0: number; u1: number; v1: number };
  /** small pixelated icon of a tile as a data URL (for the hotbar) */
  icon(tile: number, size: number): string;
  /** gently ripple the water tile (call every frame) */
  animate(time: number): void;
}

/** Tile 5: deep teal water with soft moving light ripples. */
function drawWater(ctx: CanvasRenderingContext2D, time: number): void {
  const X = TILE * 5;
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const a = Math.sin((x + time * 2.2) * 0.8 + Math.sin((y + time) * 0.6) * 1.5);
      const b = Math.sin((y - time * 1.6) * 0.7 + x * 0.35);
      const v = (a + b) * 0.5; // -1..1
      const r = Math.round(52 + v * 10), g = Math.round(128 + v * 14), bl = Math.round(158 + v * 14);
      ctx.fillStyle = v > 0.82 ? '#9fd6e6' : `rgb(${r},${g},${bl})`;
      ctx.fillRect(X + x, y, 1, 1);
    }
  }
}

export function createAtlas(): Atlas {
  const canvas = document.createElement('canvas');
  canvas.width = TILE * TILE_COUNT;
  canvas.height = TILE;
  const ctx = canvas.getContext('2d')!;

  const rnd = (n: number) => Math.floor(Math.random() * n);
  const fill = (tile: number, c: string) => {
    ctx.fillStyle = c;
    ctx.fillRect(tile * TILE, 0, TILE, TILE);
  };
  const px = (tile: number, x: number, y: number, c: string) => {
    ctx.fillStyle = c;
    ctx.fillRect(tile * TILE + x, y, 1, 1);
  };
  const speckle = (tile: number, colors: string[], n: number) => {
    for (let i = 0; i < n; i++) px(tile, rnd(TILE), rnd(TILE), colors[rnd(colors.length)]);
  };

  // every pixel picks from a palette — reads as natural texture, not flat color
  const noiseFill = (tile: number, colors: string[]) => {
    for (let x = 0; x < TILE; x++) for (let y = 0; y < TILE; y++) px(tile, x, y, colors[rnd(colors.length)]);
  };
  const GRASS = ['#67964b', '#6f9d50', '#77a556', '#608d46', '#7fac5c', '#6a994d'];
  const SOIL = ['#86603f', '#7d5839', '#916a47', '#76523a', '#8a6443'];

  // 0: meadow top — living grass with darker blade shadows
  noiseFill(0, GRASS);
  speckle(0, ['#4c8233', '#4f8736'], 14);
  speckle(0, ['#8cc260'], 6);

  // 1: meadow side — soil under a ragged grass lip
  noiseFill(1, SOIL);
  speckle(1, ['#a3805f', '#65462f'], 10);
  for (let x = 0; x < TILE; x++) {
    const depth = 2 + rnd(3) + (rnd(4) === 0 ? 2 : 0);
    for (let y = 0; y < depth; y++) px(1, x, y, GRASS[rnd(GRASS.length)]);
  }

  // 2: earth — loamy soil with little stones
  noiseFill(2, SOIL);
  speckle(2, ['#a68466', '#9a7b60'], 8);
  speckle(2, ['#5f4430'], 12);

  // 3: pebble stone — cool gray with cracks
  noiseFill(3, ['#8e9094', '#86888c', '#979a9e', '#7f8185', '#9a9c9f']);
  ctx.fillStyle = '#6c6e72';
  for (let i = 0; i < 4; i++) {
    let cx = rnd(TILE), cy = rnd(TILE);
    for (let k = 0; k < 5; k++) {
      ctx.fillRect(TILE * 3 + cx, cy, 1, 1);
      cx = Math.max(0, Math.min(15, cx + rnd(3) - 1));
      cy = Math.max(0, Math.min(15, cy + 1));
    }
  }
  speckle(3, ['#adb0b3'], 8);

  // 4: sun sand — warm fine grains
  noiseFill(4, ['#e4cf9c', '#dcc592', '#ead6a6', '#d6be8a', '#e8d3a0']);
  speckle(4, ['#c9ad78', '#f2e2b8'], 10);

  // 5: water — drawn (and re-drawn each moment) by drawWater below

  // 6: timber side — furrowed bark
  for (let x = 0; x < TILE; x++) {
    const groove = x % 4 === 0 || (x % 7 === 3);
    for (let y = 0; y < TILE; y++) {
      const base = groove ? ['#4e3826', '#563e2a'] : ['#6e5238', '#765a3e', '#684c34', '#7d6044'];
      px(6, x, y, base[rnd(base.length)]);
    }
  }
  speckle(6, ['#8a6c4c'], 8);

  // 7: timber top — growth rings inside a bark rim
  fill(7, '#b8925f');
  ctx.strokeStyle = '#9c7748';
  for (let r = 2; r < 7; r += 2) ctx.strokeRect(TILE * 7 + 8 - r + 0.5, 8 - r + 0.5, r * 2 - 1, r * 2 - 1);
  ctx.strokeStyle = '#5a4230';
  ctx.strokeRect(TILE * 7 + 0.5, 0.5, TILE - 1, TILE - 1);
  speckle(7, ['#c9a470', '#a7834f'], 10);

  // 8: leaves — layered greens with gaps the light shines through
  for (let x = 0; x < TILE; x++) {
    for (let y = 0; y < TILE; y++) {
      if (rnd(100) < 18) continue; // a little hole — stays transparent
      px(8, x, y, ['#538c3e', '#5f9945', '#6aa44e', '#4d823a', '#76ae57', '#5a9343'][rnd(6)]);
    }
  }
  speckle(8, ['#8cc462', '#3c702b'], 10);

  // 9: dream crystal — pink with diagonal facets
  for (let x = 0; x < TILE; x++) {
    for (let y = 0; y < TILE; y++) {
      const d = (x + y) % 6;
      px(9, x, y, d < 2 ? '#ffd9fb' : d < 4 ? '#f3b6ec' : '#dd95d8');
    }
  }
  speckle(9, ['#ffffff'], 5);

  // 10: star lantern — warm glow from the center
  for (let x = 0; x < TILE; x++) {
    for (let y = 0; y < TILE; y++) {
      const d = Math.hypot(x - 7.5, y - 7.5);
      px(10, x, y, d < 3.5 ? '#fff6c9' : d < 6 ? '#ffe78f' : '#ffd966');
    }
  }
  px(10, 7, 7, '#ffffff');
  px(10, 8, 8, '#ffffff');

  // 11: blossom — soft pink
  fill(11, '#f8c8dc');
  speckle(11, ['#ffe0ec', '#eaaecb', '#fbd3e3'], 40);
  speckle(11, ['#ffffff'], 4);

  // 12: castle brick — gray-blue bricks with mortar lines
  fill(12, '#9aa3b8');
  ctx.fillStyle = '#c9cedd';
  for (let row = 0; row < 4; row++) {
    const y = row * 4 + 3;
    ctx.fillRect(TILE * 12, y, TILE, 1);
    const offset = row % 2 === 0 ? 3 : 7;
    for (let x = offset; x < TILE; x += 8) ctx.fillRect(TILE * 12 + x, row * 4, 1, 3);
  }
  speckle(12, ['#8a92a8', '#a8b0c4'], 16);

  // 13: roof slate — purple shingles
  fill(13, '#8d8ad6');
  ctx.fillStyle = '#6f6cc4';
  for (let y = 3; y < TILE; y += 4) ctx.fillRect(TILE * 13, y, TILE, 1);
  speckle(13, ['#9d9ae2', '#7b78cc'], 18);

  // 14: plank — warm boards
  fill(14, '#d9b487');
  ctx.fillStyle = '#b8945f';
  for (let y = 3; y < TILE; y += 4) ctx.fillRect(TILE * 14, y, TILE, 1);
  speckle(14, ['#cba771', '#e3c096'], 16);

  // 15: bookshelf — plank frame with rows of colorful book spines
  fill(15, '#c89c70');
  const spineColors = ['#e06a6a', '#5fa8e0', '#6ec46e', '#e0a85f', '#a87ad6', '#e08ab8'];
  for (const rowY of [2, 9]) {
    for (let x = 1; x < TILE - 1; x += 2) {
      ctx.fillStyle = spineColors[rnd(spineColors.length)];
      ctx.fillRect(TILE * 15 + x, rowY, 2, 5);
    }
  }

  // 16: grass tuft — a clump of natural blades with lighter tips
  for (let b = 0; b < 12; b++) {
    const x = 1 + rnd(14);
    const height = 6 + rnd(9);
    const lean = rnd(3) - 1;
    for (let y = 0; y < height; y++) {
      const tip = y > height - 4;
      const color = tip ? ['#9ccc6c', '#aad678'][rnd(2)] : ['#669f45', '#72aa4c', '#7db354'][rnd(3)];
      const dx = tip ? lean : y > height / 2 && lean ? Math.round(lean * 0.5) : 0;
      px(16, Math.max(0, Math.min(15, x + dx)), 15 - y, color);
    }
  }

  // 17: willow strands — long drooping fronds
  for (const x of [1, 4, 7, 10, 13]) {
    const len = 11 + rnd(5);
    for (let y = 0; y < len; y++) px(17, x, y, ['#4f8a35', '#5f9a3e'][rnd(2)]);
    for (let y = 1; y < len; y += 2) {
      px(17, Math.max(0, x - 1), y, '#6eaa4a');
      px(17, Math.min(15, x + 1), y + 1, '#7ab552');
    }
  }

  // 18: carrot — orange root poking out under feathery green tops
  for (const cx of [4, 8, 12]) {
    ctx.fillStyle = '#e8862a';
    ctx.fillRect(TILE * 18 + cx - 1, 12, 2, 4);
    px(18, cx - 1, 11, '#f29c44');
    for (let y = 4; y < 12; y++) {
      px(18, cx - 1 + (y % 2), y, '#4f9e4f');
      if (y < 8) px(18, cx - 2 + (y % 3), y, '#6ec46e');
    }
  }

  // 19: pumpkin — ribbed orange
  fill(19, '#e8862a');
  ctx.fillStyle = '#c96f1e';
  for (let x = 1; x < TILE; x += 3) ctx.fillRect(TILE * 19 + x, 0, 1, TILE);
  speckle(19, ['#f29c44', '#d97a24'], 20);
  ctx.fillStyle = '#6b4a2f';
  ctx.fillRect(TILE * 19 + 7, 0, 2, 2); // stem nub

  // 20: bush — dense dark foliage
  noiseFill(20, ['#3c6e2c', '#477c33', '#36632a', '#528a3a', '#40752f']);
  speckle(20, ['#6a9e48', '#2d5422'], 14);

  // 21: snow — soft white sparkle
  fill(21, '#f4f8ff');
  speckle(21, ['#ffffff', '#e2ecfa', '#d4e4f7'], 35);

  // 22: ice — pale blue with cracks
  fill(22, '#bfe6f7');
  ctx.strokeStyle = '#e4f5fd';
  ctx.beginPath();
  ctx.moveTo(TILE * 22 + 2, 13); ctx.lineTo(TILE * 22 + 7, 7); ctx.lineTo(TILE * 22 + 6, 2);
  ctx.moveTo(TILE * 22 + 9, 14); ctx.lineTo(TILE * 22 + 12, 8);
  ctx.stroke();
  speckle(22, ['#d4effa'], 12);

  // 23: glass — almost clear with a bright frame
  fill(23, '#e8f6fc');
  ctx.strokeStyle = '#ffffff';
  ctx.strokeRect(TILE * 23 + 0.5, 0.5, TILE - 1, TILE - 1);
  px(23, 3, 3, '#ffffff');
  px(23, 4, 4, '#ffffff');

  // 24: marble — white with soft gray veins
  fill(24, '#f0f0f4');
  ctx.strokeStyle = '#c9c9d4';
  ctx.beginPath();
  ctx.moveTo(TILE * 24, 4); ctx.lineTo(TILE * 24 + 6, 7); ctx.lineTo(TILE * 24 + 16, 5);
  ctx.moveTo(TILE * 24, 12); ctx.lineTo(TILE * 24 + 9, 13); ctx.lineTo(TILE * 24 + 16, 10);
  ctx.stroke();
  speckle(24, ['#e2e2ea'], 10);

  // 25: night stone — deep twilight with tiny stars
  fill(25, '#3a3a4e');
  speckle(25, ['#2e2e40', '#46465c'], 30);
  speckle(25, ['#cfcfff', '#ffffff'], 5);

  // 26: sun stone — molten gold (renders unlit, so it glows)
  for (let x = 0; x < TILE; x++) {
    for (let y = 0; y < TILE; y++) {
      const d = Math.hypot(x - 7.5, y - 7.5);
      px(26, x, y, d < 4 ? '#ffe98f' : d < 6.5 ? '#ffd24a' : '#f0b730');
    }
  }
  speckle(26, ['#ffffff'], 4);

  // 27: rainbow — every kid's favorite
  const rainbow = ['#e06a6a', '#f0a04a', '#f7d44a', '#6ec46e', '#5fa8e0', '#a87ad6'];
  for (let y = 0; y < TILE; y++) {
    ctx.fillStyle = rainbow[Math.floor((y / TILE) * rainbow.length)];
    ctx.fillRect(TILE * 27, y, TILE, 1);
  }
  speckle(27, ['#ffffff'], 6);

  // 28-30: cozy wool blocks
  fill(28, '#b8ecd4');
  speckle(28, ['#a6e2c6', '#cdf4e2'], 30);
  fill(29, '#bcd9f7');
  speckle(29, ['#aacdf2', '#cfe5fa'], 30);
  fill(30, '#f7c6d9');
  speckle(30, ['#f2b4cd', '#fbd8e6'], 30);

  // 31: treasure chest side — banded wood with a golden latch
  fill(31, '#a87c52');
  ctx.fillStyle = '#8a6240';
  ctx.fillRect(TILE * 31, 0, TILE, 1);
  ctx.fillRect(TILE * 31, 5, TILE, 2); // lid seam
  ctx.fillRect(TILE * 31, 15, TILE, 1);
  ctx.fillStyle = '#c89c70';
  ctx.fillRect(TILE * 31, 2, TILE, 1);
  ctx.fillRect(TILE * 31, 9, TILE, 1);
  ctx.fillRect(TILE * 31, 12, TILE, 1);
  ctx.fillStyle = '#ffd24a'; // latch
  ctx.fillRect(TILE * 31 + 6, 4, 4, 5);
  ctx.fillStyle = '#b8860b';
  ctx.fillRect(TILE * 31 + 7, 6, 2, 2);

  // 32: chest top — banded wood
  fill(32, '#b8895e');
  ctx.fillStyle = '#8a6240';
  for (const y of [0, 7, 8, 15]) ctx.fillRect(TILE * 32, y, TILE, 1);
  speckle(32, ['#a87c52', '#c89c70'], 14);

  // 33: bed top — rose blanket with a white pillow band
  fill(33, '#e06a8a');
  ctx.fillStyle = '#f2f2fa';
  ctx.fillRect(TILE * 33, 0, TILE, 5); // pillow
  ctx.fillStyle = '#c95572';
  for (let y = 7; y < TILE; y += 3) ctx.fillRect(TILE * 33, y, TILE, 1);
  speckle(33, ['#ea8aa2'], 8);

  // 34: bed side — wooden frame with blanket stripe
  fill(34, '#a87c52');
  ctx.fillStyle = '#e06a8a';
  ctx.fillRect(TILE * 34, 0, TILE, 6);
  ctx.fillStyle = '#f2f2fa';
  ctx.fillRect(TILE * 34, 0, 4, 6);

  // 35: painting — gilt frame around a tiny landscape
  fill(35, '#d9a520');
  ctx.fillStyle = '#8ed0ff';
  ctx.fillRect(TILE * 35 + 2, 2, 12, 12);
  ctx.fillStyle = '#4a9e5f';
  ctx.fillRect(TILE * 35 + 2, 9, 12, 5);
  ctx.fillStyle = '#ffd24a';
  ctx.fillRect(TILE * 35 + 10, 4, 3, 3); // little sun
  ctx.fillStyle = '#b8860b';
  ctx.strokeStyle = '#b8860b';
  ctx.strokeRect(TILE * 35 + 1.5, 1.5, 13, 13);

  // 36: chair — wooden seat with slat back
  fill(36, '#b8895e');
  ctx.fillStyle = '#8a6240';
  for (const x of [2, 6, 10, 14]) ctx.fillRect(TILE * 36 + x, 1, 2, 9);
  ctx.fillStyle = '#d9b487';
  ctx.fillRect(TILE * 36, 10, TILE, 3); // seat

  // 37: feast top — a tablecloth covered in food
  fill(37, '#f2ecff');
  ctx.fillStyle = '#e0a85f';
  ctx.fillRect(TILE * 37 + 2, 3, 4, 3); // bread
  ctx.fillStyle = '#e8862a';
  ctx.fillRect(TILE * 37 + 10, 2, 4, 4); // pumpkin pie
  ctx.fillStyle = '#7be0a0';
  ctx.fillRect(TILE * 37 + 3, 10, 3, 3); // greens
  ctx.fillStyle = '#e06a6a';
  ctx.fillRect(TILE * 37 + 9, 10, 3, 3); // berries
  ctx.fillStyle = '#ffd24a';
  ctx.fillRect(TILE * 37 + 7, 6, 2, 2); // butter!

  // 38: toilet — porcelain with a seat ring
  fill(38, '#f4f6fa');
  ctx.fillStyle = '#c9cedd';
  ctx.strokeStyle = '#c9cedd';
  ctx.beginPath();
  ctx.arc(TILE * 38 + 8, 8, 5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#dde3f0';
  ctx.fillRect(TILE * 38, 13, TILE, 3); // base

  // 39: sink — porcelain with a faucet
  fill(39, '#f4f6fa');
  ctx.fillStyle = '#9aa3b8';
  ctx.fillRect(TILE * 39 + 7, 2, 2, 4); // faucet
  ctx.fillRect(TILE * 39 + 5, 2, 6, 2);
  ctx.fillStyle = '#bfe6f7';
  ctx.fillRect(TILE * 39 + 5, 8, 6, 4); // basin water
  ctx.fillStyle = '#dde3f0';
  ctx.strokeStyle = '#c9cedd';
  ctx.strokeRect(TILE * 39 + 3.5, 6.5, 9, 7);

  // 40: shower — blue tiles with a shower head and spray
  fill(40, '#bfe6f7');
  ctx.fillStyle = '#a5d4ec';
  for (let x = 0; x < TILE; x += 4) ctx.fillRect(TILE * 40 + x, 0, 1, TILE);
  for (let y = 0; y < TILE; y += 4) ctx.fillRect(TILE * 40, y, TILE, 1);
  ctx.fillStyle = '#9aa3b8';
  ctx.fillRect(TILE * 40 + 5, 1, 6, 2); // head
  ctx.fillStyle = '#e4f5fd';
  for (const [dx, dy] of [[5, 4], [8, 5], [11, 4], [6, 8], [10, 9], [8, 12]] as const) {
    ctx.fillRect(TILE * 40 + dx, dy, 1, 2); // droplets
  }

  // 41: spider web — silvery threads, transparent bg
  ctx.strokeStyle = 'rgba(232,232,240,0.95)';
  ctx.beginPath();
  for (const [x2, y2] of [[15, 15], [15, 0], [0, 15], [8, 15], [15, 8]] as const) {
    ctx.moveTo(TILE * 41 + 8, 8);
    ctx.lineTo(TILE * 41 + x2, y2 as number);
  }
  ctx.moveTo(TILE * 41 + 4, 4); ctx.lineTo(TILE * 41 + 12, 4);
  ctx.moveTo(TILE * 41 + 12, 4); ctx.lineTo(TILE * 41 + 12, 12);
  ctx.moveTo(TILE * 41 + 12, 12); ctx.lineTo(TILE * 41 + 4, 12);
  ctx.moveTo(TILE * 41 + 4, 12); ctx.lineTo(TILE * 41 + 4, 4);
  ctx.stroke();

  // 42: door — paneled wood with a brass knob
  fill(42, '#a87c52');
  ctx.strokeStyle = '#8a6240';
  ctx.strokeRect(TILE * 42 + 2.5, 1.5, 11, 5);
  ctx.strokeRect(TILE * 42 + 2.5, 9.5, 11, 5);
  ctx.fillStyle = '#ffd24a';
  ctx.fillRect(TILE * 42 + 12, 7, 2, 2); // knob

  // 43: desk top — wood with paper and a quill
  fill(43, '#b8895e');
  ctx.fillStyle = '#f2f2fa';
  ctx.fillRect(TILE * 43 + 3, 4, 6, 8); // paper
  ctx.fillStyle = '#9b97c9';
  ctx.fillRect(TILE * 43 + 4, 6, 4, 1);
  ctx.fillRect(TILE * 43 + 4, 8, 4, 1);
  ctx.fillStyle = '#4a3b66';
  ctx.fillRect(TILE * 43 + 11, 3, 1, 6); // quill

  // 44: desk side — drawers with knobs
  fill(44, '#b8895e');
  ctx.strokeStyle = '#8a6240';
  ctx.strokeRect(TILE * 44 + 1.5, 2.5, 13, 5);
  ctx.strokeRect(TILE * 44 + 1.5, 9.5, 13, 5);
  ctx.fillStyle = '#ffd24a';
  ctx.fillRect(TILE * 44 + 7, 4, 2, 2);
  ctx.fillRect(TILE * 44 + 7, 11, 2, 2);

  // 45: carpet — soft woven pattern
  fill(45, '#d98ab0');
  for (let x = 0; x < TILE; x += 4) {
    for (let y = 0; y < TILE; y += 4) {
      ctx.fillStyle = (x + y) % 8 === 0 ? '#e8a4c4' : '#cb78a0';
      ctx.fillRect(TILE * 45 + x + 1, y + 1, 2, 2);
    }
  }
  ctx.strokeStyle = '#f2c4da';
  ctx.strokeRect(TILE * 45 + 0.5, 0.5, 15, 15);

  // 46: ceiling fan — blades seen from below
  fill(46, '#f4f6fa');
  ctx.fillStyle = '#c9cedd';
  ctx.fillRect(TILE * 46 + 7, 1, 2, 14); // blade pair
  ctx.fillRect(TILE * 46 + 1, 7, 14, 2);
  ctx.fillStyle = '#9aa3b8';
  ctx.fillRect(TILE * 46 + 6, 6, 4, 4); // hub
  ctx.fillStyle = '#ffd24a';
  ctx.fillRect(TILE * 46 + 7, 7, 2, 2);

  // 47: void crystal ore — dark stone with purple glints
  fill(47, '#3a2a52');
  speckle(47, ['#2e2040', '#463462'], 30);
  for (const [dx, dy] of [[3, 4], [11, 3], [7, 9], [12, 12], [4, 12]] as const) {
    px(47, dx, dy, '#a44ae0');
    px(47, dx + 1, dy, '#c98af0');
  }

  // 48: moon silver — pale glowing metal veins
  fill(48, '#d9e4f0');
  speckle(48, ['#c4d4e8', '#e8f0fa'], 25);
  ctx.strokeStyle = '#f4f8ff';
  ctx.beginPath();
  ctx.moveTo(TILE * 48 + 2, 12); ctx.lineTo(TILE * 48 + 8, 6); ctx.lineTo(TILE * 48 + 14, 9);
  ctx.stroke();
  speckle(48, ['#ffffff'], 6);

  // 49: poppy — red petals on a slim stem
  const stem = (tile: number, x: number, top: number) => {
    for (let y = top; y < TILE; y++) px(tile, x, y, '#6aa246');
    px(tile, x - 1, 12, '#7cb354');
    px(tile, x + 1, 10, '#7cb354');
  };
  const flower = (tile: number, cx: number, cy: number, petal: string, middle: string) => {
    for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1], [-1, -1], [1, -1]] as const) px(tile, cx + dx, cy + dy, petal);
    px(tile, cx, cy, middle);
  };
  stem(49, 5, 7); flower(49, 5, 6, '#d8402c', '#2a1a14');
  stem(49, 11, 9); flower(49, 11, 8, '#e45236', '#2a1a14');
  // 50: daisy — white petals, sunny middles
  stem(50, 4, 8); flower(50, 4, 7, '#f6f3ea', '#f2c230');
  stem(50, 10, 6); flower(50, 10, 5, '#ffffff', '#f2c230');
  stem(50, 13, 10); flower(50, 13, 9, '#f0ede2', '#e8b52a');
  // 51: bluebell — nodding violet-blue bells
  for (const [x, top] of [[5, 4], [11, 6]] as const) {
    for (let y = top; y < TILE; y++) px(51, x, y, '#6aa246');
    for (let k = 0; k < 3; k++) {
      px(51, x + 1, top + 1 + k * 3, '#8f9af0');
      px(51, x + 2, top + 2 + k * 3, '#7f8ae6');
      px(51, x + 1, top + 2 + k * 3, '#a6aef6');
      px(51, x + 2, top + 1 + k * 3, '#98a2f2');
    }
  }
  // 52: fern — feathery fronds
  for (const [x0, dir] of [[8, -1], [8, 1], [7, -1], [9, 1]] as const) {
    for (let y = 2; y < TILE; y++) {
      const x = x0 + Math.round(dir * (15 - y) * 0.35);
      px(52, Math.max(0, Math.min(15, x)), y, '#58963c');
      if (y % 2 === 0) {
        px(52, Math.max(0, Math.min(15, x + dir)), y, '#72b04e');
        px(52, Math.max(0, Math.min(15, x - dir)), y + 1, '#64a244');
      }
    }
  }
  // 53: mushrooms — a red toadstool and a little brown one
  for (let y = 10; y < TILE; y++) { px(53, 5, y, '#efe6d6'); px(53, 6, y, '#e2d8c6'); }
  ctx.fillStyle = '#c8352a';
  ctx.fillRect(TILE * 53 + 2, 8, 8, 2);
  ctx.fillRect(TILE * 53 + 3, 7, 6, 1);
  px(53, 4, 8, '#ffffff'); px(53, 7, 7, '#ffffff'); px(53, 8, 9, '#ffffff');
  for (let y = 12; y < TILE; y++) px(53, 12, y, '#e8dcc8');
  ctx.fillStyle = '#9a6a42';
  ctx.fillRect(TILE * 53 + 10, 11, 5, 1);
  ctx.fillRect(TILE * 53 + 11, 10, 3, 1);

  drawWater(ctx, 0);

  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.SRGBColorSpace;

  const W = TILE * TILE_COUNT;
  let lastWaterStep = -1;
  return {
    canvas,
    texture,
    uv(tile: number) {
      return {
        u0: (tile * TILE + 0.5) / W,
        u1: ((tile + 1) * TILE - 0.5) / W,
        v0: 0.5 / TILE,
        v1: (TILE - 0.5) / TILE,
      };
    },
    icon(tile: number, size: number) {
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const ictx = c.getContext('2d')!;
      ictx.imageSmoothingEnabled = false;
      ictx.drawImage(canvas, tile * TILE, 0, TILE, TILE, 0, 0, size, size);
      return c.toDataURL();
    },
    animate(time: number) {
      // ~8 updates a second is plenty for calm water, and cheap (one 16px tile)
      const step = Math.floor(time * 8);
      if (step === lastWaterStep) return;
      lastWaterStep = step;
      drawWater(ctx, step / 8);
      texture.needsUpdate = true;
    },
  };
}
