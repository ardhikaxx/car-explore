"use client";

import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { useTexture } from "@react-three/drei";
import { QUALITY_PRESETS, useGameStore, vehicleTelemetry } from "@/src/systems/gameStore";

const MAX_DUST = 180;
const MAX_SPLASH = 140;

interface Particle {
  alive: boolean;
  age: number;
  life: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  sizeStart: number;
  sizeEnd: number;
  r: number;
  g: number;
  b: number;
}

function createPool(count: number): Particle[] {
  return Array.from({ length: count }, () => ({
    alive: false,
    age: 0,
    life: 1,
    x: 0,
    y: -100,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    sizeStart: 0.2,
    sizeEnd: 1.0,
    r: 1,
    g: 1,
    b: 1,
  }));
}

export function ParticleEffects() {
  const { camera } = useThree();
  const phase = useGameStore((s) => s.phase);
  const quality = useGameStore((s) => s.settings.graphicsQuality);
  const budget = QUALITY_PRESETS[quality].particleBudget;

  const [dustTex, splashTex] = useTexture([
    "/assets/textures/particles/soft_dust.png",
    "/assets/textures/particles/water_splash.png",
  ]);

  useEffect(() => {
    dustTex.colorSpace = THREE.SRGBColorSpace;
    splashTex.colorSpace = THREE.SRGBColorSpace;
  }, [dustTex, splashTex]);

  const dustMeshRef = useRef<THREE.InstancedMesh>(null);
  const splashMeshRef = useRef<THREE.InstancedMesh>(null);

  const dustPool = useMemo(() => createPool(MAX_DUST), []);
  const splashPool = useMemo(() => createPool(MAX_SPLASH), []);
  const dustCursor = useRef(0);
  const splashCursor = useRef(0);
  const emitAccum = useRef(0);

  const { planeGeom, dustMat, splashMat } = useMemo(() => {
    const geom = new THREE.PlaneGeometry(1, 1);
    const dMat = new THREE.MeshBasicMaterial({
      map: dustTex,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const sMat = new THREE.MeshBasicMaterial({
      map: splashTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    return { planeGeom: geom, dustMat: dMat, splashMat: sMat };
  }, [dustTex, splashTex]);

  useEffect(() => {
    return () => {
      planeGeom.dispose();
      dustMat.dispose();
      splashMat.dispose();
    };
  }, [planeGeom, dustMat, splashMat]);

  const dummy = useMemo(() => new THREE.Object3D(), []);
  const color = useMemo(() => new THREE.Color(), []);

  const spawnDust = (
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    r: number,
    g: number,
    b: number,
    sizeStart: number,
    sizeEnd: number,
    life: number
  ) => {
    const p = dustPool[dustCursor.current];
    dustCursor.current = (dustCursor.current + 1) % MAX_DUST;
    p.alive = true;
    p.age = 0;
    p.life = life;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.sizeStart = sizeStart;
    p.sizeEnd = sizeEnd;
    p.r = r;
    p.g = g;
    p.b = b;
  };

  const spawnSplash = (
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    r: number,
    g: number,
    b: number,
    sizeStart: number,
    sizeEnd: number,
    life: number
  ) => {
    const p = splashPool[splashCursor.current];
    splashCursor.current = (splashCursor.current + 1) % MAX_SPLASH;
    p.alive = true;
    p.age = 0;
    p.life = life;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.sizeStart = sizeStart;
    p.sizeEnd = sizeEnd;
    p.r = r;
    p.g = g;
    p.b = b;
  };

  useFrame((_, delta) => {
    if (phase === "paused") return;
    const dt = Math.min(delta, 0.05);

    const speed = Math.abs(vehicleTelemetry.forwardSpeedMs);
    const speedKmh = vehicleTelemetry.speedKmh;

    // Emit surface-specific particles from each grounded wheel
    if (phase === "playing" && speedKmh > 3.5) {
      emitAccum.current += dt * (18 + speed * 2.2) * budget;
      while (emitAccum.current >= 1.0) {
        emitAccum.current -= 1.0;

        for (let i = 0; i < 4; i++) {
          const w = vehicleTelemetry.wheels[i];
          if (!w.grounded) continue;

          // Emit more strongly from rear drive wheels & high-slip wheels
          const slipBoost = w.slip * 1.4;
          const chance = (i >= 2 ? 0.55 : 0.25) + slipBoost * 0.45;
          if (Math.random() > chance) continue;

          const jitterX = (Math.random() - 0.5) * 0.28;
          const jitterZ = (Math.random() - 0.5) * 0.28;

          if (w.surface === "water" || vehicleTelemetry.inWater) {
            // Crisp muddy-white sunlit water splash spray fanning outward from tires!
            const sideSign = i % 2 === 0 ? -1 : 1;
            const spraySpeed = 1.6 + speed * 0.34;
            spawnSplash(
              w.worldX + jitterX,
              w.worldY + 0.14,
              w.worldZ + jitterZ,
              -vehicleTelemetry.vx * 0.18 + sideSign * (0.9 + Math.random() * 1.4) + (Math.random() - 0.5) * 1.1,
              1.6 + Math.random() * spraySpeed * 0.65,
              -vehicleTelemetry.vz * 0.18 + (Math.random() - 0.5) * 1.2,
              0.84,
              0.80,
              0.70,
              0.24,
              0.82 + speed * 0.03,
              0.42 + Math.random() * 0.28
            );
            // Companion light mud mist
            if (Math.random() < 0.45) {
              spawnDust(
                w.worldX,
                w.worldY + 0.12,
                w.worldZ,
                (Math.random() - 0.5) * 1.2,
                1.0 + Math.random() * 1.0,
                (Math.random() - 0.5) * 1.2,
                0.42,
                0.33,
                0.22,
                0.3,
                1.05,
                0.55
              );
            }
          } else if (w.surface === "mud") {
            // Dark wet mud clumps kicked up behind spinning wheels
            spawnSplash(
              w.worldX + jitterX,
              w.worldY + 0.10,
              w.worldZ + jitterZ,
              -vehicleTelemetry.vx * 0.24 + (Math.random() - 0.5) * 1.5,
              1.2 + Math.random() * (0.8 + speed * 0.16),
              -vehicleTelemetry.vz * 0.24 + (Math.random() - 0.5) * 1.5,
              0.30,
              0.22,
              0.14,
              0.16,
              0.42,
              0.48 + Math.random() * 0.25
            );
          } else if (speedKmh > 10 || w.slip > 0.35) {
            // Warm golden sunlit dry dirt / gravel / brake dust plume
            const isGravel = w.surface === "gravel";
            const r = isGravel ? 0.68 : 0.76;
            const g = isGravel ? 0.62 : 0.62;
            const b = isGravel ? 0.52 : 0.44;
            const puffScale = 0.38 + Math.min(1.0, speed * 0.04 + w.slip * 0.5);
            spawnDust(
              w.worldX + jitterX,
              w.worldY + 0.15,
              w.worldZ + jitterZ,
              -vehicleTelemetry.vx * 0.12 + (Math.random() - 0.5) * 0.85,
              0.55 + Math.random() * 0.85 + w.slip * 0.5,
              -vehicleTelemetry.vz * 0.12 + (Math.random() - 0.5) * 0.85,
              r,
              g,
              b,
              0.28 * puffScale,
              1.65 * puffScale,
              0.72 + Math.random() * 0.55
            );
          }
        }
      }
    }

    // Update & billboard Dust InstancedMesh
    const updatePool = (
      pool: Particle[],
      mesh: THREE.InstancedMesh | null,
      gravity: number,
      drag: number
    ) => {
      if (!mesh) return;
      for (let i = 0; i < pool.length; i++) {
        const p = pool[i];
        if (!p.alive) {
          dummy.position.set(0, -200, 0);
          dummy.scale.setScalar(0.001);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
          continue;
        }
        p.age += dt;
        if (p.age >= p.life) {
          p.alive = false;
          dummy.position.set(0, -200, 0);
          dummy.scale.setScalar(0.001);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
          continue;
        }
        const t = p.age / p.life;
        p.vy -= gravity * dt;
        p.vx *= 1 - drag * dt;
        p.vz *= 1 - drag * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;

        // Fade size smoothly down at end of life
        const fade = Math.sin(Math.min(1, t) * Math.PI);
        const size = THREE.MathUtils.lerp(p.sizeStart, p.sizeEnd, t) * (0.4 + 0.6 * fade);
        dummy.position.set(p.x, p.y, p.z);
        dummy.quaternion.copy(camera.quaternion);
        dummy.scale.setScalar(Math.max(0.01, size));
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);

        const bright = 0.65 + 0.35 * (1 - t);
        color.setRGB(p.r * bright, p.g * bright, p.b * bright);
        mesh.setColorAt(i, color);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    };

    updatePool(dustPool, dustMeshRef.current, -0.35, 1.8); // Dust drifts softly upward & slows
    updatePool(splashPool, splashMeshRef.current, 8.2, 0.9); // Water/mud droplets arc with gravity!
  });

  return (
    <group name="particle-effects">
      <instancedMesh
        ref={dustMeshRef}
        args={[planeGeom, dustMat, MAX_DUST]}
        frustumCulled={false}
        renderOrder={4}
      />
      <instancedMesh
        ref={splashMeshRef}
        args={[planeGeom, splashMat, MAX_SPLASH]}
        frustumCulled={false}
        renderOrder={5}
      />
    </group>
  );
}
