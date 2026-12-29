"use client";

import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { useTexture } from "@react-three/drei";
import {
  MAIN_ROAD_SAMPLES,
  SPUR_ROAD_SAMPLES,
  getTerrainHeight,
  getWaterDepthAt,
  type RoadSample,
} from "@/src/world/terrainMath";
import { QUALITY_PRESETS, useGameStore } from "@/src/systems/gameStore";

function buildTireTrackRibbon(samples: RoadSample[], closed: boolean, halfWidth: number): THREE.BufferGeometry {
  const count = closed ? samples.length + 1 : samples.length;
  const positions = new Float32Array(count * 2 * 3);
  const normals = new Float32Array(count * 2 * 3);
  const uvs = new Float32Array(count * 2 * 2);
  const colors = new Float32Array(count * 2 * 3);

  let accumLen = 0;
  for (let i = 0; i < count; i++) {
    const s = samples[i % samples.length];
    if (i > 0) {
      const prev = samples[(i - 1) % samples.length];
      accumLen += Math.hypot(s.x - prev.x, s.z - prev.z);
    }

    // Perpendicular vector in XZ
    const px = -s.tz;
    const pz = s.tx;

    const lx = s.x - px * halfWidth;
    const lz = s.z - pz * halfWidth;
    const rx = s.x + px * halfWidth;
    const rz = s.z + pz * halfWidth;

    const ly = getTerrainHeight(lx, lz) + 0.032;
    const ry = getTerrainHeight(rx, rz) + 0.032;

    // Fade decal cleanly inside deep puddles and at spur ends
    const waterCenter = getWaterDepthAt(s.x, s.z);
    let endFade = 1.0;
    if (!closed) {
      const edgeT = Math.min(i / 8, (count - 1 - i) / 8);
      endFade = Math.max(0, Math.min(1, edgeT));
    }
    const vis = (waterCenter.inWater ? 0.35 : 0.88) * endFade;
    // Darker tone on muddy segments
    const darkness = (1.0 - s.mud * 0.32) * vis;

    const base = i * 2;
    positions[base * 3] = lx;
    positions[base * 3 + 1] = ly;
    positions[base * 3 + 2] = lz;
    positions[(base + 1) * 3] = rx;
    positions[(base + 1) * 3 + 1] = ry;
    positions[(base + 1) * 3 + 2] = rz;

    normals[base * 3] = 0;
    normals[base * 3 + 1] = 1;
    normals[base * 3 + 2] = 0;
    normals[(base + 1) * 3] = 0;
    normals[(base + 1) * 3 + 1] = 1;
    normals[(base + 1) * 3 + 2] = 0;

    uvs[base * 2] = 0;
    uvs[base * 2 + 1] = accumLen * 0.28;
    uvs[(base + 1) * 2] = 1;
    uvs[(base + 1) * 2 + 1] = accumLen * 0.28;

    colors[base * 3] = darkness;
    colors[base * 3 + 1] = darkness * 0.94;
    colors[base * 3 + 2] = darkness * 0.88;
    colors[(base + 1) * 3] = darkness;
    colors[(base + 1) * 3 + 1] = darkness * 0.94;
    colors[(base + 1) * 3 + 2] = darkness * 0.88;
  }

  const indices: number[] = [];
  for (let i = 0; i < count - 1; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, c, b, b, c, d);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geom.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geom.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geom.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

export function ForestRoad() {
  const quality = useGameStore((s) => s.settings.graphicsQuality);
  const maxAniso = QUALITY_PRESETS[quality].maxAnisotropy;

  const [trackMap, trackNormal] = useTexture([
    "/assets/textures/road/tire_track_albedo.png",
    "/assets/textures/road/tire_track_normal.png",
  ]);

  useEffect(() => {
    trackMap.colorSpace = THREE.SRGBColorSpace;
    trackNormal.colorSpace = THREE.NoColorSpace;
    for (const t of [trackMap, trackNormal]) {
      t.wrapS = THREE.ClampToEdgeWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = maxAniso;
      t.needsUpdate = true;
    }
  }, [trackMap, trackNormal, maxAniso]);

  const { mainGeom, spurGeom } = useMemo(() => {
    return {
      mainGeom: buildTireTrackRibbon(MAIN_ROAD_SAMPLES, true, 1.48),
      spurGeom: buildTireTrackRibbon(SPUR_ROAD_SAMPLES, false, 1.32),
    };
  }, []);

  useEffect(() => {
    return () => {
      mainGeom.dispose();
      spurGeom.dispose();
    };
  }, [mainGeom, spurGeom]);

  return (
    <group name="forest-road-tracks">
      <mesh geometry={mainGeom} receiveShadow>
        <meshStandardMaterial
          map={trackMap}
          normalMap={trackNormal}
          normalScale={new THREE.Vector2(1.15, 1.15)}
          vertexColors
          transparent
          opacity={0.76}
          roughness={0.86}
          metalness={0.02}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-2}
          polygonOffsetUnits={-2}
        />
      </mesh>
      <mesh geometry={spurGeom} receiveShadow>
        <meshStandardMaterial
          map={trackMap}
          normalMap={trackNormal}
          normalScale={new THREE.Vector2(1.0, 1.0)}
          vertexColors
          transparent
          opacity={0.62}
          roughness={0.9}
          metalness={0.0}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-2}
          polygonOffsetUnits={-2}
        />
      </mesh>
    </group>
  );
}
