// Generates the PWA PNG icons and favicon without external image dependencies.
// Run with: npm run generate:icons
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) crc = crcTable[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBytes = Buffer.from(type, 'latin1');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 0);
  return Buffer.concat([length, typeBytes, data, crc]);
}

function encodePng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

function mixRgb(a, b, t) {
  return [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
}

function sampleColor(u, v, rounded) {
  // Background rounded square.
  if (rounded) {
    const r = 0.22;
    const qx = Math.max(Math.abs(u - 0.5) - (0.5 - r), 0);
    const qy = Math.max(Math.abs(v - 0.5) - (0.5 - r), 0);
    if (qx * qx + qy * qy > r * r) return [0, 0, 0, 0];
  }
  const bgTop = [22, 33, 47];
  const bgBottom = [9, 14, 21];
  const bg = mixRgb(bgTop, bgBottom, v);
  let color = [...bg, 1];

  // Soft warm halo behind the flame.
  const dxh = u - 0.5;
  const dyh = v - 0.56;
  const halo = Math.max(0, 1 - Math.sqrt(dxh * dxh + dyh * dyh) / 0.36);
  if (halo > 0) {
    color = [...mixRgb(color.slice(0, 3), [255, 122, 69], halo * 0.16), 1];
  }

  // Outer flame: teardrop = cone + circle.
  const tip = [0.5, 0.14];
  const baseY = 0.63;
  const circle = { x: 0.5, y: 0.62, r: 0.245 };
  const inCircle = (u - circle.x) ** 2 + (v - circle.y) ** 2 <= circle.r ** 2;
  let inCone = false;
  if (v >= tip[1] && v <= baseY) {
    const t = (v - tip[1]) / (baseY - tip[1]);
    const half = 0.07 + t * 0.255;
    inCone = Math.abs(u - 0.5) <= half;
  }
  if (inCircle || inCone) {
    const t = Math.min(1, Math.max(0, (v - 0.14) / 0.72));
    const flame = mixRgb([255, 201, 94], [255, 86, 42], t);
    // Subtle highlight on the upper-left.
    const hl = Math.max(0, 1 - Math.sqrt((u - 0.43) ** 2 + (v - 0.48) ** 2) / 0.26);
    color = [...mixRgb(flame, [255, 240, 190], hl * 0.25), 1];
  }

  // Inner core: smaller teardrop.
  const coreCircle = { x: 0.5, y: 0.665, r: 0.125 };
  const inCoreCircle = (u - coreCircle.x) ** 2 + (v - coreCircle.y) ** 2 <= coreCircle.r ** 2;
  let inCoreCone = false;
  const coreTipY = 0.4;
  const coreBaseY = 0.69;
  if (v >= coreTipY && v <= coreBaseY) {
    const t = (v - coreTipY) / (coreBaseY - coreTipY);
    inCoreCone = Math.abs(u - 0.5) <= 0.018 + t * 0.11;
  }
  if (inCoreCircle || inCoreCone) {
    const t = Math.min(1, Math.max(0, (v - coreTipY) / 0.42));
    const core = mixRgb([255, 246, 195], [255, 190, 80], t);
    color = [...core, 1];
  }
  return color;
}

function renderIcon(size, { rounded = true, padding = 0 } = {}) {
  const rgba = Buffer.alloc(size * size * 4);
  const ss = 3; // supersampling
  const scale = 1 - padding * 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const px = (x + (sx + 0.5) / ss) / size;
          const py = (y + (sy + 0.5) / ss) / size;
          const u = (px - 0.5) / scale + 0.5;
          const v = (py - 0.5) / scale + 0.5;
          const c = sampleColor(u, v, rounded);
          r += c[0] * c[3];
          g += c[1] * c[3];
          b += c[2] * c[3];
          a += c[3];
        }
      }
      const n = ss * ss;
      const alpha = a / n;
      const i = (y * size + x) * 4;
      rgba[i] = alpha > 0 ? Math.round(r / a) : 0;
      rgba[i + 1] = alpha > 0 ? Math.round(g / a) : 0;
      rgba[i + 2] = alpha > 0 ? Math.round(b / a) : 0;
      rgba[i + 3] = Math.round(alpha * 255);
    }
  }
  return encodePng(size, size, rgba);
}

const iconsDir = resolve(root, 'public/icons');
mkdirSync(iconsDir, { recursive: true });
writeFileSync(resolve(iconsDir, 'icon-192.png'), renderIcon(192, { rounded: true }));
writeFileSync(resolve(iconsDir, 'icon-512.png'), renderIcon(512, { rounded: true }));
writeFileSync(resolve(iconsDir, 'icon-maskable-512.png'), renderIcon(512, { rounded: false, padding: 0.12 }));

const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="Fuego">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#16212f"/><stop offset="1" stop-color="#090e15"/>
    </linearGradient>
    <linearGradient id="flame" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffc95e"/><stop offset="1" stop-color="#ff562a"/>
    </linearGradient>
    <linearGradient id="core" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fff6c3"/><stop offset="1" stop-color="#ffbe50"/>
    </linearGradient>
  </defs>
  <rect width="64" height="64" rx="14" fill="url(#bg)"/>
  <path d="M32 7c2 10 12 17 12 30a12 12 0 0 1-24 0c0-6 3-10 6-14 1 5 3 7 5 9 1-8-2-16 1-25z" fill="url(#flame)"/>
  <path d="M32 29c1 5 6 9 6 15a6 6 0 0 1-12 0c0-4 3-6 4-9 1 2 1 3 2 4 0-4-1-7 0-10z" fill="url(#core)"/>
</svg>
`;
writeFileSync(resolve(root, 'public/favicon.svg'), favicon);
console.log('Generated PWA icons and favicon in public/.');
