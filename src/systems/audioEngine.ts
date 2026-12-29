import type { GameSettings, SurfaceType, VehicleTelemetry } from "@/src/types/game";

/**
 * Procedural Web Audio Engine for CAR SIMULATOR.
 * - Strictly respects browser autoplay policy (never starts until user interaction).
 * - Synthesizes dynamic off-road UTV engine rumble, tire gravel/mud/water sound,
 *   braking skid texture, forest canopy breeze, insect ambience, and occasional bird calls.
 */
class ProceduralAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;

  // Engine oscillators & exhaust filter
  private engOsc1: OscillatorNode | null = null;
  private engOsc2: OscillatorNode | null = null;
  private engSub: OscillatorNode | null = null;
  private engFilter: BiquadFilterNode | null = null;

  // Tire gravel/mud/water & braking noise channels
  private tireGain: GainNode | null = null;
  private tireFilter: BiquadFilterNode | null = null;
  private splashGain: GainNode | null = null;
  private brakeGain: GainNode | null = null;

  // Forest breeze & cicada ambience
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private insectGain: GainNode | null = null;

  private initialized = false;
  private birdTimer = 2.5;

  public unlock() {
    if (typeof window === "undefined") return;
    if (!this.initialized) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      try {
        this.ctx = new AudioCtx();
        this.setupGraph(this.ctx);
        this.initialized = true;
      } catch {
        return;
      }
    }
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
  }

  private createNoiseBuffer(ctx: AudioContext, seconds = 3): AudioBuffer {
    const len = ctx.sampleRate * seconds;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      // Warm pink-tinted noise
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.18) * 1.4));
    }
    return buf;
  }

  private setupGraph(ctx: AudioContext) {
    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
    this.masterGain = master;

    // --- 1. ENGINE BUS ---
    const engBus = ctx.createGain();
    engBus.gain.value = 0.25;
    engBus.connect(master);
    this.engineGain = engBus;

    const engFilter = ctx.createBiquadFilter();
    engFilter.type = "lowpass";
    engFilter.frequency.value = 260;
    engFilter.Q.value = 2.2;
    engFilter.connect(engBus);
    this.engFilter = engFilter;

    const osc1 = ctx.createOscillator();
    osc1.type = "sawtooth";
    osc1.frequency.value = 48;
    const g1 = ctx.createGain();
    g1.gain.value = 0.42;
    osc1.connect(g1).connect(engFilter);

    const osc2 = ctx.createOscillator();
    osc2.type = "triangle";
    osc2.frequency.value = 96;
    const g2 = ctx.createGain();
    g2.gain.value = 0.34;
    osc2.connect(g2).connect(engFilter);

    const sub = ctx.createOscillator();
    sub.type = "sine";
    sub.frequency.value = 24;
    const gSub = ctx.createGain();
    gSub.gain.value = 0.48;
    sub.connect(gSub).connect(engFilter);

    osc1.start();
    osc2.start();
    sub.start();
    this.engOsc1 = osc1;
    this.engOsc2 = osc2;
    this.engSub = sub;

    const noiseBuf = this.createNoiseBuffer(ctx, 3);

    // --- 2. TIRE SURFACE ROLLING NOISE (Gravel / Dirt / Mud) ---
    const tireSrc = ctx.createBufferSource();
    tireSrc.buffer = noiseBuf;
    tireSrc.loop = true;
    const tireFilter = ctx.createBiquadFilter();
    tireFilter.type = "bandpass";
    tireFilter.frequency.value = 620;
    tireFilter.Q.value = 1.2;
    const tireGain = ctx.createGain();
    tireGain.gain.value = 0;
    tireSrc.connect(tireFilter).connect(tireGain).connect(engBus);
    tireSrc.start();
    this.tireFilter = tireFilter;
    this.tireGain = tireGain;

    // --- 3. WATER PUDDLE SPLASH ---
    const splashSrc = ctx.createBufferSource();
    splashSrc.buffer = noiseBuf;
    splashSrc.loop = true;
    const splashFilter = ctx.createBiquadFilter();
    splashFilter.type = "bandpass";
    splashFilter.frequency.value = 1350;
    splashFilter.Q.value = 0.7;
    const splashGain = ctx.createGain();
    splashGain.gain.value = 0;
    splashSrc.connect(splashFilter).connect(splashGain).connect(engBus);
    splashSrc.start();
    this.splashGain = splashGain;

    // --- 4. BRAKING / LOOSE DIRT SKID ---
    const brakeSrc = ctx.createBufferSource();
    brakeSrc.buffer = noiseBuf;
    brakeSrc.loop = true;
    const brakeFilter = ctx.createBiquadFilter();
    brakeFilter.type = "bandpass";
    brakeFilter.frequency.value = 980;
    brakeFilter.Q.value = 2.6;
    const brakeGain = ctx.createGain();
    brakeGain.gain.value = 0;
    brakeSrc.connect(brakeFilter).connect(brakeGain).connect(engBus);
    brakeSrc.start();
    this.brakeGain = brakeGain;

    // --- 5. FOREST AMBIENCE BUS (Canopy Wind + Distant Cicadas + Bird Chirps) ---
    const ambBus = ctx.createGain();
    ambBus.gain.value = 0.25;
    ambBus.connect(master);
    this.ambienceGain = ambBus;

    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseBuf;
    windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = "bandpass";
    windFilter.frequency.value = 340;
    windFilter.Q.value = 0.9;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.22;
    windSrc.connect(windFilter).connect(windGain).connect(ambBus);
    windSrc.start();
    this.windFilter = windFilter;
    this.windGain = windGain;

    // Subtle warm tropical afternoon insect shimmer
    const insOsc = ctx.createOscillator();
    insOsc.type = "sine";
    insOsc.frequency.value = 4350;
    const insLfo = ctx.createOscillator();
    insLfo.frequency.value = 9.5;
    const insLfoGain = ctx.createGain();
    insLfoGain.gain.value = 0.008;
    const insGain = ctx.createGain();
    insGain.gain.value = 0.012;
    insLfo.connect(insLfoGain).connect(insGain.gain);
    insOsc.connect(insGain).connect(ambBus);
    insOsc.start();
    insLfo.start();
    this.insectGain = insGain;
  }

  private playForestBird(ctx: AudioContext) {
    if (!this.ambienceGain) return;
    const now = ctx.currentTime;
    const baseFreq = 1900 + Math.random() * 1400;
    const notes = 2 + Math.floor(Math.random() * 3);

    for (let i = 0; i < notes; i++) {
      const start = now + i * (0.11 + Math.random() * 0.06);
      const dur = 0.09 + Math.random() * 0.07;
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(baseFreq * (0.9 + Math.random() * 0.25), start);
      osc.frequency.exponentialRampToValueAtTime(
        baseFreq * (1.15 + Math.random() * 0.22),
        start + dur * 0.55
      );
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.85, start + dur);

      env.gain.setValueAtTime(0.0001, start);
      env.gain.linearRampToValueAtTime(0.032, start + dur * 0.25);
      env.gain.exponentialRampToValueAtTime(0.0001, start + dur);

      osc.connect(env).connect(this.ambienceGain);
      osc.start(start);
      osc.stop(start + dur + 0.02);
    }
  }

  public update(
    dt: number,
    phase: string,
    settings: GameSettings,
    telemetry: VehicleTelemetry
  ) {
    if (!this.initialized || !this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    if (ctx.state === "suspended") return;

    const now = ctx.currentTime;
    const active = !settings.muted && phase !== "paused" && phase !== "loading";
    const targetMaster = active ? settings.masterVolume : 0;
    this.masterGain.gain.setTargetAtTime(targetMaster, now, 0.08);

    if (!active) return;

    // Engine & Ambience mix levels
    const engineScale = phase === "playing" ? settings.engineVolume : settings.engineVolume * 0.28;
    this.engineGain?.gain.setTargetAtTime(engineScale * 0.42, now, 0.08);
    this.ambienceGain?.gain.setTargetAtTime(settings.ambienceVolume * 0.65, now, 0.12);

    // RPM-driven pitch & exhaust growl
    const rpmNorm = Math.max(0, Math.min(1, (telemetry.rpm - 850) / 5950));
    const baseHz = 38 + rpmNorm * 128;
    this.engOsc1?.frequency.setTargetAtTime(baseHz, now, 0.04);
    this.engOsc2?.frequency.setTargetAtTime(baseHz * 2.02, now, 0.04);
    this.engSub?.frequency.setTargetAtTime(baseHz * 0.5, now, 0.04);

    const filterCutoff = 180 + rpmNorm * 920 + telemetry.throttle * 480;
    this.engFilter?.frequency.setTargetAtTime(filterCutoff, now, 0.05);

    // Surface-specific tire roll noise
    const speedFactor = Math.min(1, telemetry.speedKmh / 55);
    const surfFreqMap: Record<SurfaceType, number> = {
      road: 560,
      gravel: 940,
      mud: 340,
      water: 1100,
      forest: 460,
      grass: 420,
    };
    this.tireFilter?.frequency.setTargetAtTime(
      surfFreqMap[telemetry.surface] + speedFactor * 380,
      now,
      0.08
    );
    const tireVol = phase === "playing" && telemetry.groundedWheels > 0 ? speedFactor * 0.48 : 0;
    this.tireGain?.gain.setTargetAtTime(tireVol, now, 0.06);

    // Water splash sound when driving through puddles
    const splashVol =
      phase === "playing" && telemetry.inWater && telemetry.speedKmh > 2.5
        ? Math.min(0.85, (telemetry.speedKmh / 28) * 0.78)
        : 0;
    this.splashGain?.gain.setTargetAtTime(splashVol, now, 0.06);

    // Braking / handbrake loose-gravel skid sound
    const maxSlip = Math.max(
      telemetry.wheels[0].slip,
      telemetry.wheels[1].slip,
      telemetry.wheels[2].slip,
      telemetry.wheels[3].slip
    );
    const brakeVol =
      phase === "playing" &&
      telemetry.speedKmh > 6 &&
      (telemetry.handbrake || telemetry.brake > 0.35 || maxSlip > 0.48)
        ? Math.min(0.55, maxSlip * 0.5 + (telemetry.handbrake ? 0.28 : 0))
        : 0;
    this.brakeGain?.gain.setTargetAtTime(brakeVol, now, 0.05);

    // Swaying forest canopy breeze
    const breeze = 260 + Math.sin(now * 0.35) * 90 + Math.cos(now * 0.17) * 55;
    this.windFilter?.frequency.setTargetAtTime(breeze, now, 0.25);
    this.windGain?.gain.setTargetAtTime(0.18 + Math.sin(now * 0.22) * 0.06, now, 0.3);

    // Occasional distant tropical bird calls
    this.birdTimer -= dt;
    if (this.birdTimer <= 0) {
      this.birdTimer = 4.5 + Math.random() * 7.5;
      this.playForestBird(ctx);
    }
  }

  public dispose() {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.initialized = false;
  }
}

export const audioEngine = new ProceduralAudioEngine();
