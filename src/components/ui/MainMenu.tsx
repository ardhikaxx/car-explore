"use client";

import { Play, SlidersHorizontal, Volume2, VolumeX } from "lucide-react";
import { useGameStore } from "@/src/systems/gameStore";
import { audioEngine } from "@/src/systems/audioEngine";

const CONTROLS = [
  { key: "W A S D", desc: "Drive & Reverse" },
  { key: "Space", desc: "Handbrake" },
  { key: "V / C", desc: "1st Person POV & Camera" },
  { key: "R", desc: "Reset Vehicle" },
  { key: "Drag / Scroll", desc: "Look & Zoom" },
  { key: "Esc", desc: "Pause" },
];

export function MainMenu() {
  const phase = useGameStore((s) => s.phase);
  const assetsReady = useGameStore((s) => s.assetsReady);
  const settingsOpen = useGameStore((s) => s.settingsOpen);
  const muted = useGameStore((s) => s.settings.muted);
  const startGame = useGameStore((s) => s.startGame);
  const openSettings = useGameStore((s) => s.openSettings);
  const toggleMute = useGameStore((s) => s.toggleMute);

  if (phase !== "menu") return null;

  const handlePlay = () => {
    audioEngine.unlock();
    startGame();
  };

  const handleToggleAudio = () => {
    audioEngine.unlock();
    useGameStore.getState().setAudioUnlocked(true);
    toggleMute();
  };

  return (
    <div
      className={`fixed inset-0 z-30 flex flex-col justify-between p-6 text-[#f3efe6] transition-opacity duration-300 sm:p-10 md:p-14 ${
        settingsOpen ? "pointer-events-none opacity-25" : "opacity-100"
      }`}
    >
      {/* Left-weighted atmospheric gradient so the live 3D MRZR & forest remain crisp and unobstructed */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "linear-gradient(95deg, rgba(10,14,11,0.82) 0%, rgba(10,14,11,0.46) 38%, rgba(10,14,11,0.08) 68%, rgba(10,14,11,0.18) 100%)",
        }}
      />

      {/* Top Bar */}
      <div className="relative z-10 flex items-center justify-between">
        <div className="flex items-center gap-3 text-xs font-medium tracking-[0.18em] text-[#c7c2b6]">
          <span className="inline-block h-2 w-2 rounded-full bg-[#e8a84c]" />
          <span>UK MRZR · GOLDEN HOUR EXPEDITION</span>
        </div>

        <button
          type="button"
          onClick={handleToggleAudio}
          className="flex items-center gap-2 rounded-lg border border-[#f3efe6]/15 bg-[#0e1210]/65 px-3.5 py-2 text-xs font-medium text-[#e2ddd2] backdrop-blur-md transition hover:border-[#e8a84c]/50 hover:text-[#f3efe6]"
          aria-label={muted ? "Unmute Audio" : "Mute Audio"}
        >
          {muted ? <VolumeX className="h-4 w-4 text-[#e05242]" /> : <Volume2 className="h-4 w-4 text-[#e8a84c]" />}
          <span className="hidden sm:inline">{muted ? "Audio Muted" : "Audio On"}</span>
        </button>
      </div>

      {/* Main Title & Actions (Left Aligned — Hero 3D Vehicle Visible on Right) */}
      <div className="relative z-10 my-auto max-w-lg py-6">
        <h1 className="font-display text-6xl font-extrabold leading-[0.94] tracking-[0.04em] text-[#f3efe6] drop-shadow-[0_6px_28px_rgba(0,0,0,0.65)] sm:text-7xl md:text-8xl">
          CAR
          <br />
          SIMULATOR
        </h1>
        <p className="mt-4 max-w-md text-sm leading-relaxed text-[#cfd4ca] sm:text-base">
          Drive the British Army MRZR tactical off-road vehicle across winding tropical forest trails, muddy hollows, and sunlit puddle crossings.
        </p>

        <div className="mt-8 flex flex-wrap items-center gap-3.5">
          <button
            type="button"
            disabled={!assetsReady}
            onClick={handlePlay}
            className="inline-flex cursor-pointer items-center gap-2.5 rounded-lg bg-[#e8a84c] px-7 py-3.5 text-sm font-bold tracking-[0.12em] text-[#0d110f] shadow-[0_10px_30px_rgba(232,168,76,0.35)] transition hover:bg-[#f5be6b] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Play className="h-4 w-4 fill-current" />
            PLAY GAME
          </button>

          <button
            type="button"
            onClick={openSettings}
            className="inline-flex cursor-pointer items-center gap-2.5 rounded-lg border border-[#f3efe6]/22 bg-[#0e1210]/70 px-6 py-3.5 text-sm font-semibold tracking-[0.1em] text-[#f3efe6] backdrop-blur-md transition hover:border-[#e8a84c]/60 hover:bg-[#161d18]/85"
          >
            <SlidersHorizontal className="h-4 w-4 text-[#e8a84c]" />
            SETTINGS
          </button>
        </div>
      </div>

      {/* Compact Control Reference Strip */}
      <div className="relative z-10 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-[#f3efe6]/12 pt-4 text-xs text-[#b7beb3]">
        {CONTROLS.map((c) => (
          <div key={c.key} className="flex items-center gap-2">
            <kbd className="rounded border border-[#f3efe6]/20 bg-[#0e1210]/75 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#e8a84c]">
              {c.key}
            </kbd>
            <span>{c.desc}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
