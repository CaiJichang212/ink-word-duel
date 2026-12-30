// assets/scripts/view/InkVfxPlayer.ts
import {
  _decorator,
  Component,
  Node,
  NodePool,
  Sprite,
  UIOpacity,
  UITransform,
  Vec3,
  Color,
} from 'cc';
import { InkAssetService, InkVfxKey, LoadedVfxSheet } from './InkAssetManifest';

const { ccclass, property } = _decorator;

export interface PlayVfxOptions {
  /** 统一缩放倍率（默认 1.0） */
  scale?: number;
  /** Z 轴旋转角度（度，默认 0） */
  rotationDeg?: number;
  /** 叠加父容器（留空则使用 InkVfxPlayer.defaultFxLayer） */
  targetLayer?: Node | null;
  /** 初始透明度 0~255（默认 255） */
  opacity?: number;
  /** 覆盖默认播放帧率 */
  fpsOverride?: number;
  /** 强制循环播放（默认读取清单 loop） */
  loopOverride?: boolean;
  /** 播放完毕自动回收后的回调 */
  onComplete?: () => void;
}

/**
 * 单次序列帧播放单元组件：
 * 直接驱动预切片 SpriteFrame[]，零 GC、支持对象池复用，且不受战斗 Hitstop 冻结影响。
 */
@ccclass('InkVfxClipRunner')
export class InkVfxClipRunner extends Component {
  private sprite: Sprite | null = null;
  private uiTransform: UITransform | null = null;
  private uiOpacity: UIOpacity | null = null;

  private sheet: LoadedVfxSheet | null = null;
  private playing = false;
  private elapsedSec = 0;
  private currentFrame = -1;
  private fps = 15;
  private loop = false;
  private onDone: ((runner: InkVfxClipRunner) => void) | null = null;

  public bindComponents(): void {
    this.uiTransform = this.getComponent(UITransform) ?? this.addComponent(UITransform);
    this.uiOpacity = this.getComponent(UIOpacity) ?? this.addComponent(UIOpacity);
    this.sprite = this.getComponent(Sprite) ?? this.addComponent(Sprite);
    this.sprite.sizeMode = Sprite.SizeMode.CUSTOM;
    this.sprite.type = Sprite.Type.SIMPLE;
    this.sprite.trim = false;
    this.sprite.color = Color.WHITE;
  }

  public play(
    sheet: LoadedVfxSheet,
    opts: PlayVfxOptions | undefined,
    onDone: (runner: InkVfxClipRunner) => void
  ): void {
    if (!this.sprite || !this.uiTransform || !this.uiOpacity) {
      this.bindComponents();
    }

    this.sheet = sheet;
    this.fps = Math.max(1, opts?.fpsOverride ?? sheet.fps);
    this.loop = opts?.loopOverride ?? sheet.loop;
    this.elapsedSec = 0;
    this.currentFrame = -1;
    this.onDone = onDone;
    this.playing = sheet.frames.length > 0;

    const scale = opts?.scale ?? 1.0;
    this.uiTransform!.setContentSize(sheet.frameWidth, sheet.frameHeight);
    this.node.setScale(scale, scale, 1);
    this.node.setRotationFromEuler(0, 0, opts?.rotationDeg ?? 0);
    this.uiOpacity!.opacity = opts?.opacity ?? 255;

    if (this.playing) {
      this.applyFrame(0);
    } else {
      this.finishPlayback();
    }
  }

  public stopAndClear(): void {
    this.playing = false;
    this.sheet = null;
    this.currentFrame = -1;
    this.onDone = null;
    if (this.sprite) {
      this.sprite.spriteFrame = null;
    }
  }

  update(dt: number): void {
    if (!this.playing || !this.sheet) return;
    this.elapsedSec += dt;

    const rawFrame = Math.floor(this.elapsedSec * this.fps);
    const total = this.sheet.frames.length;

    if (rawFrame >= total) {
      if (this.loop) {
        this.applyFrame(rawFrame % total);
      } else {
        this.finishPlayback();
      }
      return;
    }

    if (rawFrame !== this.currentFrame) {
      this.applyFrame(rawFrame);
    }
  }

  private applyFrame(index: number): void {
    if (!this.sheet || !this.sprite) return;
    this.currentFrame = index;
    this.sprite.spriteFrame = this.sheet.frames[index] ?? null;
  }

  private finishPlayback(): void {
    const cb = this.onDone;
    this.stopAndClear();
    cb?.(this);
  }
}

/**
 * 水墨序列帧特效管理器：
 * 统一调度 main_bundle (4 套首局核心) 与 remote_bundle (4 套高阶/复活) 共 8 套透明序列帧图集。
 */
@ccclass('InkVfxPlayer')
export class InkVfxPlayer extends Component {
  public static instance: InkVfxPlayer | null = null;

  @property({ type: Node, tooltip: '默认承载序列帧特效的顶层容器（留空则使用当前节点）' })
  public defaultFxLayer: Node | null = null;

  private pool = new NodePool();
  private tempLocalPos = new Vec3();
  private readonly INITIAL_POOL_SIZE = 12;

  onLoad(): void {
    InkVfxPlayer.instance = this;
    for (let i = 0; i < this.INITIAL_POOL_SIZE; i++) {
      this.pool.put(this.createPooledNode());
    }
  }

  onDestroy(): void {
    if (InkVfxPlayer.instance === this) {
      InkVfxPlayer.instance = null;
    }
    this.pool.clear();
  }

  /**
   * 按汉字 ID 或技能 effectKey 映射对应的水墨序列帧特效标识
   */
  public static resolveVfxForWord(wordId: string, effectKey?: string): InkVfxKey | null {
    switch (wordId) {
      case '炎':
      case '火':
        return 'fire_pillar_yan';
      case '焚':
        return 'wood_detonate_fen';
      case '焱':
        return 'meteor_yanyan';
      case '晶':
        return 'prism_laser_jing';
      case '沐':
      case '全':
      case '休':
      case '灶':
      case '水':
        return 'heal_cleanse_mu';
      case '坐':
      case '垚':
        return 'paperweight_slam';
      default:
        break;
    }

    switch (effectKey) {
      case 'COLUMN_BURN':
      case 'SINGLE_BURN':
        return 'fire_pillar_yan';
      case 'DETONATE_WOOD':
        return 'wood_detonate_fen';
      case 'METEOR_ALL':
        return 'meteor_yanyan';
      case 'PRISM_PIERCE_LASER':
        return 'prism_laser_jing';
      case 'CLEANSE_TEAM_HEAL':
      case 'TEAM_SHIELD':
      case 'AOE_REGEN_CAMP':
      case 'PERIODIC_SINGLE_HEAL':
      case 'SINGLE_HEAL_CLEANSE':
        return 'heal_cleanse_mu';
      case 'ENTRY_SLAM_STUN':
      case 'COLOSSUS_QUAKE':
        return 'paperweight_slam';
      default:
        return null;
    }
  }

  /**
   * 在指定世界坐标播放一套水墨序列帧特效。
   * 返回 true 表示图集已就绪并立即起播；返回 false 表示图集仍在异步加载中（已触发后台预加载，调用方自动保留程序化粒子兜底）。
   */
  public playVfx(key: InkVfxKey, worldPos: Vec3, opts?: PlayVfxOptions): boolean {
    const layer = opts?.targetLayer ?? this.defaultFxLayer ?? this.node;
    if (!layer || !layer.isValid) return false;

    const sheet = InkAssetService.getVfxSheet(key);
    if (!sheet) {
      // 触发后台静默加载，下一次触发即可无缝播放
      void InkAssetService.loadVfxSheet(key);
      return false;
    }

    const vfxNode = this.pool.size() > 0 ? this.pool.get()! : this.createPooledNode();
    const runner = vfxNode.getComponent(InkVfxClipRunner) ?? vfxNode.addComponent(InkVfxClipRunner);
    layer.addChild(vfxNode);

    const layerTrans = layer.getComponent(UITransform);
    if (layerTrans) {
      layerTrans.convertToNodeSpaceAR(worldPos, this.tempLocalPos);
      vfxNode.setPosition(this.tempLocalPos);
    } else {
      vfxNode.setPosition(worldPos);
    }

    vfxNode.active = true;
    const userOnComplete = opts?.onComplete;
    runner.play(sheet, opts, (finished) => {
      this.recycleNode(finished.node);
      userOnComplete?.();
    });
    return true;
  }

  private createPooledNode(): Node {
    const n = new Node('InkVfxClip');
    const runner = n.addComponent(InkVfxClipRunner);
    runner.bindComponents();
    return n;
  }

  private recycleNode(node: Node): void {
    if (!node || !node.isValid) return;
    node.removeFromParent();
    node.active = true;
    this.pool.put(node);
  }
}
