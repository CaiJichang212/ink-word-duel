// assets/scripts/view/JuiceManager.ts
import {
  _decorator,
  Component,
  Node,
  Label,
  Graphics,
  Color,
  Vec3,
  UIOpacity,
  UITransform,
  NodePool,
  tween,
  Tween,
  Font,
} from 'cc';
import { SoundJuiceService } from './SoundJuiceService';
import { InkVfxPlayer, PlayVfxOptions } from './InkVfxPlayer';
import { InkVfxKey } from './InkAssetManifest';

const { ccclass, property } = _decorator;

interface StainEntry {
  node: Node;
}

@ccclass('JuiceManager')
export class JuiceManager extends Component {
  public static instance: JuiceManager | null = null;

  @property({ type: Node, tooltip: '承受震屏偏移的棋盘根节点' })
  public shakeTarget: Node | null = null;

  @property({ type: Node, tooltip: '位于棋盘最底层的宣纸残墨拓印层' })
  public xuanPaperStainLayer: Node | null = null;

  @property({ type: Node, tooltip: '位于棋盘顶层的墨点/朱砂爆发特效层' })
  public fxTopLayer: Node | null = null;

  @property({ type: Font, tooltip: 'subset_font.py 生成的子集书法字体' })
  public calligraphyFont: Font | null = null;

  @property({ type: InkVfxPlayer, tooltip: '可选：水墨序列帧特效播放器（留空则自动挂到 fxTopLayer）' })
  public vfxPlayer: InkVfxPlayer | null = null;

  // 顿帧与震屏运行时状态（复用 Vec3 避免 update 内产生临时对象）
  private hitstopEndRealMs = 0;
  private shakeRemainSec = 0;
  private shakeDurationSec = 0.001;
  private shakeMagnitudePx = 0;
  private shakeBasePos = new Vec3();
  private tempVec3 = new Vec3();
  private hasRecordedBasePos = false;

  // 粒子与残墨对象池
  private dropletPool = new NodePool();
  private stainHistory: StainEntry[] = [];
  private readonly MAX_PAPER_STAINS = 48;

  // 连击音效升调追踪
  private comboCount = 0;
  private lastComboRealMs = 0;

  onLoad(): void {
    JuiceManager.instance = this;
    if (this.shakeTarget) {
      this.shakeTarget.getPosition(this.shakeBasePos);
      this.hasRecordedBasePos = true;
    }
    // 预热 24 颗水墨/朱砂飞溅粒子节点
    for (let i = 0; i < 24; i++) {
      this.dropletPool.put(this.createDropletNode());
    }
  }

  onDestroy(): void {
    if (JuiceManager.instance === this) {
      JuiceManager.instance = null;
    }
    this.dropletPool.clear();
  }

  update(dt: number): void {
    if (!this.shakeTarget || !this.hasRecordedBasePos) return;

    if (this.shakeRemainSec > 0) {
      this.shakeRemainSec = Math.max(0, this.shakeRemainSec - dt);
      const decay = this.shakeRemainSec / this.shakeDurationSec;
      const amp = this.shakeMagnitudePx * decay;
      // 高频正余弦交错抖动，模拟硬笔重砸桌面质感
      const phase = this.shakeRemainSec * 190;
      this.tempVec3.set(
        this.shakeBasePos.x + Math.sin(phase) * amp,
        this.shakeBasePos.y + Math.cos(phase * 1.37) * amp,
        this.shakeBasePos.z
      );
      this.shakeTarget.setPosition(this.tempVec3);
    } else {
      this.shakeTarget.setPosition(this.shakeBasePos);
    }
  }

  /**
   * 供战斗主循环调用：顿帧期间返回 0 冻结战斗结算核，不影响 UI 手指拖拽帧率
   */
  public getSimDeltaMs(rawDtSec: number): number {
    if (performance.now() < this.hitstopEndRealMs) {
      return 0;
    }
    return rawDtSec * 1000;
  }

  /**
   * 触发攻击顿帧（默认 40ms）
   */
  public triggerHitstop(durationMs = 40): void {
    const targetEnd = performance.now() + durationMs;
    if (targetEnd > this.hitstopEndRealMs) {
      this.hitstopEndRealMs = targetEnd;
    }
  }

  /**
   * 触发阻尼屏幕微震（常规命中 3px / 0.1s；大招或镇纸护印 10px / 0.28s）
   */
  public triggerScreenShake(intensityPx = 3, durationSec = 0.1): void {
    if (!this.shakeTarget) return;
    if (!this.hasRecordedBasePos) {
      this.shakeTarget.getPosition(this.shakeBasePos);
      this.hasRecordedBasePos = true;
    }
    if (intensityPx >= this.shakeMagnitudePx || this.shakeRemainSec <= 0) {
      this.shakeMagnitudePx = intensityPx;
      this.shakeDurationSec = Math.max(0.016, durationSec);
      this.shakeRemainSec = this.shakeDurationSec;
    }
  }

  /**
   * 命中综合反馈：40ms 顿帧 + 3px 微震 + 5 颗浓墨飞溅粒子
   */
  public playHitImpact(worldPos: Vec3, heavy = false): void {
    this.triggerHitstop(heavy ? 65 : 40);
    this.triggerScreenShake(heavy ? 7 : 3, heavy ? 0.18 : 0.09);
    this.spawnInkSplash(worldPos, heavy ? 9 : 5, false);
    SoundJuiceService.ensureInstance().playInkHit(heavy);
  }

  /**
   * 合字成功 / 镇纸降临反馈：朱砂红墨点飞溅 + 序列帧朱砂墨晕爆发 + 轻微顿帧震动 + 返回连消升调 Pitch
   */
  public playCinnabarMergeBurst(worldPos: Vec3, tier: number): number {
    this.triggerHitstop(tier >= 3 ? 55 : 28);
    this.triggerScreenShake(tier >= 3 ? 6 : 2.5, 0.14);
    this.spawnInkSplash(worldPos, tier >= 3 ? 12 : 7, true);
    this.playVfx('merge_cinnabar', worldPos, { scale: tier >= 3 ? 1.35 : 0.95 });
    const pitch = this.nextComboPitch();
    SoundJuiceService.ensureInstance().playComboMerge(pitch, tier >= 3 ? 3 : tier === 2 ? 2 : 1);
    return pitch;
  }

  /** 播放毛笔破风刀光弧影（随攻击推进方向旋转） */
  public playBrushSlashVfx(worldPos: Vec3, forwardDirY: 1 | -1, heavy = false): boolean {
    return this.playVfx('brush_slash', worldPos, {
      scale: heavy ? 1.25 : 0.92,
      rotationDeg: forwardDirY === 1 ? 0 : 180,
    });
  }

  /** 按汉字或技能 effectKey 自动匹配并播放对应水墨序列帧特效 */
  public playSpellVfx(
    wordId: string,
    effectKey: string | undefined,
    worldPos: Vec3,
    scale = 1.35
  ): boolean {
    const vfxKey = InkVfxPlayer.resolveVfxForWord(wordId, effectKey);
    if (!vfxKey) return false;
    return this.playVfx(vfxKey, worldPos, { scale });
  }

  /** 播放【镇纸护印】金墨裂纹冲击波 */
  public playPaperweightSlamVfx(worldPos: Vec3, scale = 2.1): boolean {
    return this.playVfx('paperweight_slam', worldPos, { scale });
  }

  /** 通用序列帧特效播放入口 */
  public playVfx(key: InkVfxKey, worldPos: Vec3, opts?: PlayVfxOptions): boolean {
    const player = this.ensureVfxPlayer();
    if (!player) return false;
    return player.playVfx(key, worldPos, opts);
  }

  private ensureVfxPlayer(): InkVfxPlayer | null {
    if (this.vfxPlayer && this.vfxPlayer.isValid) {
      if (!this.vfxPlayer.defaultFxLayer && this.fxTopLayer) {
        this.vfxPlayer.defaultFxLayer = this.fxTopLayer;
      }
      return this.vfxPlayer;
    }
    if (InkVfxPlayer.instance && InkVfxPlayer.instance.isValid) {
      this.vfxPlayer = InkVfxPlayer.instance;
      if (!this.vfxPlayer.defaultFxLayer && this.fxTopLayer) {
        this.vfxPlayer.defaultFxLayer = this.fxTopLayer;
      }
      return this.vfxPlayer;
    }
    const host = this.fxTopLayer ?? this.node;
    if (!host || !host.isValid) return null;
    const comp = host.getComponent(InkVfxPlayer) ?? host.addComponent(InkVfxPlayer);
    comp.defaultFxLayer = this.fxTopLayer ?? host;
    this.vfxPlayer = comp;
    return comp;
  }

  /**
   * 计算连消/连合音效升调倍率（4 秒内连续合成，音高每次上扬 0.07，最高 +0.56）
   */
  public nextComboPitch(): number {
    const now = performance.now();
    if (now - this.lastComboRealMs > 4000) {
      this.comboCount = 0;
    }
    this.lastComboRealMs = now;
    const pitch = 1.0 + Math.min(this.comboCount, 8) * 0.07;
    this.comboCount++;
    return pitch;
  }

  /**
   * 在宣纸底图上永久拓印半透明灰墨残字（狂草战场留痕效果）
   */
  public stampFallenRadicalOnPaper(charText: string, worldPos: Vec3, angleDeg: number): void {
    if (!this.xuanPaperStainLayer) return;

    let stainNode: Node;
    if (this.stainHistory.length >= this.MAX_PAPER_STAINS) {
      // 复用最早的一处残墨节点，避免无限创建 Label
      const oldest = this.stainHistory.shift()!;
      stainNode = oldest.node;
    } else {
      stainNode = new Node('InkStain');
      stainNode.addComponent(UITransform);
      const lbl = stainNode.addComponent(Label);
      if (this.calligraphyFont) lbl.font = this.calligraphyFont;
      lbl.fontSize = 40;
      lbl.lineHeight = 44;
      stainNode.addComponent(UIOpacity);
      this.xuanPaperStainLayer.addChild(stainNode);
    }

    const layerTransform = this.xuanPaperStainLayer.getComponent(UITransform);
    if (layerTransform) {
      layerTransform.convertToNodeSpaceAR(worldPos, this.tempVec3);
      stainNode.setPosition(this.tempVec3);
    }
    stainNode.setRotationFromEuler(0, 0, angleDeg);
    stainNode.setScale(1.08, 0.94, 1);

    const label = stainNode.getComponent(Label)!;
    label.string = charText;
    label.color = new Color(36, 34, 32, 255);

    const opacity = stainNode.getComponent(UIOpacity)!;
    opacity.opacity = 42; // 宣纸浅灰干墨透明度

    this.stainHistory.push({ node: stainNode });
    SoundJuiceService.ensureInstance().playPaperDecompose();
  }

  private spawnInkSplash(worldPos: Vec3, count: number, isCinnabar: boolean): void {
    if (!this.fxTopLayer) return;
    const fxTransform = this.fxTopLayer.getComponent(UITransform);
    if (!fxTransform) return;

    const localOrigin = fxTransform.convertToNodeSpaceAR(worldPos, new Vec3());

    for (let i = 0; i < count; i++) {
      const drop = this.dropletPool.size() > 0 ? this.dropletPool.get()! : this.createDropletNode();
      this.fxTopLayer.addChild(drop);
      drop.setPosition(localOrigin);

      const g = drop.getComponent(Graphics)!;
      g.clear();
      const radius = 3.5 + (i % 3) * 2.2;
      // 朱砂红 (#C42B1C) 与 徽墨黑 (#1E1E1E) 交错
      g.fillColor = isCinnabar && i % 4 !== 0 ? new Color(196, 43, 28, 240) : new Color(28, 28, 28, 230);
      g.circle(0, 0, radius);
      g.fill();

      const op = drop.getComponent(UIOpacity)!;
      op.opacity = 255;
      drop.setScale(1, 1, 1);

      const angle = ((Math.PI * 2) / count) * i + (Math.random() - 0.5) * 0.45;
      const dist = 36 + Math.random() * 54;
      const targetPos = new Vec3(
        localOrigin.x + Math.cos(angle) * dist,
        localOrigin.y + Math.sin(angle) * dist,
        0
      );

      Tween.stopAllByTarget(drop);
      Tween.stopAllByTarget(op);

      tween(drop)
        .to(0.24, { position: targetPos, scale: new Vec3(0.25, 0.25, 1) }, { easing: 'quadOut' })
        .call(() => {
          drop.removeFromParent();
          this.dropletPool.put(drop);
        })
        .start();

      tween(op).to(0.24, { opacity: 0 }, { easing: 'quadIn' }).start();
    }
  }

  private createDropletNode(): Node {
    const n = new Node('InkDrop');
    n.addComponent(UITransform);
    n.addComponent(Graphics);
    n.addComponent(UIOpacity);
    return n;
  }
}
