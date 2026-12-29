import type { VehicleInputState } from "@/src/types/game";

type LogicalKey = "forward" | "backward" | "left" | "right" | "handbrake";

function mapEventToLogicalKey(e: KeyboardEvent): LogicalKey | null {
  const code = e.code || "";
  const key = (e.key || "").toLowerCase();

  if (code === "KeyW" || code === "ArrowUp" || key === "w" || key === "arrowup") {
    return "forward";
  }
  if (code === "KeyS" || code === "ArrowDown" || key === "s" || key === "arrowdown") {
    return "backward";
  }
  if (code === "KeyA" || code === "ArrowLeft" || key === "a" || key === "arrowleft") {
    return "left";
  }
  if (code === "KeyD" || code === "ArrowRight" || key === "d" || key === "arrowright") {
    return "right";
  }
  if (code === "Space" || key === " " || key === "spacebar") {
    return "handbrake";
  }
  return null;
}

/**
 * Shared mutable input controller combining keyboard (normalized across both `e.code`
 * and `e.key` for physical, virtual, IME, and automated keyboards), Gamepad API,
 * and mobile touch controls.
 */
class InputManager {
  private active = new Set<LogicalKey>();
  private touch: VehicleInputState = {
    throttle: 0,
    brake: 0,
    steer: 0,
    handbrake: false,
  };
  private prevGamepadButtons = {
    camera: false,
    reset: false,
    pause: false,
  };
  private callbacks: {
    onReset?: () => void;
    onCycleCamera?: () => void;
    onToggleFirstPerson?: () => void;
    onTogglePause?: () => void;
    onUserInteract?: () => void;
  } = {};
  private installed = false;

  setCallbacks(cbs: typeof this.callbacks) {
    this.callbacks = cbs;
  }

  install() {
    if (this.installed || typeof window === "undefined") return;
    this.installed = true;
    window.addEventListener("keydown", this.handleKeyDown, { passive: false });
    window.addEventListener("keyup", this.handleKeyUp);
    window.addEventListener("blur", this.handleBlur);
  }

  uninstall() {
    if (!this.installed || typeof window === "undefined") return;
    this.installed = false;
    window.removeEventListener("keydown", this.handleKeyDown);
    window.removeEventListener("keyup", this.handleKeyUp);
    window.removeEventListener("blur", this.handleBlur);
    this.active.clear();
  }

  private handleKeyDown = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT")
    ) {
      return;
    }

    const logical = mapEventToLogicalKey(e);
    if (logical) {
      e.preventDefault();
      this.active.add(logical);
    }

    this.callbacks.onUserInteract?.();

    const code = e.code || "";
    const key = (e.key || "").toLowerCase();
    if (!e.repeat) {
      if (code === "KeyR" || key === "r") {
        this.callbacks.onReset?.();
      } else if (code === "KeyC" || key === "c") {
        this.callbacks.onCycleCamera?.();
      } else if (code === "KeyV" || key === "v") {
        this.callbacks.onToggleFirstPerson?.();
      } else if (code === "Escape" || key === "escape" || code === "KeyP" || key === "p") {
        this.callbacks.onTogglePause?.();
      }
    }
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    const logical = mapEventToLogicalKey(e);
    if (logical) {
      this.active.delete(logical);
    }
  };

  private handleBlur = () => {
    this.active.clear();
    this.touch.throttle = 0;
    this.touch.brake = 0;
    this.touch.steer = 0;
    this.touch.handbrake = false;
  };

  setTouchInput(partial: Partial<VehicleInputState>) {
    this.callbacks.onUserInteract?.();
    if (partial.throttle !== undefined) this.touch.throttle = partial.throttle;
    if (partial.brake !== undefined) this.touch.brake = partial.brake;
    if (partial.steer !== undefined) this.touch.steer = partial.steer;
    if (partial.handbrake !== undefined) this.touch.handbrake = partial.handbrake;
  }

  clearAll() {
    this.active.clear();
    this.touch.throttle = 0;
    this.touch.brake = 0;
    this.touch.steer = 0;
    this.touch.handbrake = false;
  }

  sample(out: VehicleInputState): VehicleInputState {
    const kThrottle = this.active.has("forward") ? 1 : 0;
    const kBrake = this.active.has("backward") ? 1 : 0;
    const kLeft = this.active.has("left") ? 1 : 0;
    const kRight = this.active.has("right") ? 1 : 0;
    const kHandbrake = this.active.has("handbrake");

    let throttle = Math.max(kThrottle, this.touch.throttle);
    let brake = Math.max(kBrake, this.touch.brake);
    let steer = kLeft - kRight; // +1 = left, -1 = right
    if (Math.abs(this.touch.steer) > Math.abs(steer)) {
      steer = this.touch.steer;
    }
    let handbrake = kHandbrake || this.touch.handbrake;

    // Poll standard HTML5 Gamepad if connected
    if (typeof navigator !== "undefined" && navigator.getGamepads) {
      const pads = navigator.getGamepads();
      for (let i = 0; i < pads.length; i++) {
        const gp = pads[i];
        if (!gp || !gp.connected) continue;
        const rawAxisX = gp.axes[0] ?? 0;
        const deadzone = 0.14;
        if (Math.abs(rawAxisX) > deadzone) {
          const norm = (Math.abs(rawAxisX) - deadzone) / (1 - deadzone);
          const gpSteer = -Math.sign(rawAxisX) * Math.min(1, norm);
          if (Math.abs(gpSteer) > Math.abs(steer)) steer = gpSteer;
        }
        const rt = gp.buttons[7]?.value ?? 0;
        const lt = gp.buttons[6]?.value ?? 0;
        if (rt > throttle) throttle = rt;
        if (lt > brake) brake = lt;
        if (gp.buttons[0]?.pressed || gp.buttons[2]?.pressed) {
          handbrake = true;
        }
        const camBtn = Boolean(gp.buttons[1]?.pressed);
        const rstBtn = Boolean(gp.buttons[3]?.pressed);
        const pauseBtn = Boolean(gp.buttons[9]?.pressed);
        if (camBtn && !this.prevGamepadButtons.camera) this.callbacks.onCycleCamera?.();
        if (rstBtn && !this.prevGamepadButtons.reset) this.callbacks.onReset?.();
        if (pauseBtn && !this.prevGamepadButtons.pause) this.callbacks.onTogglePause?.();
        this.prevGamepadButtons.camera = camBtn;
        this.prevGamepadButtons.reset = rstBtn;
        this.prevGamepadButtons.pause = pauseBtn;
        break;
      }
    }

    out.throttle = throttle;
    out.brake = brake;
    out.steer = Math.max(-1, Math.min(1, steer));
    out.handbrake = handbrake;
    return out;
  }
}

export const inputManager = new InputManager();
