// assets/scripts/view/SoundJuiceService.ts
import {
  _decorator,
  Component,
  Node,
  AudioClip,
  AudioSource,
  director,
  game,
  Game,
  sys,
} from 'cc';
import { InkAssetService, InkVoiceKey } from './InkAssetManifest';

const { ccclass, property } = _decorator;

export type StampWeight = 'NORMAL' | 'HEAVY' | 'VICTORY';

const STORAGE_MUTE_KEY = 'ink_word_duel_mute_v1';

// 中国传统五声音阶（宫商角徵羽 C5 ~ A6），用于将连合计数映射为国风阶梯爬音
const PENTATONIC_LADDER_HZ = [
  523.25,  // 0: C5 (宫)
  587.33,  // 1: D5 (商)
  659.25,  // 2: E5 (角)
  783.99,  // 3: G5 (徵)
  880.0,   // 4: A5 (羽)
  1046.5,  // 5: C6 (高音宫)
  1174.66, // 6: D6 (高音商)
  1318.51, // 7: E6 (高音角)
  1567.98, // 8: G6 (高音徵)
  1760.0,  // 9: A6 (高音羽)
];

/** 抽象兼容浏览器 AudioContext 与微信 wx.createWebAudioContext 的最小接口集 */
interface MiniWebAudioContext {
  readonly currentTime: number;
  readonly sampleRate?: number;
  readonly state?: string;
  readonly destination: any;
  resume?: () => Promise<void> | void;
  suspend?: () => Promise<void> | void;
  createOscillator: () => any;
  createGain: () => any;
  createBiquadFilter: () => any;
  createBuffer: (numOfChannels: number, length: number, sampleRate: number) => any;
  createBufferSource: () => any;
}

@ccclass('SoundJuiceService')
export class SoundJuiceService extends Component {
  public static instance: SoundJuiceService | null = null;

  @property({ tooltip: '全局音效总音量 (0.0 ~ 1.0)' })
  public masterVolume = 0.72;

  @property({ tooltip: '国风男声吟诵配音音量 (0.0 ~ 1.0)' })
  public voiceVolume = 0.92;

  @property({
    tooltip: '勾选后连合升调将吸附至国风五声音阶（宫商角徵羽）；取消则按线性 Pitch 倍率连续变调',
  })
  public quantizeToPentatonic = true;

  // --- 可选：极小样本混合插槽（留空则全程走纯代码零体积合成；拖入 10KB 微样本则自动与合成层混合叠放） ---
  @property({ type: AudioClip, tooltip: '可选：微样本混合 - 朱砂石印触纸瞬态样本（留空纯代码合成）' })
  public optionalStampSample: AudioClip | null = null;

  @property({ type: AudioClip, tooltip: '可选：微样本混合 - 毛笔挥砍样本（留空纯代码合成）' })
  public optionalSlashSample: AudioClip | null = null;

  @property({ type: AudioClip, tooltip: '可选：微样本混合 - 古琴泛音拨弦样本（留空纯代码合成）' })
  public optionalPluckSample: AudioClip | null = null;

  private ctx: MiniWebAudioContext | null = null;
  private masterGain: any = null;
  private pinkNoiseBuffer: any = null;
  private fallbackAudioSource: AudioSource | null = null;
  private voiceAudioSource: AudioSource | null = null;

  private isMuted = false;
  private activeVoices = 0;
  private readonly MAX_CONCURRENT_VOICES = 10;
  private lastPlayTimestamp = new Map<string, number>();
  private lastVoiceWordTimestamp = new Map<string, number>();
  private lastAnyVoiceMs = -9999;

  /**
   * 懒加载获取全局音效单例（无需强制在每个场景手动摆节点即可随处调用）
   */
  public static ensureInstance(): SoundJuiceService {
    if (this.instance && this.instance.isValid) {
      return this.instance;
    }
    const persistNode = new Node('SoundJuiceService_Persist');
    const comp = persistNode.addComponent(SoundJuiceService);
    const scene = director.getScene();
    if (scene) {
      scene.addChild(persistNode);
      director.addPersistRootNode(persistNode);
    }
    return comp;
  }

  onLoad(): void {
    if (SoundJuiceService.instance && SoundJuiceService.instance !== this) {
      this.node.destroy();
      return;
    }
    SoundJuiceService.instance = this;

    this.isMuted = sys.localStorage.getItem(STORAGE_MUTE_KEY) === '1';
    this.fallbackAudioSource =
      this.getComponent(AudioSource) ?? this.node.addComponent(AudioSource);
    this.voiceAudioSource = this.ensureVoiceAudioSource();

    this.configureMiniGameMuteSwitch();
    this.initWebAudioEngine();

    // 监听小游戏切后台与看完激励视频返回，自动唤醒被系统挂起的 AudioContext
    game.on(Game.EVENT_SHOW, this.handleAppShow, this);
    this.registerMiniGameOnShow();
  }

  onDestroy(): void {
    game.off(Game.EVENT_SHOW, this.handleAppShow, this);
    if (SoundJuiceService.instance === this) {
      SoundJuiceService.instance = null;
    }
  }

  // ==========================================================================
  // 静音控制与首触解锁接口
  // ==========================================================================

  public setMuted(muted: boolean): void {
    this.isMuted = muted;
    sys.localStorage.setItem(STORAGE_MUTE_KEY, muted ? '1' : '0');
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(
        muted ? 0.0001 : this.masterVolume,
        this.ctx.currentTime
      );
    }
    if (this.voiceAudioSource) {
      this.voiceAudioSource.volume = muted ? 0 : this.voiceVolume;
      if (muted) {
        this.voiceAudioSource.stop();
      }
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.isMuted);
    if (!this.isMuted) {
      this.unlockAudioContext();
      this.playUiTapOrBounce(false);
    }
    return this.isMuted;
  }

  public getMuted(): boolean {
    return this.isMuted;
  }

  /** 在玩家首次触摸屏幕时调用，解除 iOS / 浏览器自动播放策略锁 */
  public unlockAudioContext(): void {
    if (!this.ctx) {
      this.initWebAudioEngine();
    }
    if (this.ctx && this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
      try {
        this.ctx.resume();
      } catch {
        // 忽略部分模拟器同步调用异常
      }
    }
  }

  // ==========================================================================
  // 七大水墨程序化音效核心合成器
  // ==========================================================================

  /**
   * 1. 连合 / 连消阶梯升调（古琴泛音 + 玉磬拨弦）
   * @param pitchMultiplier 传入 JuiceManager.nextComboPitch() 返回值（如 1.00, 1.07, 1.14 ... 1.56）
   * @param tier 合成产出的汉字阶位（3 阶神字自动叠加朱砂重印共鸣）
   */
  public playComboMerge(pitchMultiplier = 1.0, tier: 1 | 2 | 3 = 2): void {
    if (!this.canTrigger('MERGE', 25)) return;

    if (this.optionalPluckSample) {
      this.playHybridSample(this.optionalPluckSample, 0.55);
    }

    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    // 计算目标基频：默认吸附至宫商角徵羽五声音阶，也可切换为线性连续变调
    let baseFreq: number;
    if (this.quantizeToPentatonic) {
      const approxStep = Math.max(0, Math.round((pitchMultiplier - 1.0) / 0.07));
      const idx = Math.min(PENTATONIC_LADDER_HZ.length - 1, approxStep);
      baseFreq = PENTATONIC_LADDER_HZ[idx];
    } else {
      baseFreq = 523.25 * Math.max(0.8, Math.min(2.2, pitchMultiplier));
    }

    this.retainVoice(0.32);

    // 声部 A：古琴丝弦基音（三角波，快速拨弦起音 + 自然余韵衰减）
    const oscFund = this.ctx.createOscillator();
    const gainFund = this.ctx.createGain();
    oscFund.type = 'triangle';
    oscFund.frequency.setValueAtTime(baseFreq * 1.012, now); // 拨弦瞬间微幅张力偏高
    oscFund.frequency.exponentialRampToValueAtTime(baseFreq, now + 0.035);

    gainFund.gain.setValueAtTime(0.0001, now);
    gainFund.gain.linearRampToValueAtTime(0.38, now + 0.006);
    gainFund.gain.exponentialRampToValueAtTime(0.0001, now + 0.29);

    oscFund.connect(gainFund);
    gainFund.connect(this.masterGain);
    oscFund.start(now);
    oscFund.stop(now + 0.3);
    this.autoDisconnect(oscFund, [gainFund]);

    // 声部 B：八度清脆玉磬泛音（正弦波 2 倍频 + 3 倍频微点缀）
    const oscHarm = this.ctx.createOscillator();
    const gainHarm = this.ctx.createGain();
    oscHarm.type = 'sine';
    oscHarm.frequency.setValueAtTime(baseFreq * 2.0, now);

    gainHarm.gain.setValueAtTime(0.0001, now);
    gainHarm.gain.linearRampToValueAtTime(0.22, now + 0.003);
    gainHarm.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);

    oscHarm.connect(gainHarm);
    gainHarm.connect(this.masterGain);
    oscHarm.start(now);
    oscHarm.stop(now + 0.15);
    this.autoDisconnect(oscHarm, [gainHarm]);

    // 三阶神字（焱/焚/森/垚/晶等）自动垫入朱砂盖印重音，拉满合成高潮反馈
    if (tier >= 3) {
      this.playCinnabarStamp('HEAVY');
    } else {
      // 二阶字垫极轻的宣纸触碰瞬态
      this.triggerFilteredNoiseBurst(now, 0.022, 1950, 900, 1.8, 0.14);
    }
  }

  /**
   * 2. 毛笔破风挥砍（带通扫频粉红噪声，模拟硬毫掠过宣纸）
   */
  public playBrushSlash(heavy = false): void {
    if (!this.canTrigger('SLASH', 35)) return;

    if (this.optionalSlashSample) {
      this.playHybridSample(this.optionalSlashSample, heavy ? 0.65 : 0.45);
    }

    if (!this.ctx || !this.masterGain || !this.pinkNoiseBuffer) return;
    const now = this.ctx.currentTime;
    const dur = heavy ? 0.135 : 0.092;

    // 每次挥砍加入 ±7% 随机速率微扰，避免多个【众】字同时挥砍产生机械相位叠加
    const jitter = 0.93 + Math.random() * 0.14;
    const startHz = (heavy ? 1650 : 2150) * jitter;
    const endHz = (heavy ? 280 : 380) * jitter;

    this.retainVoice(dur + 0.02);
    this.triggerFilteredNoiseBurst(
      now,
      dur,
      startHz,
      endHz,
      2.2,
      heavy ? 0.42 : 0.28,
      jitter
    );
  }

  /**
   * 3. 水墨命中闷响（配合 40ms Hitstop 顿帧：低频鼓膜冲击 + 湿墨飞溅）
   */
  public playInkHit(heavy = false): void {
    if (!this.canTrigger('HIT', 30)) return;
    if (!this.ctx || !this.masterGain) return;

    const now = this.ctx.currentTime;
    const dur = heavy ? 0.11 : 0.068;
    this.retainVoice(dur + 0.02);

    // 低频打击体感下潜
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(heavy ? 148 : 172, now);
    osc.frequency.exponentialRampToValueAtTime(heavy ? 36 : 48, now + dur);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(heavy ? 0.52 : 0.34, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.01);
    this.autoDisconnect(osc, [gain]);

    // 叠一层 40ms 湿墨飞溅高频颗粒
    this.triggerFilteredNoiseBurst(now, 0.042, 1600, 620, 1.4, heavy ? 0.24 : 0.15);
  }

  /**
   * 4. 朱砂盖印重音（石印砸案低频 + 宣纸脆响 + 青铜镇纸五度共鸣尾音）
   * @param weight NORMAL: 常规盖印 | HEAVY: 三阶神字与青铜镇纸护印 | VICTORY: 结算“大捷”大印
   */
  public playCinnabarStamp(weight: StampWeight = 'NORMAL'): void {
    if (!this.canTrigger('STAMP', 55)) return;

    if (this.optionalStampSample) {
      this.playHybridSample(this.optionalStampSample, weight === 'NORMAL' ? 0.55 : 0.85);
    }

    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const isBig = weight === 'HEAVY' || weight === 'VICTORY';
    const thudDur = weight === 'VICTORY' ? 0.22 : isBig ? 0.16 : 0.11;

    this.retainVoice(weight === 'VICTORY' ? 0.55 : 0.35);

    // 层 1：沉重石印砸落案台低频冲击
    const thudOsc = this.ctx.createOscillator();
    const thudGain = this.ctx.createGain();
    thudOsc.type = 'triangle';
    thudOsc.frequency.setValueAtTime(isBig ? 118 : 136, now);
    thudOsc.frequency.exponentialRampToValueAtTime(isBig ? 31 : 40, now + thudDur);

    thudGain.gain.setValueAtTime(0.0001, now);
    thudGain.gain.linearRampToValueAtTime(isBig ? 0.65 : 0.44, now + 0.005);
    thudGain.gain.exponentialRampToValueAtTime(0.0001, now + thudDur);

    thudOsc.connect(thudGain);
    thudGain.connect(this.masterGain);
    thudOsc.start(now);
    thudOsc.stop(now + thudDur + 0.01);
    this.autoDisconnect(thudOsc, [thudGain]);

    // 层 2：印面拍击宣纸瞬态脆响
    this.triggerFilteredNoiseBurst(
      now,
      isBig ? 0.036 : 0.024,
      2400,
      880,
      2.0,
      isBig ? 0.32 : 0.2
    );

    // 层 3：青铜镇纸 / 大捷大印专属东方五度钟磬共鸣尾音（C3 + G3 [+ E4]）
    if (isBig) {
      const chordFreqs = weight === 'VICTORY' ? [130.81, 196.0, 329.63] : [130.81, 196.0];
      const tailDur = weight === 'VICTORY' ? 0.52 : 0.36;

      for (let i = 0; i < chordFreqs.length; i++) {
        const bellOsc = this.ctx.createOscillator();
        const bellGain = this.ctx.createGain();
        bellOsc.type = 'sine';
        bellOsc.frequency.setValueAtTime(chordFreqs[i], now + 0.012);

        const peak = (weight === 'VICTORY' ? 0.22 : 0.16) / (i + 1);
        bellGain.gain.setValueAtTime(0.0001, now);
        bellGain.gain.linearRampToValueAtTime(peak, now + 0.022);
        bellGain.gain.exponentialRampToValueAtTime(0.0001, now + tailDur);

        bellOsc.connect(bellGain);
        bellGain.connect(this.masterGain);
        bellOsc.start(now);
        bellOsc.stop(now + tailDur + 0.01);
        this.autoDisconnect(bellOsc, [bellGain]);
      }
    }
  }

  /**
   * 5. 墨池抽字 / 墨玉入账清脆水滴声
   */
  public playInkDroplet(): void {
    if (!this.canTrigger('DROPLET', 35)) return;
    if (!this.ctx || !this.masterGain) return;

    const now = this.ctx.currentTime;
    const dur = 0.062;
    this.retainVoice(dur + 0.01);

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    // 水滴气泡破裂标志性的快速上扬频率曲线
    osc.frequency.setValueAtTime(385, now);
    osc.frequency.exponentialRampToValueAtTime(1040, now + dur);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.32, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.01);
    this.autoDisconnect(osc, [gain]);
  }

  /**
   * 6. 阵亡偏旁拆解擦纸音
   */
  public playPaperDecompose(): void {
    if (!this.canTrigger('DECOMPOSE', 45)) return;
    if (!this.ctx || !this.masterGain || !this.pinkNoiseBuffer) return;

    const now = this.ctx.currentTime;
    this.retainVoice(0.12);
    this.triggerFilteredNoiseBurst(now, 0.105, 3100, 1150, 1.5, 0.16, 1.05);
  }

  /**
   * 7. 按钮轻叩与拖拽非法归位木鱼双音
   */
  public playUiTapOrBounce(isElasticBounce = false): void {
    if (!this.canTrigger('UI_TAP', 30)) return;
    if (!this.ctx || !this.masterGain) return;

    const now = this.ctx.currentTime;
    const dur = isElasticBounce ? 0.085 : 0.038;
    this.retainVoice(dur + 0.01);

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';

    if (isElasticBounce) {
      osc.frequency.setValueAtTime(330, now);
      osc.frequency.setValueAtTime(235, now + 0.04);
    } else {
      osc.frequency.setValueAtTime(620, now);
      osc.frequency.exponentialRampToValueAtTime(360, now + dur);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.2, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.01);
    this.autoDisconnect(osc, [gain]);
  }

  // ==========================================================================
  // 14 句国风低沉男声高光吟诵配音通道（remote_bundle/voices/voice_*.mp3）
  // ==========================================================================

  /** 后台静默预热全部 14 句配音与远程高阶特效 */
  public preloadVoices(): Promise<void> {
    return InkAssetService.preloadRemoteBundle();
  }

  /**
   * 播放指定高光配音（单声道独占口播通道：新句自动切停旧句防止叠音混乱）
   * @param key 11 个三阶神字（众/坐/森/垚/焱/焚/淡/品/晶/昭/沼）或 'paperweight' | 'victory' | 'defeat'
   * @param priority 'HIGH' 用于镇纸护印/大捷/惜败，跳过普通防抖并允许异步就绪后立即补播
   */
  public playVoice(key: InkVoiceKey, priority: 'NORMAL' | 'HIGH' = 'NORMAL'): void {
    if (this.isMuted) return;
    this.unlockAudioContext();

    const nowMs = performance.now();
    if (priority !== 'HIGH') {
      // 同一神字在 2.4 秒内（例如刚合出立刻落子）不重复吟诵；保护前一句至少播完核心 900ms 防连放腰斩
      const prevSame = this.lastVoiceWordTimestamp.get(key) ?? -9999;
      if (nowMs - prevSame < 2400) return;
      if (nowMs - this.lastAnyVoiceMs < 900) return;
    }

    this.lastVoiceWordTimestamp.set(key, nowMs);
    this.lastAnyVoiceMs = nowMs;

    const cachedClip = InkAssetService.getVoiceClip(key);
    if (cachedClip) {
      this.playVoiceClipInternal(cachedClip);
      return;
    }

    // 尚未缓存时触发后台加载；高优先级结算/镇纸加载完毕立即补播，普通战斗句仅预热防延迟出戏
    void InkAssetService.loadVoiceClip(key).then((clip) => {
      if (clip && priority === 'HIGH' && !this.isMuted) {
        this.playVoiceClipInternal(clip);
      }
    });
  }

  /** 若传入汉字属于 11 个三阶神字，自动播报对应吟诵台词 */
  public playVoiceForWord(wordId: string): void {
    if (InkAssetService.hasVoiceForWord(wordId)) {
      this.playVoice(wordId, 'NORMAL');
    }
  }

  public stopVoice(): void {
    if (this.voiceAudioSource) {
      this.voiceAudioSource.stop();
    }
  }

  private ensureVoiceAudioSource(): AudioSource {
    let channel = this.node.getChildByName('VoiceChannel');
    if (!channel) {
      channel = new Node('VoiceChannel');
      this.node.addChild(channel);
    }
    const src = channel.getComponent(AudioSource) ?? channel.addComponent(AudioSource);
    src.loop = false;
    src.volume = this.isMuted ? 0 : this.voiceVolume;
    return src;
  }

  private playVoiceClipInternal(clip: AudioClip): void {
    if (!this.voiceAudioSource) {
      this.voiceAudioSource = this.ensureVoiceAudioSource();
    }
    this.voiceAudioSource.stop();
    this.voiceAudioSource.clip = clip;
    this.voiceAudioSource.volume = this.isMuted ? 0 : this.voiceVolume;
    this.voiceAudioSource.play();
  }

  // ==========================================================================
  // WebAudio 跨端上下文创建、粉红噪声预烘焙与防爆音保护
  // ==========================================================================

  private initWebAudioEngine(): void {
    if (this.ctx) return;
    const g = globalThis as Record<string, any>;

    try {
      // 优先级 1：微信小游戏原生高性能 WebAudio 上下文
      if (g.wx && typeof g.wx.createWebAudioContext === 'function') {
        this.ctx = g.wx.createWebAudioContext() as MiniWebAudioContext;
      }
      // 优先级 2：抖音小游戏 WebAudio 上下文
      else if (g.tt && typeof g.tt.createWebAudioContext === 'function') {
        this.ctx = g.tt.createWebAudioContext() as MiniWebAudioContext;
      } else if (g.tt && typeof g.tt.getAudioContext === 'function') {
        this.ctx = g.tt.getAudioContext() as MiniWebAudioContext;
      }
      // 优先级 3：标准浏览器 / Cocos 预览 / WebView 环境
      else {
        const StdAudioCtx = g.AudioContext || g.webkitAudioContext;
        if (typeof StdAudioCtx === 'function') {
          this.ctx = new StdAudioCtx() as MiniWebAudioContext;
        }
      }

      if (!this.ctx) return;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(
        this.isMuted ? 0.0001 : this.masterVolume,
        this.ctx.currentTime
      );
      this.masterGain.connect(this.ctx.destination);

      this.bakeSharedPinkNoiseBuffer();
    } catch (err) {
      console.warn('[SoundJuiceService] WebAudio 初始化降级，将仅使用可选 AudioSource:', err);
      this.ctx = null;
    }
  }

  /**
   * 一次性预生成 0.4 秒粉红噪声（Paul Kellet 3 阶滤波），零包体开销、运行期零重复分配
   */
  private bakeSharedPinkNoiseBuffer(): void {
    if (!this.ctx) return;
    const sr = this.ctx.sampleRate || 44100;
    const length = Math.floor(sr * 0.4);
    const buffer = this.ctx.createBuffer(1, length, sr);
    const output: Float32Array = buffer.getChannelData(0);

    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      const pink = b0 + b1 + b2 + white * 0.1848;
      output[i] = Math.max(-0.98, Math.min(0.98, pink * 0.22));
    }

    this.pinkNoiseBuffer = buffer;
  }

  private triggerFilteredNoiseBurst(
    startTime: number,
    durationSec: number,
    freqStartHz: number,
    freqEndHz: number,
    qFactor: number,
    peakGain: number,
    playbackRate = 1.0
  ): void {
    if (!this.ctx || !this.masterGain || !this.pinkNoiseBuffer) return;

    const src = this.ctx.createBufferSource();
    src.buffer = this.pinkNoiseBuffer;
    if (src.playbackRate && typeof src.playbackRate.setValueAtTime === 'function') {
      src.playbackRate.setValueAtTime(playbackRate, startTime);
    }

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(qFactor, startTime);
    filter.frequency.setValueAtTime(Math.max(40, freqStartHz), startTime);
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(40, freqEndHz),
      startTime + durationSec
    );

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peakGain, startTime + Math.min(0.008, durationSec * 0.25));
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

    src.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);

    src.start(startTime);
    src.stop(startTime + durationSec + 0.01);
    this.autoDisconnect(src, [filter, env]);
  }

  private playHybridSample(clip: AudioClip, volumeScale: number): void {
    if (this.isMuted || !this.fallbackAudioSource) return;
    this.fallbackAudioSource.playOneShot(clip, Math.min(1, this.masterVolume * volumeScale));
  }

  private canTrigger(tag: string, minIntervalMs: number): boolean {
    if (this.isMuted) return false;
    this.unlockAudioContext();

    if (this.activeVoices >= this.MAX_CONCURRENT_VOICES) return false;

    const nowMs = performance.now();
    const prev = this.lastPlayTimestamp.get(tag) ?? -9999;
    if (nowMs - prev < minIntervalMs) return false;

    this.lastPlayTimestamp.set(tag, nowMs);
    return true;
  }

  private retainVoice(durationSec: number): void {
    this.activeVoices++;
    setTimeout(() => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    }, Math.ceil(durationSec * 1000) + 20);
  }

  private autoDisconnect(sourceNode: any, downstreamNodes: any[]): void {
    sourceNode.onended = () => {
      try {
        sourceNode.disconnect();
        for (const n of downstreamNodes) n.disconnect();
      } catch {
        // 忽略部分小游戏容器已自动回收节点的重复断开警告
      }
    };
  }

  /**
   * 微信/抖音真机静音键穿透设置：确保 iOS 侧边静音拨片开启时游戏音效依然正常发声
   */
  private configureMiniGameMuteSwitch(): void {
    const g = globalThis as Record<string, any>;
    const miniApi = g.wx ?? g.tt;
    if (miniApi && typeof miniApi.setInnerAudioOption === 'function') {
      try {
        miniApi.setInnerAudioOption({
          obeyMuteSwitch: false,
          mixWithOther: true,
        });
      } catch {
        // 忽略不支持该参数的旧基础库
      }
    }
  }

  private registerMiniGameOnShow(): void {
    const g = globalThis as Record<string, any>;
    const miniApi = g.wx ?? g.tt;
    if (miniApi && typeof miniApi.onShow === 'function') {
      miniApi.onShow(() => this.handleAppShow());
    }
  }

  private handleAppShow(): void {
    if (!this.isMuted) {
      this.unlockAudioContext();
    }
  }
}
