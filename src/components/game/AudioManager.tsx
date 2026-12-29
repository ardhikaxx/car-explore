"use client";

import { useEffect } from "react";
import { useFrame } from "@react-three/fiber";
import { audioEngine } from "@/src/systems/audioEngine";
import { useGameStore, vehicleTelemetry } from "@/src/systems/gameStore";

/**
 * Bridges Web Audio procedural engine & forest ambience with the R3F render loop.
 * Unlocks AudioContext only after explicit user interaction (compliant with browser autoplay rules).
 */
export function AudioManager() {
  const audioUnlocked = useGameStore((s) => s.audioUnlocked);

  useEffect(() => {
    if (audioUnlocked) {
      audioEngine.unlock();
    }
  }, [audioUnlocked]);

  useEffect(() => {
    return () => {
      audioEngine.dispose();
    };
  }, []);

  useFrame((_, delta) => {
    const state = useGameStore.getState();
    audioEngine.update(Math.min(delta, 0.05), state.phase, state.settings, vehicleTelemetry);
  });

  return null;
}
