"use client";

import { RotateCcw, X } from "lucide-react";
import { DEFAULT_SETTINGS, useGameStore } from "@/src/systems/gameStore";
import type { CameraMode, GraphicsQuality, ShadowQuality } from "@/src/types/game";

const QUALITY_LEVELS: GraphicsQuality[] = ["low", "medium", "high", "ultra"];
const SHADOW_LEVELS: { value: ShadowQuality; label: string }[] = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Med" },
  { value: "high", label: "High" },
  { value: "ultra", label: "Ultra" },
];
const CAMERA_MODES: { value: CameraMode; label: string }[] = [
  { value: "chase", label: "Chase" },
  { value: "far", label: "Wide" },
  { value: "cinematic", label: "Cinematic" },
  { value: "cockpit", label: "1st Person" },
  { value: "hood", label: "Hood" },
];

export function SettingsMenu() {
  const settingsOpen = useGameStore((s) => s.settingsOpen);
  const settings = useGameStore((s) => s.settings);
  const closeSettings = useGameStore((s) => s.closeSettings);
  const updateSettings = useGameStore((s) => s.updateSettings);
  const setGraphicsQuality = useGameStore((s) => s.setGraphicsQuality);

  if (!settingsOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#090d0a]/72 p-4 backdrop-blur-md sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Simulator Settings"
    >
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[#f3efe6]/16 bg-[#101612]/95 text-[#f3efe6] shadow-[0_28px_72px_rgba(0,0,0,0.72)]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#f3efe6]/12 px-6 py-4">
          <div>
            <p className="text-[11px] font-semibold tracking-[0.2em] text-[#9da699]">
              CONFIGURATION
            </p>
            <h2 className="font-display text-3xl font-bold tracking-[0.06em]">
              SETTINGS
            </h2>
          </div>
          <button
            type="button"
            onClick={closeSettings}
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-[#f3efe6]/15 bg-[#18201a] text-[#cfd4ca] transition hover:border-[#e8a84c]/60 hover:text-[#f3efe6]"
            aria-label="Close settings"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="space-y-6 overflow-y-auto px-6 py-5 text-sm">
          {/* GRAPHICS SECTION */}
          <section className="space-y-4">
            <h3 className="text-xs font-bold tracking-[0.18em] text-[#e8a84c]">
              GRAPHICS &amp; RENDERING
            </h3>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[#dce1d8]">Graphics Preset</span>
                <span className="text-xs text-[#8d9689] capitalize">
                  {settings.graphicsQuality}
                </span>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {QUALITY_LEVELS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setGraphicsQuality(q)}
                    className={`cursor-pointer rounded-lg border py-2 text-xs font-semibold capitalize transition ${
                      settings.graphicsQuality === q
                        ? "border-[#e8a84c] bg-[#e8a84c] text-[#0d110f]"
                        : "border-[#f3efe6]/14 bg-[#171f19] text-[#cfd4ca] hover:border-[#e8a84c]/45"
                    }`}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[#dce1d8]">Shadow Resolution</span>
                <span className="text-xs text-[#8d9689] capitalize">
                  {settings.shadowQuality}
                </span>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {SHADOW_LEVELS.map((sh) => (
                  <button
                    key={sh.value}
                    type="button"
                    onClick={() => updateSettings({ shadowQuality: sh.value })}
                    className={`cursor-pointer rounded-lg border py-2 text-xs font-semibold transition ${
                      settings.shadowQuality === sh.value
                        ? "border-[#e8a84c] bg-[#e8a84c]/22 text-[#f5c77a]"
                        : "border-[#f3efe6]/14 bg-[#171f19] text-[#b9c0b5] hover:border-[#e8a84c]/40"
                    }`}
                  >
                    {sh.label}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* AUDIO SECTION */}
          <section className="space-y-3.5 border-t border-[#f3efe6]/10 pt-5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold tracking-[0.18em] text-[#e8a84c]">
                AUDIO MIX
              </h3>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-[#b9c0b5]">
                <input
                  type="checkbox"
                  checked={settings.muted}
                  onChange={(e) => updateSettings({ muted: e.target.checked })}
                  className="h-4 w-4 accent-[#e8a84c]"
                />
                Mute All
              </label>
            </div>

            <SliderRow
              label="Master Volume"
              value={settings.masterVolume}
              min={0}
              max={1}
              step={0.02}
              display={`${Math.round(settings.masterVolume * 100)}%`}
              onChange={(v) => updateSettings({ masterVolume: v })}
            />
            <SliderRow
              label="Engine & Tires"
              value={settings.engineVolume}
              min={0}
              max={1}
              step={0.02}
              display={`${Math.round(settings.engineVolume * 100)}%`}
              onChange={(v) => updateSettings({ engineVolume: v })}
            />
            <SliderRow
              label="Forest Ambience"
              value={settings.ambienceVolume}
              min={0}
              max={1}
              step={0.02}
              display={`${Math.round(settings.ambienceVolume * 100)}%`}
              onChange={(v) => updateSettings({ ambienceVolume: v })}
            />
          </section>

          {/* DRIVING & CAMERA SECTION */}
          <section className="space-y-3.5 border-t border-[#f3efe6]/10 pt-5">
            <h3 className="text-xs font-bold tracking-[0.18em] text-[#e8a84c]">
              DRIVING &amp; CAMERA
            </h3>

            <SliderRow
              label="Steering Sensitivity"
              value={settings.steeringSensitivity}
              min={0.5}
              max={1.8}
              step={0.05}
              display={`${settings.steeringSensitivity.toFixed(2)}x`}
              onChange={(v) => updateSettings({ steeringSensitivity: v })}
            />

            <SliderRow
              label="Camera Follow Distance"
              value={settings.cameraDistance}
              min={4.2}
              max={9.5}
              step={0.1}
              display={`${settings.cameraDistance.toFixed(1)}m`}
              onChange={(v) => updateSettings({ cameraDistance: v })}
            />

            <div>
              <span className="mb-2 block text-[#dce1d8]">Camera Mode</span>
              <div className="grid grid-cols-5 gap-2">
                {CAMERA_MODES.map((cm) => (
                  <button
                    key={cm.value}
                    type="button"
                    onClick={() => updateSettings({ cameraMode: cm.value })}
                    className={`cursor-pointer rounded-lg border py-2 text-xs font-semibold transition ${
                      settings.cameraMode === cm.value
                        ? "border-[#e8a84c] bg-[#e8a84c]/22 text-[#f5c77a]"
                        : "border-[#f3efe6]/14 bg-[#171f19] text-[#b9c0b5] hover:border-[#e8a84c]/40"
                    }`}
                  >
                    {cm.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
              <label className="flex cursor-pointer items-center gap-2 text-xs text-[#cfd4ca]">
                <input
                  type="checkbox"
                  checked={settings.showFps}
                  onChange={(e) => updateSettings({ showFps: e.target.checked })}
                  className="h-4 w-4 accent-[#e8a84c]"
                />
                Show FPS Counter
              </label>

              <div className="flex items-center gap-2 text-xs">
                <span className="text-[#9da699]">Touch Controls</span>
                <select
                  value={settings.showMobileControls}
                  onChange={(e) =>
                    updateSettings({
                      showMobileControls: e.target.value as "auto" | "on" | "off",
                    })
                  }
                  className="rounded-md border border-[#f3efe6]/18 bg-[#171f19] px-2.5 py-1 text-xs text-[#f3efe6]"
                >
                  <option value="auto">Auto</option>
                  <option value="on">Always On</option>
                  <option value="off">Off</option>
                </select>
              </div>
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-[#f3efe6]/12 px-6 py-4">
          <button
            type="button"
            onClick={() => updateSettings({ ...DEFAULT_SETTINGS })}
            className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-[#9da699] transition hover:text-[#f3efe6]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Defaults
          </button>

          <button
            type="button"
            onClick={closeSettings}
            className="cursor-pointer rounded-lg bg-[#e8a84c] px-6 py-2 text-xs font-bold tracking-[0.12em] text-[#0d110f] transition hover:bg-[#f5be6b]"
          >
            DONE
          </button>
        </div>
      </div>
    </div>
  );
}

function SliderRow({
  label,
  value,
  min,
  max,
  step,
  display,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (v: number) => void;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between text-xs">
        <span className="text-[#dce1d8]">{label}</span>
        <span className="font-mono tabular-nums text-[#e8a84c]">{display}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-[#242e27] accent-[#e8a84c]"
      />
    </div>
  );
}
