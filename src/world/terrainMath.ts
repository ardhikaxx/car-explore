import * as THREE from "three";
import type { SurfaceType } from "@/src/types/game";

export const WORLD_SIZE = 320; // 320m x 320m open-world tropical forest
export const WORLD_HALF = WORLD_SIZE / 2;
export const PLAYABLE_RADIUS = 142;
export const ROAD_HALF_WIDTH = 3.65;
export const ROAD_SHOULDER_WIDTH = 6.2;

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fract(x: number): number {
  return x - Math.floor(x);
}

function hash2D(ix: number, iz: number): number {
  return fract(Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123);
}

export function noise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2D(ix, iz);
  const b = hash2D(ix + 1, iz);
  const c = hash2D(ix, iz + 1);
  const d = hash2D(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export function fbm2D(x: number, z: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise2D(x * freq, z * freq);
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// =============================================================================
// WINDING TROPICAL FOREST TRAIL (CLOSED LOOP + EXPLORATION SPUR)
// =============================================================================

const MAIN_LOOP_POINTS: [number, number][] = [
  [0, 14],       // Start straight approach
  [0, -18],      // Sunlit opening + first shallow puddle crossing
  [-6, -46],     // Gentle sweeping left
  [-26, -74],    // Climbing toward northwest ridge
  [-58, -92],    // Scenic golden-hour overlook curve
  [-92, -78],    // Wide banked bend
  [-108, -42],   // Forest canopy tunnel descent
  [-94, -4],     // Muddy forest hollow
  [-106, 36],    // South-west winding bend
  [-86, 76],     // Deep valley crossing with puddles
  [-48, 96],     // Climbing rocky hillside
  [-6, 102],     // Southern crest
  [36, 94],      // Sweeping descent
  [76, 80],      // Open jungle clearing edge
  [102, 48],     // Broad off-road bend
  [108, 6],      // Eastern timber ridge
  [92, -34],     // Downhill S-curve
  [64, -64],     // Muddy stream basin
  [34, -84],     // North-east crest
  [14, -56],     // Returning forest bend
  [10, 40],      // South loop rejoin
];

// Secondary exploration dirt trail spur branching into the central clearing
const SPUR_POINTS: [number, number][] = [
  [-6, -46],
  [26, -24],
  [54, -8],
  [68, 22],
  [46, 52],
  [12, 56],
  [-26, 44],
  [-56, 22],
  [-74, -2],
  [-94, -4],
];

export interface RoadSample {
  x: number;
  z: number;
  tx: number;
  tz: number;
  t: number;
  mud: number;
  isSpur: boolean;
}

export interface PuddleDef {
  id: string;
  x: number;
  z: number;
  rx: number;
  rz: number;
  rotation: number;
  depth: number; // max depression depth in meters (0.14 - 0.24)
  waterY: number; // computed exact water surface altitude
  seed: number;
}

function buildSplineSamples(
  pts: [number, number][],
  closed: boolean,
  count: number,
  isSpur: boolean
): RoadSample[] {
  const vecs = pts.map(([x, z]) => new THREE.Vector3(x, 0, z));
  const curve = new THREE.CatmullRomCurve3(vecs, closed, "catmullrom", 0.5);
  const out: RoadSample[] = [];
  for (let i = 0; i < count; i++) {
    const t = closed ? i / count : i / (count - 1);
    const p = curve.getPointAt(t);
    const tan = curve.getTangentAt(t).normalize();
    // Deterministic mud patches along stretches of the trail
    const mudNoise = fbm2D(p.x * 0.045 + 11.3, p.z * 0.045 - 7.1, 3);
    const mud = smoothstep(0.52, 0.72, mudNoise);
    out.push({
      x: p.x,
      z: p.z,
      tx: tan.x,
      tz: tan.z,
      t,
      mud,
      isSpur,
    });
  }
  return out;
}

export const MAIN_ROAD_SAMPLES: RoadSample[] = buildSplineSamples(
  MAIN_LOOP_POINTS,
  true,
  420,
  false
);
export const SPUR_ROAD_SAMPLES: RoadSample[] = buildSplineSamples(
  SPUR_POINTS,
  false,
  150,
  true
);
const ALL_ROAD_SAMPLES: RoadSample[] = [...MAIN_ROAD_SAMPLES, ...SPUR_ROAD_SAMPLES];

// Raw base undulating hills (before road grading & puddle depressions)
function getRawHillHeight(x: number, z: number): number {
  const broad = (fbm2D(x * 0.0085 + 3.1, z * 0.0085 + 8.7, 4) - 0.5) * 18.0;
  const medium = (fbm2D(x * 0.024 - 5.2, z * 0.024 + 2.4, 3) - 0.5) * 5.2;
  const micro = (fbm2D(x * 0.085 + 14.0, z * 0.085 - 9.0, 2) - 0.5) * 0.78;

  // Gently rise perimeter beyond playable radius into natural surrounding jungle hills
  const radial = Math.hypot(x, z);
  const rim = smoothstep(126, 165, radial) * 15.0;

  // Keep starting area gently sloped and inviting
  const startFlat = 1.0 - 0.72 * Math.exp(-((x * x + (z + 4) * (z + 4)) / 950));
  return (broad + medium) * startFlat + micro + rim + 1.5;
}

// Compute smooth graded road elevation along the spline
function getRoadBaseHeight(x: number, z: number): number {
  // Use lower-frequency elevation so the road flows gracefully over hills without harsh jaggedness
  const broad = (fbm2D(x * 0.0085 + 3.1, z * 0.0085 + 8.7, 3) - 0.5) * 14.5;
  const medium = (fbm2D(x * 0.018 - 5.2, z * 0.018 + 2.4, 2) - 0.5) * 2.4;
  const startFlat = 1.0 - 0.78 * Math.exp(-((x * x + (z + 4) * (z + 4)) / 1050));
  return (broad + medium) * startFlat + 1.5;
}

// Place organic puddles along muddy dips and scenic spots (including one right ahead of start!)
const RAW_PUDDLES: Omit<PuddleDef, "waterY">[] = [
  { id: "puddle_start", x: -1.2, z: -26.0, rx: 3.8, rz: 6.4, rotation: 0.12, depth: 0.18, seed: 1.3 },
  { id: "puddle_nw_bend", x: -42.0, z: -85.0, rx: 4.5, rz: 5.5, rotation: 0.85, depth: 0.19, seed: 2.7 },
  { id: "puddle_hollow", x: -95.0, z: -3.0, rx: 5.8, rz: 8.2, rotation: -0.25, depth: 0.22, seed: 4.1 },
  { id: "puddle_sw_valley", x: -86.0, z: 76.0, rx: 6.2, rz: 7.5, rotation: 0.5, depth: 0.23, seed: 5.9 },
  { id: "puddle_clearing", x: 38.0, z: 22.0, rx: 8.5, rz: 6.8, rotation: -0.4, depth: 0.24, seed: 7.4 },
  { id: "puddle_east_basin", x: 64.0, z: -63.0, rx: 5.2, rz: 7.0, rotation: 0.72, depth: 0.21, seed: 9.2 },
  { id: "puddle_south_dip", x: 34.0, z: 94.0, rx: 4.8, rz: 5.8, rotation: -0.18, depth: 0.18, seed: 11.5 },
  { id: "puddle_spur_mud", x: 54.0, z: -7.5, rx: 4.6, rz: 6.0, rotation: 0.6, depth: 0.20, seed: 13.8 },
];

export function getPuddleFactorAt(p: Omit<PuddleDef, "waterY">, x: number, z: number): number {
  const dx = x - p.x;
  const dz = z - p.z;
  const c = Math.cos(-p.rotation);
  const s = Math.sin(-p.rotation);
  const lx = (dx * c - dz * s) / p.rx;
  const lz = (dx * s + dz * c) / p.rz;
  const r = Math.hypot(lx, lz);
  if (r > 1.35) return 0;
  const ang = Math.atan2(lz, lx);
  // Organic wavy shoreline
  const wave =
    0.16 * Math.sin(ang * 3 + p.seed * 2.1) +
    0.10 * Math.cos(ang * 5 - p.seed * 3.7) +
    0.06 * Math.sin(ang * 7 + p.seed);
  const effR = r / (1.0 + wave);
  return 1.0 - smoothstep(0.35, 1.0, effR);
}

// =============================================================================
// PRECOMPUTED 256x256 ROAD FIELD GRID FOR O(1) RUNTIME QUERIES
// =============================================================================

const GRID_RES = 256;
// Per grid cell: [dist, roadHeight, mud, tx, tz, isSpur]
const roadDistGrid = new Float32Array(GRID_RES * GRID_RES);
const roadHeightGrid = new Float32Array(GRID_RES * GRID_RES);
const roadMudGrid = new Float32Array(GRID_RES * GRID_RES);
const roadTxGrid = new Float32Array(GRID_RES * GRID_RES);
const roadTzGrid = new Float32Array(GRID_RES * GRID_RES);

let gridInitialized = false;
export const PUDDLES: PuddleDef[] = [];

function initWorldField() {
  if (gridInitialized) return;
  gridInitialized = true;

  for (let gz = 0; gz < GRID_RES; gz++) {
    const z = -WORLD_HALF + (gz / (GRID_RES - 1)) * WORLD_SIZE;
    for (let gx = 0; gx < GRID_RES; gx++) {
      const x = -WORLD_HALF + (gx / (GRID_RES - 1)) * WORLD_SIZE;
      let bestDistSq = Infinity;
      let bestSample = ALL_ROAD_SAMPLES[0];
      for (let i = 0; i < ALL_ROAD_SAMPLES.length; i++) {
        const s = ALL_ROAD_SAMPLES[i];
        const dx = x - s.x;
        const dz = z - s.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestSample = s;
        }
      }
      const idx = gz * GRID_RES + gx;
      const dist = Math.sqrt(bestDistSq);
      // Narrower width slightly for exploration spur
      roadDistGrid[idx] = bestSample.isSpur ? dist * 1.18 : dist;
      roadHeightGrid[idx] = getRoadBaseHeight(bestSample.x, bestSample.z);
      roadMudGrid[idx] = bestSample.mud;
      roadTxGrid[idx] = bestSample.tx;
      roadTzGrid[idx] = bestSample.tz;
    }
  }

  // Compute exact water surface Y for each puddle so it sits cleanly inside its carved terrain basin
  for (const raw of RAW_PUDDLES) {
    const baseAtCenter = getBaseTerrainWithoutPuddles(raw.x, raw.z);
    // Water surface sits slightly below rim (so shoreline feathers organically into damp mud)
    const waterY = baseAtCenter - raw.depth * 0.28;
    PUDDLES.push({
      ...raw,
      waterY,
    });
  }
}

export interface RoadFieldInfo {
  dist: number;
  roadMask: number; // 1 on road core, 0 off-road
  shoulderMask: number; // 1 on road + shoulder
  roadHeight: number;
  mud: number;
  tx: number;
  tz: number;
}

export function getRoadInfo(x: number, z: number): RoadFieldInfo {
  initWorldField();
  const fx = ((x + WORLD_HALF) / WORLD_SIZE) * (GRID_RES - 1);
  const fz = ((z + WORLD_HALF) / WORLD_SIZE) * (GRID_RES - 1);
  const ix = Math.max(0, Math.min(GRID_RES - 2, Math.floor(fx)));
  const iz = Math.max(0, Math.min(GRID_RES - 2, Math.floor(fz)));
  const tx = Math.max(0, Math.min(1, fx - ix));
  const tz = Math.max(0, Math.min(1, fz - iz));

  const i00 = iz * GRID_RES + ix;
  const i10 = i00 + 1;
  const i01 = i00 + GRID_RES;
  const i11 = i01 + 1;

  const bilerp = (arr: Float32Array) => {
    const a = arr[i00] + (arr[i10] - arr[i00]) * tx;
    const b = arr[i01] + (arr[i11] - arr[i01]) * tx;
    return a + (b - a) * tz;
  };

  const dist = bilerp(roadDistGrid);
  const roadHeight = bilerp(roadHeightGrid);
  const mud = bilerp(roadMudGrid);
  const rtx = bilerp(roadTxGrid);
  const rtz = bilerp(roadTzGrid);
  const tLen = Math.hypot(rtx, rtz) || 1;

  // Organic wavy road edge so trail feels carved by off-road vehicles, not asphalt
  const edgeNoise = (noise2D(x * 0.14 + 5, z * 0.14 - 3) - 0.5) * 1.15;
  const effDist = Math.max(0, dist + edgeNoise);

  const roadMask = 1.0 - smoothstep(ROAD_HALF_WIDTH * 0.65, ROAD_HALF_WIDTH + 1.1, effDist);
  const shoulderMask = 1.0 - smoothstep(ROAD_HALF_WIDTH, ROAD_SHOULDER_WIDTH + 2.8, effDist);

  return {
    dist,
    roadMask,
    shoulderMask,
    roadHeight,
    mud,
    tx: rtx / tLen,
    tz: rtz / tLen,
  };
}

function getBaseTerrainWithoutPuddles(x: number, z: number): number {
  const raw = getRawHillHeight(x, z);
  const info = getRoadInfo(x, z);

  // Smoothly blend hillside into graded road bed
  const blend = smoothstep(0.0, 1.0, info.shoulderMask);
  let h = raw * (1.0 - blend) + info.roadHeight * blend;

  // Subtle tire-rut micro-contour & washboard bumps along the dirt road
  if (info.roadMask > 0.01) {
    const rut =
      Math.exp(-Math.pow((info.dist - 0.72) / 0.45, 2)) * 0.065;
    const roadRough = (noise2D(x * 0.35, z * 0.35) - 0.5) * 0.11;
    h += (-rut + roadRough) * info.roadMask;
  }

  return h;
}

export function getTerrainHeight(x: number, z: number): number {
  initWorldField();
  let h = getBaseTerrainWithoutPuddles(x, z);

  // Carve smooth basins where water puddles live so puddles sit inside real depressions
  for (let i = 0; i < PUDDLES.length; i++) {
    const p = PUDDLES[i];
    const pf = getPuddleFactorAt(p, x, z);
    if (pf > 0.001) {
      // Pull terrain smoothly down to puddle basin floor
      const targetFloor = p.waterY - p.depth * 0.78;
      const bowl = Math.pow(pf, 0.75);
      h = h * (1 - bowl) + targetFloor * bowl;
    }
  }

  return h;
}

export function getTerrainNormal(x: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
  const eps = 0.35;
  const hL = getTerrainHeight(x - eps, z);
  const hR = getTerrainHeight(x + eps, z);
  const hD = getTerrainHeight(x, z - eps);
  const hU = getTerrainHeight(x, z + eps);
  return out.set(hL - hR, 2 * eps, hD - hU).normalize();
}

export function getWaterDepthAt(x: number, z: number): { inWater: boolean; depth: number; waterY: number } {
  initWorldField();
  for (let i = 0; i < PUDDLES.length; i++) {
    const p = PUDDLES[i];
    const pf = getPuddleFactorAt(p, x, z);
    if (pf > 0.04) {
      const groundH = getTerrainHeight(x, z);
      const d = p.waterY - groundH;
      if (d > 0.015) {
        return { inWater: true, depth: d, waterY: p.waterY };
      }
    }
  }
  return { inWater: false, depth: 0, waterY: -999 };
}

export interface TerrainWeights {
  forestSoil: number; // layer 0
  compactDirt: number; // layer 1
  dryMud: number; // layer 2
  wetMud: number; // layer 3
  gravel: number; // layer 4
  grass: number; // layer 5
}

export function getTerrainWeights(x: number, z: number): TerrainWeights {
  initWorldField();
  const info = getRoadInfo(x, z);
  const n = getTerrainNormal(x, z);
  const slope = 1.0 - n.y; // 0 flat, >0.25 steep

  // Check proximity to water puddles -> dark wet mud rim & bed
  let puddleWet = 0;
  for (let i = 0; i < PUDDLES.length; i++) {
    const p = PUDDLES[i];
    const dx = (x - p.x) / (p.rx * 1.45);
    const dz = (z - p.z) / (p.rz * 1.45);
    const r = Math.hypot(dx, dz);
    if (r < 1.25) {
      puddleWet = Math.max(puddleWet, 1.0 - smoothstep(0.45, 1.22, r));
    }
  }

  const macroVar = fbm2D(x * 0.032 + 4.2, z * 0.032 - 6.8, 3);
  const microVar = noise2D(x * 0.12 - 2.1, z * 0.12 + 9.4);

  // Road core: compact dirt + dry mud + wet mud in muddy stretches
  const roadCore = info.roadMask;
  const shoulder = Math.max(0, info.shoulderMask - roadCore);

  const compactDirt = roadCore * (1.0 - info.mud * 0.65) * (0.78 + 0.22 * microVar);
  const dryMud = roadCore * info.mud * 0.48 + shoulder * (0.42 + 0.25 * macroVar);
  const wetMud =
    roadCore * info.mud * 0.64 +
    puddleWet * 1.65 +
    smoothstep(0.66, 0.84, info.mud) * shoulder * 0.55;

  // Steep embankments & rocky shoulders get gravel
  const gravel =
    smoothstep(0.14, 0.36, slope) * 1.15 +
    shoulder * smoothstep(0.58, 0.82, microVar) * 0.45;

  // Off-road floor: deep lush emerald tropical grass & rich dark mossy leaf soil
  const radialRim = smoothstep(105, 138, Math.hypot(x, z));
  const offroad = 1.0 - Math.min(1.0, roadCore + shoulder * 0.52);
  const grassMask = Math.max(
    radialRim * 0.85,
    smoothstep(0.32, 0.58, macroVar) * (1.0 - smoothstep(0.18, 0.38, slope))
  );
  const grass = offroad * grassMask * (1.0 - puddleWet * 0.85) * 1.55;
  const forestSoil = offroad * (1.0 - grassMask * 0.52) * 1.25;

  // Normalize weights so sum = 1
  const total = forestSoil + compactDirt + dryMud + wetMud + gravel + grass + 1e-5;
  return {
    forestSoil: forestSoil / total,
    compactDirt: compactDirt / total,
    dryMud: dryMud / total,
    wetMud: wetMud / total,
    gravel: gravel / total,
    grass: grass / total,
  };
}

export function getSurfaceType(x: number, z: number): SurfaceType {
  const water = getWaterDepthAt(x, z);
  if (water.inWater) return "water";
  const w = getTerrainWeights(x, z);
  if (w.wetMud > 0.32) return "mud";
  if (w.compactDirt + w.dryMud > 0.42) return "road";
  if (w.gravel > 0.36) return "gravel";
  if (w.grass > 0.38) return "grass";
  return "forest";
}

// =============================================================================
// STARTING POSITION & NEAREST SAFE RESET POINT ON TRAIL
// =============================================================================

export interface SpawnTransform {
  position: [number, number, number];
  yaw: number; // rotation around Y so vehicle -Z faces forward along trail
}

export function getStartSpawn(): SpawnTransform {
  initWorldField();
  const sx = 0;
  const sz = 2;
  const y = getTerrainHeight(sx, sz) + 0.68;
  // Facing -Z toward the sunlit road & first puddle
  return { position: [sx, y, sz], yaw: 0 };
}

export function getNearestRoadSpawn(x: number, z: number): SpawnTransform {
  initWorldField();
  let bestDistSq = Infinity;
  let best = MAIN_ROAD_SAMPLES[0];
  for (let i = 0; i < MAIN_ROAD_SAMPLES.length; i++) {
    const s = MAIN_ROAD_SAMPLES[i];
    const d2 = (s.x - x) ** 2 + (s.z - z) ** 2;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      best = s;
    }
  }
  const y = getTerrainHeight(best.x, best.z) + 0.72;
  // Vehicle forward is -Z -> yaw where (-sin(yaw), -cos(yaw)) = (tx, tz)
  const yaw = Math.atan2(-best.tx, -best.tz);
  return { position: [best.x, y, best.z], yaw };
}

// =============================================================================
// DETERMINISTIC PROCEDURAL WORLD PROP PLACEMENT (SHARED VISUALS + COLLIDERS)
// =============================================================================

export interface TreeInstanceData {
  x: number;
  y: number;
  z: number;
  scale: number;
  rotY: number;
  tiltX: number;
  tiltZ: number;
  species: 0 | 1 | 2 | 3; // 0: giant canopy, 1: dense broadleaf, 2: slender tall palm/tropical, 3: small understory tree
  trunkRadius: number;
  trunkHeight: number;
  tint: [number, number, number];
  hasCollider: boolean;
}

export interface RockInstanceData {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  tier: "boulder" | "medium" | "pebble";
  variant: 0 | 1 | 2;
  colliderRadius: number;
}

export interface FallenLogData {
  x: number;
  y: number;
  z: number;
  length: number;
  radius: number;
  rotY: number;
  pitch: number;
}

export interface FoliageSpotData {
  x: number;
  y: number;
  z: number;
  scale: number;
  rotY: number;
  tilt: number;
  tint: [number, number, number];
}

export interface WorldPlacement {
  trees: TreeInstanceData[];
  rocks: RockInstanceData[];
  logs: FallenLogData[];
  bushes: FoliageSpotData[];
  ferns: FoliageSpotData[];
  roots: FoliageSpotData[];
  grass: FoliageSpotData[];
}

let cachedPlacement: WorldPlacement | null = null;

export function getWorldPlacement(): WorldPlacement {
  if (cachedPlacement) return cachedPlacement;
  initWorldField();

  const rand = mulberry32(20261229);
  const trees: TreeInstanceData[] = [];
  const rocks: RockInstanceData[] = [];
  const logs: FallenLogData[] = [];
  const bushes: FoliageSpotData[] = [];
  const ferns: FoliageSpotData[] = [];
  const roots: FoliageSpotData[] = [];
  const grass: FoliageSpotData[] = [];

  // Helper to ensure non-overlapping tree trunks
  const spatialHash = new Map<string, { x: number; z: number; r: number }[]>();
  const cellKey = (x: number, z: number) => `${Math.floor(x / 8)},${Math.floor(z / 8)}`;
  const canPlaceCircle = (x: number, z: number, minGap: number): boolean => {
    const cx = Math.floor(x / 8);
    const cz = Math.floor(z / 8);
    for (let oz = -1; oz <= 1; oz++) {
      for (let ox = -1; ox <= 1; ox++) {
        const list = spatialHash.get(`${cx + ox},${cz + oz}`);
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const it = list[i];
          const d = Math.hypot(x - it.x, z - it.z);
          if (d < minGap + it.r) return false;
        }
      }
    }
    return true;
  };
  const recordCircle = (x: number, z: number, r: number) => {
    const key = cellKey(x, z);
    let list = spatialHash.get(key);
    if (!list) {
      list = [];
      spatialHash.set(key, list);
    }
    list.push({ x, z, r });
  };

  // Color palette for rich tropical foliage variation (deep emerald, mossy olive, sunlit yellow-green, warm dry hints)
  const foliageTints: [number, number, number][] = [
    [0.72, 0.88, 0.62], // deep emerald
    [0.86, 0.94, 0.64], // sunlit tropical green
    [0.78, 0.82, 0.56], // mossy olive
    [0.95, 0.92, 0.58], // golden-tipped warm foliage
    [0.64, 0.78, 0.55], // shaded rainforest canopy
    [0.88, 0.78, 0.48], // occasional warm autumn/dry tint
  ];

  // 1. TREES — ~760 varied natural tropical trees across the playable forest + ~220 perimeter backdrop canopy trees
  let attempts = 0;
  while (trees.length < 760 && attempts < 15000) {
    attempts++;
    const x = (rand() - 0.5) * (WORLD_SIZE - 26);
    const z = (rand() - 0.5) * (WORLD_SIZE - 26);

    const road = getRoadInfo(x, z);
    // Keep clear corridor for vehicle & camera sightline (narrower near start so forest frames the road!)
    const minRoadClearance = ROAD_HALF_WIDTH + 2.7 + rand() * 1.4;
    if (road.dist < minRoadClearance) continue;

    // Keep puddle basins clear
    const water = getWaterDepthAt(x, z);
    if (water.inWater) continue;

    // Grove density modulation for organic open pockets & dense canopy clusters
    const groveNoise = fbm2D(x * 0.025 + 17, z * 0.025 - 13, 3);
    const nearPerimeter = smoothstep(105, 142, Math.hypot(x, z));
    if (groveNoise + nearPerimeter * 0.55 < 0.34 + rand() * 0.28) continue;

    const rSpec = rand();
    const species: 0 | 1 | 2 | 3 =
      rSpec < 0.30 ? 0 : rSpec < 0.62 ? 1 : rSpec < 0.84 ? 2 : 3;

    const baseScale =
      species === 0
        ? 0.98 + rand() * 0.58
        : species === 1
        ? 0.88 + rand() * 0.52
        : species === 2
        ? 0.95 + rand() * 0.55
        : 0.76 + rand() * 0.45;

    const minSpacing = species === 0 ? 4.2 : species === 3 ? 2.3 : 3.0;
    if (!canPlaceCircle(x, z, minSpacing)) continue;

    const y = getTerrainHeight(x, z);
    const trunkRadius =
      (species === 0 ? 0.58 : species === 1 ? 0.40 : species === 2 ? 0.24 : 0.22) *
      baseScale;
    const trunkHeight =
      (species === 0 ? 11.5 : species === 1 ? 8.8 : species === 2 ? 12.2 : 5.2) *
      baseScale;

    recordCircle(x, z, minSpacing * 0.62);
    const tint = foliageTints[Math.floor(rand() * foliageTints.length)];
    trees.push({
      x,
      y: y - 0.35, // embed base slightly into slope so trunk never floats
      z,
      scale: baseScale,
      rotY: rand() * Math.PI * 2,
      tiltX: (rand() - 0.5) * 0.08,
      tiltZ: (rand() - 0.5) * 0.08,
      species,
      trunkRadius,
      trunkHeight,
      tint,
      hasCollider: species !== 3 || baseScale > 0.9,
    });
  }

  // Dense outer tropical rainforest horizon ring (covers distant hillside so horizon reads as endless jungle)
  for (let i = 0; i < 220; i++) {
    const ang = (i / 220) * Math.PI * 2 + (rand() - 0.5) * 0.04;
    const rad = 122 + rand() * 32;
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    if (Math.abs(x) > WORLD_HALF - 4 || Math.abs(z) > WORLD_HALF - 4) continue;
    const species: 0 | 1 | 2 | 3 = i % 3 === 0 ? 0 : i % 3 === 1 ? 1 : 2;
    const baseScale = 1.25 + rand() * 0.7;
    const y = getTerrainHeight(x, z);
    trees.push({
      x,
      y: y - 0.6,
      z,
      scale: baseScale,
      rotY: rand() * Math.PI * 2,
      tiltX: (rand() - 0.5) * 0.06,
      tiltZ: (rand() - 0.5) * 0.06,
      species,
      trunkRadius: 0.5 * baseScale,
      trunkHeight: 12 * baseScale,
      tint: foliageTints[Math.floor(rand() * 4)],
      hasCollider: false, // beyond playable boundary
    });
  }

  // 2. LARGE & MEDIUM BOULDERS (natural clusters, embedded partially into terrain) + ROADSIDE PEBBLES
  for (let i = 0; i < 165; i++) {
    const x = (rand() - 0.5) * (WORLD_SIZE - 26);
    const z = (rand() - 0.5) * (WORLD_SIZE - 26);
    const road = getRoadInfo(x, z);
    const isLarge = i < 52;
    const clearance = isLarge ? ROAD_HALF_WIDTH + 3.4 : ROAD_HALF_WIDTH + 1.4;
    if (road.dist < clearance) continue;
    if (getWaterDepthAt(x, z).inWater) continue;

    const y = getTerrainHeight(x, z);
    const base = isLarge ? 1.35 + rand() * 1.95 : 0.48 + rand() * 0.72;
    const sx = base * (0.8 + rand() * 0.55);
    const sy = base * (0.52 + rand() * 0.46);
    const sz = base * (0.8 + rand() * 0.55);

    rocks.push({
      x,
      // Embed bottom 30-42% into terrain so rocks look naturally seated in soil
      y: y - sy * (0.28 + rand() * 0.14),
      z,
      sx,
      sy,
      sz,
      rotX: (rand() - 0.5) * 0.45,
      rotY: rand() * Math.PI * 2,
      rotZ: (rand() - 0.5) * 0.45,
      tier: isLarge ? "boulder" : "medium",
      variant: (i % 3) as 0 | 1 | 2,
      colliderRadius: Math.max(sx, sz) * 0.78,
    });
  }

  // Roadside small rocks & gravel cobbles bordering the dirt track
  for (let i = 0; i < 380; i++) {
    const sample = ALL_ROAD_SAMPLES[Math.floor(rand() * ALL_ROAD_SAMPLES.length)];
    const side = rand() < 0.5 ? -1 : 1;
    const perpX = -sample.tz * side;
    const perpZ = sample.tx * side;
    const offset = ROAD_HALF_WIDTH * (0.78 + rand() * 1.05);
    const x = sample.x + perpX * offset + (rand() - 0.5) * 1.8;
    const z = sample.z + perpZ * offset + (rand() - 0.5) * 1.8;
    const y = getTerrainHeight(x, z);
    const base = 0.11 + rand() * 0.24;
    rocks.push({
      x,
      y: y - base * 0.25,
      z,
      sx: base * (0.9 + rand() * 0.6),
      sy: base * (0.55 + rand() * 0.4),
      sz: base * (0.9 + rand() * 0.6),
      rotX: rand() * Math.PI,
      rotY: rand() * Math.PI * 2,
      rotZ: rand() * Math.PI,
      tier: "pebble",
      variant: (i % 3) as 0 | 1 | 2,
      colliderRadius: 0, // small pebbles don't need rigid colliders
    });
  }

  // 3. FALLEN TREES / MOSSY LOGS (near roadside edges & off-road exploration clearings)
  for (let i = 0; i < 38; i++) {
    const x = (rand() - 0.5) * (WORLD_SIZE - 40);
    const z = (rand() - 0.5) * (WORLD_SIZE - 40);
    const road = getRoadInfo(x, z);
    if (road.dist < ROAD_HALF_WIDTH + 3.8) continue;
    const y = getTerrainHeight(x, z);
    const radius = 0.26 + rand() * 0.34;
    const length = 4.2 + rand() * 5.8;
    const rotY = rand() * Math.PI * 2;
    const hA = getTerrainHeight(x + Math.cos(rotY) * length * 0.4, z + Math.sin(rotY) * length * 0.4);
    const hB = getTerrainHeight(x - Math.cos(rotY) * length * 0.4, z - Math.sin(rotY) * length * 0.4);
    const pitch = Math.atan2(hA - hB, length * 0.8);
    logs.push({
      x,
      y: y + radius * 0.52,
      z,
      length,
      radius,
      rotY,
      pitch,
    });
  }

  // 4. EXPOSED SURFACE TREE ROOTS (radiating near large trees & along trail banks)
  for (let i = 0; i < Math.min(trees.length, 210); i++) {
    const tr = trees[i];
    if (tr.species !== 0 && tr.species !== 1) continue;
    const count = tr.species === 0 ? 3 : 2;
    for (let k = 0; k < count; k++) {
      const ang = tr.rotY + (k / count) * Math.PI * 2 + (rand() - 0.5) * 0.7;
      const rx = tr.x + Math.cos(ang) * (tr.trunkRadius * 0.9);
      const rz = tr.z + Math.sin(ang) * (tr.trunkRadius * 0.9);
      const ry = getTerrainHeight(rx, rz);
      roots.push({
        x: rx,
        y: ry - 0.05,
        z: rz,
        scale: (0.75 + rand() * 0.7) * tr.scale,
        rotY: -ang,
        tilt: (rand() - 0.5) * 0.12,
        tint: [0.65, 0.58, 0.48],
      });
    }
  }

  // 5. TROPICAL BUSHES & SHRUBS (~520 bordering trail edges and filling understory)
  let bushAttempts = 0;
  while (bushes.length < 520 && bushAttempts < 4000) {
    bushAttempts++;
    const x = (rand() - 0.5) * (WORLD_SIZE - 22);
    const z = (rand() - 0.5) * (WORLD_SIZE - 22);
    const road = getRoadInfo(x, z);
    if (road.dist < ROAD_HALF_WIDTH + 1.05) continue;
    if (getWaterDepthAt(x, z).inWater) continue;
    // Prefer lining trail edges + natural clumps
    const edgeBonus = road.dist < ROAD_SHOULDER_WIDTH + 6 ? 0.35 : 0;
    const clump = fbm2D(x * 0.05 - 3, z * 0.05 + 8, 2) + edgeBonus;
    if (clump < 0.44 + rand() * 0.25) continue;

    const y = getTerrainHeight(x, z);
    bushes.push({
      x,
      y: y - 0.08,
      z,
      scale: 0.72 + rand() * 0.92,
      rotY: rand() * Math.PI * 2,
      tilt: (rand() - 0.5) * 0.16,
      tint: foliageTints[Math.floor(rand() * foliageTints.length)],
    });
  }

  // 6. REAL 3D TROPICAL FERNS (~440 clustered in damp hollows, near puddles, and roadside shade)
  let fernAttempts = 0;
  while (ferns.length < 440 && fernAttempts < 3500) {
    fernAttempts++;
    const x = (rand() - 0.5) * (WORLD_SIZE - 24);
    const z = (rand() - 0.5) * (WORLD_SIZE - 24);
    const road = getRoadInfo(x, z);
    if (road.dist < ROAD_HALF_WIDTH + 0.65) continue;
    if (getWaterDepthAt(x, z).inWater) continue;

    const nearTrail = road.dist < ROAD_SHOULDER_WIDTH + 8 ? 0.38 : 0;
    if (fbm2D(x * 0.06 + 12, z * 0.06 - 4, 2) + nearTrail < 0.46 + rand() * 0.25) continue;

    const y = getTerrainHeight(x, z);
    ferns.push({
      x,
      y: y - 0.04,
      z,
      scale: 0.8 + rand() * 1.15,
      rotY: rand() * Math.PI * 2,
      tilt: (rand() - 0.5) * 0.18,
      tint: foliageTints[Math.floor(rand() * 4)],
    });
  }

  // 7. WILD FOREST GRASS TUFTS (up to 4800 instanced, sliced by GraphicsQuality!)
  //    Concentrated along road shoulders, sunny clearings, and around tree bases
  let grassAttempts = 0;
  while (grass.length < 4800 && grassAttempts < 24000) {
    grassAttempts++;
    let x: number;
    let z: number;
    if (grass.length < 2200) {
      // Rich dense roadside verges so the drive feels lush and alive right next to the wheels
      const s = ALL_ROAD_SAMPLES[Math.floor(rand() * ALL_ROAD_SAMPLES.length)];
      const side = rand() < 0.5 ? -1 : 1;
      const offset = ROAD_HALF_WIDTH * (0.85 + Math.pow(rand(), 1.35) * 3.8);
      x = s.x - s.tz * side * offset + (rand() - 0.5) * 3.0;
      z = s.z + s.tx * side * offset + (rand() - 0.5) * 3.0;
    } else {
      x = (rand() - 0.5) * (WORLD_SIZE - 26);
      z = (rand() - 0.5) * (WORLD_SIZE - 26);
    }

    const road = getRoadInfo(x, z);
    if (road.dist < ROAD_HALF_WIDTH * 0.88) continue;
    if (getWaterDepthAt(x, z).inWater) continue;
    const y = getTerrainHeight(x, z);
    grass.push({
      x,
      y: y - 0.04,
      z,
      scale: 0.65 + rand() * 0.95,
      rotY: rand() * Math.PI * 2,
      tilt: (rand() - 0.5) * 0.22,
      tint: foliageTints[Math.floor(rand() * foliageTints.length)],
    });
  }

  cachedPlacement = { trees, rocks, logs, bushes, ferns, roots, grass };
  return cachedPlacement;
}
