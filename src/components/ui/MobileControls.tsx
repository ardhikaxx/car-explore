"use client";

import { useEffect, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, OctagonAlert } from "lucide-react";
import { inputManager } from "@/src/systems/inputManager";
import { useGameStore } from "@/src/systems/gameStore";

export function MobileControls() {
  const showMode = useGameStore((s) => s.settings.showMobileControls);
  const [isTouchDevice, setIsTouchDevice] = useState(false);

  useEffect(() => {
    const check = () => {
      const hasTouch =
        "ontouchstart" in window ||
        navigator.maxTouchPoints > 0 ||
        window.matchMedia("(pointer: coarse)").matches;
      setIsTouchDevice(hasTouch);
    };
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  const visible = showMode === "on" || (showMode === "auto" && isTouchDevice);
  if (!visible) return null;

  const setSteer = (val: number) => inputManager.setTouchInput({ steer: val });
  const setThrottle = (val: number) => inputManager.setTouchInput({ throttle: val });
  const setBrake = (val: number) => inputManager.setTouchInput({ brake: val });
  const setHandbrake = (val: boolean) => inputManager.setTouchInput({ handbrake: val });

  const btnBase =
    "flex select-none touch-none items-center justify-center rounded-2xl border border-[#f3efe6]/20 bg-[#0d110f]/70 text-[#f3efe6] backdrop-blur-md active:scale-95 active:border-[#e8a84c] active:bg-[#e8a84c]/25";

  return (
    <div className="pointer-events-none fixed inset-x-4 bottom-5 z-20 flex items-end justify-between sm:inset-x-6">
      {/* Left: Steering Controls */}
      <div className="pointer-events-auto flex items-center gap-3">
        <button
          type="button"
          className={`${btnBase} h-16 w-16`}
          aria-label="Steer Left"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            setSteer(1);
          }}
          onPointerUp={() => setSteer(0)}
          onPointerCancel={() => setSteer(0)}
        >
          <ArrowLeft className="h-7 w-7" />
        </button>
        <button
          type="button"
          className={`${btnBase} h-16 w-16`}
          aria-label="Steer Right"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            setSteer(-1);
          }}
          onPointerUp={() => setSteer(0)}
          onPointerCancel={() => setSteer(0)}
        >
          <ArrowRight className="h-7 w-7" />
        </button>
      </div>

      {/* Right: Handbrake + Brake/Reverse + Accelerate Pedals */}
      <div className="pointer-events-auto flex items-end gap-3">
        <button
          type="button"
          className={`${btnBase} h-14 w-14 text-xs font-bold`}
          aria-label="Handbrake"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            setHandbrake(true);
          }}
          onPointerUp={() => setHandbrake(false)}
          onPointerCancel={() => setHandbrake(false)}
        >
          <OctagonAlert className="h-5 w-5 text-[#e05242]" />
        </button>

        <button
          type="button"
          className={`${btnBase} h-16 w-16 flex-col gap-0.5`}
          aria-label="Brake or Reverse"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            setBrake(1);
          }}
          onPointerUp={() => setBrake(0)}
          onPointerCancel={() => setBrake(0)}
        >
          <ArrowDown className="h-5 w-5 text-[#e05242]" />
          <span className="text-[10px] font-bold tracking-wider">BRK</span>
        </button>

        <button
          type="button"
          className={`${btnBase} h-20 w-18 flex-col gap-0.5 border-[#e8a84c]/45`}
          aria-label="Accelerate"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            setThrottle(1);
          }}
          onPointerUp={() => setThrottle(0)}
          onPointerCancel={() => setThrottle(0)}
        >
          <ArrowUp className="h-6 w-6 text-[#e8a84c]" />
          <span className="text-[10px] font-bold tracking-wider text-[#e8a84c]">GAS</span>
        </button>
      </div>
    </div>
  );
}
