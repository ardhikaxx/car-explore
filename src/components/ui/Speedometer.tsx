"use client";

import { useEffect, useState } from "react";
import { vehicleTelemetry } from "@/src/systems/gameStore";
import type { SurfaceType } from "@/src/types/game";

const SURFACE_LABELS: Record<SurfaceType, { label: string; color: string }> = {
  road: { label: "DIRT TRAIL", color: "#d6a461" },
  mud: { label: "WET MUD", color: "#a86b3a" },
  water: { label: "WATER CROSSING", color: "#6cb5b8" },
  gravel: { label: "GRAVEL", color: "#b6b1a3" },
  forest: { label: "FOREST FLOOR", color: "#7da35d" },
  grass: { label: "WILD GRASS", color: "#88b35b" },
};

interface Snap {
  speedKmh: number;
  rpm: number;
  gear: string;
  handbrake: boolean;
  surface: SurfaceType;
  traction: number;
}

export function Speedometer() {
  const [snap, setSnap] = useState<Snap>({
    speedKmh: 0,
    rpm: 900,
    gear: "N",
    handbrake: false,
    surface: "road",
    traction: 1,
  });

  // Poll mutable vehicleTelemetry smoothly at ~30Hz outside R3F render loop
  useEffect(() => {
    let rafId = 0;
    let lastTs = 0;

    const tick = (ts: number) => {
      if (ts - lastTs >= 33) {
        lastTs = ts;
        setSnap({
          speedKmh: Math.round(vehicleTelemetry.speedKmh),
          rpm: Math.round(vehicleTelemetry.rpm),
          gear: vehicleTelemetry.gear,
          handbrake: vehicleTelemetry.handbrake,
          surface: vehicleTelemetry.surface,
          traction: vehicleTelemetry.traction,
        });
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  // SVG 230-degree tachometer arc calculations
  const radius = 68;
  const cx = 86;
  const cy = 86;
  const circumference = 2 * Math.PI * radius;
  const arcFraction = 230 / 360;
  const arcLength = circumference * arcFraction;
  const rpmNorm = Math.max(0, Math.min(1, (snap.rpm - 800) / 6000));
  const filledLen = arcLength * rpmNorm;
  const isRedline = snap.rpm > 5600;

  const surf = SURFACE_LABELS[snap.surface];
  const tractionPct = Math.round(Math.max(0, Math.min(1, snap.traction)) * 100);

  return (
    <div className="pointer-events-none flex flex-col items-end gap-2 select-none">
      {/* Surface & Traction Telemetry Strip */}
      <div className="flex items-center gap-3 rounded-lg border border-[#f3efe6]/12 bg-[#0e1210]/70 px-3 py-1.5 backdrop-blur-md">
        <div className="flex items-center gap-2">
          <span
            className="inline-block h-2 w-2 rounded-full"
            style={{ backgroundColor: surf.color }}
          />
          <span className="text-[11px] font-semibold tracking-[0.14em] text-[#e2ddd2]">
            {surf.label}
          </span>
        </div>

        <div className="h-3 w-px bg-[#f3efe6]/15" />

        <div className="flex items-center gap-1.5">
          <span className="text-[10px] tracking-[0.12em] text-[#8d9689]">GRIP</span>
          <div className="h-1.5 w-12 overflow-hidden rounded-full bg-[#1e2620]">
            <div
              className="h-full rounded-full transition-all duration-150"
              style={{
                width: `${tractionPct}%`,
                backgroundColor:
                  tractionPct > 75 ? "#8ab861" : tractionPct > 55 ? "#e8a84c" : "#e05242",
              }}
            />
          </div>
        </div>
      </div>

      {/* Main Tachometer & Digital Speedometer Pod */}
      <div className="relative flex h-[172px] w-[172px] items-center justify-center rounded-full border border-[#f3efe6]/14 bg-[#0d110f]/76 shadow-[0_12px_36px_rgba(0,0,0,0.48)] backdrop-blur-md">
        <svg
          width="172"
          height="172"
          viewBox="0 0 172 172"
          className="absolute inset-0"
          aria-hidden="true"
        >
          {/* Background track arc */}
          <circle
            cx={cx}
            cy={cy}
            r={radius}
            fill="none"
            stroke="rgba(243,239,230,0.12)"
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={`${arcLength} ${circumference}`}
            transform={`rotate(155 ${cx} ${cy})`}
          />
          {/* Redline warning zone segment */}
          <circle
            cx={cx}
            cy={cy}
            r={radius}
            fill="none"
            stroke="rgba(224,82,66,0.34)"
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={`${arcLength * 0.18} ${circumference}`}
            strokeDashoffset={-arcLength * 0.82}
            transform={`rotate(155 ${cx} ${cy})`}
          />
          {/* Live RPM progress arc */}
          <circle
            cx={cx}
            cy={cy}
            r={radius}
            fill="none"
            stroke={isRedline ? "#e05242" : "#e8a84c"}
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={`${filledLen} ${circumference}`}
            transform={`rotate(155 ${cx} ${cy})`}
            style={{ transition: "stroke-dasharray 50ms linear, stroke 120ms ease" }}
          />
        </svg>

        {/* Center Readouts */}
        <div className="relative z-10 flex flex-col items-center justify-center pt-1 text-center">
          <span className="font-display text-5xl font-bold leading-none tabular-nums text-[#f3efe6]">
            {snap.speedKmh}
          </span>
          <span className="mt-0.5 text-[10px] font-semibold tracking-[0.22em] text-[#9da699]">
            KM/H
          </span>

          <div className="mt-2 flex items-center gap-2">
            {/* Gear Badge */}
            <span
              className={`font-display inline-flex min-w-[30px] items-center justify-center rounded px-1.5 py-0.5 text-sm font-bold tracking-wider ${
                snap.gear === "R"
                  ? "bg-[#e05242]/25 text-[#f28174]"
                  : snap.gear === "N"
                  ? "bg-[#f3efe6]/12 text-[#cfd4ca]"
                  : "bg-[#e8a84c]/22 text-[#f5c77a]"
              }`}
            >
              {snap.gear}
            </span>

            {/* Handbrake Active Pill */}
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] font-bold tracking-wider transition ${
                snap.handbrake
                  ? "bg-[#e05242] text-[#fff8f5]"
                  : "bg-[#f3efe6]/8 text-[#6c7568]"
              }`}
            >
              HBK
            </span>
          </div>

          <span className="mt-1.5 font-mono text-[10px] tabular-nums text-[#8a9387]">
            {snap.rpm} RPM
          </span>
        </div>
      </div>
    </div>
  );
}
