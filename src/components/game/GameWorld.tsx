"use client";

import { useCallback, useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Physics } from "@react-three/rapier";
import { Bloom, EffectComposer, Vignette } from "@react-three/postprocessing";
import { QUALITY_PRESETS, useGameStore } from "@/src/systems/gameStore";
import { ForestEnvironment } from "@/src/components/game/ForestEnvironment";
import { Terrain } from "@/src/components/game/Terrain";
import { ForestRoad } from "@/src/components/game/ForestRoad";
import { WaterPuddles } from "@/src/components/game/WaterPuddles";
import { TreeSystem } from "@/src/components/game/TreeSystem";
import { RockSystem } from "@/src/components/game/RockSystem";
import { VehiclePhysics } from "@/src/components/game/VehiclePhysics";
import { FollowCamera } from "@/src/components/game/FollowCamera";
import { ParticleEffects } from "@/src/components/game/ParticleEffects";
import { AudioManager } from "@/src/components/game/AudioManager";

function FpsTracker() {
  const setFps = useGameStore((s) => s.setFps);
  const frames = useRef(0);
  const elapsed = useRef(0);

  useFrame((_, delta) => {
    frames.current++;
    elapsed.current += delta;
    if (elapsed.current >= 0.5) {
      setFps(Math.round(frames.current / elapsed.current));
      frames.current = 0;
      elapsed.current = 0;
    }
  });

  return null;
}

export function GameWorld({ onTerrainReady }: { onTerrainReady: () => void }) {
  const phase = useGameStore((s) => s.phase);
  const graphicsQuality = useGameStore((s) => s.settings.graphicsQuality);
  const preset = QUALITY_PRESETS[graphicsQuality];
  const physicsPaused = phase === "paused";

  const handleTerrainReady = useCallback(() => {
    onTerrainReady();
  }, [onTerrainReady]);

  // Signal that Suspense children mounted cleanly
  useEffect(() => {
    useGameStore.getState().setAssetError(null);
  }, []);

  return (
    <>
      <ForestEnvironment />

      <Physics gravity={[0, -9.81, 0]} paused={physicsPaused} timeStep={1 / 60}>
        <Terrain onReady={handleTerrainReady} />
        <ForestRoad />
        <WaterPuddles />
        <TreeSystem />
        <RockSystem />
        <VehiclePhysics />
        <FollowCamera />
      </Physics>

      <ParticleEffects />
      <AudioManager />
      <FpsTracker />

      {preset.postProcessing && (
        <EffectComposer multisampling={0}>
          <Bloom
            intensity={0.28}
            luminanceThreshold={1.08}
            luminanceSmoothing={0.25}
            mipmapBlur
          />
          <Vignette eskil={false} offset={0.24} darkness={0.38} />
        </EffectComposer>
      )}
    </>
  );
}
