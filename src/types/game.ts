export type GamePhase = "loading" | "menu" | "playing" | "paused";

export type GraphicsQuality = "low" | "medium" | "high" | "ultra";
export type ShadowQuality = "low" | "medium" | "high" | "ultra";
export type CameraMode = "chase" | "far" | "cinematic" | "cockpit" | "hood";
export type SurfaceType = "road" | "mud" | "water" | "gravel" | "forest" | "grass";

export interface GameSettings {
  graphicsQuality: GraphicsQuality;
  shadowQuality: ShadowQuality;
  masterVolume: number; // 0..1
  engineVolume: number; // 0..1
  ambienceVolume: number; // 0..1
  muted: boolean;
  steeringSensitivity: number; // 0.5..1.8
  cameraDistance: number; // 4.2..9.5
  cameraMode: CameraMode;
  showMobileControls: "auto" | "on" | "off";
  showFps: boolean;
}

export interface QualityPresetConfig {
  dpr: [number, number];
  antialias: boolean;
  shadowMapSize: number;
  foliageDensity: number; // 0.45..1.0
  grassCount: number;
  rockDensity: number;
  godRays: boolean;
  postProcessing: boolean;
  maxAnisotropy: number;
  particleBudget: number;
  fogNear: number;
  fogFar: number;
}

export interface WheelTelemetry {
  worldX: number;
  worldY: number;
  worldZ: number;
  grounded: boolean;
  compression: number; // 0..1
  slip: number; // 0..1
  surface: SurfaceType;
  spinAngle: number;
  steerAngle: number;
  localOffsetY: number;
}

export interface VehicleTelemetry {
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  vx: number;
  vy: number;
  vz: number;
  speedKmh: number;
  forwardSpeedMs: number;
  rpm: number; // 850..6800
  gear: string; // "R" | "N" | "D1".."D5"
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1..1
  handbrake: boolean;
  surface: SurfaceType;
  traction: number; // 0..1
  inWater: boolean;
  waterDepth: number;
  headingRad: number;
  groundedWheels: number;
  upsideDownTime: number;
  wheels: [WheelTelemetry, WheelTelemetry, WheelTelemetry, WheelTelemetry];
}

export interface VehicleInputState {
  throttle: number; // 0..1
  brake: number; // 0..1 (also reverse)
  steer: number; // -1 (right) .. +1 (left)
  handbrake: boolean;
}
