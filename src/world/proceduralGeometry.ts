import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { mulberry32, noise2D } from "@/src/world/terrainMath";

function normalizeForMerge(raw: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    const count = g.attributes.position.count;
    g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  // Keep only consistent attributes for mergeGeometries
  for (const key of Object.keys(g.attributes)) {
    if (key !== "position" && key !== "normal" && key !== "uv") {
      g.deleteAttribute(key);
    }
  }
  return g;
}

function safeMerge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const normalized = parts.map(normalizeForMerge);
  const merged = mergeGeometries(normalized, false);
  parts.forEach((p) => p.dispose());
  normalized.forEach((n) => n.dispose());
  if (!merged) {
    throw new Error("Failed to merge procedural geometries");
  }
  return merged;
}

/**
 * Builds a tapered curved organic branch / trunk tube along a CatmullRomCurve3
 * with optional flared buttress root ribs near the base.
 */
function buildTaperedBranch(
  points: THREE.Vector3[],
  rBottom: number,
  rTop: number,
  tubularSegs: number,
  radialSegs: number,
  buttressStrength = 0,
  uvTileY = 3.0
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const frames = curve.computeFrenetFrames(tubularSegs, false);

  const vertCount = (tubularSegs + 1) * (radialSegs + 1);
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices: number[] = [];

  const pt = new THREE.Vector3();
  const nVec = new THREE.Vector3();
  const bVec = new THREE.Vector3();

  let ptr = 0;
  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    curve.getPointAt(t, pt);
    nVec.copy(frames.normals[i]);
    bVec.copy(frames.binormals[i]);

    // Natural taper with slight root flare at base
    const flare = t < 0.22 ? Math.pow(1 - t / 0.22, 2.2) * 0.55 : 0;
    const baseR = (rBottom * (1 - t) + rTop * t) * (1 + flare);

    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      // Buttress root flutes near base of tropical trees
      const rib =
        buttressStrength > 0 && t < 0.35
          ? Math.pow(1 - t / 0.35, 1.8) *
            buttressStrength *
            (0.5 + 0.5 * Math.cos(theta * 5 + t * 1.4))
          : 0;
      const barkBump = (noise2D(u * 6 + t * 4, t * 9) - 0.5) * 0.08 * baseR;
      const r = baseR * (1 + rib) + barkBump;

      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      const vx = pt.x + r * (cosT * nVec.x + sinT * bVec.x);
      const vy = pt.y + r * (cosT * nVec.y + sinT * bVec.y);
      const vz = pt.z + r * (cosT * nVec.z + sinT * bVec.z);

      positions[ptr * 3] = vx;
      positions[ptr * 3 + 1] = vy;
      positions[ptr * 3 + 2] = vz;
      uvs[ptr * 2] = u * 2.0;
      uvs[ptr * 2 + 1] = t * uvTileY;
      ptr++;
    }
  }

  const ring = radialSegs + 1;
  for (let i = 0; i < tubularSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * ring + j;
      const b = (i + 1) * ring + j;
      const c = (i + 1) * ring + j + 1;
      const d = i * ring + j + 1;
      indices.push(a, b, d, b, c, d);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geom.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Builds a slightly curved botanical foliage card (non-flat so canopy looks volumetric from all angles).
 */
function buildCurvedLeafCard(
  width: number,
  height: number,
  arch = 0.28,
  cup = 0.14
): THREE.BufferGeometry {
  const geom = new THREE.PlaneGeometry(width, height, 2, 3);
  const pos = geom.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    // Shift pivot to bottom center (y from 0 to height)
    const ny = y + height * 0.5;
    const t = ny / height; // 0 at stem base, 1 at tip
    const nx = x / (width * 0.5); // -1..1
    const droopZ = -t * t * arch * height - Math.abs(nx) * cup * width;
    pos.setXYZ(i, x, ny, droopZ);
  }
  geom.computeVertexNormals();
  return geom;
}

export interface TreeSpeciesGeometries {
  trunk: THREE.BufferGeometry;
  canopy: THREE.BufferGeometry;
}

/**
 * Species 0: Giant Tropical Emergent Rainforest Tree (flared buttress trunk + spreading limbs + lush umbrella foliage cards)
 */
export function buildGiantCanopyTree(): TreeSpeciesGeometries {
  const rand = mulberry32(1001);
  const trunkParts: THREE.BufferGeometry[] = [];
  const canopyParts: THREE.BufferGeometry[] = [];

  // Main gnarled trunk
  trunkParts.push(
    buildTaperedBranch(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.18, 3.2, -0.1),
        new THREE.Vector3(-0.12, 6.8, 0.22),
        new THREE.Vector3(0.08, 10.6, 0.05),
      ],
      0.62,
      0.24,
      10,
      8,
      0.55,
      4.5
    )
  );

  // 5 spreading primary boughs with foliage bouquets at tips & mid-limbs
  const limbTips: THREE.Vector3[] = [new THREE.Vector3(0.08, 11.4, 0.05)];
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * Math.PI * 2 + (rand() - 0.5) * 0.4;
    const startY = 6.2 + rand() * 3.0;
    const reach = 3.2 + rand() * 2.1;
    const endY = startY + 2.2 + rand() * 2.0;
    const p0 = new THREE.Vector3(0, startY, 0);
    const p1 = new THREE.Vector3(Math.cos(ang) * reach * 0.55, startY + 1.4, Math.sin(ang) * reach * 0.55);
    const p2 = new THREE.Vector3(Math.cos(ang) * reach, endY, Math.sin(ang) * reach);
    trunkParts.push(buildTaperedBranch([p0, p1, p2], 0.24, 0.07, 6, 6, 0, 2.5));
    limbTips.push(p2, p1.clone().add(new THREE.Vector3(0, 0.7, 0)));
  }

  // Build volumetric overlapping botanical branch clusters at every limb tip
  for (const tip of limbTips) {
    const cardsPerCluster = 6;
    for (let k = 0; k < cardsPerCluster; k++) {
      const card = buildCurvedLeafCard(3.8 + rand() * 1.4, 3.7 + rand() * 1.3, 0.38, 0.2);
      const yaw = (k / cardsPerCluster) * Math.PI * 2 + rand() * 0.6;
      const pitch = 0.62 + rand() * 0.72;
      const m = new THREE.Matrix4()
        .makeTranslation(
          tip.x + (rand() - 0.5) * 1.5,
          tip.y - 0.45 + (rand() - 0.5) * 0.9,
          tip.z + (rand() - 0.5) * 1.5
        )
        .multiply(new THREE.Matrix4().makeRotationY(yaw))
        .multiply(new THREE.Matrix4().makeRotationX(pitch));
      card.applyMatrix4(m);
      canopyParts.push(card);
    }
  }

  return {
    trunk: safeMerge(trunkParts),
    canopy: safeMerge(canopyParts),
  };
}

/**
 * Species 1: Dense Broadleaf Tropical Forest Tree
 */
export function buildBroadleafTree(): TreeSpeciesGeometries {
  const rand = mulberry32(2002);
  const trunkParts: THREE.BufferGeometry[] = [];
  const canopyParts: THREE.BufferGeometry[] = [];

  trunkParts.push(
    buildTaperedBranch(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(-0.15, 2.6, 0.14),
        new THREE.Vector3(0.14, 5.5, -0.08),
        new THREE.Vector3(0.05, 8.2, 0.04),
      ],
      0.42,
      0.16,
      8,
      7,
      0.32,
      3.8
    )
  );

  const tips: THREE.Vector3[] = [new THREE.Vector3(0.05, 8.6, 0.04)];
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * Math.PI * 2 + 0.35 + (rand() - 0.5) * 0.45;
    const sy = 4.4 + rand() * 2.2;
    const reach = 2.2 + rand() * 1.4;
    const p2 = new THREE.Vector3(Math.cos(ang) * reach, sy + 2.0 + rand() * 1.4, Math.sin(ang) * reach);
    trunkParts.push(
      buildTaperedBranch(
        [
          new THREE.Vector3(0, sy, 0),
          new THREE.Vector3(Math.cos(ang) * reach * 0.5, sy + 1.1, Math.sin(ang) * reach * 0.5),
          p2,
        ],
        0.16,
        0.055,
        5,
        5,
        0,
        2.0
      )
    );
    tips.push(p2);
  }

  for (const tip of tips) {
    for (let k = 0; k < 5; k++) {
      const card = buildCurvedLeafCard(3.1 + rand() * 1.1, 3.1 + rand() * 1.0, 0.36, 0.18);
      const m = new THREE.Matrix4()
        .makeTranslation(
          tip.x + (rand() - 0.5) * 1.15,
          tip.y - 0.35 + (rand() - 0.5) * 0.75,
          tip.z + (rand() - 0.5) * 1.15
        )
        .multiply(new THREE.Matrix4().makeRotationY((k / 5) * Math.PI * 2 + rand()))
        .multiply(new THREE.Matrix4().makeRotationX(0.58 + rand() * 0.68));
      card.applyMatrix4(m);
      canopyParts.push(card);
    }
  }

  return {
    trunk: safeMerge(trunkParts),
    canopy: safeMerge(canopyParts),
  };
}

/**
 * Species 2: Tall Slender Tropical Palm / Rainforest Emergent
 */
export function buildTropicalPalmTree(): TreeSpeciesGeometries {
  const rand = mulberry32(3003);
  const trunk = buildTaperedBranch(
    [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.45, 3.8, 0.15),
      new THREE.Vector3(0.95, 7.8, -0.1),
      new THREE.Vector3(0.78, 11.4, 0.18),
    ],
    0.26,
    0.12,
    10,
    7,
    0.15,
    5.5
  );

  const crownPos = new THREE.Vector3(0.78, 11.2, 0.18);
  const frondParts: THREE.BufferGeometry[] = [];
  const frondCount = 13;
  for (let i = 0; i < frondCount; i++) {
    const tier = i < 5 ? 0 : 1; // upper upright crown vs lower arching fronds
    const ang = (i / frondCount) * Math.PI * 2 + rand() * 0.35;
    const len = tier === 0 ? 3.2 + rand() * 0.5 : 4.0 + rand() * 0.7;
    const wid = 1.65 + rand() * 0.35;
    const frond = buildCurvedLeafCard(wid, len, tier === 0 ? 0.32 : 0.48, 0.18);
    const tilt = tier === 0 ? 0.58 + rand() * 0.25 : 1.05 + rand() * 0.32;
    const m = new THREE.Matrix4()
      .makeTranslation(crownPos.x, crownPos.y + (tier === 0 ? 0.2 : -0.1), crownPos.z)
      .multiply(new THREE.Matrix4().makeRotationY(ang))
      .multiply(new THREE.Matrix4().makeRotationX(tilt));
    frond.applyMatrix4(m);
    frondParts.push(frond);
  }

  return {
    trunk,
    canopy: safeMerge(frondParts),
  };
}

/**
 * Species 3: Understory Small Forest Tree / Sapling
 */
export function buildUnderstoryTree(): TreeSpeciesGeometries {
  const rand = mulberry32(4004);
  const trunkParts: THREE.BufferGeometry[] = [];
  const canopyParts: THREE.BufferGeometry[] = [];

  trunkParts.push(
    buildTaperedBranch(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.12, 1.8, -0.08),
        new THREE.Vector3(-0.08, 3.8, 0.1),
      ],
      0.20,
      0.07,
      6,
      6,
      0.15,
      2.6
    )
  );

  for (let i = 0; i < 8; i++) {
    const card = buildCurvedLeafCard(1.9 + rand() * 0.7, 2.1 + rand() * 0.7, 0.28, 0.14);
    const ang = (i / 8) * Math.PI * 2 + rand() * 0.5;
    const h = 2.6 + rand() * 1.9;
    const rad = 0.25 + rand() * 0.7;
    const m = new THREE.Matrix4()
      .makeTranslation(Math.cos(ang) * rad, h, Math.sin(ang) * rad)
      .multiply(new THREE.Matrix4().makeRotationY(ang))
      .multiply(new THREE.Matrix4().makeRotationX(0.5 + rand() * 0.65));
    card.applyMatrix4(m);
    canopyParts.push(card);
  }

  return {
    trunk: safeMerge(trunkParts),
    canopy: safeMerge(canopyParts),
  };
}

/**
 * Lush Tropical Shrub / Bush Rosette (crossed arched foliage branch cards)
 */
export function buildBushGeometry(): THREE.BufferGeometry {
  const rand = mulberry32(5005);
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 7; i++) {
    const ang = (i / 7) * Math.PI * 2 + rand() * 0.4;
    const card = buildCurvedLeafCard(1.35 + rand() * 0.45, 1.3 + rand() * 0.45, 0.36, 0.16);
    const m = new THREE.Matrix4()
      .makeTranslation(Math.cos(ang) * 0.15, 0, Math.sin(ang) * 0.15)
      .multiply(new THREE.Matrix4().makeRotationY(ang))
      .multiply(new THREE.Matrix4().makeRotationX(0.32 + rand() * 0.55));
    card.applyMatrix4(m);
    parts.push(card);
  }
  return safeMerge(parts);
}

/**
 * Wild Grass Clump (5 organically fanned & arching grass/sedge blades -> soft natural silhouette, never boxy)
 */
export function buildGrassClumpGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) {
    const yaw = (i / 5) * Math.PI * 2 + i * 0.31;
    const card = buildCurvedLeafCard(0.95 + (i % 2) * 0.25, 0.62 + (i % 3) * 0.14, 0.42, 0.08);
    const m = new THREE.Matrix4()
      .makeTranslation(Math.cos(yaw) * 0.14, 0, Math.sin(yaw) * 0.14)
      .multiply(new THREE.Matrix4().makeRotationY(yaw))
      .multiply(new THREE.Matrix4().makeRotationX(0.32 + (i % 3) * 0.14));
    card.applyMatrix4(m);
    parts.push(card);
  }
  return safeMerge(parts);
}

/**
 * Exposed Gnarled Surface Tree Root crawling outward into the soil
 */
export function buildSurfaceRootGeometry(): THREE.BufferGeometry {
  return buildTaperedBranch(
    [
      new THREE.Vector3(0, 0.32, 0),
      new THREE.Vector3(0.65, 0.18, 0.15),
      new THREE.Vector3(1.45, 0.08, -0.1),
      new THREE.Vector3(2.35, -0.18, 0.12),
    ],
    0.22,
    0.04,
    7,
    6,
    0,
    2.2
  );
}

/**
 * Natural Jagged / Stratified Rock Geometry (displaced icosahedron with faceted natural crevices)
 */
export function buildNaturalRockGeometry(seed: number, detail = 2): THREE.BufferGeometry {
  const geom = new THREE.IcosahedronGeometry(1.0, detail);
  const pos = geom.attributes.position;
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const nx = v.x;
    const ny = v.y;
    const nz = v.z;

    // Multi-frequency angular geological displacement
    const n1 = noise2D(nx * 1.9 + seed * 11, nz * 1.9 + ny * 1.5 - seed * 7);
    const n2 = noise2D(ny * 3.7 - seed * 5, nx * 3.4 + nz * 3.1 + seed * 3);
    const strata = Math.sin(ny * 6.5 + n1 * 2.5) * 0.06;
    const ridge = 1.0 - Math.abs(n1 * 2 - 1) * 0.38;
    const disp = 0.76 + ridge * 0.34 + (n2 - 0.5) * 0.18 + strata;

    // Slightly flatten bottom & top bedding planes like weathered forest boulders
    const yScale = ny < -0.3 ? 0.78 : ny > 0.55 ? 0.88 : 1.0;
    pos.setXYZ(i, nx * disp, ny * disp * yScale, nz * disp);
  }

  geom.computeVertexNormals();
  return geom;
}

/**
 * Fallen Mossy Tree Trunk Geometry
 */
export function buildFallenLogGeometry(): THREE.BufferGeometry {
  const geom = buildTaperedBranch(
    [
      new THREE.Vector3(-0.5, 0, 0),
      new THREE.Vector3(-0.15, 0.03, 0.04),
      new THREE.Vector3(0.18, -0.02, -0.03),
      new THREE.Vector3(0.5, 0.02, 0.01),
    ],
    1.0,
    0.72,
    8,
    8,
    0.18,
    4.0
  );
  return geom;
}
