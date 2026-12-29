"use client";

import { useEffect, useRef } from "react";
import {
  MAIN_ROAD_SAMPLES,
  PUDDLES,
  SPUR_ROAD_SAMPLES,
  WORLD_HALF,
  WORLD_SIZE,
} from "@/src/world/terrainMath";
import { vehicleTelemetry } from "@/src/systems/gameStore";

const MAP_PX = 148;

export function Minimap() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = MAP_PX * dpr;
    canvas.height = MAP_PX * dpr;
    ctx.scale(dpr, dpr);

    // Pre-render static trail + puddles background onto offscreen canvas for ultra-fast 20Hz blitting
    const bgCanvas = document.createElement("canvas");
    bgCanvas.width = MAP_PX * dpr;
    bgCanvas.height = MAP_PX * dpr;
    const bg = bgCanvas.getContext("2d");
    if (!bg) return;
    bg.scale(dpr, dpr);

    const toMap = (wx: number, wz: number): [number, number] => [
      ((wx + WORLD_HALF) / WORLD_SIZE) * (MAP_PX - 16) + 8,
      ((wz + WORLD_HALF) / WORLD_SIZE) * (MAP_PX - 16) + 8,
    ];

    // Forest floor dark olive backdrop
    bg.fillStyle = "rgba(13, 18, 14, 0.82)";
    bg.fillRect(0, 0, MAP_PX, MAP_PX);

    // Subtle topographic grid rings
    bg.strokeStyle = "rgba(243, 239, 230, 0.06)";
    bg.lineWidth = 1;
    for (const r of [24, 48, 68]) {
      bg.beginPath();
      bg.arc(MAP_PX / 2, MAP_PX / 2, r, 0, Math.PI * 2);
      bg.stroke();
    }

    // Exploration spur trail
    bg.beginPath();
    SPUR_ROAD_SAMPLES.forEach((s, i) => {
      const [mx, my] = toMap(s.x, s.z);
      if (i === 0) bg.moveTo(mx, my);
      else bg.lineTo(mx, my);
    });
    bg.strokeStyle = "rgba(176, 145, 102, 0.48)";
    bg.lineWidth = 2.6;
    bg.lineCap = "round";
    bg.lineJoin = "round";
    bg.stroke();

    // Main winding forest loop
    bg.beginPath();
    MAIN_ROAD_SAMPLES.forEach((s, i) => {
      const [mx, my] = toMap(s.x, s.z);
      if (i === 0) bg.moveTo(mx, my);
      else bg.lineTo(mx, my);
    });
    bg.closePath();
    bg.strokeStyle = "rgba(232, 168, 76, 0.78)";
    bg.lineWidth = 3.6;
    bg.stroke();

    // Puddle markers
    for (const p of PUDDLES) {
      const [px, py] = toMap(p.x, p.z);
      bg.fillStyle = "rgba(108, 181, 184, 0.65)";
      bg.beginPath();
      bg.arc(px, py, Math.max(2.2, (p.rx / WORLD_SIZE) * MAP_PX * 1.4), 0, Math.PI * 2);
      bg.fill();
    }

    let rafId = 0;
    let lastTs = 0;
    const draw = (ts: number) => {
      if (ts - lastTs >= 50) {
        lastTs = ts;
        ctx.clearRect(0, 0, MAP_PX, MAP_PX);
        ctx.drawImage(bgCanvas, 0, 0, MAP_PX, MAP_PX);

        const [vx, vy] = toMap(vehicleTelemetry.x, vehicleTelemetry.z);
        // Vehicle heading arrow (headingRad = atan2(fwdX, fwdZ); on map +X right, +Z down)
        const angle = Math.atan2(
          Math.sin(vehicleTelemetry.headingRad),
          Math.cos(vehicleTelemetry.headingRad)
        );

        ctx.save();
        ctx.translate(vx, vy);
        // Canvas +Y is South (+Z), +X is East (+X): angle=0 points +Z (down)
        ctx.rotate(-angle + Math.PI);

        // Soft glow ring
        ctx.fillStyle = "rgba(232, 168, 76, 0.28)";
        ctx.beginPath();
        ctx.arc(0, 0, 8.5, 0, Math.PI * 2);
        ctx.fill();

        // Crisp directional chevron
        ctx.fillStyle = "#f5d491";
        ctx.strokeStyle = "#0b0f0c";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(0, -6.5);
        ctx.lineTo(4.8, 5);
        ctx.lineTo(0, 2.6);
        ctx.lineTo(-4.8, 5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  return (
    <div className="pointer-events-none relative overflow-hidden rounded-2xl border border-[#f3efe6]/16 shadow-[0_10px_28px_rgba(0,0,0,0.45)] backdrop-blur-md">
      <canvas
        ref={canvasRef}
        style={{ width: MAP_PX, height: MAP_PX }}
        className="block"
        aria-label="Forest trail minimap"
      />
      <span className="absolute top-1.5 left-1/2 -translate-x-1/2 text-[9px] font-bold tracking-[0.2em] text-[#9da699]">
        N
      </span>
    </div>
  );
}
