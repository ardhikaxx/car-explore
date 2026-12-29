"use client";

import React, { Component, Suspense, useCallback, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { Canvas } from "@react-three/fiber";
import { useProgress } from "@react-three/drei";
import { QUALITY_PRESETS, useGameStore } from "@/src/systems/gameStore";
import { inputManager } from "@/src/systems/inputManager";
import { audioEngine } from "@/src/systems/audioEngine";
import { GameWorld } from "@/src/components/game/GameWorld";

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class SceneErrorBoundary extends Component<
  { children: React.ReactNode; onError: (msg: string) => void },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: "" };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || "Failed to initialize 3D WebGL engine or load game assets.",
    };
  }

  componentDidCatch(error: Error) {
    this.props.onError(error?.message || "3D rendering error");
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#0d110f] px-6 text-center text-[#f3efe6]">
          <div className="max-w-md rounded-xl border border-[#e8a84c]/30 bg-[#141a16]/95 p-7 shadow-2xl">
            <h2 className="font-display text-3xl font-bold tracking-wide text-[#e8a84c]">
              RENDERER INITIALIZATION ERROR
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-[#b9c0b5]">
              {this.state.message}
            </p>
            <p className="mt-2 text-xs text-[#8a9387]">
              Ensure WebGL2 hardware acceleration is enabled in your browser and the UK_MRZR.glb model is accessible.
            </p>
            <button
              onClick={() => window.location.reload()}
              className="mt-6 rounded-md bg-[#e8a84c] px-5 py-2.5 text-sm font-semibold text-[#0d110f] transition hover:bg-[#f5c06f]"
            >
              Reload Simulator
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

/**
 * Monitors Drei LoadingManager progress + Terrain texture array compilation
 * so the player only enters Main Menu once all critical assets are ready.
 */
function AssetLoadWatcher({
  terrainReady,
  onProgressChange,
}: {
  terrainReady: boolean;
  onProgressChange: (pct: number, item: string) => void;
}) {
  const { active, progress, item, errors } = useProgress();
  const setAssetsReady = useGameStore((s) => s.setAssetsReady);
  const setAssetError = useGameStore((s) => s.setAssetError);
  const readyMarked = useRef(false);

  useEffect(() => {
    if (errors.length > 0) {
      setAssetError(`Some assets failed to load: ${errors[0]}`);
    }
  }, [errors, setAssetError]);

  useEffect(() => {
    // Combine Drei asset progress (80%) + Terrain PBR array packing (20%)
    const dreiPct = active ? progress : 100;
    const totalPct = Math.round(dreiPct * 0.8 + (terrainReady ? 20 : 0));
    const label = !terrainReady
      ? "Compiling 6-layer forest terrain PBR shaders"
      : item
      ? item.split("/").pop() || "Loading assets"
      : "Preparing golden-hour forest";
    onProgressChange(totalPct, label);

    if (!active && terrainReady && !readyMarked.current) {
      readyMarked.current = true;
      // Short grace delay for first GPU shader upload so model appears without flicker
      const timer = window.setTimeout(() => {
        setAssetsReady(true);
      }, 280);
      return () => window.clearTimeout(timer);
    }
  }, [active, progress, item, terrainReady, onProgressChange, setAssetsReady]);

  return null;
}

export function GameCanvas({
  onLoadingProgress,
}: {
  onLoadingProgress: (pct: number, label: string) => void;
}) {
  const graphicsQuality = useGameStore((s) => s.settings.graphicsQuality);
  const preset = QUALITY_PRESETS[graphicsQuality];
  const hydrateSettings = useGameStore((s) => s.hydrateSettings);
  const setAssetError = useGameStore((s) => s.setAssetError);

  const [terrainReady, setTerrainReady] = useState(false);

  // Hydrate persisted localStorage settings once on mount
  useEffect(() => {
    hydrateSettings();
  }, [hydrateSettings]);

  // Install global keyboard & gamepad controls
  useEffect(() => {
    inputManager.install();
    inputManager.setCallbacks({
      onReset: () => {
        if (useGameStore.getState().phase === "playing") {
          useGameStore.getState().requestReset("nearest");
        }
      },
      onCycleCamera: () => {
        if (useGameStore.getState().phase === "playing") {
          useGameStore.getState().cycleCameraMode();
        }
      },
      onToggleFirstPerson: () => {
        if (useGameStore.getState().phase === "playing") {
          useGameStore.getState().toggleFirstPerson();
        }
      },
      onTogglePause: () => {
        const st = useGameStore.getState();
        if (st.phase === "playing") {
          st.pauseGame();
        } else if (st.phase === "paused") {
          if (st.settingsOpen) st.closeSettings();
          else st.resumeGame();
        } else if (st.phase === "menu" && st.settingsOpen) {
          st.closeSettings();
        }
      },
      onUserInteract: () => {
        const st = useGameStore.getState();
        if (!st.audioUnlocked) {
          st.setAudioUnlocked(true);
        }
        audioEngine.unlock();
      },
    });
    return () => {
      inputManager.uninstall();
    };
  }, []);

  const handleTerrainReady = useCallback(() => {
    setTerrainReady(true);
  }, []);

  const handleError = useCallback(
    (msg: string) => {
      setAssetError(msg);
    },
    [setAssetError]
  );

  return (
    <SceneErrorBoundary onError={handleError}>
      <div className="fixed inset-0 h-full w-full overflow-hidden bg-[#121611] select-none">
        <AssetLoadWatcher
          terrainReady={terrainReady}
          onProgressChange={onLoadingProgress}
        />

        <Canvas
          shadows="soft"
          dpr={preset.dpr}
          camera={{ fov: 54, near: 0.25, far: 360, position: [5, 4, 8] }}
          gl={{
            antialias: preset.antialias,
            powerPreference: "high-performance",
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: 1.06,
            outputColorSpace: THREE.SRGBColorSpace,
          }}
          onContextMenu={(e) => e.preventDefault()}
        >
          <Suspense fallback={null}>
            <GameWorld onTerrainReady={handleTerrainReady} />
          </Suspense>
        </Canvas>
      </div>
    </SceneErrorBoundary>
  );
}
