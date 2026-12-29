"use client";

import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useTexture } from "@react-three/drei";
import { BallCollider, RigidBody } from "@react-three/rapier";
import { getWorldPlacement } from "@/src/world/terrainMath";
import { buildNaturalRockGeometry } from "@/src/world/proceduralGeometry";
import { QUALITY_PRESETS, useGameStore } from "@/src/systems/gameStore";

export function RockSystem() {
  const quality = useGameStore((s) => s.settings.graphicsQuality);
  const preset = QUALITY_PRESETS[quality];

  const [rockDiff, rockNor, rockArm] = useTexture([
    "/assets/textures/nature/mossy_rock/diff.jpg",
    "/assets/textures/nature/mossy_rock/nor_gl.jpg",
    "/assets/textures/nature/mossy_rock/arm.jpg",
  ]);

  useEffect(() => {
    rockDiff.colorSpace = THREE.SRGBColorSpace;
    rockNor.colorSpace = THREE.NoColorSpace;
    rockArm.colorSpace = THREE.NoColorSpace;
    for (const t of [rockDiff, rockNor, rockArm]) {
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(2, 2);
      t.anisotropy = preset.maxAnisotropy;
      t.needsUpdate = true;
    }
  }, [rockDiff, rockNor, rockArm, preset.maxAnisotropy]);

  // 3 distinct organic angular boulder geometries
  const rockGeoms = useMemo(
    () => [
      buildNaturalRockGeometry(17, 2),
      buildNaturalRockGeometry(43, 2),
      buildNaturalRockGeometry(89, 2),
    ],
    []
  );

  // Mossy natural rock PBR material with top-facing damp moss growth shading
  const rockMaterial = useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({
      map: rockDiff,
      normalMap: rockNor,
      normalScale: new THREE.Vector2(1.25, 1.25),
      aoMap: rockArm,
      aoMapIntensity: 0.85,
      roughnessMap: rockArm,
      roughness: 0.9,
      metalness: 0.04,
    });

    mat.customProgramCacheKey = () => "mossy-forest-rock-v1";
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          `#include <common>
          varying vec3 vRockWorldNorm;
          varying vec3 vRockWorldPos;`
        )
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          mat4 rModel = modelMatrix;
          #ifdef USE_INSTANCING
            rModel = modelMatrix * instanceMatrix;
          #endif
          vRockWorldPos = (rModel * vec4(transformed, 1.0)).xyz;
          vRockWorldNorm = normalize(mat3(rModel) * objectNormal);`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
          varying vec3 vRockWorldNorm;
          varying vec3 vRockWorldPos;`
        )
        .replace(
          "#include <map_fragment>",
          `#include <map_fragment>
          // Lush damp forest moss settles naturally on upward-facing rock surfaces
          float mossNoise = 0.5 + 0.5 * sin(vRockWorldPos.x * 1.9 + cos(vRockWorldPos.z * 2.1) * 1.8);
          float mossMask = smoothstep(0.42, 0.82, vRockWorldNorm.y + (mossNoise - 0.5) * 0.35);
          vec3 mossTint = vec3(0.11, 0.21, 0.07);
          diffuseColor.rgb = mix(diffuseColor.rgb, mossTint * (0.75 + 0.5 * mossNoise), mossMask * 0.62);`
        );
    };

    return mat;
  }, [rockDiff, rockNor, rockArm]);

  useEffect(() => {
    return () => {
      rockGeoms.forEach((g) => g.dispose());
      rockMaterial.dispose();
    };
  }, [rockGeoms, rockMaterial]);

  const placement = useMemo(() => getWorldPlacement(), []);

  const { byVariant, colliderRocks } = useMemo(() => {
    const d = preset.rockDensity;
    const allRocks = placement.rocks;
    const filtered = allRocks.filter((r, idx) => {
      if (r.tier === "boulder" || r.tier === "medium") return true;
      // Scale pebble count by quality density
      return (idx % 100) / 100 < d;
    });
    const buckets: [typeof filtered, typeof filtered, typeof filtered] = [[], [], []];
    for (const r of filtered) {
      buckets[r.variant].push(r);
    }
    return {
      byVariant: buckets,
      colliderRocks: allRocks.filter((r) => r.colliderRadius > 0),
    };
  }, [placement, preset.rockDensity]);

  const meshRefs = useRef<(THREE.InstancedMesh | null)[]>([null, null, null]);

  useEffect(() => {
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    for (let v = 0; v < 3; v++) {
      const list = byVariant[v];
      const mesh = meshRefs.current[v];
      if (!mesh) continue;
      for (let i = 0; i < list.length; i++) {
        const r = list[i];
        dummy.position.set(r.x, r.y, r.z);
        dummy.rotation.set(r.rotX, r.rotY, r.rotZ);
        dummy.scale.set(r.sx, r.sy, r.sz);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        const shade = 0.78 + ((i * 37) % 24) * 0.014;
        color.setRGB(shade, shade * 0.99, shade * 0.94);
        mesh.setColorAt(i, color);
      }
      mesh.count = list.length;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  }, [byVariant]);

  return (
    <group name="rock-system">
      {rockGeoms.map((geom, v) => (
        <instancedMesh
          key={v}
          ref={(el) => {
            meshRefs.current[v] = el;
          }}
          args={[geom, rockMaterial, Math.max(1, byVariant[v].length)]}
          castShadow
          receiveShadow
          frustumCulled={false}
        />
      ))}

      {/* Solid Physics Colliders for Medium & Large Boulders */}
      <RigidBody type="fixed" colliders={false} name="rock-colliders">
        {colliderRocks.map((r, idx) => (
          <BallCollider
            key={`rc-${idx}`}
            args={[r.colliderRadius]}
            position={[r.x, r.y + r.sy * 0.15, r.z]}
            restitution={0.2}
            friction={0.8}
          />
        ))}
      </RigidBody>
    </group>
  );
}
