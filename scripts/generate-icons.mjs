import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(__dirname, '../public/icons');

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filter type 0
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }

  const compressed = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function blend(bg, fg, alpha) {
  return [
    Math.round(bg[0] * (1 - alpha) + fg[0] * alpha),
    Math.round(bg[1] * (1 - alpha) + fg[1] * alpha),
    Math.round(bg[2] * (1 - alpha) + fg[2] * alpha),
    255,
  ];
}

function renderIcon(size, palette) {
  const buf = Buffer.alloc(size * size * 4);
  const pad = size * 0.06;
  const radius = size * 0.22;
  const half = size / 2;
  const boxHalf = half - pad;
  const borderWidth = palette.border ? Math.max(1, size * 0.05) : 0;

  // Normalized coordinates for crisp "M" glyph + bottom chevron accent
  const strokeHalf = Math.max(0.85, size * 0.068);
  const mLeft = size * 0.25;
  const mRight = size * 0.75;
  const mTop = size * 0.28;
  const mBottom = size * 0.72;
  const mMidX = size * 0.5;
  const mMidY = size * 0.56;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = x + 0.5;
      const py = y + 0.5;

      // Signed distance to rounded rect
      const qx = Math.abs(px - half) - (boxHalf - radius);
      const qy = Math.abs(py - half) - (boxHalf - radius);
      const sd =
        Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) +
        Math.min(Math.max(qx, qy), 0) -
        radius;

      const bgAlpha = Math.max(0, Math.min(1, 0.5 - sd));
      const idx = (y * size + x) * 4;

      if (bgAlpha <= 0) {
        buf[idx] = 0;
        buf[idx + 1] = 0;
        buf[idx + 2] = 0;
        buf[idx + 3] = 0;
        continue;
      }

      let rgb = [...palette.bg, 255];

      if (borderWidth > 0 && sd > -borderWidth) {
        const borderFactor = Math.max(0, Math.min(1, (sd + borderWidth) * 1.2));
        rgb = blend(palette.bg, palette.border, borderFactor);
      }

      // Distance to "M" segments
      const d1 = distToSegment(px, py, mLeft, mBottom, mLeft, mTop);
      const d2 = distToSegment(px, py, mLeft, mTop, mMidX, mMidY);
      const d3 = distToSegment(px, py, mMidX, mMidY, mRight, mTop);
      const d4 = distToSegment(px, py, mRight, mTop, mRight, mBottom);
      const md = Math.min(d1, d2, d3, d4);

      const fgAlpha = Math.max(0, Math.min(1, strokeHalf + 0.55 - md));
      if (fgAlpha > 0) {
        rgb = blend(rgb, palette.fg, fgAlpha);
      }

      buf[idx] = rgb[0];
      buf[idx + 1] = rgb[1];
      buf[idx + 2] = rgb[2];
      buf[idx + 3] = Math.round(bgAlpha * 255);
    }
  }

  return encodePng(size, size, buf);
}

const VARIANTS = {
  default: { bg: [24, 90, 189], fg: [255, 255, 255], border: null },
  dark: { bg: [20, 58, 117], fg: [248, 250, 252], border: [71, 158, 245] },
  light: { bg: [235, 243, 252], fg: [24, 90, 189], border: [164, 196, 238] },
};

const SIZES = [16, 48, 128];

mkdirSync(outDir, { recursive: true });
for (const [variant, palette] of Object.entries(VARIANTS)) {
  for (const size of SIZES) {
    const filePath = resolve(outDir, `icon-${variant}-${size}.png`);
    writeFileSync(filePath, renderIcon(size, palette));
  }
}

console.log(`Generated ${Object.keys(VARIANTS).length * SIZES.length} icons in ${outDir}`);
