import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const OUT_ROOT = path.resolve("public/assets/textures");

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function writePNG(filePath, width, height, rgba) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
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
    const rowOff = y * (stride + 1);
    raw[rowOff] = 0; // filter none
    rgba.copy(raw, rowOff + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 6 });
  const png = Buffer.concat([
    sig,
    makeChunk("IHDR", ihdr),
    makeChunk("IDAT", idat),
    makeChunk("IEND", Buffer.alloc(0)),
  ]);
  fs.writeFileSync(filePath, png);
  console.log(`Generated ${path.relative(process.cwd(), filePath)} (${Math.round(png.length / 1024)}KB)`);
}

function clamp(v, lo = 0, hi = 1) {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(x, y) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function periodicNoise(u, v, period, seed = 0) {
  const x = u * period;
  const y = v * period;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const w = (k) => ((k % period) + period) % period;
  const a = hash2(w(ix) + seed * 17, w(iy) + seed * 31);
  const b = hash2(w(ix + 1) + seed * 17, w(iy) + seed * 31);
  const c = hash2(w(ix) + seed * 17, w(iy + 1) + seed * 31);
  const d = hash2(w(ix + 1) + seed * 17, w(iy + 1) + seed * 31);
  return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
}

function heightToNormal(heightField, w, h, strength = 2.5, wrap = true) {
  const rgba = Buffer.alloc(w * h * 4);
  const sample = (x, y) => {
    const sx = wrap ? ((x % w) + w) % w : clamp(x, 0, w - 1);
    const sy = wrap ? ((y % h) + h) % h : clamp(y, 0, h - 1);
    return heightField[sy * w + sx];
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);
      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      // OpenGL normal convention (+Y up)
      let nx = -dx;
      let ny = dy;
      let nz = 1.0;
      const inv = 1 / Math.hypot(nx, ny, nz);
      nx *= inv;
      ny *= inv;
      nz *= inv;
      const idx = (y * w + x) * 4;
      rgba[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      rgba[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      rgba[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      rgba[idx + 3] = 255;
    }
  }
  return rgba;
}

// 1. Tropical Branch Leaf Cluster (512x512 RGBA + Normal)
function generateTropicalBranch() {
  const S = 512;
  const rgba = Buffer.alloc(S * S * 4);
  const hmap = new Float32Array(S * S);
  const rand = mulberry32(4207);

  // Helper to paint an organic botanical leaf with midrib & veins
  function drawLeaf(cx, cy, angle, len, wid, hueShift, bright, zOrder) {
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const pad = Math.ceil(Math.max(len, wid) * 1.15);
    const x0 = Math.max(0, Math.floor(cx - pad));
    const x1 = Math.min(S - 1, Math.ceil(cx + pad));
    const y0 = Math.max(0, Math.floor(cy - pad));
    const y1 = Math.min(S - 1, Math.ceil(cy + pad));

    for (let py = y0; py <= y1; py++) {
      for (let px = x0; px <= x1; px++) {
        const dx = px - cx;
        const dy = py - cy;
        // Local coords: u along leaf length [0..1], v perpendicular [-1..1]
        const lx = dx * cosA + dy * sinA;
        const ly = -dx * sinA + dy * cosA;
        const u = lx / len;
        if (u < -0.02 || u > 1.02) continue;
        // Slight natural curve along leaf
        const curve = Math.sin(u * Math.PI) * 0.08 * wid;
        const v = (ly - curve) / (wid * 0.5);
        // Tropical lanceolate / ovate leaf profile with pointed drip tip
        const halfWidth =
          Math.pow(Math.sin(clamp(u, 0, 1) * Math.PI), 0.72) *
          (1.0 - 0.18 * u) *
          (1.0 + 0.025 * Math.sin(u * 42.0)); // gentle serration
        const dist = Math.abs(v) - halfWidth;
        if (dist > 0.06) continue;

        const alpha = 1.0 - smoothstep(-0.04, 0.05, dist);
        if (alpha <= 0.02) continue;

        // Midrib and lateral veins
        const midrib = Math.exp(-Math.pow(Math.abs(v) / (0.065 * (1 - 0.5 * u)), 2));
        const veinPhase = (u * 13.0 - Math.abs(v) * 4.5) * Math.PI * 2;
        const veins = Math.pow(0.5 + 0.5 * Math.cos(veinPhase), 8) * (1 - Math.abs(v) * 0.6) * smoothstep(0.05, 0.18, u);
        const micro = hash2(px * 0.15, py * 0.15) * 0.06;

        // Rich tropical forest greens (base darker, tip slightly warmer sun-lit)
        const baseR = (0.14 + 0.11 * u + 0.07 * hueShift + 0.08 * midrib + 0.03 * veins + micro) * bright;
        const baseG = (0.29 + 0.13 * u + 0.05 * hueShift + 0.10 * midrib + 0.045 * veins + micro) * bright;
        const baseB = (0.08 + 0.03 * u - 0.02 * hueShift + 0.025 * midrib + micro * 0.5) * bright;

        // Subtle leaf-cupping shading across width
        const cup = 1.0 - 0.18 * Math.pow(Math.abs(v) / Math.max(0.08, halfWidth), 1.6);
        const r = clamp(baseR * cup) * 255;
        const g = clamp(baseG * cup) * 255;
        const b = clamp(baseB * cup) * 255;

        const idx = (py * S + px) * 4;
        const prevA = rgba[idx + 3] / 255;
        const outA = alpha + prevA * (1 - alpha);
        if (outA > 0) {
          rgba[idx] = Math.round((r * alpha + rgba[idx] * prevA * (1 - alpha)) / outA);
          rgba[idx + 1] = Math.round((g * alpha + rgba[idx + 1] * prevA * (1 - alpha)) / outA);
          rgba[idx + 2] = Math.round((b * alpha + rgba[idx + 2] * prevA * (1 - alpha)) / outA);
          rgba[idx + 3] = Math.round(clamp(outA) * 255);
          hmap[py * S + px] =
            0.35 + 0.25 * zOrder + 0.22 * midrib + 0.12 * veins + 0.15 * (1 - Math.abs(v));
        }
      }
    }
  }

  // Draw woody twig stems
  function drawTwig(x0, y0, x1, y1, w0, w1) {
    const steps = 160;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const cx = x0 + (x1 - x0) * t + Math.sin(t * Math.PI) * 5;
      const cy = y0 + (y1 - y0) * t;
      const rad = w0 + (w1 - w0) * t;
      const rInt = Math.ceil(rad + 1);
      for (let dy = -rInt; dy <= rInt; dy++) {
        for (let dx = -rInt; dx <= rInt; dx++) {
          const px = Math.round(cx + dx);
          const py = Math.round(cy + dy);
          if (px < 0 || px >= S || py < 0 || py >= S) continue;
          const d = Math.hypot(dx, dy);
          if (d <= rad) {
            const idx = (py * S + px) * 4;
            const shade = 0.7 + 0.3 * (1 - d / rad);
            rgba[idx] = Math.round(88 * shade);
            rgba[idx + 1] = Math.round(64 * shade);
            rgba[idx + 2] = Math.round(42 * shade);
            rgba[idx + 3] = 255;
            hmap[py * S + px] = 0.55 + 0.2 * (1 - d / rad);
          }
        }
      }
    }
  }

  // Main central stem and 2 side twigs
  drawTwig(256, 502, 256, 110, 6.5, 2.2);
  drawTwig(256, 370, 128, 225, 4.2, 1.6);
  drawTwig(256, 345, 385, 210, 4.2, 1.6);
  drawTwig(256, 235, 162, 120, 3.2, 1.4);
  drawTwig(256, 225, 355, 115, 3.2, 1.4);

  // Place 34 lush overlapping tropical leaves along stems
  const leaves = [];
  // Central stem leaves
  for (let i = 0; i < 12; i++) {
    const t = i / 11;
    const y = 430 - t * 320;
    const side = i % 2 === 0 ? -1 : 1;
    const angle = -Math.PI / 2 + side * (0.55 + rand() * 0.55);
    leaves.push({
      x: 256 + side * 4,
      y,
      angle,
      len: 85 + (1 - t * 0.35) * 48 + rand() * 20,
      wid: 38 + (1 - t * 0.3) * 20 + rand() * 10,
      hue: (rand() - 0.45) * 0.6,
      bright: 0.82 + rand() * 0.36,
      z: t * 0.5 + rand() * 0.5,
    });
  }
  // Tip cluster leaves
  for (let i = -2; i <= 2; i++) {
    leaves.push({
      x: 256 + i * 5,
      y: 118,
      angle: -Math.PI / 2 + i * 0.38,
      len: 88 + rand() * 22,
      wid: 38 + rand() * 10,
      hue: (rand() - 0.3) * 0.6,
      bright: 0.92 + rand() * 0.28,
      z: 0.8 + rand() * 0.2,
    });
  }
  // Left & right side branch leaves
  const subBranches = [
    [256, 370, 128, 225],
    [256, 345, 385, 210],
    [256, 235, 162, 120],
    [256, 225, 355, 115],
  ];
  for (const [x0, y0, x1, y1] of subBranches) {
    const baseAng = Math.atan2(y1 - y0, x1 - x0);
    for (let k = 0; k < 5; k++) {
      const t = 0.25 + (k / 4) * 0.75;
      const side = k % 2 === 0 ? -1 : 1;
      leaves.push({
        x: x0 + (x1 - x0) * t,
        y: y0 + (y1 - y0) * t,
        angle: baseAng + (k === 4 ? 0 : side * (0.55 + rand() * 0.4)),
        len: 76 + rand() * 34,
        wid: 34 + rand() * 14,
        hue: (rand() - 0.4) * 0.7,
        bright: 0.78 + rand() * 0.4,
        z: rand(),
      });
    }
  }

  leaves.sort((a, b) => a.z - b.z);
  for (const lf of leaves) {
    drawLeaf(lf.x, lf.y, lf.angle, lf.len, lf.wid, lf.hue, lf.bright, lf.z);
  }

  // Dilate RGB colors outward into transparent border pixels to prevent dark halo bleeding with mipmaps
  const rgbOut = Buffer.from(rgba);
  for (let pass = 0; pass < 6; pass++) {
    const src = Buffer.from(rgbOut);
    for (let y = 1; y < S - 1; y++) {
      for (let x = 1; x < S - 1; x++) {
        const idx = (y * S + x) * 4;
        if (src[idx + 3] > 20) continue;
        let sr = 0, sg = 0, sb = 0, count = 0;
        for (let oy = -1; oy <= 1; oy++) {
          for (let ox = -1; ox <= 1; ox++) {
            const nIdx = ((y + oy) * S + (x + ox)) * 4;
            if (src[nIdx + 3] > 20) {
              sr += src[nIdx];
              sg += src[nIdx + 1];
              sb += src[nIdx + 2];
              count++;
            }
          }
        }
        if (count > 0) {
          rgbOut[idx] = Math.round(sr / count);
          rgbOut[idx + 1] = Math.round(sg / count);
          rgbOut[idx + 2] = Math.round(sb / count);
        }
      }
    }
  }

  writePNG(path.join(OUT_ROOT, "foliage/tropical_branch_albedo.png"), S, S, rgbOut);
  writePNG(path.join(OUT_ROOT, "foliage/tropical_branch_normal.png"), S, S, heightToNormal(hmap, S, S, 3.2, false));
}

// 2. Tropical Palm / Jungle Fern Frond (512x512 RGBA + Normal)
function generatePalmFrond() {
  const S = 512;
  const rgba = Buffer.alloc(S * S * 4);
  const hmap = new Float32Array(S * S);

  // Central arched rachis stem
  for (let y = 490; y >= 24; y--) {
    const t = (490 - y) / 466;
    const cx = 256 + Math.sin(t * Math.PI) * 8;
    const rad = 5.0 * (1 - t * 0.78);
    for (let dx = -6; dx <= 6; dx++) {
      const px = Math.round(cx + dx);
      if (Math.abs(dx) <= rad) {
        const idx = (y * S + px) * 4;
        rgba[idx] = 92;
        rgba[idx + 1] = 118;
        rgba[idx + 2] = 48;
        rgba[idx + 3] = 255;
        hmap[y * S + px] = 0.7;
      }
    }
  }

  // 26 pairs of pinnate leaflets
  for (let i = 0; i < 26; i++) {
    const t = i / 25;
    const yBase = 468 - t * 425;
    const cxBase = 256 + Math.sin(t * Math.PI) * 8;
    const maxLen = Math.sin(Math.pow(t, 0.7) * Math.PI * 0.92 + 0.12) * 215;
    const leafW = 14 + (1 - Math.abs(t - 0.4)) * 10;

    for (const side of [-1, 1]) {
      const baseAngle = side > 0 ? -0.42 - t * 0.45 : Math.PI + 0.42 + t * 0.45;
      const cosA = Math.cos(baseAngle);
      const sinA = Math.sin(baseAngle);
      const steps = Math.ceil(maxLen);
      for (let s = 0; s < steps; s++) {
        const u = s / maxLen;
        const droop = u * u * 22;
        const lx = cxBase + cosA * s;
        const ly = yBase + sinA * s + droop;
        const hw = leafW * 0.5 * Math.pow(Math.sin(u * Math.PI), 0.65) * (1 - 0.25 * u);
        const rInt = Math.ceil(hw + 1.5);
        for (let oy = -rInt; oy <= rInt; oy++) {
          for (let ox = -rInt; ox <= rInt; ox++) {
            const px = Math.round(lx + ox);
            const py = Math.round(ly + oy);
            if (px < 0 || px >= S || py < 0 || py >= S) continue;
            const d = Math.hypot(ox, oy);
            if (d > hw + 0.8) continue;
            const alpha = 1.0 - smoothstep(hw - 0.6, hw + 0.8, d);
            const ridge = 1.0 - d / Math.max(1, hw);
            const idx = (py * S + px) * 4;
            const r = clamp(0.16 + 0.14 * u + 0.08 * ridge) * 255;
            const g = clamp(0.35 + 0.16 * u + 0.10 * ridge) * 255;
            const b = clamp(0.09 + 0.03 * u + 0.02 * ridge) * 255;
            const prevA = rgba[idx + 3] / 255;
            const outA = alpha + prevA * (1 - alpha);
            if (outA > 0) {
              rgba[idx] = Math.round((r * alpha + rgba[idx] * prevA * (1 - alpha)) / outA);
              rgba[idx + 1] = Math.round((g * alpha + rgba[idx + 1] * prevA * (1 - alpha)) / outA);
              rgba[idx + 2] = Math.round((b * alpha + rgba[idx + 2] * prevA * (1 - alpha)) / outA);
              rgba[idx + 3] = Math.round(clamp(outA) * 255);
              hmap[py * S + px] = Math.max(hmap[py * S + px], 0.35 + 0.4 * ridge);
            }
          }
        }
      }
    }
  }

  writePNG(path.join(OUT_ROOT, "foliage/palm_frond_albedo.png"), S, S, rgba);
  writePNG(path.join(OUT_ROOT, "foliage/palm_frond_normal.png"), S, S, heightToNormal(hmap, S, S, 2.8, false));
}

// 3. Wild Forest Grass Tuft (512x512 RGBA)
function generateGrassTuft() {
  const S = 512;
  const rgba = Buffer.alloc(S * S * 4);
  const rand = mulberry32(9133);

  for (let b = 0; b < 58; b++) {
    const startX = 72 + rand() * (S - 144);
    const height = 160 + rand() * 310;
    const lean = (rand() - 0.5) * 170;
    const baseW = 5.5 + rand() * 7.0;
    const warm = rand();
    const bright = 0.72 + rand() * 0.42;

    const steps = Math.ceil(height * 1.4);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const cx = startX + lean * Math.pow(t, 1.55);
      const cy = S - 4 - height * t;
      const w = baseW * Math.pow(1 - t, 0.85);
      const wInt = Math.ceil(w + 1);
      for (let dx = -wInt; dx <= wInt; dx++) {
        const px = Math.round(cx + dx);
        const py = Math.round(cy);
        if (px < 0 || px >= S || py < 0 || py >= S) continue;
        const dist = Math.abs(dx);
        if (dist > w + 0.8) continue;
        const alpha = 1.0 - smoothstep(w - 0.7, w + 0.8, dist);
        const mid = 1 - 0.25 * (dist / Math.max(1, w));
        // Dark mossy root -> vibrant mid -> sunlit warm-olive tip
        const r = clamp((0.10 + 0.24 * t + 0.10 * warm * t) * bright * mid) * 255;
        const g = clamp((0.20 + 0.28 * t + 0.05 * (1 - warm) * t) * bright * mid) * 255;
        const bCol = clamp((0.05 + 0.06 * t) * bright * mid) * 255;
        const idx = (py * S + px) * 4;
        const prevA = rgba[idx + 3] / 255;
        const outA = alpha + prevA * (1 - alpha);
        if (outA > 0) {
          rgba[idx] = Math.round((r * alpha + rgba[idx] * prevA * (1 - alpha)) / outA);
          rgba[idx + 1] = Math.round((g * alpha + rgba[idx + 1] * prevA * (1 - alpha)) / outA);
          rgba[idx + 2] = Math.round((bCol * alpha + rgba[idx + 2] * prevA * (1 - alpha)) / outA);
          rgba[idx + 3] = Math.round(clamp(outA) * 255);
        }
      }
    }
  }
  writePNG(path.join(OUT_ROOT, "foliage/grass_tuft_albedo.png"), S, S, rgba);
}

// 4. Seamless Water Ripple Normal Map (512x512 RGB)
function generateWaterNormal() {
  const S = 512;
  const hmap = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      let h = 0;
      h += periodicNoise(u, v, 6, 1) * 0.42;
      h += periodicNoise(u, v, 12, 2) * 0.28;
      h += periodicNoise(u, v, 24, 3) * 0.16;
      h += periodicNoise(u, v, 48, 4) * 0.08;
      // Add subtle directional wind ripples (exact integer periods -> 100% seamless)
      h += Math.sin((u * 5 + v * 3) * Math.PI * 2) * 0.04;
      h += Math.sin((u * 9 - v * 7) * Math.PI * 2) * 0.025;
      hmap[y * S + x] = h;
    }
  }
  writePNG(path.join(OUT_ROOT, "water/water_normal.png"), S, S, heightToNormal(hmap, S, S, 4.5, true));
}

// 5. Tire Track Road Rut Decal (512x512 Albedo + Normal)
function generateTireTracks() {
  const S = 512;
  const rgba = Buffer.alloc(S * S * 4);
  const hmap = new Float32Array(S * S);

  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      // Two parallel tire ruts at u = 0.24 and u = 0.76
      const dL = Math.abs(u - 0.24);
      const dR = Math.abs(u - 0.76);
      const dTrack = Math.min(dL, dR);
      const trackSide = dL < dR ? u - 0.24 : u - 0.76;

      // Smooth rut trough & slight raised berm shoulder
      const trough = Math.exp(-Math.pow(dTrack / 0.095, 2));
      const berm = Math.exp(-Math.pow((dTrack - 0.12) / 0.045, 2)) * 0.4;

      // Knobby off-road lug tread pattern (periodic along v)
      const treadCycle = (v * 22.0 + Math.abs(trackSide) * 8.0) % 1.0;
      const treadLug = smoothstep(0.15, 0.3, treadCycle) * (1 - smoothstep(0.62, 0.78, treadCycle));
      const centerGroove = smoothstep(0.012, 0.024, Math.abs(trackSide));
      const tread = trough * treadLug * (0.45 + 0.55 * centerGroove);

      const n1 = periodicNoise(u, v, 16, 11);
      const n2 = periodicNoise(u, v, 32, 19);
      const gravelNoise = n1 * 0.65 + n2 * 0.35;

      const rutDepth = trough * 0.58 + tread * 0.35;
      hmap[y * S + x] = 0.55 - rutDepth * 0.45 + berm * 0.18 + (gravelNoise - 0.5) * 0.12;

      // Alpha visible mainly in ruts & shoulders
      const alpha = clamp((trough * 0.78 + berm * 0.32) * (0.78 + 0.35 * gravelNoise));
      // Darker compacted damp soil inside ruts, slightly lighter dry dirt on berms
      const dark = 1.0 - trough * 0.42 - tread * 0.18 + berm * 0.14;
      const r = clamp((0.26 + 0.08 * gravelNoise) * dark) * 255;
      const g = clamp((0.19 + 0.06 * gravelNoise) * dark) * 255;
      const b = clamp((0.13 + 0.04 * gravelNoise) * dark) * 255;

      const idx = (y * S + x) * 4;
      rgba[idx] = Math.round(r);
      rgba[idx + 1] = Math.round(g);
      rgba[idx + 2] = Math.round(b);
      rgba[idx + 3] = Math.round(alpha * 255);
    }
  }
  writePNG(path.join(OUT_ROOT, "road/tire_track_albedo.png"), S, S, rgba);
  writePNG(path.join(OUT_ROOT, "road/tire_track_normal.png"), S, S, heightToNormal(hmap, S, S, 4.0, true));
}

// 6. Soft Dust Puff & Water Splash Particle Sprites (256x256 RGBA)
function generateParticles() {
  const S = 256;
  const dust = Buffer.alloc(S * S * 4);
  const splash = Buffer.alloc(S * S * 4);

  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const nx = (x / S) * 2 - 1;
      const ny = (y / S) * 2 - 1;
      const r = Math.hypot(nx, ny);
      const n = periodicNoise(x / S, y / S, 6, 7) * 0.55 + periodicNoise(x / S, y / S, 12, 8) * 0.35;

      // Soft cloudy dust puff
      const dAlpha = clamp((1 - smoothstep(0.18, 0.96, r + (n - 0.5) * 0.35)) * (0.72 + 0.35 * n));
      const idx = (y * S + x) * 4;
      dust[idx] = 242;
      dust[idx + 1] = 232;
      dust[idx + 2] = 216;
      dust[idx + 3] = Math.round(dAlpha * 255);

      // Organic wispy water spray mist & fine droplets (no star/snowflake radial spokes)
      const nFine = periodicNoise(x / S, y / S, 24, 15);
      const mist = clamp(1 - smoothstep(0.12, 0.92, r + (n - 0.5) * 0.42));
      const droplets = smoothstep(0.56, 0.82, nFine) * (1 - smoothstep(0.35, 0.95, r));
      const sAlpha = clamp(mist * 0.55 + droplets * 0.65);
      splash[idx] = 236;
      splash[idx + 1] = 240;
      splash[idx + 2] = 234;
      splash[idx + 3] = Math.round(sAlpha * 255);
    }
  }
  writePNG(path.join(OUT_ROOT, "particles/soft_dust.png"), S, S, dust);
  writePNG(path.join(OUT_ROOT, "particles/water_splash.png"), S, S, splash);
}

generateTropicalBranch();
generatePalmFrond();
generateGrassTuft();
generateWaterNormal();
generateTireTracks();
generateParticles();
console.log("All procedural PNG textures generated!");
