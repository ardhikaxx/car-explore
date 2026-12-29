import { create } from "zustand";
import type * as THREE from "three";
import type {
  CameraMode,
  GamePhase,
  GameSettings,
  GraphicsQuality,
  QualityPresetConfig,
  ShadowQuality,
  VehicleTelemetry,
  WheelTelemetry,
} from "@/src/types/game";

const STORAGE_KEY = "car-simulator-settings-v1";

export const DEFAULT_SETTINGS: GameSettings = {
  graphicsQuality: "high",
  shadowQuality: "high",
  masterVolume: 0.78,
  engineVolume: 0.8,
  ambienceVolume: 0.65,
  muted: false,
  steeringSensitivity: 1.0,
  cameraDistance: 6.5,
  cameraMode: "chase",
  showMobileControls: "auto",
  showFps: false,
};

export const QUALITY_PRESETS: Record<GraphicsQuality, QualityPresetConfig> = {
  low: {
    dpr: [0.85, 1.0],
    antialias: false,
    shadowMapSize: 1024,
    foliageDensity: 0.48,
    grassCount: 1200,
    rockDensity: 0.55,
    godRays: false,
    postProcessing: false,
    maxAnisotropy: 2,
    particleBudget: 0.45,
    fogNear: 28,
    fogFar: 135,
  },
  medium: {
    dpr: [1.0, 1.25],
    antialias: true,
    shadowMapSize: 1536,
    foliageDensity: 0.72,
    grassCount: 2400,
    rockDensity: 0.78,
    godRays: true,
    postProcessing: false,
    maxAnisotropy: 4,
    particleBudget: 0.7,
    fogNear: 32,
    fogFar: 155,
  },
  high: {
    dpr: [1.0, 1.5],
    antialias: true,
    shadowMapSize: 2048,
    foliageDensity: 0.9,
    grassCount: 3600,
    rockDensity: 0.95,
    godRays: true,
    postProcessing: true,
    maxAnisotropy: 8,
    particleBudget: 0.9,
    fogNear: 34,
    fogFar: 175,
  },
  ultra: {
    dpr: [1.25, 2.0],
    antialias: true,
    shadowMapSize: 4096,
    foliageDensity: 1.0,
    grassCount: 4800,
    rockDensity: 1.0,
    godRays: true,
    postProcessing: true,
    maxAnisotropy: 16,
    particleBudget: 1.0,
    fogNear: 36,
    fogFar: 195,
  },
};

export const SHADOW_RESOLUTIONS: Record<ShadowQuality, number> = {
  low: 1024,
  medium: 1536,
  high: 2048,
  ultra: 4096,
};

function createEmptyWheel(): WheelTelemetry {
  return {
    worldX: 0,
    worldY: 0,
    worldZ: 0,
    grounded: true,
    compression: 0.4,
    slip: 0,
    surface: "road",
    spinAngle: 0,
    steerAngle: 0,
    localOffsetY: 0,
  };
}

/**
 * High-frequency mutable telemetry updated every physics/render frame.
 * Kept outside Zustand reactive state so 60 FPS simulation triggers zero React re-renders.
 */
export const vehicleTelemetry: VehicleTelemetry = {
  x: 0,
  y: 2,
  z: 0,
  qx: 0,
  qy: 0,
  qz: 0,
  qw: 1,
  vx: 0,
  vy: 0,
  vz: 0,
  speedKmh: 0,
  forwardSpeedMs: 0,
  rpm: 900,
  gear: "N",
  throttle: 0,
  brake: 0,
  steer: 0,
  handbrake: false,
  surface: "road",
  traction: 1.0,
  inWater: false,
  waterDepth: 0,
  headingRad: 0,
  groundedWheels: 4,
  upsideDownTime: 0,
  wheels: [createEmptyWheel(), createEmptyWheel(), createEmptyWheel(), createEmptyWheel()],
};

/**
 * Direct reference to the rendered MRZR root Object3D inside Rapier's RigidBody,
 * allowing First-Person Cockpit camera to sample exact frame-synced world transforms
 * with zero 1-frame velocity lag at high speeds.
 */
export const vehicleVisualRef: { current: THREE.Object3D | null } = { current: null };

export function loadPersistedSettings(): GameSettings {
  if (typeof window === "undefined") return { ...DEFAULT_SETTINGS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      masterVolume: clampNum(parsed.masterVolume, 0, 1, DEFAULT_SETTINGS.masterVolume),
      engineVolume: clampNum(parsed.engineVolume, 0, 1, DEFAULT_SETTINGS.engineVolume),
      ambienceVolume: clampNum(parsed.ambienceVolume, 0, 1, DEFAULT_SETTINGS.ambienceVolume),
      steeringSensitivity: clampNum(
        parsed.steeringSensitivity,
        0.5,
        1.8,
        DEFAULT_SETTINGS.steeringSensitivity
      ),
      cameraDistance: clampNum(parsed.cameraDistance, 4.2, 9.5, DEFAULT_SETTINGS.cameraDistance),
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function clampNum(v: unknown, lo: number, hi: number, fallback: number): number {
  if (typeof v !== "number" || Number.isNaN(v)) return fallback;
  return Math.max(lo, Math.min(hi, v));
}

function saveSettings(settings: GameSettings) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota / private mode failures
  }
}

const CAMERA_MODES: CameraMode[] = ["chase", "far", "cinematic", "cockpit", "hood"];

interface GameStoreState {
  phase: GamePhase;
  settingsOpen: boolean;
  settings: GameSettings;
  assetsReady: boolean;
  assetError: string | null;
  resetCounter: number;
  resetMode: "start" | "nearest";
  audioUnlocked: boolean;
  fps: number;

  hydrateSettings: () => void;
  setPhase: (phase: GamePhase) => void;
  startGame: () => void;
  pauseGame: () => void;
  resumeGame: () => void;
  returnToMenu: () => void;
  openSettings: () => void;
  closeSettings: () => void;
  updateSettings: (partial: Partial<GameSettings>) => void;
  setGraphicsQuality: (q: GraphicsQuality) => void;
  cycleCameraMode: () => void;
  toggleFirstPerson: () => void;
  adjustCameraDistance: (delta: number) => void;
  toggleMute: () => void;
  requestReset: (mode?: "start" | "nearest") => void;
  setAssetsReady: (ready: boolean) => void;
  setAssetError: (err: string | null) => void;
  setAudioUnlocked: (unlocked: boolean) => void;
  setFps: (fps: number) => void;
}

export const useGameStore = create<GameStoreState>((set, get) => ({
  phase: "loading",
  settingsOpen: false,
  settings: { ...DEFAULT_SETTINGS },
  assetsReady: false,
  assetError: null,
  resetCounter: 0,
  resetMode: "start",
  audioUnlocked: false,
  fps: 60,

  hydrateSettings: () => {
    set({ settings: loadPersistedSettings() });
  },

  setPhase: (phase) => set({ phase }),

  startGame: () => {
    const { assetsReady } = get();
    if (!assetsReady) return;
    set((s) => ({
      phase: "playing",
      settingsOpen: false,
      resetCounter: s.resetCounter + 1,
      resetMode: "start",
      audioUnlocked: true,
    }));
  },

  pauseGame: () => {
    if (get().phase === "playing") {
      set({ phase: "paused" });
    }
  },

  resumeGame: () => {
    if (get().phase === "paused") {
      set({ phase: "playing", settingsOpen: false });
    }
  },

  returnToMenu: () => {
    set((s) => ({
      phase: "menu",
      settingsOpen: false,
      resetCounter: s.resetCounter + 1,
      resetMode: "start",
    }));
  },

  openSettings: () => set({ settingsOpen: true }),
  closeSettings: () => set({ settingsOpen: false }),

  updateSettings: (partial) =>
    set((state) => {
      const next: GameSettings = { ...state.settings, ...partial };
      saveSettings(next);
      return { settings: next };
    }),

  setGraphicsQuality: (q) =>
    set((state) => {
      const next: GameSettings = {
        ...state.settings,
        graphicsQuality: q,
        shadowQuality: q,
      };
      saveSettings(next);
      return { settings: next };
    }),

  cycleCameraMode: () =>
    set((state) => {
      const idx = CAMERA_MODES.indexOf(state.settings.cameraMode);
      const nextMode = CAMERA_MODES[(idx + 1) % CAMERA_MODES.length];
      const next = { ...state.settings, cameraMode: nextMode };
      saveSettings(next);
      return { settings: next };
    }),

  toggleFirstPerson: () =>
    set((state) => {
      const nextMode: CameraMode =
        state.settings.cameraMode === "cockpit" ? "chase" : "cockpit";
      const next = { ...state.settings, cameraMode: nextMode };
      saveSettings(next);
      return { settings: next };
    }),

  adjustCameraDistance: (delta) =>
    set((state) => {
      const dist = Math.max(4.2, Math.min(9.5, state.settings.cameraDistance + delta));
      const next = { ...state.settings, cameraDistance: Number(dist.toFixed(2)) };
      saveSettings(next);
      return { settings: next };
    }),

  toggleMute: () =>
    set((state) => {
      const next = { ...state.settings, muted: !state.settings.muted };
      saveSettings(next);
      return { settings: next };
    }),

  requestReset: (mode = "nearest") =>
    set((s) => ({
      resetCounter: s.resetCounter + 1,
      resetMode: mode,
    })),

  setAssetsReady: (ready) =>
    set((s) => ({
      assetsReady: ready,
      phase: ready && s.phase === "loading" ? "menu" : s.phase,
    })),

  setAssetError: (err) => set({ assetError: err }),
  setAudioUnlocked: (unlocked) => set({ audioUnlocked: unlocked }),
  setFps: (fps) => set({ fps }),
}));
