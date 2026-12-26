import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const publicDir = path.join(rootDir, 'public');

// CRC32 table for valid PNG chunks
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  crcTable[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}
function writePng(outPath, w, h, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  fs.writeFileSync(
    outPath,
    Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))])
  );
}

// Geometry helpers in 512x512 icon.svg coordinates
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;

function distToSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = clamp(l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0);
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
function distToPolyEdge(px, py, pts, closed = true) {
  let d = 1e9;
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const di = distToSeg(px, py, a[0], a[1], b[0], b[1]);
    if (di < d) d = di;
  }
  return d;
}
function pointInPoly(px, py, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
    if (((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / (yj - yi + 1e-12) + xi)) inside = !inside;
  }
  return inside;
}
function sdRoundRect(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - hw + r;
  const qy = Math.abs(py - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

// Neon cyber-bunny vector geometry matching /icon.svg
const earL = [[184, 226], [152, 146], [156, 82], [178, 54], [202, 74], [222, 144], [224, 202]];
const earR = earL.map(([x, y]) => [512 - x, y]);
const earInL = [[193, 196], [170, 142], [173, 98], [183, 80], [194, 94], [207, 142], [209, 184]];
const earInR = earInL.map(([x, y]) => [512 - x, y]);
const earTicks = [
  [[182, 118], [192, 108]], [[185, 140], [196, 130]], [[188, 162], [199, 152]],
  [[330, 118], [320, 108]], [[327, 140], [316, 130]], [[324, 162], [313, 152]],
];
const headOuter = [
  [256, 196], [314, 206], [358, 238], [392, 298], [374, 374], [322, 426],
  [256, 448], [190, 426], [138, 374], [120, 298], [154, 238], [198, 206],
];
const headInner = [
  [256, 216], [306, 225], [344, 252], [370, 300], [354, 362], [309, 407],
  [256, 425], [203, 407], [158, 362], [142, 300], [168, 252], [206, 225],
];
const armorLines = [
  [[226, 218], [256, 244], [286, 218]],
  [[148, 254], [194, 268]], [[364, 254], [318, 268]],
  [[142, 362], [192, 374]], [[370, 362], [320, 374]],
  [[222, 404], [256, 420], [290, 404]],
];
const diamTop = [[256, 204], [266, 214], [256, 224], [246, 214]];
const diamBot = [[256, 386], [266, 396], [256, 406], [246, 396]];
const playTri = [[231, 274], [231, 362], [303, 318]];
const playIn = [[239, 288], [239, 348], [289, 318]];
const eqBars = [
  [163, 308, 6, 20], [175, 295, 6, 46], [187, 286, 6, 64], [199, 301, 6, 34],
  [343, 308, 6, 20], [331, 295, 6, 46], [319, 286, 6, 64], [307, 301, 6, 34],
];

function renderIcon(outSize, scaleFactor = 0.65) {
  const buf = Buffer.alloc(outSize * outSize * 4);
  const aa = 512 / outSize;
  const blend = (r, g, b, sr, sg, sb, a) => [r + (sr - r) * a, g + (sg - g) * a, b + (sb - b) * a];
  const glow = (r, g, b, sr, sg, sb, a) => [Math.min(255, r + sr * a), Math.min(255, g + sg * a), Math.min(255, b + sb * a)];

  for (let py = 0; py < outSize; py++) {
    for (let px = 0; px < outSize; px++) {
      const ox = (px + 0.5) * aa;
      const oy = (py + 0.5) * aa;
      const x = (ox - 256) / scaleFactor + 256;
      const y = (oy - 256) / scaleFactor + 256;

      // Solid #090909 edge-to-edge background with subtle center ambient glow
      const rg = clamp(Math.hypot((ox - 256) / (230 * (scaleFactor / 0.65)), (oy - 266) / (230 * (scaleFactor / 0.65))));
      let r, g, b;
      if (rg < 0.5) {
        const k = rg / 0.5;
        r = lerp(38, 16, k); g = lerp(5, 4, k); b = lerp(13, 8, k);
      } else {
        const k = (rg - 0.5) / 0.5;
        r = lerp(16, 9, k); g = lerp(4, 9, k); b = lerp(8, 9, k);
      }

      const dEar = Math.min(distToPolyEdge(x, y, earL, false), distToPolyEdge(x, y, earR, false));
      const inEar = pointInPoly(x, y, earL) || pointInPoly(x, y, earR);
      const dHead = distToPolyEdge(x, y, headOuter, true);
      const inHead = pointInPoly(x, y, headOuter);
      const dHeadIn = distToPolyEdge(x, y, headInner, true);
      const inHeadIn = pointInPoly(x, y, headInner);

      // Drop shadow for 3D depth
      if (pointInPoly(x, y - 8, earL) || pointInPoly(x, y - 8, earR) || pointInPoly(x, y - 8, headOuter)) {
        [r, g, b] = blend(r, g, b, 0, 0, 0, 0.55);
      } else {
        const ds = Math.min(
          distToPolyEdge(x, y - 8, earL, true),
          distToPolyEdge(x, y - 8, earR, true),
          distToPolyEdge(x, y - 8, headOuter, true)
        );
        if (ds < 18) [r, g, b] = blend(r, g, b, 0, 0, 0, 0.42 * Math.exp((-ds * ds) / 90));
      }

      // Outer crimson neon bloom
      const gOut = Math.exp((-dEar * dEar) / 220) * 0.42 + Math.exp((-dHead * dHead) / 250) * 0.46;
      if (gOut > 0.005) [r, g, b] = glow(r, g, b, 255, 23, 68, gOut);

      // Ear armor plates & glowing inner channels
      if (inEar) {
        const k = clamp((y - 54) / 172);
        [r, g, b] = [lerp(36, 13, k), lerp(38, 14, k), lerp(46, 18, k)];
      }
      const dEarIn = Math.min(distToPolyEdge(x, y, earInL, true), distToPolyEdge(x, y, earInR, true));
      if (pointInPoly(x, y, earInL) || pointInPoly(x, y, earInR)) [r, g, b] = [42, 4, 12];
      const gEarIn = Math.exp((-dEarIn * dEarIn) / 38) * 0.35;
      if (gEarIn > 0.01) [r, g, b] = glow(r, g, b, 255, 23, 68, gEarIn);
      const aEarIn = 1 - smoothstep(1.0, 2.2, dEarIn);
      if (aEarIn > 0) [r, g, b] = blend(r, g, b, 255, 23, 68, aEarIn);
      let dTick = 1e9;
      for (const tk of earTicks) dTick = Math.min(dTick, distToSeg(x, y, tk[0][0], tk[0][1], tk[1][0], tk[1][1]));
      const aTick = 1 - smoothstep(0.8, 1.9, dTick);
      if (aTick > 0) [r, g, b] = blend(r, g, b, 255, 92, 124, aTick * 0.95);

      // Head metallic plates
      if (inHead) {
        const k = clamp((y - 196) / 252);
        [r, g, b] = [lerp(38, 10, k), lerp(40, 10, k), lerp(48, 13, k)];
      }
      if (inHeadIn) {
        const k = clamp(((x - 142) + (y - 216)) / 437);
        r = k < 0.5 ? lerp(27, 15, k * 2) : lerp(15, 24, (k - 0.5) * 2);
        g = k < 0.5 ? lerp(28, 16, k * 2) : lerp(16, 25, (k - 0.5) * 2);
        b = k < 0.5 ? lerp(34, 20, k * 2) : lerp(20, 32, (k - 0.5) * 2);
      }

      // Geometric armor lines & diamond accents
      const aHeadIn = 1 - smoothstep(0.5, 1.6, dHeadIn);
      if (aHeadIn > 0) [r, g, b] = blend(r, g, b, 255, 23, 68, aHeadIn * 0.55);
      let dArm = 1e9;
      for (const ln of armorLines) dArm = Math.min(dArm, distToPolyEdge(x, y, ln, false));
      const gArm = Math.exp((-dArm * dArm) / 28) * 0.25;
      if (gArm > 0.01) [r, g, b] = glow(r, g, b, 255, 23, 68, gArm);
      const aArm = 1 - smoothstep(0.9, 2.0, dArm);
      if (aArm > 0) [r, g, b] = blend(r, g, b, 255, 23, 68, aArm * 0.85);
      if (pointInPoly(x, y, diamTop)) [r, g, b] = [255, 23, 68];
      if (pointInPoly(x, y, diamBot)) [r, g, b] = blend(r, g, b, 255, 23, 68, 0.92);

      // Equalizer wave bars
      let dEqMin = 1e9;
      for (const [bx, by, bw, bh] of eqBars) {
        const sd = sdRoundRect(x, y, bx + bw / 2, by + bh / 2, bw / 2, bh / 2, bw / 2);
        if (sd < dEqMin) dEqMin = sd;
      }
      if (dEqMin < 22) {
        const dg = Math.max(0, dEqMin);
        [r, g, b] = glow(r, g, b, 255, 23, 68, 0.5 * Math.exp((-dg * dg) / 46));
      }
      const aEq = 1 - smoothstep(-0.6, 0.8, dEqMin);
      if (aEq > 0) {
        const k = clamp((y - 286) / 64);
        [r, g, b] = blend(
          r, g, b,
          k < 0.5 ? 255 : lerp(255, 184, (k - 0.5) * 2),
          k < 0.5 ? lerp(122, 23, k * 2) : lerp(23, 0, (k - 0.5) * 2),
          k < 0.5 ? lerp(147, 68, k * 2) : lerp(68, 38, (k - 0.5) * 2),
          aEq
        );
      }

      // Play triangle
      const inPlay = pointInPoly(x, y, playTri);
      const dPlay = distToPolyEdge(x, y, playTri, true);
      const dPG = inPlay ? 0 : dPlay;
      if (dPG < 40) {
        [r, g, b] = glow(r, g, b, 255, 23, 68, 0.52 * Math.exp((-dPG * dPG) / 190) + 0.35 * Math.exp((-dPG * dPG) / 34));
      }
      const aPlay = inPlay ? 1 : 1 - smoothstep(0, 1.4, dPlay);
      if (aPlay > 0) {
        const k = clamp(((x - 231) + (y - 274)) / 160);
        [r, g, b] = blend(
          r, g, b,
          k < 0.55 ? 255 : lerp(255, 201, (k - 0.55) / 0.45),
          k < 0.55 ? lerp(77, 23, k / 0.55) : lerp(23, 0, (k - 0.55) / 0.45),
          k < 0.55 ? lerp(112, 68, k / 0.55) : lerp(68, 43, (k - 0.55) / 0.45),
          aPlay
        );
      }
      const aPlayE = 1 - smoothstep(0.6, 1.9, dPlay);
      if (aPlayE > 0) [r, g, b] = blend(r, g, b, 255, 102, 133, aPlayE * 0.9);
      if (pointInPoly(x, y, playIn)) [r, g, b] = blend(r, g, b, 255, 190, 204, 0.24);
      const aPlayInE = 1 - smoothstep(0.2, 1.2, distToPolyEdge(x, y, playIn, true));
      if (aPlayInE > 0) [r, g, b] = blend(r, g, b, 255, 214, 222, aPlayInE * 0.65);

      // Glowing neon outlines & 3D inner glass filament
      const tGlow = Math.exp((-dEar * dEar) / 34) * 0.5 + Math.exp((-dHead * dHead) / 38) * 0.55;
      if (tGlow > 0.01) [r, g, b] = glow(r, g, b, 255, 23, 68, tGlow);
      const dStr = Math.min(dEar, dHead);
      const aStr = 1 - smoothstep(2.6, 3.8, dStr);
      if (aStr > 0) [r, g, b] = blend(r, g, b, 255, 23, 68, aStr);
      const aFil = 1 - smoothstep(0.45, 1.35, dStr);
      if (aFil > 0) [r, g, b] = blend(r, g, b, 255, 156, 176, aFil * 0.9);

      const idx = (py * outSize + px) * 4;
      buf[idx] = Math.round(clamp(r, 0, 255));
      buf[idx + 1] = Math.round(clamp(g, 0, 255));
      buf[idx + 2] = Math.round(clamp(b, 0, 255));
      buf[idx + 3] = 255;
    }
  }
  return buf;
}

fs.mkdirSync(publicDir, { recursive: true });
const png512 = renderIcon(512, 0.65);
const png192 = renderIcon(192, 0.65);
const png180 = renderIcon(180, 0.72);

writePng(path.join(publicDir, 'icon-512.png'), 512, 512, png512);
writePng(path.join(publicDir, 'icon-192.png'), 192, 192, png192);
writePng(path.join(publicDir, 'pwa-512x512.png'), 512, 512, png512);
writePng(path.join(publicDir, 'pwa-192x192.png'), 192, 192, png192);
writePng(path.join(publicDir, 'pwa-maskable-512x512.png'), 512, 512, png512);
writePng(path.join(publicDir, 'apple-touch-icon.png'), 180, 180, png180);

console.log('Generated valid static PWA PNG icons (65% safe-zone scale on #090909) in /public');
