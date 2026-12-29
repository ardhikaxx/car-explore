"use client";

import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { Environment, useTexture } from "@react-three/drei";
import {
  QUALITY_PRESETS,
  SHADOW_RESOLUTIONS,
  useGameStore,
  vehicleTelemetry,
} from "@/src/systems/gameStore";
import { getTerrainHeight, mulberry32 } from "@/src/world/terrainMath";

// Low golden-hour sun direction (warm low angle piercing forest canopy from NW)
const SUN_OFFSET = new THREE.Vector3(-56, 26, -66);

const GOD_RAY_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewDir;

  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vNormal = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - wp.xyz);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const GOD_RAY_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uIntensity;
  uniform float uTime;
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewDir;

  void main() {
    // Soft Fresnel edge fade so cone never looks polygonal
    float facing = pow(abs(dot(normalize(vNormal), normalize(vViewDir))), 2.1);
    // Fade softly at top canopy entry & ground contact
    float vertical = smoothstep(0.0, 0.35, vUv.y) * (1.0 - smoothstep(0.65, 1.0, vUv.y));
    float shimmer = 0.85 + 0.15 * sin(uTime * 0.45 + vUv.x * 12.0);
    float alpha = facing * vertical * shimmer * uIntensity;
    if (alpha < 0.002) discard;
    gl_FragColor = vec4(uColor, alpha);
  }
`;

/**
 * Subtle volumetric sunbeams slanting along the golden-hour sun vector through forest openings.
 */
function GoldenHourGodRays() {
  const phase = useGameStore((s) => s.phase);
  const timeRef = useRef(0);

  const { shafts, material, geometry } = useMemo(() => {
    const geom = new THREE.CylinderGeometry(1.4, 5.2, 34, 16, 1, true);
    const mat = new THREE.ShaderMaterial({
      vertexShader: GOD_RAY_VERT,
      fragmentShader: GOD_RAY_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: new THREE.Color("#ffd08a") },
        uIntensity: { value: 0.105 },
        uTime: { value: 0 },
      },
    });

    // Align shaft cylinder +Y axis to point along SUN_OFFSET direction
    const sunDir = SUN_OFFSET.clone().normalize();
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), sunDir);

    const spots: [number, number][] = [
      [-4, -14],
      [-14, -44],
      [-42, -78],
      [-86, -42],
      [-90, 18],
      [-55, 86],
      [20, 88],
      [78, 52],
      [88, -14],
      [34, -52],
      [18, 12],
      [-32, 24],
    ];

    const list = spots.map(([x, z], i) => {
      const groundY = getTerrainHeight(x, z);
      const pos = new THREE.Vector3(x, groundY + 11, z).addScaledVector(sunDir, 4);
      const scale = 0.85 + (i % 3) * 0.28;
      return { pos, quat, scale };
    });

    return { shafts: list, material: mat, geometry: geom };
  }, []);

  useEffect(() => {
    return () => {
      geometry.dispose();
      material.dispose();
    };
  }, [geometry, material]);

  useFrame((_, delta) => {
    if (phase === "paused") return;
    timeRef.current += Math.min(delta, 0.05);
    material.uniforms.uTime.value = timeRef.current;
  });

  return (
    <group name="golden-hour-god-rays">
      {shafts.map((s, idx) => (
        <mesh
          key={idx}
          geometry={geometry}
          material={material}
          position={s.pos}
          quaternion={s.quat}
          scale={[s.scale, 1, s.scale]}
          renderOrder={3}
        />
      ))}
    </group>
  );
}

/**
 * Floating golden forest dust motes illuminated in the warm afternoon air around the vehicle.
 */
function SunlitForestMotes() {
  const phase = useGameStore((s) => s.phase);
  const pointsRef = useRef<THREE.Points>(null);
  const dustTex = useTexture("/assets/textures/particles/soft_dust.png");
  const count = 130;

  const { geom, mat, baseOffsets } = useMemo(() => {
    const rand = mulberry32(7711);
    const positions = new Float32Array(count * 3);
    const offsets = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const ox = (rand() - 0.5) * 44;
      const oy = 0.8 + rand() * 8.5;
      const oz = (rand() - 0.5) * 44;
      positions[i * 3] = ox;
      positions[i * 3 + 1] = oy;
      positions[i * 3 + 2] = oz;
      offsets[i * 3] = ox;
      offsets[i * 3 + 1] = oy;
      offsets[i * 3 + 2] = oz;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const m = new THREE.PointsMaterial({
      map: dustTex,
      color: new THREE.Color("#ffdc96"),
      size: 0.24,
      transparent: true,
      opacity: 0.44,
      alphaTest: 0.02,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    return { geom: g, mat: m, baseOffsets: offsets };
  }, [dustTex]);

  useEffect(() => {
    return () => {
      geom.dispose();
      mat.dispose();
    };
  }, [geom, mat]);

  const timeRef = useRef(0);
  useFrame((_, delta) => {
    if (phase === "paused" || !pointsRef.current) return;
    timeRef.current += Math.min(delta, 0.05);
    const t = timeRef.current;
    const pos = geom.attributes.position as THREE.BufferAttribute;
    const cx = vehicleTelemetry.x;
    const cy = vehicleTelemetry.y;
    const cz = vehicleTelemetry.z;

    for (let i = 0; i < count; i++) {
      const bx = baseOffsets[i * 3];
      const by = baseOffsets[i * 3 + 1];
      const bz = baseOffsets[i * 3 + 2];
      // Wrap smoothly in 44m volume centered around vehicle
      const wx = cx + ((((bx + t * 0.25 - cx) % 44) + 66) % 44 - 22);
      const wz = cz + ((((bz + t * 0.15 - cz) % 44) + 66) % 44 - 22);
      const wy = cy - 1.0 + by + Math.sin(t * 0.9 + i * 1.7) * 0.4;
      pos.setXYZ(i, wx, wy, wz);
    }
    pos.needsUpdate = true;
  });

  return <points ref={pointsRef} geometry={geom} material={mat} frustumCulled={false} />;
}

export function ForestEnvironment() {
  const graphicsQuality = useGameStore((s) => s.settings.graphicsQuality);
  const shadowQuality = useGameStore((s) => s.settings.shadowQuality);
  const preset = QUALITY_PRESETS[graphicsQuality];
  const shadowMapSize = SHADOW_RESOLUTIONS[shadowQuality];
  const { scene } = useThree();

  const sunLightRef = useRef<THREE.DirectionalLight>(null);
  const sunTargetRef = useRef<THREE.Object3D>(null);

  // Attach sun target cleanly once
  useEffect(() => {
    const light = sunLightRef.current;
    const target = sunTargetRef.current;
    if (light && target) {
      light.target = target;
      scene.add(target);
    }
    return () => {
      if (target) {
        scene.remove(target);
      }
    };
  }, [scene]);

  // Update shadow map size cleanly when user changes shadow quality in Settings
  useEffect(() => {
    const light = sunLightRef.current;
    if (!light) return;
    light.shadow.mapSize.set(shadowMapSize, shadowMapSize);
    if (light.shadow.map) {
      light.shadow.map.dispose();
      light.shadow.map = null;
    }
    light.shadow.needsUpdate = true;
  }, [shadowMapSize]);

  // Keep shadow frustum locked tightly around vehicle (texel-snapped to prevent shadow crawl!)
  useFrame(() => {
    const light = sunLightRef.current;
    const target = sunTargetRef.current;
    if (!light || !target) return;

    const snap = 1.0;
    const tx = Math.round(vehicleTelemetry.x / snap) * snap;
    const ty = Math.round(vehicleTelemetry.y / snap) * snap;
    const tz = Math.round(vehicleTelemetry.z / snap) * snap;

    target.position.set(tx, ty, tz);
    light.position.set(tx + SUN_OFFSET.x, ty + SUN_OFFSET.y, tz + SUN_OFFSET.z);
    target.updateMatrixWorld();
  });

  return (
    <group name="forest-environment">
      {/* Warm golden-hour atmospheric distance fog */}
      <fog attach="fog" args={["#c9986b", preset.fogNear, preset.fogFar]} />

      {/* Local CC0 Golden-Hour Sunset Sky HDRI for realistic IBL reflections & ambient fill */}
      <Environment
        files="/assets/hdri/evening_road_01_puresky_1k.hdr"
        background
        backgroundBlurriness={0.03}
        backgroundIntensity={0.88}
        environmentIntensity={0.58}
      />

      {/* Cool sky / mossy forest bounce fill so shadowed areas keep clear readable detail */}
      <hemisphereLight args={["#89a8c9", "#2e3623", 0.72]} />

      {/* Low Golden-Hour Sun Directional Light with crisp vehicle-tracking soft shadows */}
      <object3D ref={sunTargetRef} />
      <directionalLight
        ref={sunLightRef}
        position={[SUN_OFFSET.x, SUN_OFFSET.y, SUN_OFFSET.z]}
        color="#ffb566"
        intensity={3.15}
        castShadow
        shadow-mapSize={[shadowMapSize, shadowMapSize]}
        shadow-camera-near={5}
        shadow-camera-far={180}
        shadow-camera-left={-36}
        shadow-camera-right={36}
        shadow-camera-top={36}
        shadow-camera-bottom={-36}
        shadow-bias={-0.00045}
        shadow-normalBias={0.04}
        shadow-radius={3.2}
      />

      {/* Subtle warm rim fill from horizon scatter */}
      <directionalLight
        position={[48, 16, 44]}
        color="#7e9bb8"
        intensity={0.42}
      />

      {/* Volumetric sunbeams piercing through canopy gaps */}
      {preset.godRays && <GoldenHourGodRays />}

      {/* Floating sunlit forest dust motes */}
      <SunlitForestMotes />
    </group>
  );
}
