"use client";

import { useCallback, useState } from "react";
import dynamic from "next/dynamic";
import { LoadingScreen } from "@/src/components/ui/LoadingScreen";
import { MainMenu } from "@/src/components/ui/MainMenu";
import { GameHUD } from "@/src/components/ui/GameHUD";
import { PauseMenu } from "@/src/components/ui/PauseMenu";
import { SettingsMenu } from "@/src/components/ui/SettingsMenu";

// Load Three.js / R3F / Rapier WASM strictly on the client to avoid SSR WebGL mismatches
const GameCanvas = dynamic(
  () => import("@/src/components/game/GameCanvas").then((mod) => mod.GameCanvas),
  { ssr: false }
);

export function CarSimulatorApp() {
  const [loadProgress, setLoadProgress] = useState(5);
  const [loadLabel, setLoadLabel] = useState("Initializing WebGL2 & Rapier physics engine");

  const handleLoadingProgress = useCallback((pct: number, label: string) => {
    setLoadProgress((prev) => (pct > prev ? pct : prev));
    setLoadLabel(label);
  }, []);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#0b0f0c]">
      <GameCanvas onLoadingProgress={handleLoadingProgress} />
      <LoadingScreen progress={loadProgress} label={loadLabel} />
      <MainMenu />
      <GameHUD />
      <PauseMenu />
      <SettingsMenu />
    </main>
  );
}
