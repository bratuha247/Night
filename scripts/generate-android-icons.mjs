import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

// CRC32 implementation for valid PNG chunk encoding
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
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

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function renderIcon(size, roundClip, foregroundOnly) {
  const rgba = Buffer.alloc(size * size * 4);
  const cx = size / 2;
  const cy = size / 2;
  const rMax = size * 0.48;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const nx = (x - cx) / (size / 2); // -1..1
      const ny = (y - cy) / (size / 2); // -1..1
      const d = Math.hypot(x - cx, y - cy);

      if (roundClip && d > rMax) {
        rgba[idx] = 0;
        rgba[idx + 1] = 0;
        rgba[idx + 2] = 0;
        rgba[idx + 3] = 0;
        continue;
      }

      // Deep stormy night gradient backdrop
      let r = 8 + Math.max(0, (1 - Math.hypot(nx, ny + 0.15))) * 18;
      let g = 10 + Math.max(0, (1 - Math.hypot(nx, ny + 0.15))) * 14;
      let b = 18 + Math.max(0, (1 - Math.hypot(nx, ny + 0.15))) * 26;
      let a = foregroundOnly ? 0 : 255;

      // Blood Moon behind the haunted mansion roof
      const moonDist = Math.hypot(nx - 0.16, ny + 0.24);
      if (moonDist < 0.34) {
        const glow = 1 - moonDist / 0.34;
        r = 165 + glow * 70;
        g = 36 + glow * 36;
        b = 40 + glow * 28;
        a = 255;
      } else if (moonDist < 0.56) {
        const halo = (1 - (moonDist - 0.34) / 0.22) * 0.45;
        r += halo * 130;
        g += halo * 20;
        b += halo * 24;
      }

      // Mansion silhouette roof + body
      const inMansionBody = Math.abs(nx) < 0.42 && ny > 0.05 && ny < 0.55;
      const inRoof = Math.abs(nx) < 0.48 && ny <= 0.05 && ny > -0.22 + Math.abs(nx) * 0.56;
      const inChimney = nx > -0.3 && nx < -0.18 && ny > -0.26 && ny < -0.05;
      if (inMansionBody || inRoof || inChimney) {
        r = 14;
        g = 15;
        b = 20;
        a = 255;
      }

      // Warm lit mansion windows
      const inWinL = nx > -0.28 && nx < -0.16 && ny > 0.15 && ny < 0.32;
      const inWinR = nx > 0.16 && nx < 0.28 && ny > 0.15 && ny < 0.32;
      if (inWinL || inWinR) {
        r = 248;
        g = 186;
        b = 64;
        a = 255;
      }

      // Diagonal golden flashlight beam sweeping across foreground
      if (ny > 0.05 && ny < 0.85) {
        const beamCenter = -0.35 + (ny - 0.1) * 0.85;
        const beamWidth = 0.08 + (0.85 - ny) * 0.35;
        const distBeam = Math.abs(nx - beamCenter);
        if (distBeam < beamWidth && ny < 0.68) {
          const strength = (1 - distBeam / beamWidth) * 0.48;
          r = Math.min(255, r + strength * 245);
          g = Math.min(255, g + strength * 215);
          b = Math.min(255, b + strength * 120);
          if (foregroundOnly) a = Math.max(a, Math.round(strength * 255));
        }
      }

      // Stalker crimson eyes peeking in dark foreground
      const eyeL = Math.hypot(nx + 0.05, ny - 0.36);
      const eyeR = Math.hypot(nx - 0.05, ny - 0.36);
      if (eyeL < 0.028 || eyeR < 0.028) {
        r = 255;
        g = 45;
        b = 45;
        a = 255;
      }

      // Subtle crimson border ring
      if (!foregroundOnly && d >= rMax - size * 0.035 && d <= rMax) {
        r = 148;
        g = 28;
        b = 32;
      }

      rgba[idx] = Math.max(0, Math.min(255, Math.round(r)));
      rgba[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      rgba[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      rgba[idx + 3] = Math.max(0, Math.min(255, Math.round(a)));
    }
  }
  return encodePng(size, size, rgba);
}

const mipmaps = [
  { dir: 'mipmap-mdpi', size: 48, fgSize: 108 },
  { dir: 'mipmap-hdpi', size: 72, fgSize: 162 },
  { dir: 'mipmap-xhdpi', size: 96, fgSize: 216 },
  { dir: 'mipmap-xxhdpi', size: 144, fgSize: 324 },
  { dir: 'mipmap-xxxhdpi', size: 192, fgSize: 432 },
];

const resBase = path.resolve('android/app/src/main/res');
for (const m of mipmaps) {
  const dirPath = path.join(resBase, m.dir);
  fs.mkdirSync(dirPath, { recursive: true });
  fs.writeFileSync(path.join(dirPath, 'ic_launcher.png'), renderIcon(m.size, false, false));
  fs.writeFileSync(path.join(dirPath, 'ic_launcher_round.png'), renderIcon(m.size, true, false));
  fs.writeFileSync(path.join(dirPath, 'ic_launcher_foreground.png'), renderIcon(m.fgSize, false, true));
}

fs.mkdirSync('public', { recursive: true });
fs.writeFileSync(path.resolve('public/icon-512.png'), renderIcon(512, false, false));
console.log('Generated DARK NIGHT Android launcher icons across all mipmap densities + public/icon-512.png');
