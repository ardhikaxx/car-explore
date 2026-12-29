import type { GameSettings, SurfaceType, VehicleTelemetry } from "@/src/types/game";

/**
 * Procedural Web Audio Engine for CAR SIMULATOR.
 * - Strictly respects browser autoplay policy (never starts until user interaction).
 * - Multi-layer physical internal-combustion UTV engine synthesis:
 *   custom 4-stroke combustion PeriodicWave harmonics, asymmetric exhaust saturation,
 *   lumpy off-road idle modulation, pressurized exhaust/intake air roar,
 *   throttle-load chest punch, CVT/turbo induction whine, gear-shift acoustic cut,
 *   and off-throttle exhaust decel burble.
 * - Layered stereo forest canopy breeze & rustling leaves, swelling cicada chorus,
 *   distant rhythmic crickets, and stereo tropical birdsong.
 */
class ProceduralAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;

  // Multi-layer physical engine synthesis nodes
  private fireOscMain: OscillatorNode | null = null; // primary firing order (4-stroke)
  private fireOscSub: OscillatorNode | null = null; // half-order crankshaft rumble
  private fireOscGrowl: OscillatorNode | null = null; // detuned cylinder pair bark
  private idleLfo: OscillatorNode | null = null; // lumpy off-road idle flutter
  private idleLfoDepth: GainNode | null = null;
  private engineDriveGain: GainNode | null = null; // feeds asymmetric exhaust waveshaper
  private exhaustBodyFilter: BiquadFilterNode | null = null;
  private exhaustMidPeak: BiquadFilterNode | null = null;
  private exhaustLowpass: BiquadFilterNode | null = null;
  private intakeNoiseFilter: BiquadFilterNode | null = null;
  private intakeNoiseGain: GainNode | null = null;
  private turboOsc: OscillatorNode | null = null;
  private turboGain: GainNode | null = null;
  private engineShiftGate: GainNode | null = null;

  // Tire gravel/mud/water & braking noise channels
  private tireGain: GainNode | null = null;
  private tireFilter: BiquadFilterNode | null = null;
  private splashGain: GainNode | null = null;
  private splashLowGain: GainNode | null = null;
  private brakeGain: GainNode | null = null;

  // Layered stereo forest breeze (deep air + leaf rustle)
  private airGain: GainNode | null = null;
  private airFilter: BiquadFilterNode | null = null;
  private leafGain: GainNode | null = null;
  private leafFilter: BiquadFilterNode | null = null;
  private leafPanner: StereoPannerNode | null = null;

  private whiteNoiseBuf: AudioBuffer | null = null;

  private initialized = false;
  private birdTimer = 3.2;
  private cicadaTimer = 1.4;
  private cricketTimer = 0.9;
  private prevGear = "N";
  private prevThrottle = 0;
  private burbleCooldown = 0;
  private pebbleTimer = 0;

  public unlock() {
    if (typeof window === "undefined") return;
    if (!this.initialized) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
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

  /**
   * Sculpted asymmetric exhaust saturation curve: adds warm 2nd/3rd-order mechanical growl
   * under throttle load without harsh digital clipping buzz.
   */
  private createExhaustShaperCurve(): Float32Array<ArrayBuffer> {
    const samples = 1024;
    const curve = new Float32Array(new ArrayBuffer(samples * 4));
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      // Warm asymmetric soft-clipping (exhaust valve compression feel)
      const asym = x >= 0 ? Math.tanh(x * 2.4) : Math.tanh(x * 1.75) * 0.92;
      curve[i] = asym;
    }
    return curve;
  }

  /**
   * Custom PeriodicWave approximating real 4-stroke off-road combustion firing pulses:
   * strong low-order firing fundamentals with damped upper harmonics (never buzzy like raw sawtooth).
   */
  private createCombustionWave(ctx: AudioContext): PeriodicWave {
    const real = new Float32Array([
      0,
      0.85,  // 1st harmonic (firing fundamental)
      0.72,  // 2nd (strong cylinder pulse)
      0.46,  // 3rd (throaty mid bark)
      0.28,  // 4th
      0.16,  // 5th
      0.09,  // 6th
      0.05,  // 7th
      0.025, // 8th
      0.012, // 9th
    ]);
    const imag = new Float32Array([
      0,
      0.15,
      -0.22,
      0.18,
      -0.1,
      0.06,
      -0.03,
      0.015,
      -0.008,
      0.004,
    ]);
    return ctx.createPeriodicWave(real, imag, { disableNormalization: false });
  }

  /**
   * Generates a long, uncorrelated stereo pink/brown noise buffer with crossfaded
   * seamless loop edges so forest breeze and exhaust air sound wide and organic.
   */
  private createStereoNatureNoise(ctx: AudioContext, seconds = 10): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    const fadeLen = Math.min(Math.floor(ctx.sampleRate * 0.5), Math.floor(len * 0.1));

    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
        b6 = white * 0.115926;
        data[i] = Math.max(-1, Math.min(1, pink));
      }
      for (let i = 0; i < fadeLen; i++) {
        const t = i / fadeLen;
        const tailIdx = len - fadeLen + i;
        data[i] = data[i] * t + data[tailIdx] * (1 - t);
      }
    }
    return buf;
  }

  private createWhiteNoiseBuffer(ctx: AudioContext, seconds = 6): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  private setupGraph(ctx: AudioContext) {
    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
    this.masterGain = master;

    const stereoPinkBuf = this.createStereoNatureNoise(ctx, 10);
    const whiteBuf = this.createWhiteNoiseBuffer(ctx, 6);
    this.whiteNoiseBuf = whiteBuf;

    // --- 1. REALISTIC MULTI-LAYER OFF-ROAD UTV ENGINE BUS ---
    const engBus = ctx.createGain();
    engBus.gain.value = 0.35;
    engBus.connect(master);
    this.engineGain = engBus;

    // Gear-shift momentary torque dip gate
    const shiftGate = ctx.createGain();
    shiftGate.gain.value = 1.0;
    shiftGate.connect(engBus);
    this.engineShiftGate = shiftGate;

    // Exhaust muffler & header resonant acoustic chain
    const exhaustLowpass = ctx.createBiquadFilter();
    exhaustLowpass.type = "lowpass";
    exhaustLowpass.frequency.value = 280;
    exhaustLowpass.Q.value = 1.15;

    const exhaustMidPeak = ctx.createBiquadFilter();
    exhaustMidPeak.type = "peaking";
    exhaustMidPeak.frequency.value = 195; // throaty manifold growl formant
    exhaustMidPeak.Q.value = 1.6;
    exhaustMidPeak.gain.value = 5.0;

    const exhaustBodyFilter = ctx.createBiquadFilter();
    exhaustBodyFilter.type = "peaking";
    exhaustBodyFilter.frequency.value = 88; // deep muffler bass punch
    exhaustBodyFilter.Q.value = 1.4;
    exhaustBodyFilter.gain.value = 6.5;

    const shaper = ctx.createWaveShaper();
    shaper.curve = this.createExhaustShaperCurve();
    shaper.oversample = "2x";

    const driveGain = ctx.createGain();
    driveGain.gain.value = 0.55;

    // Idle combustion chop modulation (authentic uneven off-road firing pulse)
    const chopGain = ctx.createGain();
    chopGain.gain.value = 0.82;
    const idleLfo = ctx.createOscillator();
    idleLfo.type = "sine";
    idleLfo.frequency.value = 12.5;
    const idleLfoDepth = ctx.createGain();
    idleLfoDepth.gain.value = 0.24;
    idleLfo.connect(idleLfoDepth).connect(chopGain.gain);
    idleLfo.start();

    driveGain
      .connect(shaper)
      .connect(exhaustBodyFilter)
      .connect(exhaustMidPeak)
      .connect(exhaustLowpass)
      .connect(chopGain)
      .connect(shiftGate);

    this.engineDriveGain = driveGain;
    this.exhaustBodyFilter = exhaustBodyFilter;
    this.exhaustMidPeak = exhaustMidPeak;
    this.exhaustLowpass = exhaustLowpass;
    this.idleLfo = idleLfo;
    this.idleLfoDepth = idleLfoDepth;

    const combustionWave = this.createCombustionWave(ctx);

    // Primary cylinder firing wave
    const fireMain = ctx.createOscillator();
    fireMain.setPeriodicWave(combustionWave);
    fireMain.frequency.value = 34;
    const gMain = ctx.createGain();
    gMain.gain.value = 0.55;
    fireMain.connect(gMain).connect(driveGain);

    // Half-order crankshaft sub-thump (gives weighty diesel/tactical UTV chest rumble)
    const fireSub = ctx.createOscillator();
    fireSub.type = "triangle";
    fireSub.frequency.value = 17;
    const gSub = ctx.createGain();
    gSub.gain.value = 0.58;
    fireSub.connect(gSub).connect(driveGain);

    // Slightly detuned 1.5x cylinder pair harmonic for organic mechanical roughness (not synthetic unison)
    const fireGrowl = ctx.createOscillator();
    fireGrowl.setPeriodicWave(combustionWave);
    fireGrowl.frequency.value = 51.3;
    const gGrowl = ctx.createGain();
    gGrowl.gain.value = 0.26;
    fireGrowl.connect(gGrowl).connect(driveGain);

    fireMain.start();
    fireSub.start();
    fireGrowl.start();
    this.fireOscMain = fireMain;
    this.fireOscSub = fireSub;
    this.fireOscGrowl = fireGrowl;

    // Pressurized exhaust gas & airbox intake roar (broadband physical engine air sound!)
    const intakeSrc = ctx.createBufferSource();
    intakeSrc.buffer = stereoPinkBuf;
    intakeSrc.loop = true;
    const intakeFilter = ctx.createBiquadFilter();
    intakeFilter.type = "bandpass";
    intakeFilter.frequency.value = 180;
    intakeFilter.Q.value = 0.95;
    const intakeGain = ctx.createGain();
    intakeGain.gain.value = 0.14;
    intakeSrc.connect(intakeFilter).connect(intakeGain).connect(shiftGate);
    intakeSrc.start(0, 1.3);
    this.intakeNoiseFilter = intakeFilter;
    this.intakeNoiseGain = intakeGain;

    // Subtle CVT / turbocharger mechanical induction whine under throttle load
    const turboOsc = ctx.createOscillator();
    turboOsc.type = "sine";
    turboOsc.frequency.value = 580;
    const turboFilter = ctx.createBiquadFilter();
    turboFilter.type = "bandpass";
    turboFilter.frequency.value = 1100;
    turboFilter.Q.value = 2.0;
    const turboGain = ctx.createGain();
    turboGain.gain.value = 0.0;
    turboOsc.connect(turboFilter).connect(turboGain).connect(engBus);
    turboOsc.start();
    this.turboOsc = turboOsc;
    this.turboGain = turboGain;

    // --- 2. TIRE SURFACE ROLLING NOISE (Gravel / Dirt / Mud) ---
    const tireSrc = ctx.createBufferSource();
    tireSrc.buffer = stereoPinkBuf;
    tireSrc.loop = true;
    const tireFilter = ctx.createBiquadFilter();
    tireFilter.type = "bandpass";
    tireFilter.frequency.value = 560;
    tireFilter.Q.value = 1.05;
    const tireGain = ctx.createGain();
    tireGain.gain.value = 0;
    tireSrc.connect(tireFilter).connect(tireGain).connect(engBus);
    tireSrc.start(0, 4.1);
    this.tireFilter = tireFilter;
    this.tireGain = tireGain;

    // --- 3. WATER PUDDLE SPLASH (Dual-band spray + fluid churn) ---
    const splashSrc = ctx.createBufferSource();
    splashSrc.buffer = stereoPinkBuf;
    splashSrc.loop = true;
    const splashFilter = ctx.createBiquadFilter();
    splashFilter.type = "bandpass";
    splashFilter.frequency.value = 1650;
    splashFilter.Q.value = 0.65;
    const splashGain = ctx.createGain();
    splashGain.gain.value = 0;
    splashSrc.connect(splashFilter).connect(splashGain).connect(engBus);

    const splashLowFilter = ctx.createBiquadFilter();
    splashLowFilter.type = "bandpass";
    splashLowFilter.frequency.value = 380;
    splashLowFilter.Q.value = 0.9;
    const splashLowGain = ctx.createGain();
    splashLowGain.gain.value = 0;
    splashSrc.connect(splashLowFilter).connect(splashLowGain).connect(engBus);
    splashSrc.start(0, 2.2);
    this.splashGain = splashGain;
    this.splashLowGain = splashLowGain;

    // --- 4. BRAKING / LOOSE DIRT SKID ---
    const brakeSrc = ctx.createBufferSource();
    brakeSrc.buffer = stereoPinkBuf;
    brakeSrc.loop = true;
    const brakeFilter = ctx.createBiquadFilter();
    brakeFilter.type = "bandpass";
    brakeFilter.frequency.value = 820;
    brakeFilter.Q.value = 1.8;
    const brakeGain = ctx.createGain();
    brakeGain.gain.value = 0;
    brakeSrc.connect(brakeFilter).connect(brakeGain).connect(engBus);
    brakeSrc.start(0, 6.4);
    this.brakeGain = brakeGain;

    // --- 5. FOREST AMBIENCE BUS (Warm Stereo Breeze + Rustling Leaves + Organic Cicadas/Crickets + Birds) ---
    const ambBus = ctx.createGain();
    ambBus.gain.value = 0.3;
    const ambWarmth = ctx.createBiquadFilter();
    ambWarmth.type = "lowpass";
    ambWarmth.frequency.value = 7200;
    ambWarmth.Q.value = 0.5;
    ambBus.connect(ambWarmth).connect(master);
    this.ambienceGain = ambBus;

    // 5a. Deep forest air bed
    const airSrc = ctx.createBufferSource();
    airSrc.buffer = stereoPinkBuf;
    airSrc.loop = true;
    const airFilter = ctx.createBiquadFilter();
    airFilter.type = "lowpass";
    airFilter.frequency.value = 240;
    airFilter.Q.value = 0.65;
    const airGain = ctx.createGain();
    airGain.gain.value = 0.16;
    airSrc.connect(airFilter).connect(airGain).connect(ambBus);
    airSrc.start();
    this.airFilter = airFilter;
    this.airGain = airGain;

    // 5b. Canopy leaf rustle layer
    const leafSrc = ctx.createBufferSource();
    leafSrc.buffer = stereoPinkBuf;
    leafSrc.loop = true;
    const leafHighpass = ctx.createBiquadFilter();
    leafHighpass.type = "highpass";
    leafHighpass.frequency.value = 480;
    const leafFilter = ctx.createBiquadFilter();
    leafFilter.type = "bandpass";
    leafFilter.frequency.value = 1250;
    leafFilter.Q.value = 0.65;
    const leafGain = ctx.createGain();
    leafGain.gain.value = 0.05;
    const leafPanner = ctx.createStereoPanner();
    leafPanner.pan.value = 0;
    leafSrc
      .connect(leafHighpass)
      .connect(leafFilter)
      .connect(leafGain)
      .connect(leafPanner)
      .connect(ambBus);
    leafSrc.start(0, 3.7);
    this.leafFilter = leafFilter;
    this.leafGain = leafGain;
    this.leafPanner = leafPanner;
  }

  /**
   * Brief off-throttle exhaust decel burble / muffled back-pressure rumble
   * when lifting off the gas at medium-high RPM.
   */
  private playExhaustBurble(ctx: AudioContext) {
    if (!this.engineGain || !this.whiteNoiseBuf) return;
    const now = ctx.currentTime;
    const pops = 2 + Math.floor(Math.random() * 2);
    for (let i = 0; i < pops; i++) {
      const t0 = now + i * (0.065 + Math.random() * 0.045);
      const dur = 0.055 + Math.random() * 0.03;
      const src = ctx.createBufferSource();
      src.buffer = this.whiteNoiseBuf;

      const lp = ctx.createBiquadFilter();
      lp.type = "bandpass";
      lp.frequency.value = 105 + Math.random() * 55;
      lp.Q.value = 2.2;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(0.22, t0 + 0.01);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

      src.connect(lp).connect(env).connect(this.engineGain);
      src.start(t0, Math.random() * 3);
      src.stop(t0 + dur + 0.02);
    }
  }

  /**
   * Crisp loose gravel pebble ping/crunch kicked up into wheel arches on rocky dirt trails.
   */
  private playGravelTick(ctx: AudioContext, intensity: number) {
    if (!this.engineGain || !this.whiteNoiseBuf) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuf;

    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 1400 + Math.random() * 1900;
    bp.Q.value = 3.5;

    const env = ctx.createGain();
    const peak = Math.min(0.11, 0.035 + intensity * 0.07);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.024);

    const panner = ctx.createStereoPanner();
    panner.pan.value = (Math.random() - 0.5) * 1.4;

    src.connect(bp).connect(env).connect(panner).connect(this.engineGain);
    src.start(now, Math.random() * 4);
    src.stop(now + 0.03);
  }

  private playCicadaSwell(ctx: AudioContext) {
    if (!this.ambienceGain || !this.whiteNoiseBuf) return;
    const now = ctx.currentTime;
    const dur = 3.8 + Math.random() * 3.4;
    const centerFreq = 4600 + Math.random() * 1400;
    const flutterHz = 42 + Math.random() * 28;
    const peakGain = 0.018 + Math.random() * 0.014;
    const panPos = (Math.random() - 0.5) * 1.45;

    const noise = ctx.createBufferSource();
    noise.buffer = this.whiteNoiseBuf;
    noise.loop = true;

    const bp1 = ctx.createBiquadFilter();
    bp1.type = "bandpass";
    bp1.frequency.setValueAtTime(centerFreq * 0.94, now);
    bp1.frequency.linearRampToValueAtTime(centerFreq * 1.03, now + dur * 0.45);
    bp1.frequency.linearRampToValueAtTime(centerFreq * 0.92, now + dur);
    bp1.Q.value = 9.5;

    const bp2 = ctx.createBiquadFilter();
    bp2.type = "peaking";
    bp2.frequency.value = centerFreq * 1.32;
    bp2.Q.value = 6.0;
    bp2.gain.value = 4.5;

    const flutterGain = ctx.createGain();
    flutterGain.gain.value = 0.65;
    const flutterOsc = ctx.createOscillator();
    flutterOsc.type = "sine";
    flutterOsc.frequency.value = flutterHz;
    const flutterDepth = ctx.createGain();
    flutterDepth.gain.value = 0.32;
    flutterOsc.connect(flutterDepth).connect(flutterGain.gain);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peakGain, now + dur * 0.36);
    env.gain.setValueAtTime(peakGain * 0.92, now + dur * 0.64);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    const panner = ctx.createStereoPanner();
    panner.pan.value = panPos;

    noise
      .connect(bp1)
      .connect(bp2)
      .connect(flutterGain)
      .connect(env)
      .connect(panner)
      .connect(this.ambienceGain);

    noise.start(now, Math.random() * 4);
    flutterOsc.start(now);
    noise.stop(now + dur + 0.05);
    flutterOsc.stop(now + dur + 0.05);
  }

  private playForestCricket(ctx: AudioContext) {
    if (!this.ambienceGain) return;
    const now = ctx.currentTime;
    const carrierHz = 3650 + Math.random() * 750;
    const pulses = 3 + Math.floor(Math.random() * 3);
    const pulseDur = 0.028 + Math.random() * 0.008;
    const pulseGap = 0.044 + Math.random() * 0.012;
    const panPos = (Math.random() - 0.5) * 1.5;
    const level = 0.009 + Math.random() * 0.007;

    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.value = carrierHz;

    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = carrierHz;
    bp.Q.value = 5.0;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);

    for (let i = 0; i < pulses; i++) {
      const t0 = now + i * pulseGap;
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(level, t0 + pulseDur * 0.3);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + pulseDur);
    }

    const panner = ctx.createStereoPanner();
    panner.pan.value = panPos;

    osc.connect(bp).connect(env).connect(panner).connect(this.ambienceGain);
    const totalDur = pulses * pulseGap + 0.06;
    osc.start(now);
    osc.stop(now + totalDur);
  }

  private playForestBird(ctx: AudioContext) {
    if (!this.ambienceGain) return;
    const now = ctx.currentTime;
    const pattern = Math.floor(Math.random() * 3);
    const panner = ctx.createStereoPanner();
    panner.pan.value = (Math.random() - 0.5) * 1.6;

    const distFilter = ctx.createBiquadFilter();
    distFilter.type = "lowpass";
    distFilter.frequency.value = 3400;
    distFilter.connect(panner).connect(this.ambienceGain);

    if (pattern === 0) {
      const f1 = 1650 + Math.random() * 650;
      const f2 = f1 * (0.78 + Math.random() * 0.12);
      [
        { freq: f1, endFreq: f1 * 1.08, delay: 0, dur: 0.18 },
        { freq: f2, endFreq: f2 * 0.94, delay: 0.24, dur: 0.24 },
      ].forEach((n) => {
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(n.freq, now + n.delay);
        osc.frequency.exponentialRampToValueAtTime(n.endFreq, now + n.delay + n.dur);
        env.gain.setValueAtTime(0.0001, now + n.delay);
        env.gain.linearRampToValueAtTime(0.022, now + n.delay + n.dur * 0.25);
        env.gain.exponentialRampToValueAtTime(0.0001, now + n.delay + n.dur);
        osc.connect(env).connect(distFilter);
        osc.start(now + n.delay);
        osc.stop(now + n.delay + n.dur + 0.03);
      });
    } else {
      const baseFreq = 1950 + Math.random() * 950;
      const notes = 2 + Math.floor(Math.random() * 3);
      for (let i = 0; i < notes; i++) {
        const start = now + i * (0.12 + Math.random() * 0.05);
        const dur = 0.085 + Math.random() * 0.06;
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(baseFreq * (0.92 + Math.random() * 0.18), start);
        osc.frequency.exponentialRampToValueAtTime(
          baseFreq * (1.12 + Math.random() * 0.16),
          start + dur * 0.55
        );
        osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.88, start + dur);
        env.gain.setValueAtTime(0.0001, start);
        env.gain.linearRampToValueAtTime(0.019, start + dur * 0.28);
        env.gain.exponentialRampToValueAtTime(0.0001, start + dur);
        osc.connect(env).connect(distFilter);
        osc.start(start);
        osc.stop(start + dur + 0.03);
      }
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
    const engineScale = phase === "playing" ? settings.engineVolume : settings.engineVolume * 0.26;
    this.engineGain?.gain.setTargetAtTime(engineScale * 0.56, now, 0.08);
    this.ambienceGain?.gain.setTargetAtTime(settings.ambienceVolume * 0.72, now, 0.15);

    // --- PHYSICAL MULTI-LAYER ENGINE SYNTHESIS ---
    // Firing frequency of a real 4-stroke 4-cylinder off-road UTV (2 firings per crank rev = RPM / 30)
    const rpm = Math.max(820, Math.min(6800, telemetry.rpm));
    const rpmNorm = (rpm - 820) / 5980;
    const load = phase === "playing" ? Math.max(telemetry.throttle, telemetry.gear === "R" ? telemetry.brake * 0.75 : 0) : 0;

    // Subtle organic crankshaft firing micro-jitter so engine never sounds sterile/electronic
    const microJitter = 1.0 + Math.sin(now * 27.3) * 0.006 + Math.cos(now * 14.7) * 0.005;
    const fireHz = (rpm / 30.0) * microJitter; // ~28 Hz idle -> ~220 Hz redline!

    this.fireOscMain?.frequency.setTargetAtTime(fireHz, now, 0.035);
    this.fireOscSub?.frequency.setTargetAtTime(fireHz * 0.5, now, 0.035);
    // Slight cylinder-pair harmonic spread (~1.495x) creates rich mechanical growl
    this.fireOscGrowl?.frequency.setTargetAtTime(fireHz * 1.495, now, 0.035);

    // Lumpy choppy idle at low RPM -> smooths out as cylinders fire faster at high RPM
    this.idleLfo?.frequency.setTargetAtTime(10.5 + rpmNorm * 26.0, now, 0.05);
    const chopAmount = (1.0 - rpmNorm * 0.78) * (0.28 - load * 0.08);
    this.idleLfoDepth?.gain.setTargetAtTime(Math.max(0.03, chopAmount), now, 0.08);

    // Exhaust drive saturation increases heavily under throttle load (warm roaring bark!)
    const drive = 0.34 + load * 0.68 + rpmNorm * 0.25;
    this.engineDriveGain?.gain.setTargetAtTime(drive, now, 0.05);

    // Exhaust muffler & manifold formants open up realistically with RPM and throttle load
    this.exhaustBodyFilter?.frequency.setTargetAtTime(78 + rpmNorm * 58, now, 0.06);
    this.exhaustMidPeak?.frequency.setTargetAtTime(165 + rpmNorm * 260, now, 0.06);
    this.exhaustMidPeak?.gain.setTargetAtTime(3.5 + load * 6.5, now, 0.06);
    this.exhaustLowpass?.frequency.setTargetAtTime(
      175 + rpmNorm * 560 + load * 420,
      now,
      0.045
    );

    // Pressurized exhaust air & intake throat roar (crucial for realistic mechanical tone!)
    this.intakeNoiseFilter?.frequency.setTargetAtTime(150 + rpmNorm * 680 + load * 260, now, 0.06);
    const intakeVol = 0.06 + rpmNorm * 0.14 + load * 0.22;
    this.intakeNoiseGain?.gain.setTargetAtTime(intakeVol, now, 0.06);

    // Subtle CVT / turbo induction spool whine only audible under brisk acceleration
    this.turboOsc?.frequency.setTargetAtTime(520 + rpmNorm * 1350 + load * 220, now, 0.08);
    const turboVol = phase === "playing" ? Math.max(0, (rpmNorm - 0.15) * load * 0.032) : 0;
    this.turboGain?.gain.setTargetAtTime(turboVol, now, 0.1);

    // Gear-shift momentary acoustic torque dip when upshifting D1->D2->D3->D4->D5
    if (
      phase === "playing" &&
      telemetry.gear !== this.prevGear &&
      telemetry.gear.startsWith("D") &&
      this.prevGear.startsWith("D") &&
      this.engineShiftGate
    ) {
      this.engineShiftGate.gain.cancelScheduledValues(now);
      this.engineShiftGate.gain.setValueAtTime(1.0, now);
      this.engineShiftGate.gain.linearRampToValueAtTime(0.45, now + 0.045);
      this.engineShiftGate.gain.linearRampToValueAtTime(1.0, now + 0.16);
    }
    this.prevGear = telemetry.gear;

    // Off-throttle exhaust burble when lifting off gas at mid-high RPM
    this.burbleCooldown = Math.max(0, this.burbleCooldown - dt);
    if (
      phase === "playing" &&
      this.prevThrottle > 0.35 &&
      telemetry.throttle < 0.08 &&
      rpm > 2400 &&
      this.burbleCooldown <= 0
    ) {
      this.burbleCooldown = 1.4;
      this.playExhaustBurble(ctx);
    }
    this.prevThrottle = telemetry.throttle;

    // --- TIRE SURFACE ROLLING, GRAVEL TICKS, WATER SPLASH & SKID ---
    const speedFactor = Math.min(1, telemetry.speedKmh / 55);
    const surfFreqMap: Record<SurfaceType, number> = {
      road: 520,
      gravel: 880,
      mud: 310,
      water: 1050,
      forest: 430,
      grass: 390,
    };
    this.tireFilter?.frequency.setTargetAtTime(
      surfFreqMap[telemetry.surface] + speedFactor * 360,
      now,
      0.08
    );
    const tireVol = phase === "playing" && telemetry.groundedWheels > 0 ? speedFactor * 0.42 : 0;
    this.tireGain?.gain.setTargetAtTime(tireVol, now, 0.06);

    // Individual loose gravel pebbles hitting wheel wells on dirt/gravel trails
    if (
      phase === "playing" &&
      telemetry.groundedWheels > 0 &&
      telemetry.speedKmh > 12 &&
      (telemetry.surface === "gravel" || telemetry.surface === "road")
    ) {
      this.pebbleTimer -= dt * (1 + speedFactor * 3.5);
      if (this.pebbleTimer <= 0) {
        this.pebbleTimer =
          telemetry.surface === "gravel"
            ? 0.08 + Math.random() * 0.16
            : 0.22 + Math.random() * 0.45;
        this.playGravelTick(ctx, speedFactor);
      }
    }

    // Dual-band water splash spray + fluid tire churn when crossing puddles
    const splashVol =
      phase === "playing" && telemetry.inWater && telemetry.speedKmh > 2.5
        ? Math.min(0.85, (telemetry.speedKmh / 28) * 0.78)
        : 0;
    this.splashGain?.gain.setTargetAtTime(splashVol * 0.72, now, 0.06);
    this.splashLowGain?.gain.setTargetAtTime(splashVol * 0.55, now, 0.06);

    // Braking / handbrake loose-dirt slide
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
        ? Math.min(0.5, maxSlip * 0.46 + (telemetry.handbrake ? 0.25 : 0))
        : 0;
    this.brakeGain?.gain.setTargetAtTime(brakeVol, now, 0.05);

    // --- LAYERED STEREO FOREST AMBIENCE ---
    const gustWave =
      0.5 +
      0.26 * Math.sin(now * 0.13) +
      0.16 * Math.sin(now * 0.29 + 1.4) +
      0.08 * Math.cos(now * 0.51 + 0.7);
    const gustCurve = Math.max(0, Math.min(1, gustWave));
    const speedWindBoost = phase === "playing" ? Math.min(0.35, speedFactor * 0.32) : 0;

    this.airFilter?.frequency.setTargetAtTime(190 + gustCurve * 150 + speedWindBoost * 160, now, 0.4);
    this.airGain?.gain.setTargetAtTime(0.11 + gustCurve * 0.12 + speedWindBoost * 0.09, now, 0.45);

    this.leafFilter?.frequency.setTargetAtTime(950 + gustCurve * 850, now, 0.35);
    this.leafGain?.gain.setTargetAtTime(0.025 + gustCurve * gustCurve * 0.11, now, 0.4);
    this.leafPanner?.pan.setTargetAtTime(Math.sin(now * 0.19) * 0.55, now, 0.6);

    this.cicadaTimer -= dt;
    if (this.cicadaTimer <= 0) {
      this.cicadaTimer = 5.5 + Math.random() * 6.5;
      this.playCicadaSwell(ctx);
    }

    this.cricketTimer -= dt;
    if (this.cricketTimer <= 0) {
      this.cricketTimer = 1.6 + Math.random() * 3.2;
      this.playForestCricket(ctx);
    }

    this.birdTimer -= dt;
    if (this.birdTimer <= 0) {
      this.birdTimer = 5.0 + Math.random() * 8.0;
      this.playForestBird(ctx);
    }
  }

  public dispose() {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.whiteNoiseBuf = null;
    this.initialized = false;
  }
}

export const audioEngine = new ProceduralAudioEngine();
