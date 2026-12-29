"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { RigidBody, TrimeshCollider } from "@react-three/rapier";
import {
  WORLD_HALF,
  WORLD_SIZE,
  getTerrainHeight,
  getTerrainWeights,
} from "@/src/world/terrainMath";
import { QUALITY_PRESETS, useGameStore } from "@/src/systems/gameStore";

const TERRAIN_SEGMENTS = 160;
const LAYER_SIZE = 512;

const TERRAIN_LAYERS = [
  "forest_soil", // 0
  "compact_dirt", // 1
  "dry_mud", // 2
  "wet_mud", // 3
  "gravel", // 4
  "grass", // 5
] as const;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load terrain texture: ${src}`));
    img.src = src;
  });
}

function buildDataArrayTexture(
  images: HTMLImageElement[],
  size: number,
  anisotropy: number
): THREE.DataArrayTexture {
  const depth = images.length;
  const pixels = new Uint8Array(size * size * 4 * depth);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    throw new Error("Unable to initialize 2D canvas for terrain texture packing");
  }

  for (let i = 0; i < depth; i++) {
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(images[i], 0, 0, size, size);
    const data = ctx.getImageData(0, 0, size, size).data;
    pixels.set(data, i * size * size * 4);
  }

  const tex = new THREE.DataArrayTexture(pixels, size, size, depth);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = anisotropy;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

interface TerrainTextureBundle {
  albedoArray: THREE.DataArrayTexture;
  normalArray: THREE.DataArrayTexture;
  armArray: THREE.DataArrayTexture;
}

export function Terrain({ onReady }: { onReady?: () => void }) {
  const graphicsQuality = useGameStore((s) => s.settings.graphicsQuality);
  const preset = QUALITY_PRESETS[graphicsQuality];
  const [bundle, setBundle] = useState<TerrainTextureBundle | null>(null);
  const readyNotifiedRef = useRef(false);

  // Build deterministic terrain BufferGeometry + matching TrimeshCollider arrays once
  const { geometry, colliderPositions, colliderIndices } = useMemo(() => {
    const segs = TERRAIN_SEGMENTS;
    const vertsPerRow = segs + 1;
    const vertCount = vertsPerRow * vertsPerRow;

    const positions = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const splatA = new Float32Array(vertCount * 4); // forestSoil, compactDirt, dryMud, wetMud
    const splatB = new Float32Array(vertCount * 2); // gravel, grass

    let vIdx = 0;
    for (let iz = 0; iz <= segs; iz++) {
      const vz = iz / segs;
      const z = -WORLD_HALF + vz * WORLD_SIZE;
      for (let ix = 0; ix <= segs; ix++) {
        const vx = ix / segs;
        const x = -WORLD_HALF + vx * WORLD_SIZE;
        const y = getTerrainHeight(x, z);

        positions[vIdx * 3] = x;
        positions[vIdx * 3 + 1] = y;
        positions[vIdx * 3 + 2] = z;

        uvs[vIdx * 2] = vx;
        uvs[vIdx * 2 + 1] = vz;

        const w = getTerrainWeights(x, z);
        splatA[vIdx * 4] = w.forestSoil;
        splatA[vIdx * 4 + 1] = w.compactDirt;
        splatA[vIdx * 4 + 2] = w.dryMud;
        splatA[vIdx * 4 + 3] = w.wetMud;
        splatB[vIdx * 2] = w.gravel;
        splatB[vIdx * 2 + 1] = w.grass;

        vIdx++;
      }
    }

    const indexCount = segs * segs * 6;
    const indices = new Uint32Array(indexCount);
    let ptr = 0;
    for (let iz = 0; iz < segs; iz++) {
      for (let ix = 0; ix < segs; ix++) {
        const a = iz * vertsPerRow + ix;
        const b = a + 1;
        const c = (iz + 1) * vertsPerRow + ix;
        const d = c + 1;
        indices[ptr++] = a;
        indices[ptr++] = c;
        indices[ptr++] = b;
        indices[ptr++] = b;
        indices[ptr++] = c;
        indices[ptr++] = d;
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geom.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
    geom.setAttribute("aSplatA", new THREE.BufferAttribute(splatA, 4));
    geom.setAttribute("aSplatB", new THREE.BufferAttribute(splatB, 2));
    geom.setIndex(new THREE.BufferAttribute(indices, 1));
    geom.computeVertexNormals();

    return {
      geometry: geom,
      colliderPositions: positions,
      colliderIndices: indices,
    };
  }, []);

  // Load all 6 local Poly Haven PBR terrain texture sets and pack into WebGL2 DataArrayTextures
  useEffect(() => {
    let cancelled = false;
    const texSize = graphicsQuality === "low" ? 512 : LAYER_SIZE;

    async function loadAll() {
      try {
        const [diffs, nors, arms] = await Promise.all([
          Promise.all(
            TERRAIN_LAYERS.map((name) =>
              loadImage(`/assets/textures/terrain/${name}/diff.jpg`)
            )
          ),
          Promise.all(
            TERRAIN_LAYERS.map((name) =>
              loadImage(`/assets/textures/terrain/${name}/nor_gl.jpg`)
            )
          ),
          Promise.all(
            TERRAIN_LAYERS.map((name) =>
              loadImage(`/assets/textures/terrain/${name}/arm.jpg`)
            )
          ),
        ]);
        if (cancelled) return;

        const aniso = Math.min(preset.maxAnisotropy, 8);
        const albedoArray = buildDataArrayTexture(diffs, texSize, aniso);
        const normalArray = buildDataArrayTexture(nors, texSize, aniso);
        const armArray = buildDataArrayTexture(arms, texSize, aniso);

        setBundle((prev) => {
          prev?.albedoArray.dispose();
          prev?.normalArray.dispose();
          prev?.armArray.dispose();
          return { albedoArray, normalArray, armArray };
        });

        if (!readyNotifiedRef.current) {
          readyNotifiedRef.current = true;
          onReady?.();
        }
      } catch (err) {
        if (!cancelled) {
          console.error("Terrain PBR texture load error:", err);
          // Allow fallback material rather than deadlocking the loading screen
          if (!readyNotifiedRef.current) {
            readyNotifiedRef.current = true;
            onReady?.();
          }
        }
      }
    }

    loadAll();
    return () => {
      cancelled = true;
    };
  }, [graphicsQuality, preset.maxAnisotropy, onReady]);

  // Dispose geometry and texture arrays on unmount
  useEffect(() => {
    return () => {
      geometry.dispose();
    };
  }, [geometry]);

  useEffect(() => {
    return () => {
      bundle?.albedoArray.dispose();
      bundle?.normalArray.dispose();
      bundle?.armArray.dispose();
    };
  }, [bundle]);

  // Custom multi-layer PBR MeshStandardMaterial with dual-scale anti-tiling & steep-slope triplanar
  const material = useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color("#ffffff"),
      roughness: 1.0,
      metalness: 0.0,
    });

    if (!bundle) {
      mat.color.set("#4a4234");
      mat.roughness = 0.92;
      return mat;
    }

    mat.customProgramCacheKey = () => "car-sim-terrain-6layer-pbr-v1";
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uAlbedoArray = { value: bundle.albedoArray };
      shader.uniforms.uNormalArray = { value: bundle.normalArray };
      shader.uniforms.uArmArray = { value: bundle.armArray };

      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          `#include <common>
          attribute vec4 aSplatA;
          attribute vec2 aSplatB;
          varying vec4 vSplatA;
          varying vec2 vSplatB;
          varying vec3 vWorldPos;
          varying vec3 vWorldNorm;`
        )
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          vSplatA = aSplatA;
          vSplatB = aSplatB;
          vec4 wp = modelMatrix * vec4(transformed, 1.0);
          vWorldPos = wp.xyz;
          vWorldNorm = normalize(mat3(modelMatrix) * objectNormal);`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
          precision highp sampler2DArray;
          uniform sampler2DArray uAlbedoArray;
          uniform sampler2DArray uNormalArray;
          uniform sampler2DArray uArmArray;
          varying vec4 vSplatA;
          varying vec2 vSplatB;
          varying vec3 vWorldPos;
          varying vec3 vWorldNorm;

          vec3 srgbToLin(vec3 c) {
            return pow(max(c, vec3(0.0)), vec3(2.2));
          }

          // Dual-scale anti-tiling sample (fine detail + rotated macro variation)
          void sampleTerrainLayer(int layer, vec2 uvFine, vec2 uvMacro, out vec3 col, out vec3 nrm, out vec3 arm) {
            vec3 c1 = srgbToLin(texture(uAlbedoArray, vec3(uvFine, float(layer))).rgb);
            vec3 c2 = srgbToLin(texture(uAlbedoArray, vec3(uvMacro, float(layer))).rgb);
            col = mix(c1, c2, 0.34);

            vec3 n1 = texture(uNormalArray, vec3(uvFine, float(layer))).xyz * 2.0 - 1.0;
            vec3 n2 = texture(uNormalArray, vec3(uvMacro, float(layer))).xyz * 2.0 - 1.0;
            nrm = normalize(vec3(n1.xy + n2.xy * 0.45, n1.z));

            vec3 a1 = texture(uArmArray, vec3(uvFine, float(layer))).rgb;
            vec3 a2 = texture(uArmArray, vec3(uvMacro, float(layer))).rgb;
            arm = mix(a1, a2, 0.32);
          }`
        )
        .replace(
          "#include <map_fragment>",
          `
          vec2 xz = vWorldPos.xz;
          // Fine tile ~4.6m, macro tile ~14.5m rotated 31 deg to eliminate visual repetition
          vec2 uvFine = xz * 0.215;
          mat2 rotM = mat2(0.857, -0.515, 0.515, 0.857);
          vec2 uvMacro = (rotM * xz) * 0.068;

          // Normalize interpolated weights
          vec4 wA = max(vSplatA, vec4(0.0));
          vec2 wB = max(vSplatB, vec2(0.0));
          float wSum = wA.x + wA.y + wA.z + wA.w + wB.x + wB.y + 1e-5;
          wA /= wSum;
          wB /= wSum;

          vec3 colSum = vec3(0.0);
          vec3 nrmSum = vec3(0.0);
          vec3 armSum = vec3(0.0);

          vec3 lCol, lNrm, lArm;

          if (wA.x > 0.01) {
            sampleTerrainLayer(0, uvFine * 0.92, uvMacro, lCol, lNrm, lArm);
            colSum += lCol * wA.x; nrmSum += lNrm * wA.x; armSum += lArm * wA.x;
          }
          if (wA.y > 0.01) {
            sampleTerrainLayer(1, uvFine * 1.05, uvMacro, lCol, lNrm, lArm);
            colSum += lCol * wA.y; nrmSum += lNrm * wA.y; armSum += lArm * wA.y;
          }
          if (wA.z > 0.01) {
            sampleTerrainLayer(2, uvFine * 0.95, uvMacro, lCol, lNrm, lArm);
            colSum += lCol * wA.z; nrmSum += lNrm * wA.z; armSum += lArm * wA.z;
          }
          if (wA.w > 0.01) {
            sampleTerrainLayer(3, uvFine * 1.0, uvMacro, lCol, lNrm, lArm);
            // Wet mud is darker and glossier than dry soil
            lCol *= 0.72;
            lArm.g *= 0.38;
            colSum += lCol * wA.w; nrmSum += lNrm * wA.w; armSum += lArm * wA.w;
          }
          if (wB.x > 0.01) {
            // Steep-slope triplanar blending for gravel/rocky embankments
            float steep = clamp((0.88 - abs(vWorldNorm.y)) * 3.5, 0.0, 1.0);
            vec2 triUV = abs(vWorldNorm.x) > abs(vWorldNorm.z) ? vWorldPos.zy * 0.22 : vWorldPos.xy * 0.22;
            vec2 gUV = mix(uvFine * 1.1, triUV, steep * 0.75);
            sampleTerrainLayer(4, gUV, uvMacro, lCol, lNrm, lArm);
            colSum += lCol * wB.x; nrmSum += lNrm * wB.x; armSum += lArm * wB.x;
          }
          if (wB.y > 0.01) {
            sampleTerrainLayer(5, uvFine * 0.88, uvMacro, lCol, lNrm, lArm);
            // Rich tropical forest green warmth
            lCol *= vec3(0.88, 0.96, 0.82);
            colSum += lCol * wB.y; nrmSum += lNrm * wB.y; armSum += lArm * wB.y;
          }

          // Subtle macro world shading variation so forest floor feels alive and organic
          float macroShade = 0.88 + 0.22 * sin(xz.x * 0.055 + cos(xz.y * 0.048) * 1.7);
          diffuseColor.rgb *= colSum * macroShade;
          float tAO = clamp(armSum.r, 0.35, 1.0);
          float tRough = clamp(armSum.g, 0.18, 0.98);
          vec3 terrainTangentNormal = normalize(nrmSum);
          `
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `#include <roughnessmap_fragment>
          roughnessFactor = tRough;`
        )
        .replace(
          "#include <aomap_fragment>",
          `#include <aomap_fragment>
          reflectedLight.indirectDiffuse *= mix(1.0, tAO, 0.75);`
        )
        .replace(
          "#include <normal_fragment_maps>",
          `
          // Perturb view-space normal with blended tangent-space terrain PBR normal
          vec3 upV = normalize(normal);
          vec3 tX = normalize(cross(vec3(0.0, 0.0, 1.0), vWorldNorm));
          if (length(tX) < 0.01) tX = vec3(1.0, 0.0, 0.0);
          vec3 tZ = normalize(cross(vWorldNorm, tX));
          vec3 worldPerturbed = normalize(
            tX * (terrainTangentNormal.x * 0.85) +
            tZ * (terrainTangentNormal.y * 0.85) +
            vWorldNorm * max(0.35, terrainTangentNormal.z)
          );
          normal = normalize((viewMatrix * vec4(worldPerturbed, 0.0)).xyz);
          `
        );
    };

    return mat;
  }, [bundle]);

  useEffect(() => {
    return () => {
      material.dispose();
    };
  }, [material]);

  return (
    <RigidBody type="fixed" colliders={false} name="terrain-body">
      <TrimeshCollider
        args={[colliderPositions, colliderIndices]}
        friction={0.95}
        restitution={0.02}
      />
      <mesh
        geometry={geometry}
        material={material}
        receiveShadow
        name="terrain-mesh"
      />
    </RigidBody>
  );
}
