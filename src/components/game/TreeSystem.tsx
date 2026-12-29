"use client";

import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { useGLTF, useTexture } from "@react-three/drei";
import { CapsuleCollider, CylinderCollider, RigidBody } from "@react-three/rapier";
import { getWorldPlacement } from "@/src/world/terrainMath";
import {
  buildBroadleafTree,
  buildBushGeometry,
  buildFallenLogGeometry,
  buildGiantCanopyTree,
  buildGrassClumpGeometry,
  buildSurfaceRootGeometry,
  buildTropicalPalmTree,
  buildUnderstoryTree,
} from "@/src/world/proceduralGeometry";
import { QUALITY_PRESETS, useGameStore } from "@/src/systems/gameStore";

function createWindFoliageMaterial(
  map: THREE.Texture,
  normalMap: THREE.Texture | null,
  windUniform: { value: number },
  windStrength: number,
  subsurfaceStrength: number,
  cacheKey: string
): THREE.MeshStandardMaterial {
  const params: THREE.MeshStandardMaterialParameters = {
    map,
    alphaTest: 0.44,
    side: THREE.DoubleSide,
    roughness: 0.72,
    metalness: 0.0,
  };
  if (normalMap) {
    params.normalMap = normalMap;
    params.normalScale = new THREE.Vector2(0.85, 0.85);
  }
  const mat = new THREE.MeshStandardMaterial(params);

  mat.customProgramCacheKey = () => cacheKey;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniform;
    shader.uniforms.uWindAmp = { value: windStrength };
    shader.uniforms.uSunDir = { value: new THREE.Vector3(-0.62, 0.29, -0.73).normalize() };
    shader.uniforms.uSssColor = { value: new THREE.Color("#f0b858") };
    shader.uniforms.uSssStrength = { value: subsurfaceStrength };

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uWindTime;
        uniform float uWindAmp;
        varying vec3 vFoliageWorldPos;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vec4 instWPos = modelMatrix * vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          instWPos = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
        #endif
        float flex = clamp(uv.y, 0.0, 1.0);
        float phase = instWPos.x * 0.28 + instWPos.z * 0.24 + uWindTime * 1.85;
        float swayX = (sin(phase) + 0.45 * sin(phase * 2.3 + 1.1)) * uWindAmp * flex * flex;
        float swayZ = cos(phase * 0.85 + 0.6) * uWindAmp * 0.65 * flex * flex;
        transformed.x += swayX;
        transformed.z += swayZ;
        vFoliageWorldPos = instWPos.xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec3 uSunDir;
        uniform vec3 uSssColor;
        uniform float uSssStrength;
        varying vec3 vFoliageWorldPos;`
      )
      .replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
        // Warm golden-hour backlit subsurface scattering approximation through tropical leaves
        vec3 viewToCam = normalize(cameraPosition - vFoliageWorldPos);
        float backLight = pow(clamp(dot(-viewToCam, uSunDir), 0.0, 1.0), 3.0);
        float rimGlow = (0.28 + 0.72 * backLight) * uSssStrength;
        reflectedLight.directDiffuse += diffuseColor.rgb * uSssColor * rimGlow;`
      );
  };

  return mat;
}

export function TreeSystem() {
  const phase = useGameStore((s) => s.phase);
  const quality = useGameStore((s) => s.settings.graphicsQuality);
  const preset = QUALITY_PRESETS[quality];
  const windUniform = useMemo(() => ({ value: 0 }), []);

  // Load local Poly Haven PBR bark, mossy wood, custom botanical foliage maps, and real 3D fern GLTF
  const [
    barkDiff,
    barkNor,
    barkArm,
    mossDiff,
    mossNor,
    mossArm,
    branchAlbedo,
    branchNormal,
    palmAlbedo,
    palmNormal,
    grassAlbedo,
  ] = useTexture([
    "/assets/textures/nature/bark/diff.jpg",
    "/assets/textures/nature/bark/nor_gl.jpg",
    "/assets/textures/nature/bark/arm.jpg",
    "/assets/textures/nature/moss_wood/diff.jpg",
    "/assets/textures/nature/moss_wood/nor_gl.jpg",
    "/assets/textures/nature/moss_wood/arm.jpg",
    "/assets/textures/foliage/tropical_branch_albedo.png",
    "/assets/textures/foliage/tropical_branch_normal.png",
    "/assets/textures/foliage/palm_frond_albedo.png",
    "/assets/textures/foliage/palm_frond_normal.png",
    "/assets/textures/foliage/grass_tuft_albedo.png",
  ]);

  const fernGltf = useGLTF("/assets/models/foliage/fern_02/fern_02.gltf");

  useEffect(() => {
    const srgbTex = [barkDiff, mossDiff, branchAlbedo, palmAlbedo, grassAlbedo];
    const linTex = [barkNor, barkArm, mossNor, mossArm, branchNormal, palmNormal];
    for (const t of srgbTex) {
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = preset.maxAnisotropy;
      t.needsUpdate = true;
    }
    for (const t of linTex) {
      t.colorSpace = THREE.NoColorSpace;
      t.anisotropy = preset.maxAnisotropy;
      t.needsUpdate = true;
    }
    for (const t of [barkDiff, barkNor, barkArm, mossDiff, mossNor, mossArm]) {
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
    }
  }, [
    barkDiff,
    barkNor,
    barkArm,
    mossDiff,
    mossNor,
    mossArm,
    branchAlbedo,
    branchNormal,
    palmAlbedo,
    palmNormal,
    grassAlbedo,
    preset.maxAnisotropy,
  ]);

  // Extract first crisp 3D fern mesh geometry & material from Poly Haven fern_02.gltf
  const { fernGeom, fernMat } = useMemo(() => {
    let foundGeom: THREE.BufferGeometry | null = null;
    let foundMat: THREE.MeshStandardMaterial | null = null;
    fernGltf.scene.traverse((child) => {
      if (!foundGeom && (child as THREE.Mesh).isMesh) {
        const m = child as THREE.Mesh;
        foundGeom = m.geometry.clone();
        const srcMat = m.material as THREE.MeshStandardMaterial;
        foundMat = srcMat.clone();
        foundMat.alphaTest = 0.45;
        foundMat.side = THREE.DoubleSide;
        foundMat.roughness = 0.76;
        if (foundMat.map) foundMat.map.colorSpace = THREE.SRGBColorSpace;
      }
    });
    return {
      fernGeom: foundGeom ?? buildBushGeometry(),
      fernMat:
        foundMat ??
        new THREE.MeshStandardMaterial({
          map: palmAlbedo,
          alphaTest: 0.45,
          side: THREE.DoubleSide,
          roughness: 0.78,
        }),
    };
  }, [fernGltf, palmAlbedo]);

  // Procedural organic geometries (built once)
  const geoms = useMemo(() => {
    const sp0 = buildGiantCanopyTree();
    const sp1 = buildBroadleafTree();
    const sp2 = buildTropicalPalmTree();
    const sp3 = buildUnderstoryTree();
    const bush = buildBushGeometry();
    const grass = buildGrassClumpGeometry();
    const root = buildSurfaceRootGeometry();
    const log = buildFallenLogGeometry();
    return { sp0, sp1, sp2, sp3, bush, grass, root, log };
  }, []);

  // Shared PBR materials
  const materials = useMemo(() => {
    const bark = new THREE.MeshStandardMaterial({
      map: barkDiff,
      normalMap: barkNor,
      normalScale: new THREE.Vector2(1.15, 1.15),
      aoMap: barkArm,
      aoMapIntensity: 0.75,
      roughnessMap: barkArm,
      roughness: 0.94,
      metalness: 0.0,
    });
    const mossWood = new THREE.MeshStandardMaterial({
      map: mossDiff,
      normalMap: mossNor,
      normalScale: new THREE.Vector2(1.1, 1.1),
      aoMap: mossArm,
      aoMapIntensity: 0.8,
      roughnessMap: mossArm,
      roughness: 0.9,
      metalness: 0.0,
    });
    const broadleafCanopy = createWindFoliageMaterial(
      branchAlbedo,
      branchNormal,
      windUniform,
      0.16,
      0.42,
      "wind-canopy-broadleaf-v1"
    );
    const palmCanopy = createWindFoliageMaterial(
      palmAlbedo,
      palmNormal,
      windUniform,
      0.24,
      0.48,
      "wind-canopy-palm-v1"
    );
    const grassMat = createWindFoliageMaterial(
      grassAlbedo,
      null,
      windUniform,
      0.14,
      0.34,
      "wind-grass-v1"
    );
    return { bark, mossWood, broadleafCanopy, palmCanopy, grassMat };
  }, [
    barkDiff,
    barkNor,
    barkArm,
    mossDiff,
    mossNor,
    mossArm,
    branchAlbedo,
    branchNormal,
    palmAlbedo,
    palmNormal,
    grassAlbedo,
    windUniform,
  ]);

  useEffect(() => {
    return () => {
      geoms.sp0.trunk.dispose();
      geoms.sp0.canopy.dispose();
      geoms.sp1.trunk.dispose();
      geoms.sp1.canopy.dispose();
      geoms.sp2.trunk.dispose();
      geoms.sp2.canopy.dispose();
      geoms.sp3.trunk.dispose();
      geoms.sp3.canopy.dispose();
      geoms.bush.dispose();
      geoms.grass.dispose();
      geoms.root.dispose();
      geoms.log.dispose();
      fernGeom.dispose();
      fernMat.dispose();
      materials.bark.dispose();
      materials.mossWood.dispose();
      materials.broadleafCanopy.dispose();
      materials.palmCanopy.dispose();
      materials.grassMat.dispose();
    };
  }, [geoms, fernGeom, fernMat, materials]);

  // Slice procedural instances cleanly according to current graphics quality preset
  const placement = useMemo(() => getWorldPlacement(), []);
  const {
    treesBySpecies,
    colliderTrees,
    activeBushes,
    activeFerns,
    activeGrass,
    activeRoots,
    activeLogs,
  } = useMemo(() => {
    const d = preset.foliageDensity;
    // Always preserve outer horizon backdrop trees (those with !hasCollider & radial > 118)
    const backdropTrees = placement.trees.filter((t) => Math.hypot(t.x, t.z) >= 118);
    const interiorTrees = placement.trees.filter((t) => Math.hypot(t.x, t.z) < 118);
    const activeTrees = [
      ...interiorTrees.slice(0, Math.floor(interiorTrees.length * d)),
      ...backdropTrees,
    ];
    const bySp: [typeof activeTrees, typeof activeTrees, typeof activeTrees, typeof activeTrees] = [
      [],
      [],
      [],
      [],
    ];
    for (const t of activeTrees) {
      bySp[t.species].push(t);
    }
    return {
      treesBySpecies: bySp,
      colliderTrees: placement.trees.filter((t) => t.hasCollider),
      activeBushes: placement.bushes.slice(0, Math.floor(placement.bushes.length * d)),
      activeFerns: placement.ferns.slice(0, Math.floor(placement.ferns.length * d)),
      activeGrass: placement.grass.slice(0, Math.min(placement.grass.length, preset.grassCount)),
      activeRoots: placement.roots.slice(0, Math.floor(placement.roots.length * d)),
      activeLogs: placement.logs,
    };
  }, [placement, preset.foliageDensity, preset.grassCount]);

  // Refs for InstancedMeshes
  const trunkRefs = useRef<(THREE.InstancedMesh | null)[]>([null, null, null, null]);
  const canopyRefs = useRef<(THREE.InstancedMesh | null)[]>([null, null, null, null]);
  const bushRef = useRef<THREE.InstancedMesh>(null);
  const fernRef = useRef<THREE.InstancedMesh>(null);
  const grassRef = useRef<THREE.InstancedMesh>(null);
  const rootRef = useRef<THREE.InstancedMesh>(null);
  const logRef = useRef<THREE.InstancedMesh>(null);

  // Populate instance matrices and color variation once per quality change
  useEffect(() => {
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    for (let sp = 0; sp < 4; sp++) {
      const list = treesBySpecies[sp];
      const tMesh = trunkRefs.current[sp];
      const cMesh = canopyRefs.current[sp];
      if (!tMesh || !cMesh) continue;

      for (let i = 0; i < list.length; i++) {
        const it = list[i];
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(it.tiltX, it.rotY, it.tiltZ);
        dummy.scale.setScalar(it.scale);
        dummy.updateMatrix();
        tMesh.setMatrixAt(i, dummy.matrix);
        cMesh.setMatrixAt(i, dummy.matrix);
        color.setRGB(it.tint[0], it.tint[1], it.tint[2]);
        cMesh.setColorAt(i, color);
      }
      tMesh.count = list.length;
      cMesh.count = list.length;
      tMesh.instanceMatrix.needsUpdate = true;
      cMesh.instanceMatrix.needsUpdate = true;
      if (cMesh.instanceColor) cMesh.instanceColor.needsUpdate = true;
      tMesh.computeBoundingSphere();
      cMesh.computeBoundingSphere();
    }

    if (bushRef.current) {
      for (let i = 0; i < activeBushes.length; i++) {
        const b = activeBushes[i];
        dummy.position.set(b.x, b.y, b.z);
        dummy.rotation.set(b.tilt, b.rotY, 0);
        dummy.scale.setScalar(b.scale);
        dummy.updateMatrix();
        bushRef.current.setMatrixAt(i, dummy.matrix);
        color.setRGB(b.tint[0], b.tint[1], b.tint[2]);
        bushRef.current.setColorAt(i, color);
      }
      bushRef.current.count = activeBushes.length;
      bushRef.current.instanceMatrix.needsUpdate = true;
      if (bushRef.current.instanceColor) bushRef.current.instanceColor.needsUpdate = true;
      bushRef.current.computeBoundingSphere();
    }

    if (fernRef.current) {
      for (let i = 0; i < activeFerns.length; i++) {
        const f = activeFerns[i];
        dummy.position.set(f.x, f.y, f.z);
        dummy.rotation.set(f.tilt, f.rotY, 0);
        dummy.scale.setScalar(f.scale * 1.45);
        dummy.updateMatrix();
        fernRef.current.setMatrixAt(i, dummy.matrix);
        color.setRGB(f.tint[0], f.tint[1], f.tint[2]);
        fernRef.current.setColorAt(i, color);
      }
      fernRef.current.count = activeFerns.length;
      fernRef.current.instanceMatrix.needsUpdate = true;
      if (fernRef.current.instanceColor) fernRef.current.instanceColor.needsUpdate = true;
      fernRef.current.computeBoundingSphere();
    }

    if (grassRef.current) {
      for (let i = 0; i < activeGrass.length; i++) {
        const g = activeGrass[i];
        dummy.position.set(g.x, g.y, g.z);
        dummy.rotation.set(g.tilt * 0.5, g.rotY, 0);
        dummy.scale.set(g.scale, g.scale * 0.95, g.scale);
        dummy.updateMatrix();
        grassRef.current.setMatrixAt(i, dummy.matrix);
        color.setRGB(g.tint[0], g.tint[1], g.tint[2]);
        grassRef.current.setColorAt(i, color);
      }
      grassRef.current.count = activeGrass.length;
      grassRef.current.instanceMatrix.needsUpdate = true;
      if (grassRef.current.instanceColor) grassRef.current.instanceColor.needsUpdate = true;
      grassRef.current.computeBoundingSphere();
    }

    if (rootRef.current) {
      for (let i = 0; i < activeRoots.length; i++) {
        const r = activeRoots[i];
        dummy.position.set(r.x, r.y, r.z);
        dummy.rotation.set(0, r.rotY, r.tilt);
        dummy.scale.setScalar(r.scale);
        dummy.updateMatrix();
        rootRef.current.setMatrixAt(i, dummy.matrix);
      }
      rootRef.current.count = activeRoots.length;
      rootRef.current.instanceMatrix.needsUpdate = true;
      rootRef.current.computeBoundingSphere();
    }

    if (logRef.current) {
      for (let i = 0; i < activeLogs.length; i++) {
        const l = activeLogs[i];
        dummy.position.set(l.x, l.y, l.z);
        dummy.rotation.set(0, l.rotY, l.pitch);
        dummy.scale.set(l.length, l.radius, l.radius);
        dummy.updateMatrix();
        logRef.current.setMatrixAt(i, dummy.matrix);
      }
      logRef.current.count = activeLogs.length;
      logRef.current.instanceMatrix.needsUpdate = true;
      logRef.current.computeBoundingSphere();
    }
  }, [treesBySpecies, activeBushes, activeFerns, activeGrass, activeRoots, activeLogs]);

  // Animate gentle breeze through foliage (pauses cleanly when game is paused)
  useFrame((_, delta) => {
    if (phase === "paused") return;
    windUniform.value += Math.min(delta, 0.05);
  });

  const speciesGeomList = [geoms.sp0, geoms.sp1, geoms.sp2, geoms.sp3];

  return (
    <group name="tree-system">
      {/* 4 Instanced Tropical Tree Species (Trunk + Alpha-Tested Animated Canopy) */}
      {speciesGeomList.map((sg, sp) => {
        const list = treesBySpecies[sp];
        const maxCount = Math.max(1, list.length);
        const canopyMat = sp === 2 ? materials.palmCanopy : materials.broadleafCanopy;
        return (
          <group key={sp}>
            <instancedMesh
              ref={(el) => {
                trunkRefs.current[sp] = el;
              }}
              args={[sg.trunk, materials.bark, maxCount]}
              castShadow
              receiveShadow
              frustumCulled={false}
            />
            <instancedMesh
              ref={(el) => {
                canopyRefs.current[sp] = el;
              }}
              args={[sg.canopy, canopyMat, maxCount]}
              castShadow={sp !== 3}
              receiveShadow
              frustumCulled={false}
            />
          </group>
        );
      })}

      {/* Tropical Shrubs & Bushes */}
      <instancedMesh
        ref={bushRef}
        args={[geoms.bush, materials.broadleafCanopy, Math.max(1, activeBushes.length)]}
        receiveShadow
        frustumCulled={false}
      />

      {/* Real 3D Scanned Poly Haven Tropical Ferns */}
      <instancedMesh
        ref={fernRef}
        args={[fernGeom, fernMat, Math.max(1, activeFerns.length)]}
        receiveShadow
        frustumCulled={false}
      />

      {/* Wild Animated Forest Grass */}
      <instancedMesh
        ref={grassRef}
        args={[geoms.grass, materials.grassMat, Math.max(1, activeGrass.length)]}
        receiveShadow
        frustumCulled={false}
      />

      {/* Exposed Surface Tree Roots */}
      <instancedMesh
        ref={rootRef}
        args={[geoms.root, materials.mossWood, Math.max(1, activeRoots.length)]}
        castShadow
        receiveShadow
        frustumCulled={false}
      />

      {/* Fallen Mossy Forest Logs */}
      <instancedMesh
        ref={logRef}
        args={[geoms.log, materials.mossWood, Math.max(1, activeLogs.length)]}
        castShadow
        receiveShadow
        frustumCulled={false}
      />

      {/* Simple Static Physics Colliders for Solid Tree Trunks & Fallen Logs */}
      <RigidBody type="fixed" colliders={false} name="tree-colliders">
        {colliderTrees.map((t, idx) => (
          <CylinderCollider
            key={`tc-${idx}`}
            args={[t.trunkHeight * 0.35, Math.max(0.24, t.trunkRadius * 0.9)]}
            position={[t.x, t.y + t.trunkHeight * 0.35, t.z]}
            restitution={0.18}
            friction={0.6}
          />
        ))}
        {activeLogs.map((l, idx) => (
          <CapsuleCollider
            key={`lc-${idx}`}
            args={[l.length * 0.38, l.radius * 0.9]}
            position={[l.x, l.y, l.z]}
            rotation={[0, l.rotY, Math.PI / 2 + l.pitch]}
            restitution={0.15}
            friction={0.7}
          />
        ))}
      </RigidBody>
    </group>
  );
}

useGLTF.preload("/assets/models/foliage/fern_02/fern_02.gltf");
