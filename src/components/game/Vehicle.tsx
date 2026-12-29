"use client";

import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import {
  QUALITY_PRESETS,
  useGameStore,
  vehicleTelemetry,
  vehicleVisualRef,
} from "@/src/systems/gameStore";

export const VEHICLE_GLB_PATH = "/assets/models/vehicle/UK_MRZR.glb";
export const CHASSIS_GROUND_OFFSET = 0.62; // RigidBody center sits 0.62m above ground at ride height
export const WHEEL_RADIUS = 0.328;

/**
 * Splits UK_MRZR's combined rear axle mesh (`Roue_01`) into two independent
 * Rear-Left and Rear-Right BufferGeometries while preserving 100% of original
 * vertices, normals, UVs, and PBR material.
 */
function splitRearWheelGeometry(
  source: THREE.BufferGeometry
): { leftGeom: THREE.BufferGeometry; rightGeom: THREE.BufferGeometry; leftCenterZ: number; rightCenterZ: number } {
  const nonIdx = source.index ? source.toNonIndexed() : source.clone();
  const pos = nonIdx.attributes.position as THREE.BufferAttribute;
  const norm = nonIdx.attributes.normal as THREE.BufferAttribute | undefined;
  const uv = nonIdx.attributes.uv as THREE.BufferAttribute | undefined;

  const leftPos: number[] = [];
  const rightPos: number[] = [];
  const leftNorm: number[] = [];
  const rightNorm: number[] = [];
  const leftUv: number[] = [];
  const rightUv: number[] = [];

  let lMinZ = Infinity, lMaxZ = -Infinity;
  let rMinZ = Infinity, rMaxZ = -Infinity;

  // Compute centers first (split boundary at local z = -0.60, confirmed 0 vertices between -1.08 and -0.13)
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    if (z < -0.6) {
      if (z < lMinZ) lMinZ = z;
      if (z > lMaxZ) lMaxZ = z;
    } else {
      if (z < rMinZ) rMinZ = z;
      if (z > rMaxZ) rMaxZ = z;
    }
  }
  const leftCenterZ = Number.isFinite(lMinZ) ? (lMinZ + lMaxZ) * 0.5 : -1.197;
  const rightCenterZ = Number.isFinite(rMinZ) ? (rMinZ + rMaxZ) * 0.5 : -0.021;

  for (let i = 0; i < pos.count; i += 3) {
    const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
    const isLeft = cz < -0.6;
    const shiftZ = isLeft ? leftCenterZ : rightCenterZ;
    const pArr = isLeft ? leftPos : rightPos;
    const nArr = isLeft ? leftNorm : rightNorm;
    const uArr = isLeft ? leftUv : rightUv;

    for (let k = 0; k < 3; k++) {
      const vi = i + k;
      pArr.push(pos.getX(vi), pos.getY(vi), pos.getZ(vi) - shiftZ);
      if (norm) nArr.push(norm.getX(vi), norm.getY(vi), norm.getZ(vi));
      if (uv) uArr.push(uv.getX(vi), uv.getY(vi));
    }
  }

  nonIdx.dispose();

  const build = (p: number[], n: number[], u: number[]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    if (n.length > 0) g.setAttribute("normal", new THREE.Float32BufferAttribute(n, 3));
    else g.computeVertexNormals();
    if (u.length > 0) g.setAttribute("uv", new THREE.Float32BufferAttribute(u, 2));
    return g;
  };

  return {
    leftGeom: build(leftPos, leftNorm, leftUv),
    rightGeom: build(rightPos, rightNorm, rightUv),
    leftCenterZ,
    rightCenterZ,
  };
}

interface WheelRig {
  suspGroup: THREE.Group;
  steerGroup: THREE.Group | null;
  spinNode: THREE.Object3D;
  restY: number;
}

export function Vehicle() {
  const gltf = useGLTF(VEHICLE_GLB_PATH);
  const phase = useGameStore((s) => s.phase);
  const quality = useGameStore((s) => s.settings.graphicsQuality);
  const maxAniso = QUALITY_PRESETS[quality].maxAnisotropy;

  const rootGroupRef = useRef<THREE.Group>(null);
  const chassisVibRef = useRef<THREE.Group>(null);
  const brakeLightMatLRef = useRef<THREE.MeshBasicMaterial>(null);
  const brakeLightMatRRef = useRef<THREE.MeshBasicMaterial>(null);

  useEffect(() => {
    const node = rootGroupRef.current;
    vehicleVisualRef.current = node;
    return () => {
      if (vehicleVisualRef.current === node) {
        vehicleVisualRef.current = null;
      }
    };
  }, []);

  // Clone GLB scene cleanly, fix Blender alphaMode export on solid MRZR materials,
  // and build 4 independent wheel suspension/steering/spin rigs preserving all original geometry & PBR maps.
  const { rootScene, wheelRigs, disposables } = useMemo(() => {
    const cloned = gltf.scene.clone(true);
    const createdGeoms: THREE.BufferGeometry[] = [];
    const createdMats: THREE.Material[] = [];

    // 1. Preserve & repair materials (MRZR1/2/3 were exported with alphaMode: BLEND in source GLB;
    //    converting solid body/interior/tires to opaque keeps crisp depth-sorting and cast shadows,
    //    while keeping Vitre.036 as realistic glossy translucent glass!)
    cloned.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;

      const fixMat = (src: THREE.Material): THREE.Material => {
        const m = src.clone();
        createdMats.push(m);
        if (m instanceof THREE.MeshStandardMaterial) {
          const isGlass = m.name.toLowerCase().includes("vitre");
          if (m.map) {
            m.map.colorSpace = THREE.SRGBColorSpace;
            m.map.anisotropy = maxAniso;
          }
          if (m.normalMap) {
            m.normalMap.colorSpace = THREE.NoColorSpace;
            m.normalMap.anisotropy = maxAniso;
          }
          if (m.roughnessMap) m.roughnessMap.colorSpace = THREE.NoColorSpace;
          if (m.metalnessMap) m.metalnessMap.colorSpace = THREE.NoColorSpace;

          if (isGlass) {
            m.transparent = true;
            m.opacity = 0.36;
            m.depthWrite = false;
            m.roughness = 0.14;
            m.metalness = 0.28;
            m.envMapIntensity = 1.65;
            mesh.castShadow = false;
          } else {
            m.transparent = false;
            m.opacity = 1.0;
            m.depthWrite = true;
            m.alphaTest = 0;
            m.side = THREE.DoubleSide;
            m.envMapIntensity = 1.1;
          }
          m.needsUpdate = true;
        }
        return m;
      };

      if (Array.isArray(mesh.material)) {
        mesh.material = mesh.material.map(fixMat);
      } else if (mesh.material) {
        mesh.material = fixMat(mesh.material);
      }
    });

    // 2. Locate Chassis and individual wheel nodes from UK_MRZR.glb:
    //    Model +X = Front, +Z = Right (Droite), -Z = Left (Gauche), +Y = Up
    //    Wheel indices: 0 = FL, 1 = FR, 2 = RL, 3 = RR
    const rigs: (WheelRig | null)[] = [null, null, null, null];

    const wrapFrontWheel = (nodeName: string, index: 0 | 1) => {
      const node = cloned.getObjectByName(nodeName);
      if (!node || !node.parent) return;
      const parent = node.parent;
      const restPos = node.position.clone();

      const suspGroup = new THREE.Group();
      suspGroup.name = `${nodeName}_Susp`;
      suspGroup.position.copy(restPos);

      const steerGroup = new THREE.Group();
      steerGroup.name = `${nodeName}_Steer`;

      node.position.set(0, 0, 0);
      parent.remove(node);
      steerGroup.add(node);
      suspGroup.add(steerGroup);
      parent.add(suspGroup);

      rigs[index] = {
        suspGroup,
        steerGroup,
        spinNode: node,
        restY: restPos.y,
      };
    };

    wrapFrontWheel("Roue_Gauche_01", 0); // Front Left
    wrapFrontWheel("Roue_Droite_01", 1); // Front Right

    // 3. Split combined rear axle `Roue_01` into independent RL (2) and RR (3) hubs
    const rearCombined = cloned.getObjectByName("Roue_01") as THREE.Mesh | undefined;
    if (rearCombined && rearCombined.isMesh && rearCombined.parent) {
      const parent = rearCombined.parent;
      const basePos = rearCombined.position.clone();
      const { leftGeom, rightGeom, leftCenterZ, rightCenterZ } = splitRearWheelGeometry(
        rearCombined.geometry
      );
      createdGeoms.push(leftGeom, rightGeom);

      const makeRearRig = (
        geom: THREE.BufferGeometry,
        centerOffsetZ: number,
        label: string
      ): WheelRig => {
        const suspGroup = new THREE.Group();
        suspGroup.name = `${label}_Susp`;
        suspGroup.position.set(basePos.x, basePos.y, basePos.z + centerOffsetZ);

        const wheelMesh = new THREE.Mesh(geom, rearCombined.material);
        wheelMesh.name = label;
        wheelMesh.castShadow = true;
        wheelMesh.receiveShadow = true;
        suspGroup.add(wheelMesh);
        parent.add(suspGroup);

        return {
          suspGroup,
          steerGroup: null,
          spinNode: wheelMesh,
          restY: basePos.y,
        };
      };

      rigs[2] = makeRearRig(leftGeom, leftCenterZ, "Roue_Arriere_Gauche");
      rigs[3] = makeRearRig(rightGeom, rightCenterZ, "Roue_Arriere_Droite");

      // Hide original merged rear mesh (replaced cleanly by the two independent split meshes)
      rearCombined.visible = false;
    }

    return {
      rootScene: cloned,
      wheelRigs: rigs,
      disposables: { geoms: createdGeoms, mats: createdMats },
    };
  }, [gltf.scene, maxAniso]);

  useEffect(() => {
    return () => {
      disposables.geoms.forEach((g) => g.dispose());
      disposables.mats.forEach((m) => m.dispose());
    };
  }, [disposables]);

  const vibTimeRef = useRef(0);

  // Sync live suspension travel, front steering, wheel spin, chassis micro-vibration, and brake glow
  useFrame((_, delta) => {
    if (phase === "paused") return;
    const dt = Math.min(delta, 0.05);
    vibTimeRef.current += dt;

    for (let i = 0; i < 4; i++) {
      const rig = wheelRigs[i];
      if (!rig) continue;
      const wt = vehicleTelemetry.wheels[i];

      // Vertical suspension displacement in model Y
      rig.suspGroup.position.y = rig.restY + wt.localOffsetY;

      // Front steering around Y
      if (rig.steerGroup) {
        rig.steerGroup.rotation.y = wt.steerAngle;
      }

      // Wheel rolling rotation around model +Z axle:
      // negative rotation around +Z rolls top of wheel toward +X (model forward = vehicle -Z)
      rig.spinNode.rotation.z = -wt.spinAngle;
    }

    // Subtle chassis vibration from engine idle + rough off-road surface feedback
    if (chassisVibRef.current) {
      const speed = Math.abs(vehicleTelemetry.forwardSpeedMs);
      const roughMult =
        vehicleTelemetry.surface === "gravel"
          ? 1.5
          : vehicleTelemetry.surface === "forest"
          ? 1.35
          : vehicleTelemetry.surface === "mud"
          ? 1.15
          : 0.75;
      const vibAmp =
        0.0022 + Math.min(0.011, speed * 0.00055 * roughMult);
      const t = vibTimeRef.current;
      chassisVibRef.current.position.y =
        -CHASSIS_GROUND_OFFSET + Math.sin(t * 36) * vibAmp;
      chassisVibRef.current.rotation.z = Math.cos(t * 24) * vibAmp * 0.6;
    }

    // Subtle brake/reverse tail light glow feedback
    const brakeOpacity =
      vehicleTelemetry.brake > 0.1 || vehicleTelemetry.handbrake ? 0.92 : 0.2;
    if (brakeLightMatLRef.current) brakeLightMatLRef.current.opacity = brakeOpacity;
    if (brakeLightMatRRef.current) brakeLightMatRRef.current.opacity = brakeOpacity;
  });

  return (
    <group ref={rootGroupRef} name="mrzr-vehicle-visual">
      {/*
        UK_MRZR.glb forward is +X, right is +Z, wheelbase center offset is +0.09m along +X.
        Rotating +90 deg around Y maps model +X -> vehicle -Z (forward), model +Z -> vehicle +X (right).
        Shifting Z by +0.09 aligns wheelbase midpoint symmetrically with RigidBody origin!
      */}
      <group
        ref={chassisVibRef}
        position={[0, -CHASSIS_GROUND_OFFSET, 0.09]}
        rotation={[0, Math.PI / 2, 0]}
      >
        <primitive object={rootScene} />

        {/* Subtle warm golden-hour tactical headlights positioned cleanly at MRZR nose lamps */}
        <mesh position={[1.82, 0.82, 0.44]} rotation={[0, Math.PI / 2, 0]}>
          <circleGeometry args={[0.07, 12]} />
          <meshBasicMaterial color="#fff1cc" transparent opacity={0.78} />
        </mesh>
        <mesh position={[1.82, 0.82, -0.44]} rotation={[0, Math.PI / 2, 0]}>
          <circleGeometry args={[0.07, 12]} />
          <meshBasicMaterial color="#fff1cc" transparent opacity={0.78} />
        </mesh>

        {/* Subtle brake lights on rear fenders */}
        <mesh position={[-1.42, 0.84, 0.52]} rotation={[0, -Math.PI / 2, 0]}>
          <planeGeometry args={[0.14, 0.055]} />
          <meshBasicMaterial
            ref={brakeLightMatRRef}
            color="#ff2e1f"
            transparent
            opacity={0.2}
          />
        </mesh>
        <mesh position={[-1.42, 0.84, -0.52]} rotation={[0, -Math.PI / 2, 0]}>
          <planeGeometry args={[0.14, 0.055]} />
          <meshBasicMaterial
            ref={brakeLightMatLRef}
            color="#ff2e1f"
            transparent
            opacity={0.2}
          />
        </mesh>
      </group>
    </group>
  );
}

useGLTF.preload(VEHICLE_GLB_PATH);
