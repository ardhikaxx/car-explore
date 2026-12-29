"use client";

import { useEffect, useState } from "react";
import {
  Camera,
  Eye,
  Home,
  Pause,
  RotateCcw,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useGameStore, vehicleTelemetry } from "@/src/systems/gameStore";
import { audioEngine } from "@/src/systems/audioEngine";
import { Speedometer } from "@/src/components/ui/Speedometer";
import { Minimap } from "@/src/components/ui/Minimap";
import { MobileControls } from "@/src/components/ui/MobileControls";

const CAMERA_LABEL: Record<string, string> = {
  chase: "CHASE",
  far: "WIDE",
  cinematic: "CINEMA",
  cockpit: "1ST PERSON (POV)",
  hood: "HOOD",
};

export function GameHUD() {
  const phase = useGameStore((s) => s.phase);
  const settings = useGameStore((s) => s.settings);
  const fps = useGameStore((s) => s.fps);
  const pauseGame = useGameStore((s) => s.pauseGame);
  const openSettings = useGameStore((s) => s.openSettings);
  const toggleMute = useGameStore((s) => s.toggleMute);
  const cycleCameraMode = useGameStore((s) => s.cycleCameraMode);
  const toggleFirstPerson = useGameStore((s) => s.toggleFirstPerson);
  const requestReset = useGameStore((s) => s.requestReset);
  const returnToMenu = useGameStore((s) => s.returnToMenu);

  const [flippedAlert, setFlippedAlert] = useState(false);

  useEffect(() => {
    if (phase !== "playing") return;
    const id = window.setInterval(() => {
      setFlippedAlert(vehicleTelemetry.upsideDownTime > 0.7);
    }, 250);
    return () => window.clearInterval(id);
  }, [phase]);

  if (phase !== "playing") return null;

  const iconBtn =
    "flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#f3efe6]/15 bg-[#0e1210]/70 px-2.5 text-xs font-medium text-[#e2ddd2] backdrop-blur-md transition hover:border-[#e8a84c]/55 hover:text-[#f3efe6]";

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-4 text-[#f3efe6] sm:p-6">
      {/* Top Row: Minimap (Left) & Minimal Controls Toolbar (Right) */}
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col items-start gap-2">
          <Minimap />
          <div className="flex items-center gap-2 rounded-md border border-[#f3efe6]/12 bg-[#0e1210]/65 px-2.5 py-1 text-[10px] font-semibold tracking-[0.16em] text-[#b9c0b5] backdrop-blur-md">
            <Camera className="h-3 w-3 text-[#e8a84c]" />
            <span>{CAMERA_LABEL[settings.cameraMode] ?? "CHASE"}</span>
            {settings.showFps && (
              <>
                <span className="text-[#f3efe6]/25">|</span>
                <span className="font-mono tabular-nums text-[#e8a84c]">{fps} FPS</span>
              </>
            )}
          </div>
        </div>

        {/* Action Icons (Pause, Audio, Camera, Reset, Settings, Menu) */}
        <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={toggleFirstPerson}
            className={`${iconBtn} ${
              settings.cameraMode === "cockpit"
                ? "border-[#e8a84c] bg-[#e8a84c]/22 text-[#f5c77a]"
                : ""
            }`}
            title="Toggle First-Person Driver POV (V)"
          >
            <Eye className="h-4 w-4 text-[#e8a84c]" />
            <span className="hidden md:inline">POV</span>
          </button>

          <button
            type="button"
            onClick={cycleCameraMode}
            className={iconBtn}
            title="Cycle Camera Mode (C)"
          >
            <Camera className="h-4 w-4 text-[#e8a84c]" />
            <span className="hidden md:inline">Cam</span>
          </button>

          <button
            type="button"
            onClick={() => requestReset("nearest")}
            className={iconBtn}
            title="Reset Vehicle on Trail (R)"
          >
            <RotateCcw className="h-4 w-4" />
            <span className="hidden md:inline">Reset</span>
          </button>

          <button
            type="button"
            onClick={() => {
              audioEngine.unlock();
              useGameStore.getState().setAudioUnlocked(true);
              toggleMute();
            }}
            className={iconBtn}
            title={settings.muted ? "Unmute Audio" : "Mute Audio"}
            aria-label={settings.muted ? "Unmute Audio" : "Mute Audio"}
          >
            {settings.muted ? (
              <VolumeX className="h-4 w-4 text-[#e05242]" />
            ) : (
              <Volume2 className="h-4 w-4 text-[#e8a84c]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              pauseGame();
              openSettings();
            }}
            className={iconBtn}
            title="Graphics & Audio Settings"
            aria-label="Settings"
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={pauseGame}
            className={iconBtn}
            title="Pause Simulation (Esc)"
            aria-label="Pause"
          >
            <Pause className="h-4 w-4 text-[#e8a84c]" />
            <span className="hidden sm:inline">Pause</span>
          </button>

          <button
            type="button"
            onClick={returnToMenu}
            className={iconBtn}
            title="Return to Main Menu"
            aria-label="Main Menu"
          >
            <Home className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Center Alert if Vehicle Flips */}
      {flippedAlert && (
        <div className="mx-auto rounded-lg border border-[#e8a84c]/45 bg-[#0e1210]/85 px-4 py-2 text-xs font-medium text-[#f5c77a] backdrop-blur-md">
          Vehicle overturned — press <kbd className="mx-1 rounded bg-[#f3efe6]/15 px-1.5 py-0.5 font-mono">R</kbd> to recover immediately (auto-recovering…)
        </div>
      )}

      {/* Bottom Row: Subtle Desktop Key Hints (Left) & Speedometer Pod (Right) */}
      <div className="flex items-end justify-between gap-4">
        <div className="hidden items-center gap-3 rounded-lg border border-[#f3efe6]/10 bg-[#0e1210]/55 px-3.5 py-2 text-[11px] text-[#aeb6aa] backdrop-blur-sm lg:ml-14 lg:flex">
          <span>
            <kbd className="font-mono font-semibold text-[#e8a84c]">WASD</kbd> Drive
          </span>
          <span className="text-[#f3efe6]/20">/</span>
          <span>
            <kbd className="font-mono font-semibold text-[#e8a84c]">Space</kbd> Handbrake
          </span>
          <span className="text-[#f3efe6]/20">/</span>
          <span>
            <kbd className="font-mono font-semibold text-[#e8a84c]">V</kbd> 1st Person
          </span>
          <span className="text-[#f3efe6]/20">/</span>
          <span>
            <kbd className="font-mono font-semibold text-[#e8a84c]">C</kbd> Camera
          </span>
          <span className="text-[#f3efe6]/20">/</span>
          <span>
            <kbd className="font-mono font-semibold text-[#e8a84c]">R</kbd> Reset
          </span>
          <span className="text-[#f3efe6]/20">/</span>
          <span>
            <kbd className="font-mono font-semibold text-[#e8a84c]">Drag &amp; Scroll</kbd> View
          </span>
        </div>

        <div className="ml-auto">
          <Speedometer />
        </div>
      </div>

      <MobileControls />
    </div>
  );
}
