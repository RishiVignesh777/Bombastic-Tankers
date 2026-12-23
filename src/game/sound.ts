import { ArmorArc } from './physics';
import { clampVolume } from './settings';

/**
 * Procedural Web Audio synthesizer for cannon report, breech reload clank,
 * armor hits, and target destruction. Zero external audio asset dependencies.
 */
export interface EngineAudioTargets {
  frequencyHz: number;
  harmonicHz: number;
  filterHz: number;
  gain: number;
}

/**
 * Computes target pitch and volume for the player tank engine from throttle load (0..1).
 */
export function computeEngineTargets(load: number, reverse = false): EngineAudioTargets {
  const clamped = Math.max(0, Math.min(1, load));
  const pitchScale = reverse ? 0.88 : 1;
  return {
    frequencyHz: (34 + clamped * 44) * pitchScale,
    harmonicHz: (68 + clamped * 84) * pitchScale,
    filterHz: 115 + clamped * 205,
    gain: 0.042 + clamped * 0.098,
  };
}

export interface TurretHumTargets {
  rotating: boolean;
  frequencyHz: number;
  gain: number;
}

const TURRET_HUM_DEADBAND_RAD_S = 0.045;

/**
 * Computes target pitch and volume for the turret-rotation hum from yaw angular speed (rad/s).
 */
export function computeTurretHumTargets(angularSpeedRadPerSec: number): TurretHumTargets {
  const speed = Math.max(0, angularSpeedRadPerSec);
  if (speed <= TURRET_HUM_DEADBAND_RAD_S) {
    return { rotating: false, frequencyHz: 98, gain: 0 };
  }
  const norm = Math.min(1, (speed - TURRET_HUM_DEADBAND_RAD_S) / 1.4);
  return {
    rotating: true,
    frequencyHz: 98 + norm * 36,
    gain: 0.022 + norm * 0.036,
  };
}

export interface MenuMusicStep {
  bassHz: number;
  padHz: readonly [number, number];
  motifHz: number | null;
}

export const MENU_MUSIC_STEP_SEC = 0.6;
export const MENU_MUSIC_STEP_COUNT = 16;

const MENU_BASS_HZ = [
  73.42, 73.42, 73.42, 73.42, // D2
  58.27, 58.27, 58.27, 58.27, // Bb1
  65.41, 65.41, 65.41, 65.41, // C2
  55.0, 55.0, 55.0, 55.0, // A1
];

const MENU_PAD_CHORDS: ReadonlyArray<readonly [number, number]> = [
  [146.83, 220.0], // D3 + A3
  [116.54, 174.61], // Bb2 + F3
  [130.81, 196.0], // C3 + G3
  [110.0, 164.81], // A2 + E3
];

const MENU_MOTIF_HZ: ReadonlyArray<number | null> = [
  293.66, null, 349.23, null, // D4, -, F4, -
  329.63, null, 293.66, 261.63, // E4, -, D4, C4
  293.66, null, 392.0, null, // D4, -, G4, -
  349.23, null, 329.63, null, // F4, -, E4, -
];

/**
 * Pure step lookup for the looping 16-beat tactical main-menu music track.
 */
export function getMenuMusicStep(stepIndex: number): MenuMusicStep {
  const idx = ((stepIndex % MENU_MUSIC_STEP_COUNT) + MENU_MUSIC_STEP_COUNT) % MENU_MUSIC_STEP_COUNT;
  return {
    bassHz: MENU_BASS_HZ[idx],
    padHz: MENU_PAD_CHORDS[Math.floor(idx / 4)],
    motifHz: MENU_MOTIF_HZ[idx],
  };
}

class TankSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterVolume = 1;
  private noiseBuffer: AudioBuffer | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private engineLoad = 0;
  private engineRunning = false;
  private turretOsc: OscillatorNode | null = null;
  private turretSubOsc: OscillatorNode | null = null;
  private turretFilter: BiquadFilterNode | null = null;
  private turretGain: GainNode | null = null;
  private turretRunning = false;
  private menuMusicDesired = false;
  private menuMusicTimer: number | null = null;
  private menuMusicStep = 0;
  private menuMusicGain: GainNode | null = null;

  private getOutput(ctx: AudioContext): AudioNode {
    if (!this.masterGain) {
      const master = ctx.createGain();
      master.gain.value = this.masterVolume;
      master.connect(ctx.destination);
      this.masterGain = master;
    }
    return this.masterGain;
  }

  public getMasterVolume(): number {
    return this.masterVolume;
  }

  public setMasterVolume(volume: number): void {
    this.masterVolume = clampVolume(volume);
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.02);
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer) return this.noiseBuffer;
    const len = Math.floor(ctx.sampleRate * 1.0);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  public playCannonFire(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const noiseBuf = this.getNoiseBuffer(ctx);

    // Sharp muzzle crack transient (snappy high-frequency attack)
    const crack = ctx.createBufferSource();
    crack.buffer = noiseBuf;
    const crackFilter = ctx.createBiquadFilter();
    crackFilter.type = 'highpass';
    crackFilter.frequency.setValueAtTime(1750, now);
    const crackGain = ctx.createGain();
    crackGain.gain.setValueAtTime(0.38, now);
    crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    crack.connect(crackFilter);
    crackFilter.connect(crackGain);
    crackGain.connect(this.getOutput(ctx));
    crack.start(now);
    crack.stop(now + 0.085);

    // Low-end breech / recoil thump
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(155, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.22);
    oscGain.gain.setValueAtTime(0.38, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(oscGain);
    oscGain.connect(this.getOutput(ctx));
    osc.start(now);
    osc.stop(now + 0.3);

    // Filtered propellant boom tail
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2900, now);
    filter.frequency.exponentialRampToValueAtTime(145, now + 0.42);
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.32, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(this.getOutput(ctx));
    noise.start(now);
    noise.stop(now + 0.48);
  }

  public playReloadReady(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.055);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(gain);
    gain.connect(this.getOutput(ctx));
    osc.start(now);
    osc.stop(now + 0.08);
  }

  public playTargetHit(arc: ArmorArc, distanceScale = 1): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const vol = Math.max(0.25, Math.min(1, distanceScale));

    // Soft, short metallic "clink" (two tight high-frequency partials)
    const baseFreq = arc === 'front' ? 1480 : arc === 'side' ? 1180 : 960;
    const peak = (arc === 'rear' ? 0.11 : 0.085) * vol;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();
    osc1.type = 'triangle';
    osc2.type = 'sine';
    osc1.frequency.setValueAtTime(baseFreq, now);
    osc1.frequency.exponentialRampToValueAtTime(baseFreq * 0.82, now + 0.075);
    osc2.frequency.setValueAtTime(baseFreq * 1.62, now);
    osc2.frequency.exponentialRampToValueAtTime(baseFreq * 1.38, now + 0.065);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);

    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(this.getOutput(ctx));
    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.095);
    osc2.stop(now + 0.095);
  }

  public playTargetDestroy(distanceScale = 1): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const vol = Math.max(0.28, Math.min(1, distanceScale));
    const noiseBuf = this.getNoiseBuffer(ctx);

    // 1. Sharp shockwave snap
    const snap = ctx.createBufferSource();
    snap.buffer = noiseBuf;
    const snapFilter = ctx.createBiquadFilter();
    snapFilter.type = 'bandpass';
    snapFilter.frequency.setValueAtTime(1150, now);
    snapFilter.Q.value = 0.7;
    const snapGain = ctx.createGain();
    snapGain.gain.setValueAtTime(0.34 * vol, now);
    snapGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    snap.connect(snapFilter);
    snapFilter.connect(snapGain);
    snapGain.connect(this.getOutput(ctx));
    snap.start(now);
    snap.stop(now + 0.16);

    // 2. Deep sub-bass detonation drop
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(128, now);
    osc.frequency.exponentialRampToValueAtTime(24, now + 0.58);
    oscGain.gain.setValueAtTime(0.32 * vol, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.62);
    const oscFilter = ctx.createBiquadFilter();
    oscFilter.type = 'lowpass';
    oscFilter.frequency.setValueAtTime(420, now);
    oscFilter.frequency.exponentialRampToValueAtTime(80, now + 0.58);
    osc.connect(oscFilter);
    oscFilter.connect(oscGain);
    oscGain.connect(this.getOutput(ctx));
    osc.start(now);
    osc.stop(now + 0.64);

    // 3. Roaring debris & concussion tail
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1650, now);
    filter.frequency.exponentialRampToValueAtTime(95, now + 0.88);
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.36 * vol, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.92);
    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(this.getOutput(ctx));
    noise.start(now);
    noise.stop(now + 0.96);
  }

  public playEnemyFire(distance = 28): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const atten = Math.max(0.25, Math.min(1.0, 26 / Math.max(12, distance)));

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(102, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.24);
    gain.gain.setValueAtTime(0.19 * atten, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.27);
    osc.connect(gain);
    gain.connect(this.getOutput(ctx));
    osc.start(now);
    osc.stop(now + 0.29);

    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1250, now);
    filter.frequency.exponentialRampToValueAtTime(140, now + 0.34);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.16 * atten, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.getOutput(ctx));
    noise.start(now);
    noise.stop(now + 0.38);
  }

  public playArtilleryFire(distance = 65): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const atten = Math.max(0.28, Math.min(1.0, 48 / Math.max(18, distance)));

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(76, now);
    osc.frequency.exponentialRampToValueAtTime(24, now + 0.42);
    gain.gain.setValueAtTime(0.26 * atten, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    osc.connect(gain);
    gain.connect(this.getOutput(ctx));
    osc.start(now);
    osc.stop(now + 0.46);

    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(820, now);
    filter.frequency.exponentialRampToValueAtTime(95, now + 0.54);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.24 * atten, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.56);
    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.getOutput(ctx));
    noise.start(now);
    noise.stop(now + 0.58);
  }

  public playPlayerHit(arc: ArmorArc): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(arc === 'front' ? 380 : arc === 'side' ? 220 : 140, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.24);
    gain.gain.setValueAtTime(arc === 'rear' ? 0.3 : 0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(gain);
    gain.connect(this.getOutput(ctx));
    osc.start(now);
    osc.stop(now + 0.28);

    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(620, now);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.24, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.getOutput(ctx));
    noise.start(now);
    noise.stop(now + 0.22);
  }

  public playVictoryFanfare(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [330, 440, 554.37, 659.25];
    notes.forEach((freq, i) => {
      const start = now + i * 0.09;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.11, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.38);
      osc.connect(gain);
      gain.connect(this.getOutput(ctx));
      osc.start(start);
      osc.stop(start + 0.4);
    });
  }

  public playDefeatSting(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [220, 185, 146.83];
    notes.forEach((freq, i) => {
      const start = now + i * 0.14;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, start);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.9, start + 0.35);
      gain.gain.setValueAtTime(0.12, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.38);
      osc.connect(gain);
      gain.connect(this.getOutput(ctx));
      osc.start(start);
      osc.stop(start + 0.4);
    });
  }

  public playSmokeDeploy(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Staggered smoke grenade launcher pop thumps
    [0, 0.065].forEach((offset) => {
      const t = now + offset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(165, t);
      osc.frequency.exponentialRampToValueAtTime(48, t + 0.14);
      gain.gain.setValueAtTime(0.18, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      osc.connect(gain);
      gain.connect(this.getOutput(ctx));
      osc.start(t);
      osc.stop(t + 0.18);
    });

    // Pressurized aerosol smoke hiss
    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1350, now + 0.04);
    filter.frequency.exponentialRampToValueAtTime(420, now + 0.56);
    filter.Q.value = 0.85;
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.001, now);
    nGain.gain.linearRampToValueAtTime(0.24, now + 0.08);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.getOutput(ctx));
    noise.start(now);
    noise.stop(now + 0.6);
  }

  public playCoverHit(destroyed: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(destroyed ? 920 : 1280, now);
    filter.frequency.exponentialRampToValueAtTime(destroyed ? 110 : 280, now + (destroyed ? 0.58 : 0.18));
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(destroyed ? 0.28 : 0.14, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + (destroyed ? 0.62 : 0.2));
    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.getOutput(ctx));
    noise.start(now);
    noise.stop(now + (destroyed ? 0.64 : 0.22));

    if (destroyed) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(92, now);
      osc.frequency.exponentialRampToValueAtTime(28, now + 0.44);
      g.gain.setValueAtTime(0.24, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.46);
      osc.connect(g);
      g.connect(this.getOutput(ctx));
      osc.start(now);
      osc.stop(now + 0.48);
    }
  }

  private ensureEngineNodes(ctx: AudioContext): boolean {
    if (this.engineRunning && this.engineOsc && this.engineSubOsc && this.engineFilter && this.engineGain) {
      return true;
    }
    try {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 34;

      const subOsc = ctx.createOscillator();
      subOsc.type = 'triangle';
      subOsc.frequency.value = 68;

      const subGain = ctx.createGain();
      subGain.gain.value = 0.55;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 115;
      filter.Q.value = 1.4;

      const gain = ctx.createGain();
      gain.gain.value = 0;

      osc.connect(filter);
      subOsc.connect(subGain);
      subGain.connect(filter);
      filter.connect(gain);
      gain.connect(this.getOutput(ctx));

      osc.start();
      subOsc.start();

      this.engineOsc = osc;
      this.engineSubOsc = subOsc;
      this.engineFilter = filter;
      this.engineGain = gain;
      this.engineRunning = true;
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Updates the continuous player tank engine loop based on throttle (-1..1).
   * Pitch and volume ramp smoothly up the longer/harder W or S is held and
   * settle back to a quiet idle when released.
   */
  public updateEngine(throttle: number, dt: number, active: boolean): void {
    if (!active) {
      this.engineLoad = Math.max(0, this.engineLoad - dt * 2.2);
      if (this.engineRunning && this.ctx && this.engineGain) {
        this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
      }
      return;
    }

    const absThrottle = Math.min(1, Math.abs(throttle));
    if (!this.engineRunning) {
      if (absThrottle > 0) {
        const ctx = this.ensureContext();
        if (!ctx || !this.ensureEngineNodes(ctx)) return;
      } else if (this.ctx && this.ctx.state === 'running') {
        if (!this.ensureEngineNodes(this.ctx)) return;
      } else {
        return;
      }
    }

    if (!this.ctx || !this.engineOsc || !this.engineSubOsc || !this.engineFilter || !this.engineGain) {
      return;
    }

    const safeDt = Math.min(Math.max(dt, 0), 0.1);
    const rate = absThrottle > this.engineLoad ? 1.55 : 1.9;
    this.engineLoad += (absThrottle - this.engineLoad) * Math.min(1, safeDt * rate);

    const targets = computeEngineTargets(this.engineLoad, throttle < 0);
    const now = this.ctx.currentTime;
    this.engineOsc.frequency.setTargetAtTime(targets.frequencyHz, now, 0.06);
    this.engineSubOsc.frequency.setTargetAtTime(targets.harmonicHz, now, 0.06);
    this.engineFilter.frequency.setTargetAtTime(targets.filterHz, now, 0.06);
    this.engineGain.gain.setTargetAtTime(targets.gain, now, 0.07);
  }

  public stopEngine(): void {
    this.engineLoad = 0;
    if (this.engineOsc) {
      try {
        this.engineOsc.stop();
        this.engineOsc.disconnect();
      } catch {
        // ignore
      }
      this.engineOsc = null;
    }
    if (this.engineSubOsc) {
      try {
        this.engineSubOsc.stop();
        this.engineSubOsc.disconnect();
      } catch {
        // ignore
      }
      this.engineSubOsc = null;
    }
    if (this.engineFilter) {
      try {
        this.engineFilter.disconnect();
      } catch {
        // ignore
      }
      this.engineFilter = null;
    }
    if (this.engineGain) {
      try {
        this.engineGain.disconnect();
      } catch {
        // ignore
      }
      this.engineGain = null;
    }
    this.engineRunning = false;
  }

  private ensureTurretNodes(ctx: AudioContext): boolean {
    if (this.turretRunning && this.turretOsc && this.turretSubOsc && this.turretFilter && this.turretGain) {
      return true;
    }
    try {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = 98;

      const subOsc = ctx.createOscillator();
      subOsc.type = 'sine';
      subOsc.frequency.value = 196;

      const subGain = ctx.createGain();
      subGain.gain.value = 0.28;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 260;
      filter.Q.value = 2.0;

      const gain = ctx.createGain();
      gain.gain.value = 0;

      osc.connect(filter);
      subOsc.connect(subGain);
      subGain.connect(filter);
      filter.connect(gain);
      gain.connect(this.getOutput(ctx));

      osc.start();
      subOsc.start();

      this.turretOsc = osc;
      this.turretSubOsc = subOsc;
      this.turretFilter = filter;
      this.turretGain = gain;
      this.turretRunning = true;
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Plays a subtle electric-hydraulic hum while the turret actively rotates to track
   * the mouse, and fades cleanly to silence when stationary or inactive.
   */
  public updateTurretHum(angularSpeedRadPerSec: number, active: boolean): void {
    const targets = active
      ? computeTurretHumTargets(angularSpeedRadPerSec)
      : { rotating: false, frequencyHz: 98, gain: 0 };

    if (!targets.rotating) {
      if (this.turretRunning && this.ctx && this.turretGain) {
        this.turretGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
      }
      return;
    }

    if (!this.turretRunning) {
      const ctx = this.ensureContext();
      if (!ctx || !this.ensureTurretNodes(ctx)) return;
    }

    if (!this.ctx || !this.turretOsc || !this.turretSubOsc || !this.turretGain) {
      return;
    }

    const now = this.ctx.currentTime;
    this.turretOsc.frequency.setTargetAtTime(targets.frequencyHz, now, 0.04);
    this.turretSubOsc.frequency.setTargetAtTime(targets.frequencyHz * 2, now, 0.04);
    this.turretGain.gain.setTargetAtTime(targets.gain, now, 0.04);
  }

  public stopTurretHum(): void {
    if (this.turretOsc) {
      try {
        this.turretOsc.stop();
        this.turretOsc.disconnect();
      } catch {
        // ignore
      }
      this.turretOsc = null;
    }
    if (this.turretSubOsc) {
      try {
        this.turretSubOsc.stop();
        this.turretSubOsc.disconnect();
      } catch {
        // ignore
      }
      this.turretSubOsc = null;
    }
    if (this.turretFilter) {
      try {
        this.turretFilter.disconnect();
      } catch {
        // ignore
      }
      this.turretFilter = null;
    }
    if (this.turretGain) {
      try {
        this.turretGain.disconnect();
      } catch {
        // ignore
      }
      this.turretGain = null;
    }
    this.turretRunning = false;
  }

  private ensureMenuMusicBus(ctx: AudioContext): GainNode {
    if (this.menuMusicGain) return this.menuMusicGain;
    const bus = ctx.createGain();
    bus.gain.value = 0;
    bus.connect(this.getOutput(ctx));
    this.menuMusicGain = bus;
    return bus;
  }

  private scheduleMenuMusicStep(): void {
    if (!this.menuMusicDesired || !this.ctx || this.ctx.state !== 'running') {
      return;
    }
    const ctx = this.ctx;
    const bus = this.ensureMenuMusicBus(ctx);
    const now = ctx.currentTime;
    const step = getMenuMusicStep(this.menuMusicStep);
    const stepDur = MENU_MUSIC_STEP_SEC;

    // 1. Warm pulsing tactical bass note
    const bass = ctx.createOscillator();
    const bassFilter = ctx.createBiquadFilter();
    const bassGain = ctx.createGain();
    bass.type = 'sawtooth';
    bass.frequency.setValueAtTime(step.bassHz, now);
    bassFilter.type = 'lowpass';
    bassFilter.frequency.setValueAtTime(240, now);
    bassFilter.frequency.exponentialRampToValueAtTime(110, now + stepDur * 0.85);
    bassGain.gain.setValueAtTime(0.001, now);
    bassGain.gain.linearRampToValueAtTime(0.18, now + 0.03);
    bassGain.gain.exponentialRampToValueAtTime(0.001, now + stepDur * 0.9);
    bass.connect(bassFilter);
    bassFilter.connect(bassGain);
    bassGain.connect(bus);
    bass.start(now);
    bass.stop(now + stepDur * 0.94);

    // 2. Sustained atmospheric desert fifth pad every 4 beats
    if (this.menuMusicStep % 4 === 0) {
      const padDur = stepDur * 4;
      for (const freq of step.padHz) {
        const pad = ctx.createOscillator();
        const padFilter = ctx.createBiquadFilter();
        const padGain = ctx.createGain();
        pad.type = 'triangle';
        pad.frequency.setValueAtTime(freq, now);
        padFilter.type = 'lowpass';
        padFilter.frequency.setValueAtTime(520, now);
        padGain.gain.setValueAtTime(0.001, now);
        padGain.gain.linearRampToValueAtTime(0.075, now + 0.35);
        padGain.gain.setValueAtTime(0.075, now + padDur - 0.55);
        padGain.gain.exponentialRampToValueAtTime(0.001, now + padDur);
        pad.connect(padFilter);
        padFilter.connect(padGain);
        padGain.connect(bus);
        pad.start(now);
        pad.stop(now + padDur + 0.04);
      }
    }

    // 3. Restrained plucked melodic motif
    if (step.motifHz !== null) {
      const lead = ctx.createOscillator();
      const leadFilter = ctx.createBiquadFilter();
      const leadGain = ctx.createGain();
      lead.type = 'triangle';
      lead.frequency.setValueAtTime(step.motifHz, now);
      leadFilter.type = 'lowpass';
      leadFilter.frequency.setValueAtTime(1400, now);
      leadFilter.frequency.exponentialRampToValueAtTime(420, now + stepDur * 1.4);
      leadGain.gain.setValueAtTime(0.001, now);
      leadGain.gain.linearRampToValueAtTime(0.11, now + 0.02);
      leadGain.gain.exponentialRampToValueAtTime(0.001, now + stepDur * 1.5);
      lead.connect(leadFilter);
      leadFilter.connect(leadGain);
      leadGain.connect(bus);
      lead.start(now);
      lead.stop(now + stepDur * 1.55);
    }

    this.menuMusicStep = (this.menuMusicStep + 1) % MENU_MUSIC_STEP_COUNT;
  }

  private startMenuMusicLoop(): void {
    if (typeof window === 'undefined' || !this.menuMusicDesired) return;
    if (!this.ctx || this.ctx.state !== 'running') return;
    if (this.menuMusicTimer !== null) return;

    const bus = this.ensureMenuMusicBus(this.ctx);
    const now = this.ctx.currentTime;
    bus.gain.cancelScheduledValues(now);
    bus.gain.setTargetAtTime(0.18, now, 0.22);

    this.scheduleMenuMusicStep();
    this.menuMusicTimer = window.setInterval(() => {
      if (!this.menuMusicDesired) {
        this.stopMenuMusic();
        return;
      }
      this.scheduleMenuMusicStep();
    }, MENU_MUSIC_STEP_SEC * 1000);
  }

  /**
   * Starts or stops the looping background music track for the main menu/title screen only.
   */
  public setMenuMusicActive(active: boolean): void {
    this.menuMusicDesired = active;
    if (!active) {
      this.stopMenuMusic();
      return;
    }
    if (this.ctx && this.ctx.state === 'running') {
      this.startMenuMusicLoop();
    }
  }

  /**
   * Unlocks Web Audio on the first title-screen user gesture and starts the menu loop.
   */
  public unlockMenuMusic(): void {
    if (!this.menuMusicDesired) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'running') {
      this.startMenuMusicLoop();
    } else {
      ctx
        .resume()
        .then(() => {
          if (this.menuMusicDesired) {
            this.startMenuMusicLoop();
          }
        })
        .catch(() => {});
    }
  }

  public stopMenuMusic(): void {
    this.menuMusicDesired = false;
    if (this.menuMusicTimer !== null) {
      window.clearInterval(this.menuMusicTimer);
      this.menuMusicTimer = null;
    }
    if (this.ctx && this.menuMusicGain) {
      const now = this.ctx.currentTime;
      this.menuMusicGain.gain.cancelScheduledValues(now);
      this.menuMusicGain.gain.setTargetAtTime(0, now, 0.08);
    }
    this.menuMusicStep = 0;
  }
}

export const tankSound = new TankSoundEngine();
