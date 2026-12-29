"use client";

import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { useTexture } from "@react-three/drei";
import {
  PUDDLES,
  getTerrainHeight,
  type PuddleDef,
} from "@/src/world/terrainMath";
import { QUALITY_PRESETS, useGameStore, vehicleTelemetry } from "@/src/systems/gameStore";

const WATER_VERTEX_SHADER = /* glsl */ `
  attribute float aDepth;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying float vDepth;
  varying float vFogDepth;

  void main() {
    vUv = uv;
    vDepth = aDepth;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vec4 mvPos = viewMatrix * wp;
    vFogDepth = -mvPos.z;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const WATER_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uNormalMap;
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uSkyZenith;
  uniform vec3 uSkyHorizon;
  uniform vec3 uCanopyColor;
  uniform vec3 uFogColor;
  uniform float uFogNear;
  uniform float uFogFar;
  uniform vec3 uVehiclePos;
  uniform float uVehicleSpeed;

  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying float vDepth;
  varying float vFogDepth;

  void main() {
    // Discard outside shoreline softly
    float edgeAlpha = smoothstep(0.005, 0.055, vDepth);
    if (edgeAlpha < 0.01) discard;

    // Dual scrolling capillary ripple normal maps
    vec2 uv1 = vWorldPos.xz * 0.28 + vec2(uTime * 0.032, uTime * 0.022);
    vec2 uv2 = vWorldPos.xz * 0.44 + vec2(-uTime * 0.025, uTime * 0.036);
    vec3 n1 = texture2D(uNormalMap, uv1).rgb * 2.0 - 1.0;
    vec3 n2 = texture2D(uNormalMap, uv2).rgb * 2.0 - 1.0;
    vec2 rippleXY = (n1.xy + n2.xy) * 0.34;

    // Delicate organic concentric vehicle wake ripples with realistic distance attenuation
    vec2 toCar = vWorldPos.xz - uVehiclePos.xz;
    float carDist = length(toCar);
    if (carDist < 8.5 && uVehicleSpeed > 0.35) {
      float wakeFade = exp(-carDist * 0.42) * (1.0 - smoothstep(4.5, 8.5, carDist)) * clamp(uVehicleSpeed * 0.14, 0.0, 1.0);
      float ring1 = sin(carDist * 9.5 - uTime * 10.5);
      float ring2 = 0.45 * sin(carDist * 17.0 - uTime * 14.5 + 1.2);
      vec2 dir = toCar / max(carDist, 0.05);
      rippleXY += dir * (ring1 + ring2) * wakeFade * 0.18;
    }

    vec3 N = normalize(vec3(rippleXY.x, 1.0, rippleXY.y));
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDir);

    // Schlick Fresnel for realistic water reflection vs murky transmission
    float NdotV = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = 0.08 + 0.92 * pow(1.0 - NdotV, 3.4);

    // Reflected environment: crisp cool sky + warm sunset horizon + overhanging dark canopy
    vec3 R = reflect(-V, N);
    float skyGrad = smoothstep(-0.02, 0.48, R.y);
    vec3 envSky = mix(uSkyHorizon, uSkyZenith, skyGrad);

    // Organic dappled canopy reflection silhouette
    float canopyNoise =
      0.5 + 0.30 * sin(vWorldPos.x * 0.32 + R.x * 3.8) * cos(vWorldPos.z * 0.28 + R.z * 3.8) +
      0.22 * sin(vWorldPos.x * 0.72 - vWorldPos.z * 0.56 + R.x * 5.0);
    float canopyMask = smoothstep(0.30, 0.74, canopyNoise) * (1.0 - smoothstep(0.28, 0.88, R.y));
    vec3 reflectionCol = mix(envSky, uCanopyColor, canopyMask * 0.65);

    // Golden-hour sun specular glint on ripples
    vec3 H = normalize(L + V);
    float specBroad = pow(max(dot(N, H), 0.0), 42.0) * 0.62;
    float specSharp = pow(max(dot(N, H), 0.0), 220.0) * 2.5;
    vec3 specular = uSunColor * (specBroad + specSharp);

    // Murky brownish-olive forest puddle absorption based on real water depth
    vec3 shallowTint = vec3(0.15, 0.12, 0.07);
    vec3 deepTint = vec3(0.055, 0.072, 0.048);
    float depthFactor = 1.0 - exp(-vDepth * 13.0);
    vec3 waterBody = mix(shallowTint, deepTint, depthFactor);

    vec3 color = mix(waterBody, reflectionCol, clamp(fresnel * 1.25, 0.22, 0.94)) + specular;

    // Apply matching atmospheric golden-hour fog
    float fogFactor = smoothstep(uFogNear, uFogFar, vFogDepth);
    color = mix(color, uFogColor, fogFactor);

    float alpha = edgeAlpha * mix(0.58, 0.94, max(depthFactor, fresnel));
    gl_FragColor = vec4(color, alpha);
  }
`;

function buildPuddleGeometry(p: PuddleDef): THREE.BufferGeometry {
  const rings = 14;
  const segs = 40;
  const vertCount = 1 + rings * segs;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const depths = new Float32Array(vertCount);

  const cosR = Math.cos(p.rotation);
  const sinR = Math.sin(p.rotation);

  // Center vertex
  positions[0] = p.x;
  positions[1] = p.waterY;
  positions[2] = p.z;
  uvs[0] = 0.5;
  uvs[1] = 0.5;
  depths[0] = Math.max(0, p.waterY - getTerrainHeight(p.x, p.z));

  let ptr = 1;
  for (let r = 1; r <= rings; r++) {
    const frac = (r / rings) * 1.24; // extend slightly past nominal shoreline; depth shader clips softly
    for (let s = 0; s < segs; s++) {
      const ang = (s / segs) * Math.PI * 2;
      const wave =
        1.0 +
        0.16 * Math.sin(ang * 3 + p.seed * 2.1) +
        0.10 * Math.cos(ang * 5 - p.seed * 3.7) +
        0.06 * Math.sin(ang * 7 + p.seed);
      const lx = Math.cos(ang) * p.rx * frac * wave;
      const lz = Math.sin(ang) * p.rz * frac * wave;
      const wx = p.x + lx * cosR - lz * sinR;
      const wz = p.z + lx * sinR + lz * cosR;

      positions[ptr * 3] = wx;
      positions[ptr * 3 + 1] = p.waterY;
      positions[ptr * 3 + 2] = wz;

      uvs[ptr * 2] = 0.5 + (lx / (p.rx * 2.5));
      uvs[ptr * 2 + 1] = 0.5 + (lz / (p.rz * 2.5));

      const groundY = getTerrainHeight(wx, wz);
      depths[ptr] = p.waterY - groundY;
      ptr++;
    }
  }

  const indices: number[] = [];
  // Inner fan
  for (let s = 0; s < segs; s++) {
    const next = (s + 1) % segs;
    indices.push(0, 1 + next, 1 + s);
  }
  // Concentric rings
  for (let r = 1; r < rings; r++) {
    const innerStart = 1 + (r - 1) * segs;
    const outerStart = 1 + r * segs;
    for (let s = 0; s < segs; s++) {
      const next = (s + 1) % segs;
      const i0 = innerStart + s;
      const i1 = innerStart + next;
      const o0 = outerStart + s;
      const o1 = outerStart + next;
      indices.push(i0, i1, o0, i1, o1, o0);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geom.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geom.setAttribute("aDepth", new THREE.BufferAttribute(depths, 1));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

export function WaterPuddles() {
  const phase = useGameStore((s) => s.phase);
  const quality = useGameStore((s) => s.settings.graphicsQuality);
  const preset = QUALITY_PRESETS[quality];
  const waterNormal = useTexture("/assets/textures/water/water_normal.png");
  const simTimeRef = useRef(0);

  useEffect(() => {
    waterNormal.colorSpace = THREE.NoColorSpace;
    waterNormal.wrapS = THREE.RepeatWrapping;
    waterNormal.wrapT = THREE.RepeatWrapping;
    waterNormal.anisotropy = preset.maxAnisotropy;
    waterNormal.needsUpdate = true;
  }, [waterNormal, preset.maxAnisotropy]);

  const geometries = useMemo(() => PUDDLES.map((p) => buildPuddleGeometry(p)), []);

  const material = useMemo(() => {
    return new THREE.ShaderMaterial({
      vertexShader: WATER_VERTEX_SHADER,
      fragmentShader: WATER_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uNormalMap: { value: waterNormal },
        uTime: { value: 0 },
        uSunDir: { value: new THREE.Vector3(-0.62, 0.29, -0.73).normalize() },
        uSunColor: { value: new THREE.Color("#ffbe6b") },
        uSkyZenith: { value: new THREE.Color("#4e6d8c") },
        uSkyHorizon: { value: new THREE.Color("#e8a869") },
        uCanopyColor: { value: new THREE.Color("#1d2e17") },
        uFogColor: { value: new THREE.Color("#c9986b") },
        uFogNear: { value: preset.fogNear },
        uFogFar: { value: preset.fogFar },
        uVehiclePos: { value: new THREE.Vector3(0, 0, 0) },
        uVehicleSpeed: { value: 0 },
      },
    });
  }, [waterNormal, preset.fogNear, preset.fogFar]);

  useEffect(() => {
    return () => {
      geometries.forEach((g) => g.dispose());
      material.dispose();
    };
  }, [geometries, material]);

  useFrame((_, delta) => {
    if (phase === "paused") return;
    simTimeRef.current += Math.min(delta, 0.05);
    material.uniforms.uTime.value = simTimeRef.current;
    material.uniforms.uVehiclePos.value.set(
      vehicleTelemetry.x,
      vehicleTelemetry.y,
      vehicleTelemetry.z
    );
    material.uniforms.uVehicleSpeed.value = Math.abs(vehicleTelemetry.forwardSpeedMs);
  });

  return (
    <group name="water-puddles">
      {geometries.map((geom, idx) => (
        <mesh
          key={PUDDLES[idx].id}
          geometry={geom}
          material={material}
          renderOrder={2}
        />
      ))}
    </group>
  );
}
