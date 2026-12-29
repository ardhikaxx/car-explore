"use client";

import { Home, Play, RotateCcw, SlidersHorizontal } from "lucide-react";
import { useGameStore } from "@/src/systems/gameStore";

export function PauseMenu() {
  const phase = useGameStore((s) => s.phase);
  const settingsOpen = useGameStore((s) => s.settingsOpen);
  const resumeGame = useGameStore((s) => s.resumeGame);
  const requestReset = useGameStore((s) => s.requestReset);
  const openSettings = useGameStore((s) => s.openSettings);
  const returnToMenu = useGameStore((s) => s.returnToMenu);

  if (phase !== "paused" || settingsOpen) return null;

  const handleRestart = () => {
    requestReset("start");
    resumeGame();
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#090d0a]/62 p-6 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Game Paused"
    >
      <div className="w-full max-w-sm rounded-2xl border border-[#f3efe6]/16 bg-[#101612]/92 p-7 text-[#f3efe6] shadow-[0_24px_60px_rgba(0,0,0,0.65)]">
        <p className="text-[11px] font-semibold tracking-[0.2em] text-[#9da699]">
          SIMULATION PAUSED
        </p>
        <h2 className="font-display mt-1 text-4xl font-bold tracking-[0.06em] text-[#f3efe6]">
          CAR SIMULATOR
        </h2>

        <div className="mt-7 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={resumeGame}
            className="flex w-full cursor-pointer items-center justify-center gap-2.5 rounded-lg bg-[#e8a84c] px-5 py-3 text-sm font-bold tracking-[0.1em] text-[#0d110f] transition hover:bg-[#f5be6b]"
          >
            <Play className="h-4 w-4 fill-current" />
            RESUME
          </button>

          <button
            type="button"
            onClick={handleRestart}
            className="flex w-full cursor-pointer items-center justify-center gap-2.5 rounded-lg border border-[#f3efe6]/16 bg-[#18201a] px-5 py-3 text-sm font-semibold tracking-[0.08em] text-[#f3efe6] transition hover:border-[#e8a84c]/55 hover:bg-[#1f2921]"
          >
            <RotateCcw className="h-4 w-4 text-[#e8a84c]" />
            RESTART TRAIL
          </button>

          <button
            type="button"
            onClick={openSettings}
            className="flex w-full cursor-pointer items-center justify-center gap-2.5 rounded-lg border border-[#f3efe6]/16 bg-[#18201a] px-5 py-3 text-sm font-semibold tracking-[0.08em] text-[#f3efe6] transition hover:border-[#e8a84c]/55 hover:bg-[#1f2921]"
          >
            <SlidersHorizontal className="h-4 w-4 text-[#e8a84c]" />
            SETTINGS
          </button>

          <button
            type="button"
            onClick={returnToMenu}
            className="mt-1 flex w-full cursor-pointer items-center justify-center gap-2.5 rounded-lg border border-[#f3efe6]/12 bg-transparent px-5 py-2.5 text-sm font-medium text-[#b9c0b5] transition hover:border-[#f3efe6]/28 hover:text-[#f3efe6]"
          >
            <Home className="h-4 w-4" />
            MAIN MENU
          </button>
        </div>
      </div>
    </div>
  );
}
