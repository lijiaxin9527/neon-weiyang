/**
 * 全程序化 WebAudio 音效 / 氛围音乐。没有外部音频文件。
 * 第一次用户交互后解锁，符合浏览器自动播放限制。
 */
export type MusicMode = 'hub' | 'battle' | 'boss' | 'off';

export class Sfx {
  enabled = true;
  musicEnabled = true;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private musicTimer = 0;
  private mode: MusicMode = 'off';
  private step = 0;
  private lastHitAt = 0;
  private noiseBuffer: AudioBuffer | null = null;

  unlock(): void {
    try {
      if (!this.ctx) {
        const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return;
        this.ctx = new Ctor();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.9;
        this.master.connect(this.ctx.destination);
        this.musicGain = this.ctx.createGain();
        this.musicGain.gain.value = 0.0;
        this.musicGain.connect(this.master);
        this.buildNoise();
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      if (this.mode !== 'off' && this.musicEnabled) this.startLoop();
    } catch {
      /* 静默失败 */
    }
  }

  private get ac(): AudioContext | null {
    if (!this.ctx) this.unlock();
    return this.ctx;
  }

  private buildNoise(): void {
    const ac = this.ctx;
    if (!ac) return;
    const len = Math.floor(ac.sampleRate * 1.5);
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buf;
  }

  setSfx(on: boolean): void {
    this.enabled = on;
    if (!on) this.lastHitAt = 0;
  }

  setMusic(on: boolean): void {
    this.musicEnabled = on;
    if (!on) {
      this.stopLoop();
    } else if (this.ctx && this.mode !== 'off') {
      this.startLoop();
    }
  }

  setMode(mode: MusicMode): void {
    if (this.mode === mode) return;
    this.mode = mode;
    this.step = 0;
    if (mode === 'off' || !this.musicEnabled) this.stopLoop();
    else if (this.ctx?.state === 'running') this.startLoop();
  }

  private tone(
    freq: number,
    dur: number,
    type: OscillatorType,
    vol: number,
    slideTo?: number,
    delay = 0,
    dest?: AudioNode,
  ): void {
    const ac = this.ac;
    if (!ac || !this.master) return;
    const t0 = ac.currentTime + delay;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain).connect(dest ?? this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  private noise(dur: number, vol: number, freq = 1400, q = 1, delay = 0, type: BiquadFilterType = 'bandpass'): void {
    const ac = this.ac;
    if (!ac || !this.master || !this.noiseBuffer) return;
    const t0 = ac.currentTime + delay;
    const src = ac.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ac.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const gain = ac.createGain();
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter).connect(gain).connect(this.master);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }

  private chord(freqs: number[], dur: number, type: OscillatorType, vol: number, delay = 0): void {
    freqs.forEach((f, i) => this.tone(f, dur, type, vol, undefined, delay + i * 0.012));
  }

  play(name: string): void {
    if (!this.enabled) return;
    switch (name) {
      case 'hit': {
        const now = performance.now();
        if (now - this.lastHitAt < 24) return;
        this.lastHitAt = now;
        this.noise(0.055, 0.08, 1650, 0.8);
        this.tone(105, 0.07, 'sine', 0.055, 55);
        break;
      }
      case 'hitHeavy':
        this.noise(0.12, 0.11, 900, 0.7);
        this.tone(70, 0.13, 'sine', 0.08, 38);
        break;
      case 'crit':
        this.noise(0.11, 0.1, 2400, 1.4);
        this.tone(1050, 0.1, 'triangle', 0.06, 380);
        this.tone(160, 0.16, 'sine', 0.06, 60, 0.01);
        break;
      case 'slash':
        this.noise(0.12, 0.06, 3200, 2.2, 0, 'highpass');
        this.tone(720, 0.16, 'sawtooth', 0.022, 190);
        break;
      case 'ice':
        this.tone(1400, 0.25, 'sine', 0.035, 2600);
        this.noise(0.22, 0.035, 4200, 2.5, 0, 'highpass');
        break;
      case 'fire':
        this.noise(0.25, 0.07, 500, 0.7);
        this.tone(130, 0.2, 'sawtooth', 0.035, 60);
        break;
      case 'laser':
        this.tone(1800, 0.13, 'square', 0.024, 420);
        this.tone(900, 0.08, 'sine', 0.03, 1500);
        break;
      case 'explosion':
        this.noise(0.42, 0.13, 220, 0.5);
        this.tone(58, 0.38, 'sine', 0.08, 28);
        break;
      case 'cast':
        this.tone(420, 0.18, 'sine', 0.03, 1250);
        this.noise(0.14, 0.03, 3000, 1.4);
        break;
      case 'heal':
        [523, 659, 784].forEach((f, i) => this.tone(f, 0.3, 'sine', 0.03, undefined, i * 0.07));
        break;
      case 'shield':
        this.tone(180, 0.36, 'triangle', 0.04, 520);
        this.noise(0.2, 0.025, 2600, 2);
        break;
      case 'headThrow':
        this.noise(0.24, 0.07, 2400, 1.6);
        this.tone(720, 0.28, 'sawtooth', 0.035, 180);
        this.tone(180, 0.22, 'sine', 0.04, 60, 0.04);
        break;
      case 'headHit':
        this.noise(0.18, 0.1, 900, 0.8);
        this.tone(95, 0.22, 'sine', 0.07, 38);
        this.tone(880, 0.1, 'triangle', 0.04, 220, 0.02);
        break;
      case 'hammerStrike':
        this.noise(0.16, 0.12, 700, 0.6);
        this.tone(140, 0.22, 'sine', 0.07, 45);
        break;
      case 'dash':
        this.noise(0.16, 0.06, 1800, 0.8);
        this.tone(260, 0.14, 'sine', 0.03, 780);
        break;
      case 'kill':
        this.noise(0.18, 0.06, 420, 0.6);
        this.tone(160, 0.16, 'sine', 0.04, 70);
        break;
      case 'hurt':
        this.tone(92, 0.14, 'square', 0.035, 48);
        this.noise(0.08, 0.045, 320, 0.5);
        break;
      case 'pickup':
        this.tone(920, 0.07, 'sine', 0.025);
        this.tone(1380, 0.1, 'sine', 0.02, undefined, 0.05);
        break;
      case 'loot':
        [740, 990, 1320].forEach((f, i) => this.tone(f, 0.16, 'triangle', 0.03, undefined, i * 0.055));
        break;
      case 'epic':
        this.chord([392, 523, 659, 784], 0.55, 'triangle', 0.04);
        this.noise(0.4, 0.04, 3200, 1.2);
        break;
      case 'mythic':
        [523, 659, 784, 1046, 1318].forEach((f, i) =>
          this.tone(f, 0.5, 'triangle', 0.04, undefined, i * 0.07),
        );
        this.noise(0.55, 0.045, 2200, 1);
        break;
      case 'immortal':
        [262, 392, 523, 659, 784, 1046, 1318, 1568].forEach((f, i) =>
          this.tone(f, 0.85, 'sine', 0.045, undefined, i * 0.085),
        );
        this.tone(65, 1.2, 'sawtooth', 0.035, 130);
        this.noise(1.2, 0.05, 5000, 0.7, 0, 'highpass');
        break;
      case 'levelup':
        [392, 523, 659, 784, 1046].forEach((f, i) =>
          this.tone(f, 0.38, 'triangle', 0.04, undefined, i * 0.08),
        );
        break;
      case 'enhanceHit':
        this.noise(0.12, 0.12, 800, 0.7);
        this.tone(180, 0.17, 'sine', 0.06, 65);
        break;
      case 'enhanceSuccess':
        this.chord([523, 784, 1046], 0.6, 'triangle', 0.045);
        this.noise(0.35, 0.05, 3600, 1.6);
        break;
      case 'enhanceFail':
        this.tone(180, 0.45, 'sawtooth', 0.04, 60);
        this.noise(0.3, 0.05, 280, 0.5);
        break;
      case 'break':
        this.noise(0.7, 0.15, 350, 0.4);
        this.tone(120, 0.8, 'sawtooth', 0.06, 22);
        break;
      case 'boss':
        this.tone(48, 1.4, 'sawtooth', 0.06, 30);
        this.tone(96, 1.1, 'square', 0.025, 48);
        this.noise(1.0, 0.05, 110, 0.4);
        break;
      case 'bossDie':
        this.noise(1.4, 0.12, 200, 0.5);
        this.tone(160, 1.3, 'sawtooth', 0.05, 28);
        break;
      case 'victory':
        [392, 523, 659, 784, 1046, 1318].forEach((f, i) =>
          this.tone(f, 0.5, 'triangle', 0.04, undefined, i * 0.095),
        );
        break;
      case 'defeat':
        [330, 262, 220, 165].forEach((f, i) => this.tone(f, 0.65, 'sine', 0.05, undefined, i * 0.12));
        this.noise(0.8, 0.04, 160, 0.4);
        break;
      case 'click':
        this.tone(360, 0.04, 'square', 0.014, 280);
        break;
      case 'hover':
        this.tone(680, 0.03, 'sine', 0.008);
        break;
      case 'open':
        this.tone(300, 0.1, 'triangle', 0.026, 700);
        this.noise(0.08, 0.015, 2400, 1.4);
        break;
      case 'close':
        this.tone(500, 0.08, 'triangle', 0.02, 220);
        break;
      case 'error':
        this.tone(180, 0.16, 'square', 0.03, 120);
        break;
      default:
        break;
    }
  }

  private startLoop(): void {
    this.stopLoop();
    if (!this.musicEnabled || this.mode === 'off') return;
    const ac = this.ac;
    if (!ac || !this.musicGain) return;
    this.musicGain.gain.setTargetAtTime(this.mode === 'boss' ? 0.05 : 0.035, ac.currentTime, 0.5);
    const interval = this.mode === 'battle' ? 260 : this.mode === 'boss' ? 220 : 420;
    this.musicTimer = window.setInterval(() => this.musicStep(), interval);
    this.musicStep();
  }

  private stopLoop(): void {
    if (this.musicTimer) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = 0;
    }
    if (this.musicGain && this.ctx) {
      this.musicGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.2);
    }
  }

  private musicStep(): void {
    if (!this.musicEnabled || !this.ctx || !this.musicGain || this.mode === 'off') return;
    if (this.ctx.state !== 'running') return;
    const s = this.step++;
    const hubBass = [55, 0, 0, 65.4, 0, 49, 0, 55, 0, 73.4, 0, 65.4, 0, 49, 0, 0];
    const battleBass = [55, 55, 82.4, 55, 65.4, 65.4, 98, 65.4, 49, 49, 73.4, 49, 58.3, 58.3, 87.3, 58.3];
    const bossBass = [41.2, 41.2, 41.2, 61.7, 41.2, 41.2, 49, 61.7, 36.7, 36.7, 36.7, 55, 36.7, 49, 55, 61.7];
    const bass = this.mode === 'hub' ? hubBass : this.mode === 'boss' ? bossBass : battleBass;
    const note = bass[s % bass.length];
    if (note > 0) {
      this.tone(note, this.mode === 'hub' ? 0.5 : 0.22, 'sawtooth', 0.018, undefined, 0, this.musicGain);
      this.tone(note * 2, 0.18, 'square', 0.006, undefined, 0.01, this.musicGain);
    }
    if (s % 8 === 0) this.noise(0.06, 0.018, 1200, 0.6, 0, 'highpass');
    if (this.mode !== 'hub' && s % 4 === 2) this.tone(440 + (s % 3) * 110, 0.1, 'triangle', 0.008, undefined, 0, this.musicGain);
    if (this.mode === 'hub' && s % 16 === 0) {
      this.chord([220, 277, 330], 1.6, 'sine', 0.01);
    }
  }
}
