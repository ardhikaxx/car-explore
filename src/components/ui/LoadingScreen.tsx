"use client";

import { AlertTriangle, RotateCcw } from "lucide-react";
import { useGameStore } from "@/src/systems/gameStore";

interface LoadingScreenProps {
  progress: number;
  label: string;
}

export function LoadingScreen({ progress, label }: LoadingScreenProps) {
  const phase = useGameStore((s) => s.phase);
  const assetsReady = useGameStore((s) => s.assetsReady);
  const assetError = useGameStore((s) => s.assetError);

  if (phase !== "loading" && assetsReady) return null;

  const clamped = Math.max(0, Math.min(100, Math.round(progress)));

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col justify-between bg-[#0b0f0c] px-8 py-10 text-[#f3efe6] transition-opacity duration-500 sm:px-14 sm:py-12"
      role="status"
      aria-live="polite"
    >
      {/* Subtle golden-hour atmospheric radial glow */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse 68% 54% at 75% 32%, rgba(232,168,76,0.16) 0%, rgba(26,38,24,0.22) 48%, rgba(11,15,12,0.96) 100%)",
        }}
      />

      <div className="relative z-10">
        <p className="text-xs font-medium tracking-[0.22em] text-[#9da699]">
          OFF-ROAD DRIVING SIMULATION
        </p>
        <h1 className="font-display mt-2 text-5xl font-bold tracking-[0.06em] text-[#f3efe6] sm:text-6xl">
          CAR SIMULATOR
        </h1>
      </div>

      <div className="relative z-10 max-w-xl">
        {assetError && (
          <div className="mb-6 flex items-start gap-3 rounded-lg border border-[#e05242]/45 bg-[#2a1412]/80 px-4 py-3 text-sm text-[#f7c5be]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#e05242]" />
            <div className="flex-1">
              <p className="font-medium text-[#f3efe6]">Asset warning</p>
              <p className="mt-0.5 text-xs text-[#dfb3ad]">{assetError}</p>
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-1.5 rounded bg-[#e05242]/20 px-2.5 py-1 text-xs font-medium text-[#f3efe6] hover:bg-[#e05242]/35"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Retry
            </button>
          </div>
        )}

        <div className="flex items-baseline justify-between gap-4">
          <span className="truncate text-sm text-[#b9c0b5]">{label}</span>
          <span className="font-display text-2xl font-semibold tabular-nums text-[#e8a84c]">
            {clamped}%
          </span>
        </div>

        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[#1e2620]">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#c47d2b] via-[#e8a84c] to-[#f8d08b] transition-all duration-200 ease-out"
            style={{ width: `${clamped}%` }}
          />
        </div>

        <p className="mt-4 text-xs text-[#7d8779]">
          Loading UK MRZR vehicle geometry, 6-layer forest terrain PBR maps, golden-hour sky lighting, and Rapier physics world.
        </p>
      </div>
    </div>
  );
}
