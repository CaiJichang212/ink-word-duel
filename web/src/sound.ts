// web/src/sound.ts
// 浏览器端 WebAudio 水墨音效合成引擎 + 14 句国风低沉男声吟诵配音（对齐 SoundJuiceService.ts）

import { hasWebVoice, WEB_VOICE_URLS, WebVoiceKey } from './assets';

export type StampWeight = 'NORMAL' | 'HEAVY' | 'VICTORY';

const PENTATONIC_LADDER_HZ = [
  523.25, // C5 宫
  587.33, // D5 商
  659.25, // E5 角
  783.99, // G5 徵
  880.0,  // A5 羽
  1046.5, // C6
  1174.66,
  1318.51,
  1567.98,
  1760.0,
];

export class WebInkSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private pinkNoiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private masterVolume = 0.68;
  private voiceVolume = 0.92;
  private lastPlay = new Map<string, number>();
  private activeVoiceEl: HTMLAudioElement | null = null;
  private voicePool = new Map<WebVoiceKey, HTMLAudioElement>();
  private lastVoiceWordMs = new Map<string, number>();
  private lastAnyVoiceMs = -9999;

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(this.muted ? 0.0001 : this.masterVolume, this.ctx.currentTime);
    }
    if (this.muted && this.activeVoiceEl) {
      this.activeVoiceEl.pause();
      this.activeVoiceEl.currentTime = 0;
    }
    if (!this.muted) {
      this.unlock();
      this.playUiTapOrBounce(false);
    }
    return this.muted;
  }

  /** 播放 14 句国风低沉男声高光吟诵（独占声道防叠音混乱） */
  public playVoice(key: WebVoiceKey, priority: 'NORMAL' | 'HIGH' = 'NORMAL'): void {
    if (this.muted || typeof Audio === 'undefined') return;
    const nowMs = performance.now();
    if (priority !== 'HIGH') {
      const prevSame = this.lastVoiceWordMs.get(key) ?? -9999;
      if (nowMs - prevSame < 2800) return;
      // 保护前一句三阶台词至少播完核心 900ms，避免连放两个三阶字时把前一句刚念一字即腰斩
      if (nowMs - this.lastAnyVoiceMs < 900) return;
    }
    this.lastVoiceWordMs.set(key, nowMs);
    this.lastAnyVoiceMs = nowMs;

    let audio = this.voicePool.get(key);
    if (!audio) {
      audio = new Audio(WEB_VOICE_URLS[key]);
      audio.preload = 'auto';
      this.voicePool.set(key, audio);
    }

    if (this.activeVoiceEl && this.activeVoiceEl !== audio) {
      this.activeVoiceEl.pause();
      this.activeVoiceEl.currentTime = 0;
    }
    audio.volume = this.voiceVolume;
    audio.currentTime = 0;
    this.activeVoiceEl = audio;
    void audio.play().catch(() => {});
  }

  public playVoiceForWord(wordId: string): void {
    if (hasWebVoice(wordId)) {
      this.playVoice(wordId, 'NORMAL');
    }
  }

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return;
      try {
        this.ctx = new AudioCtor();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0.0001 : this.masterVolume;
        this.masterGain.connect(this.ctx.destination);
        this.pinkNoiseBuffer = this.buildPinkNoiseBuffer(this.ctx, 0.4);
      } catch {
        this.ctx = null;
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  public playComboMerge(pitchMult = 1.0, tier: 1 | 2 | 3 = 2): void {
    if (!this.canPlay('MERGE', 25)) return;
    const ctx = this.ctx!;
    const out = this.masterGain!;
    const now = ctx.currentTime;

    const step = Math.max(0, Math.round((pitchMult - 1.0) / 0.07));
    const baseFreq = PENTATONIC_LADDER_HZ[Math.min(PENTATONIC_LADDER_HZ.length - 1, step)];

    const oscFund = ctx.createOscillator();
    const gainFund = ctx.createGain();
    oscFund.type = 'triangle';
    oscFund.frequency.setValueAtTime(baseFreq * 1.012, now);
    oscFund.frequency.exponentialRampToValueAtTime(baseFreq, now + 0.035);
    gainFund.gain.setValueAtTime(0.0001, now);
    gainFund.gain.linearRampToValueAtTime(0.36, now + 0.006);
    gainFund.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
    oscFund.connect(gainFund);
    gainFund.connect(out);
    oscFund.start(now);
    oscFund.stop(now + 0.3);

    const oscHarm = ctx.createOscillator();
    const gainHarm = ctx.createGain();
    oscHarm.type = 'sine';
    oscHarm.frequency.setValueAtTime(baseFreq * 2, now);
    gainHarm.gain.setValueAtTime(0.0001, now);
    gainHarm.gain.linearRampToValueAtTime(0.2, now + 0.003);
    gainHarm.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    oscHarm.connect(gainHarm);
    gainHarm.connect(out);
    oscHarm.start(now);
    oscHarm.stop(now + 0.15);

    if (tier >= 3) {
      this.playCinnabarStamp('HEAVY');
    } else {
      this.playNoiseSweep(now, 0.024, 1950, 900, 1.8, 0.13);
    }
  }

  public playBrushSlash(heavy = false): void {
    if (!this.canPlay('SLASH', 40)) return;
    const now = this.ctx!.currentTime;
    const jitter = 0.93 + Math.random() * 0.14;
    this.playNoiseSweep(
      now,
      heavy ? 0.13 : 0.09,
      (heavy ? 1650 : 2100) * jitter,
      (heavy ? 280 : 380) * jitter,
      2.2,
      heavy ? 0.36 : 0.22
    );
  }

  public playInkHit(heavy = false): void {
    if (!this.canPlay('HIT', 35)) return;
    const ctx = this.ctx!;
    const out = this.masterGain!;
    const now = ctx.currentTime;
    const dur = heavy ? 0.11 : 0.068;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(heavy ? 148 : 172, now);
    osc.frequency.exponentialRampToValueAtTime(heavy ? 36 : 48, now + dur);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(heavy ? 0.48 : 0.28, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + dur + 0.01);

    this.playNoiseSweep(now, 0.04, 1600, 620, 1.4, heavy ? 0.2 : 0.12);
  }

  public playCinnabarStamp(weight: StampWeight = 'NORMAL'): void {
    if (!this.canPlay('STAMP', 60)) return;
    const ctx = this.ctx!;
    const out = this.masterGain!;
    const now = ctx.currentTime;
    const isBig = weight === 'HEAVY' || weight === 'VICTORY';
    const thudDur = weight === 'VICTORY' ? 0.22 : isBig ? 0.16 : 0.11;

    const thudOsc = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thudOsc.type = 'triangle';
    thudOsc.frequency.setValueAtTime(isBig ? 118 : 136, now);
    thudOsc.frequency.exponentialRampToValueAtTime(isBig ? 31 : 40, now + thudDur);
    thudGain.gain.setValueAtTime(0.0001, now);
    thudGain.gain.linearRampToValueAtTime(isBig ? 0.58 : 0.38, now + 0.005);
    thudGain.gain.exponentialRampToValueAtTime(0.0001, now + thudDur);
    thudOsc.connect(thudGain);
    thudGain.connect(out);
    thudOsc.start(now);
    thudOsc.stop(now + thudDur + 0.01);

    this.playNoiseSweep(now, isBig ? 0.036 : 0.024, 2400, 880, 2.0, isBig ? 0.28 : 0.18);

    if (isBig) {
      const chord = weight === 'VICTORY' ? [130.81, 196.0, 329.63] : [130.81, 196.0];
      const tailDur = weight === 'VICTORY' ? 0.52 : 0.34;
      for (const freq of chord) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + 0.01);
        g.gain.setValueAtTime(0.0001, now + 0.01);
        g.gain.linearRampToValueAtTime(0.18, now + 0.022);
        g.gain.exponentialRampToValueAtTime(0.0001, now + tailDur);
        osc.connect(g);
        g.connect(out);
        osc.start(now + 0.01);
        osc.stop(now + tailDur + 0.02);
      }
    }
  }

  public playInkDroplet(): void {
    if (!this.canPlay('DROP', 35)) return;
    const ctx = this.ctx!;
    const out = this.masterGain!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(390, now);
    osc.frequency.exponentialRampToValueAtTime(1020, now + 0.056);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.24, now + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.064);
    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  public playPaperDecompose(): void {
    if (!this.canPlay('DECOMP', 45)) return;
    this.playNoiseSweep(this.ctx!.currentTime, 0.09, 3000, 1150, 1.6, 0.16);
  }

  public playUiTapOrBounce(isBounce = false): void {
    if (!this.canPlay('UI', 30)) return;
    const ctx = this.ctx!;
    const out = this.masterGain!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isBounce ? 340 : 480, now);
    osc.frequency.exponentialRampToValueAtTime(isBounce ? 220 : 320, now + 0.055);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.2, now + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  private canPlay(key: string, cooldownMs: number): boolean {
    if (this.muted) return false;
    if (!this.ctx) this.unlock();
    if (!this.ctx || !this.masterGain || this.ctx.state !== 'running') return false;
    const nowMs = performance.now();
    const prev = this.lastPlay.get(key) ?? 0;
    if (nowMs - prev < cooldownMs) return false;
    this.lastPlay.set(key, nowMs);
    return true;
  }

  private playNoiseSweep(
    startTime: number,
    duration: number,
    startHz: number,
    endHz: number,
    q: number,
    gainPeak: number
  ): void {
    if (!this.ctx || !this.masterGain || !this.pinkNoiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.pinkNoiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = q;
    filter.frequency.setValueAtTime(startHz, startTime);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, endHz), startTime + duration);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, startTime);
    g.gain.linearRampToValueAtTime(gainPeak, startTime + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(startTime);
    src.stop(startTime + duration + 0.01);
  }

  private buildPinkNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const sampleRate = ctx.sampleRate || 44100;
    const len = Math.floor(sampleRate * durationSec);
    const buf = ctx.createBuffer(1, len, sampleRate);
    const data = buf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.2;
    }
    return buf;
  }
}
