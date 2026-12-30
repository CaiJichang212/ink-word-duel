// assets/scripts/view/InkTileNode.ts
import {
  _decorator,
  Component,
  Node,
  Label,
  Graphics,
  Sprite,
  Color,
  Vec2,
  Vec3,
  UITransform,
  UIOpacity,
  EventTouch,
  tween,
  Tween,
  Font,
} from 'cc';
import { WordConfig, SynthesisEngine, OMNI_WORD_ID } from '../core/BattleSim';
import { JuiceManager } from './JuiceManager';
import { SoundJuiceService } from './SoundJuiceService';
import { InkAssetService, InkTextureKey } from './InkAssetManifest';

const { ccclass, property } = _decorator;

export type TileZone = 'BENCH' | 'BOARD';

export interface TileMergeCallback {
  (sourceTile: InkTileNode, targetTile: InkTileNode, resultWordId: string): void;
}

export interface TileBoardDropCallback {
  (sourceTile: InkTileNode, dropWorldPos: Vec3): boolean; // 返回 true 表示合法落入棋盘格
}

@ccclass('InkTileNode')
export class InkTileNode extends Component {
  /** 全局活跃字块注册表，用于按住字块时瞬时广播金边高亮 */
  private static activeTiles = new Set<InkTileNode>();

  @property({ type: Label, tooltip: '中央主书法汉字 Label' })
  public mainCharLabel: Label | null = null;

  @property({ type: Graphics, tooltip: '程序化绘制印章边框与金边高亮的 Graphics（贴图未就绪时自动兜底）' })
  public borderGraphics: Graphics | null = null;

  @property({ type: Sprite, tooltip: '可选：水墨字块牌底框贴图（t1/t2/t3，留空自动创建节点加载）' })
  public frameSprite: Sprite | null = null;

  @property({ type: Sprite, tooltip: '可选：拾起可合成高亮鎏金外框贴图（留空自动创建节点加载）' })
  public highlightSprite: Sprite | null = null;

  @property({ type: Node, tooltip: '悬停预览容器（半透明虚影字 + 定位角标）' })
  public previewOverlay: Node | null = null;

  @property({ type: Label, tooltip: '合成结果虚影字与角标，如 焚·爆破' })
  public previewLabel: Label | null = null;

  public wordId = '';
  public zone: TileZone = 'BENCH';
  public slotIndex = -1; // 砚台槽位或棋盘 UID
  public draggable = true;

  private wordLookup: ((id: string) => WordConfig | undefined) | null = null;
  private synthEngine: SynthesisEngine | null = null;
  private onMergeSuccess: TileMergeCallback | null = null;
  private onDeployDrop: TileBoardDropCallback | null = null;

  private dragOriginPos = new Vec3();
  private dragOriginSibling = 0;
  private isDragging = false;
  private highlightedResultId: string | null = null;
  private hoveredTarget: InkTileNode | null = null;

  private tempWorldPos = new Vec3();
  private tempLocalPos = new Vec3();
  private readonly SNAP_RADIUS_PX = 76;
  private readonly TILE_SIZE = 96;

  onEnable(): void {
    InkTileNode.activeTiles.add(this);
    this.node.on(Node.EventType.TOUCH_START, this.handleTouchStart, this);
    this.node.on(Node.EventType.TOUCH_MOVE, this.handleTouchMove, this);
    this.node.on(Node.EventType.TOUCH_END, this.handleTouchEnd, this);
    this.node.on(Node.EventType.TOUCH_CANCEL, this.handleTouchEnd, this);
  }

  onDisable(): void {
    InkTileNode.activeTiles.delete(this);
    this.node.off(Node.EventType.TOUCH_START, this.handleTouchStart, this);
    this.node.off(Node.EventType.TOUCH_MOVE, this.handleTouchMove, this);
    this.node.off(Node.EventType.TOUCH_END, this.handleTouchEnd, this);
    this.node.off(Node.EventType.TOUCH_CANCEL, this.handleTouchEnd, this);
    Tween.stopAllByTarget(this.node);
  }

  /**
   * 初始化字块数据与合成上下文
   */
  public setup(params: {
    wordId: string;
    zone: TileZone;
    slotIndex: number;
    draggable: boolean;
    synth: SynthesisEngine;
    lookup: (id: string) => WordConfig | undefined;
    onMerge?: TileMergeCallback;
    onBoardDrop?: TileBoardDropCallback;
  }): void {
    this.wordId = params.wordId;
    this.zone = params.zone;
    this.slotIndex = params.slotIndex;
    this.draggable = params.draggable;
    this.synthEngine = params.synth;
    this.wordLookup = params.lookup;
    this.onMergeSuccess = params.onMerge ?? null;
    this.onDeployDrop = params.onBoardDrop ?? null;

    this.refreshVisualByWord();
    this.clearPreviewHighlight();
    this.playIdleBreath();
  }

  /**
   * 待机正弦呼吸缩放（Scale X/Y 交替 0.96 ~ 1.04）
   */
  public playIdleBreath(): void {
    Tween.stopAllByTarget(this.node);
    this.node.setRotationFromEuler(0, 0, 0);
    tween(this.node)
      .repeatForever(
        tween(this.node)
          .to(0.85, { scale: new Vec3(1.04, 0.96, 1) }, { easing: 'sineInOut' })
          .to(0.85, { scale: new Vec3(0.96, 1.04, 1) }, { easing: 'sineInOut' })
      )
      .start();
  }

  /**
   * 合成进阶朱砂盖印弹性砸落动效
   */
  public playUpgradeStampAnim(newWordId: string): void {
    this.wordId = newWordId;
    this.refreshVisualByWord();

    const cfg = this.wordLookup?.(newWordId);
    JuiceManager.instance?.playCinnabarMergeBurst(this.node.worldPosition, cfg?.tier ?? 2);

    Tween.stopAllByTarget(this.node);
    this.node.setScale(1.65, 1.65, 1);
    tween(this.node)
      .to(0.11, { scale: new Vec3(0.88, 0.88, 1) }, { easing: 'quadIn' })
      .to(0.14, { scale: new Vec3(1.0, 1.0, 1) }, { easing: 'backOut' })
      .call(() => this.playIdleBreath())
      .start();
  }

  /**
   * 攻击挥砍动效：0.08s 后仰蓄力 (-12°) → 极速前冲拉伸 (ScaleX 1.25) → 40ms 顿帧 + 刀光序列帧 → 回弹待机
   * @param forwardDirY 我方推进为 +1，敌方南下为 -1
   */
  public playAttackStrike(forwardDirY: 1 | -1, onHitMoment?: () => void): void {
    Tween.stopAllByTarget(this.node);
    const origin = this.node.getPosition(new Vec3());
    const windupPos = new Vec3(origin.x, origin.y - forwardDirY * 10, origin.z);
    const lungePos = new Vec3(origin.x, origin.y + forwardDirY * 26, origin.z);
    const cfg = this.wordLookup?.(this.wordId);
    const heavy = (cfg?.tier ?? 1) >= 3;

    SoundJuiceService.ensureInstance().playBrushSlash(heavy);

    tween(this.node)
      .to(
        0.08,
        {
          position: windupPos,
          scale: new Vec3(0.92, 0.9, 1),
          eulerAngles: new Vec3(0, 0, -12 * forwardDirY),
        },
        { easing: 'quadOut' }
      )
      .to(
        0.06,
        {
          position: lungePos,
          scale: new Vec3(1.25, 0.86, 1),
          eulerAngles: new Vec3(0, 0, 8 * forwardDirY),
        },
        { easing: 'expoIn' }
      )
      .call(() => {
        JuiceManager.instance?.playBrushSlashVfx(this.node.worldPosition, forwardDirY, heavy);
        JuiceManager.instance?.playHitImpact(this.node.worldPosition, heavy);
        onHitMoment?.();
      })
      .delay(0.045)
      .to(
        0.14,
        {
          position: origin,
          scale: new Vec3(1, 1, 1),
          eulerAngles: new Vec3(0, 0, 0),
        },
        { easing: 'quadOut' }
      )
      .call(() => this.playIdleBreath())
      .start();
  }

  /**
   * 阵亡偏旁拆解动效：分裂为 decomposeInto 左右两个半透明偏旁旋转飞散，并沉入宣纸底纹
   */
  public playDeathDecompose(onComplete?: () => void): void {
    this.draggable = false;
    Tween.stopAllByTarget(this.node);

    const cfg = this.wordLookup?.(this.wordId);
    const parts: [string, string] = cfg?.decomposeInto ?? [this.wordId, ''];
    const parent = this.node.parent;
    const worldOrigin = this.node.worldPosition.clone();
    const localOrigin = this.node.getPosition(new Vec3());
    const font: Font | null = this.mainCharLabel?.font ?? JuiceManager.instance?.calligraphyFont ?? null;

    if (parent) {
      parts.forEach((radChar, idx) => {
        if (!radChar) return;
        const dir = idx === 0 ? -1 : 1;
        const shard = new Node(`RadicalShard_${radChar}`);
        shard.addComponent(UITransform);
        const lbl = shard.addComponent(Label);
        if (font) lbl.font = font;
        lbl.string = radChar;
        lbl.fontSize = 38;
        lbl.color = new Color(30, 30, 30, 255);
        const op = shard.addComponent(UIOpacity);
        op.opacity = 220;

        parent.addChild(shard);
        shard.setPosition(localOrigin.x + dir * 10, localOrigin.y, 0);

        const targetLocal = new Vec3(
          localOrigin.x + dir * (34 + Math.random() * 20),
          localOrigin.y - 18 + Math.random() * 14,
          0
        );
        const endAngle = dir * (28 + Math.random() * 25);

        tween(shard)
          .to(
            0.34,
            {
              position: targetLocal,
              scale: new Vec3(0.82, 0.82, 1),
              eulerAngles: new Vec3(0, 0, endAngle),
            },
            { easing: 'quadOut' }
          )
          .call(() => {
            JuiceManager.instance?.stampFallenRadicalOnPaper(radChar, shard.worldPosition, endAngle);
            shard.destroy();
          })
          .start();

        tween(op).to(0.34, { opacity: 45 }, { easing: 'quadIn' }).start();
      });
    }

    // 隐藏并回收本体节点
    this.node.active = false;
    onComplete?.();
  }

  // ==========================================================================
  // 拖拽合字高亮与松手判定内部实现
  // ==========================================================================

  private handleTouchStart(event: EventTouch): void {
    if (!this.draggable || !this.synthEngine) return;
    this.isDragging = true;
    this.node.getPosition(this.dragOriginPos);
    this.dragOriginSibling = this.node.getSiblingIndex();
    this.node.setSiblingIndex(999);

    Tween.stopAllByTarget(this.node);
    tween(this.node).to(0.08, { scale: new Vec3(1.16, 1.16, 1) }).start();

    // O(1) 查询所有可与当前字块 1+1 组合的目标字 -> 预览结果字
    const previewMap = this.synthEngine.getHighlightPreviews(this.wordId);
    for (const candidate of InkTileNode.activeTiles) {
      if (candidate === this || !candidate.node.active) continue;
      // 仅对砚台或允许场内合字的友军字块开启高亮预览
      const resId = previewMap.get(candidate.wordId);
      if (resId) {
        candidate.enterPreviewHighlight(resId);
      }
    }
  }

  private handleTouchMove(event: EventTouch): void {
    if (!this.isDragging || !this.node.parent) return;
    const uiLoc = event.getUILocation(new Vec2());
    this.tempWorldPos.set(uiLoc.x, uiLoc.y, 0);

    const parentTransform = this.node.parent.getComponent(UITransform);
    if (parentTransform) {
      parentTransform.convertToNodeSpaceAR(this.tempWorldPos, this.tempLocalPos);
      this.node.setPosition(this.tempLocalPos);
    }

    // 查找距离最近的高亮候选字块，放大悬停反馈
    let nearest: InkTileNode | null = null;
    let minDist = this.SNAP_RADIUS_PX;
    const myWorld = this.node.worldPosition;

    for (const candidate of InkTileNode.activeTiles) {
      if (candidate === this || !candidate.highlightedResultId) continue;
      const cw = candidate.node.worldPosition;
      const dist = Math.hypot(cw.x - myWorld.x, cw.y - myWorld.y);
      if (dist < minDist) {
        minDist = dist;
        nearest = candidate;
      }
    }

    if (this.hoveredTarget !== nearest) {
      this.hoveredTarget?.setHoverFocus(false);
      this.hoveredTarget = nearest;
      this.hoveredTarget?.setHoverFocus(true);
    }
  }

  private handleTouchEnd(event: EventTouch): void {
    if (!this.isDragging) return;
    this.isDragging = false;

    const matchedTarget = this.hoveredTarget;
    const mergedResultId = matchedTarget?.highlightedResultId ?? null;
    this.hoveredTarget = null;

    // 熄灭全场高亮描边与虚影角标
    for (const tile of InkTileNode.activeTiles) {
      if (tile !== this) tile.clearPreviewHighlight();
    }

    // 分支 1：命中合法可合成目标 → 触发 1+1 合字
    if (matchedTarget && mergedResultId && this.onMergeSuccess) {
      this.onMergeSuccess(this, matchedTarget, mergedResultId);
      return;
    }

    // 分支 2：未命中合字目标，检查是否拖入中部 3×5 棋盘合法布阵区（万能墨滴不可直接裸上阵）
    if (this.wordId !== OMNI_WORD_ID && this.onDeployDrop && this.onDeployDrop(this, this.node.worldPosition)) {
      return;
    }

    // 分支 3：非法落点 → 无惩罚弹性归位
    SoundJuiceService.ensureInstance().playUiTapOrBounce(true);
    Tween.stopAllByTarget(this.node);
    tween(this.node)
      .to(0.22, { position: this.dragOriginPos, scale: new Vec3(1, 1, 1) }, { easing: 'backOut' })
      .call(() => {
        this.node.setSiblingIndex(this.dragOriginSibling);
        this.playIdleBreath();
      })
      .start();
  }

  private enterPreviewHighlight(resultWordId: string): void {
    this.highlightedResultId = resultWordId;
    this.drawSealBorder(true, false);

    if (this.previewOverlay && this.previewLabel) {
      const resCfg = this.wordLookup?.(resultWordId);
      const badge = resCfg ? `${resultWordId}·${resCfg.tagLabel}` : resultWordId;
      this.previewLabel.string = badge;
      this.previewOverlay.active = true;
      this.previewOverlay.setPosition(0, this.TILE_SIZE * 0.62, 0);
      const op = this.previewOverlay.getComponent(UIOpacity);
      if (op) op.opacity = 215;
    }
  }

  private setHoverFocus(focused: boolean): void {
    if (!this.highlightedResultId) return;
    this.drawSealBorder(true, focused);
    Tween.stopAllByTarget(this.node);
    tween(this.node)
      .to(0.08, { scale: focused ? new Vec3(1.14, 1.14, 1) : new Vec3(1.0, 1.0, 1) })
      .start();
  }

  private clearPreviewHighlight(): void {
    if (!this.highlightedResultId && this.previewOverlay && !this.previewOverlay.active) return;
    this.highlightedResultId = null;
    this.drawSealBorder(false, false);
    if (this.previewOverlay) {
      this.previewOverlay.active = false;
    }
  }

  private refreshVisualByWord(): void {
    const isOmni = this.wordId === OMNI_WORD_ID;
    const cfg = this.wordLookup?.(this.wordId);

    if (this.mainCharLabel) {
      this.mainCharLabel.string = isOmni ? '墨' : this.wordId;
      // 万能墨滴与三阶神字用朱砂深红字体，常规一二阶用浓墨黑
      if (isOmni || (cfg && cfg.tier === 3)) {
        this.mainCharLabel.color = new Color(184, 34, 22, 255);
      } else {
        this.mainCharLabel.color = new Color(26, 26, 26, 255);
      }
    }
    this.drawSealBorder(false, false);
  }

  /** 供主包贴图异步加载完毕后批量刷新当前已实例化字块的牌底框皮肤 */
  public refreshArtSkin(): void {
    this.drawSealBorder(Boolean(this.highlightedResultId), false);
  }

  private ensureArtSprites(): void {
    if (!this.frameSprite) {
      let frameNode = this.node.getChildByName('TileFrameSprite');
      if (!frameNode) {
        frameNode = new Node('TileFrameSprite');
        frameNode.addComponent(UITransform).setContentSize(this.TILE_SIZE + 8, this.TILE_SIZE + 8);
        this.node.insertChild(frameNode, 0);
      }
      this.frameSprite = frameNode.getComponent(Sprite) ?? frameNode.addComponent(Sprite);
      this.frameSprite.sizeMode = Sprite.SizeMode.CUSTOM;
      this.frameSprite.type = Sprite.Type.SIMPLE;
      this.frameSprite.trim = false;
    }

    if (!this.highlightSprite) {
      let hlNode = this.node.getChildByName('TileHighlightSprite');
      if (!hlNode) {
        hlNode = new Node('TileHighlightSprite');
        hlNode.addComponent(UITransform).setContentSize(this.TILE_SIZE + 18, this.TILE_SIZE + 18);
        // 紧贴在牌底框之上、主汉字之下
        const insertIdx = this.frameSprite?.node ? this.frameSprite.node.getSiblingIndex() + 1 : 1;
        this.node.insertChild(hlNode, insertIdx);
      }
      this.highlightSprite = hlNode.getComponent(Sprite) ?? hlNode.addComponent(Sprite);
      this.highlightSprite.sizeMode = Sprite.SizeMode.CUSTOM;
      this.highlightSprite.type = Sprite.Type.SIMPLE;
      this.highlightSprite.trim = false;
      hlNode.active = false;
    }
  }

  private drawSealBorder(isHighlight: boolean, isFocused: boolean): void {
    const cfg = this.wordLookup?.(this.wordId);
    const tier = this.wordId === OMNI_WORD_ID ? 3 : (cfg?.tier ?? 1);
    const frameKey: InkTextureKey =
      tier === 3 ? 'tile_frame_t3' : tier === 2 ? 'tile_frame_t2' : 'tile_frame_t1';

    const frameSf = InkAssetService.getSpriteFrame(frameKey);
    const highlightSf = InkAssetService.getSpriteFrame('tile_frame_highlight');

    if (frameSf) {
      this.ensureArtSprites();
      if (this.borderGraphics) {
        this.borderGraphics.clear();
      }
      if (this.frameSprite) {
        this.frameSprite.node.active = true;
        this.frameSprite.spriteFrame = frameSf;
        this.frameSprite.color = isFocused
          ? new Color(255, 248, 224, 255)
          : new Color(255, 255, 255, 255);
      }
      if (this.highlightSprite) {
        if (isHighlight && highlightSf) {
          this.highlightSprite.node.active = true;
          this.highlightSprite.spriteFrame = highlightSf;
          this.highlightSprite.color = isFocused
            ? new Color(255, 232, 180, 255)
            : new Color(255, 255, 255, 235);
          const hlScale = isFocused ? 1.07 : 1.0;
          this.highlightSprite.node.setScale(hlScale, hlScale, 1);
        } else {
          this.highlightSprite.node.active = false;
        }
      }
      if (!isHighlight || highlightSf) {
        return;
      }
    } else {
      if (this.frameSprite) this.frameSprite.node.active = false;
      if (this.highlightSprite) this.highlightSprite.node.active = false;
    }

    // 贴图未加载完毕或灰盒开发态：完整保留原 Graphics 宣纸印章边框兜底
    if (!this.borderGraphics) return;
    const g = this.borderGraphics;
    g.clear();

    const half = this.TILE_SIZE * 0.5;

    // 宣纸米白牌底 (#F5F1E6)
    g.fillColor = isFocused ? new Color(255, 246, 214, 255) : new Color(245, 241, 230, 248);
    g.roundRect(-half, -half, this.TILE_SIZE, this.TILE_SIZE, 10);
    g.fill();

    if (isHighlight) {
      // 可合成目标：金色朱砂双层高亮描边
      g.lineWidth = isFocused ? 5.5 : 4.0;
      g.strokeColor = isFocused ? new Color(218, 52, 28, 255) : new Color(217, 155, 38, 255);
      g.roundRect(-half, -half, this.TILE_SIZE, this.TILE_SIZE, 10);
      g.stroke();
    } else {
      // 常规印章线框：三阶朱砂红框，二阶深褐墨框，一阶淡墨细框
      g.lineWidth = tier === 3 ? 3.5 : tier === 2 ? 2.5 : 1.6;
      g.strokeColor =
        tier === 3
          ? new Color(186, 40, 26, 235)
          : tier === 2
          ? new Color(55, 50, 46, 220)
          : new Color(115, 110, 102, 180);
      g.roundRect(-half, -half, this.TILE_SIZE, this.TILE_SIZE, 10);
      g.stroke();
    }
  }
}
