// assets/scripts/view/InkAssetManifest.ts
import {
  Asset,
  AssetManager,
  AudioClip,
  Color,
  JsonAsset,
  Node,
  Rect,
  Size,
  Sprite,
  SpriteFrame,
  Texture2D,
  UITransform,
  Vec2,
  assetManager,
} from 'cc';

export type InkBundleName = 'main_bundle' | 'remote_bundle';

export type InkTextureKey =
  // 首包场景底图 (3)
  | 'bg_xuan_paper_tile'
  | 'bg_battle_scroll'
  | 'bg_home_camp'
  // 首包透明 UI 与道具 (14)
  | 'tile_frame_t1'
  | 'tile_frame_t2'
  | 'tile_frame_t3'
  | 'tile_frame_highlight'
  | 'ui_inkstone_bench'
  | 'ui_ink_pool_btn'
  | 'ui_omni_ink_drop'
  | 'ui_commander_seal_ally'
  | 'ui_commander_seal_enemy'
  | 'prop_bronze_paperweight'
  | 'stamp_victory'
  | 'stamp_defeat'
  | 'ui_home_btn_campaign'
  | 'ui_home_btn_arena'
  // 远程/渠道包装图 (3)
  | 'share_arena_card'
  | 'game_icon_512'
  | 'splash_cover';

export type InkVfxKey =
  | 'merge_cinnabar'
  | 'brush_slash'
  | 'fire_pillar_yan'
  | 'wood_detonate_fen'
  | 'meteor_yanyan'
  | 'prism_laser_jing'
  | 'paperweight_slam'
  | 'heal_cleanse_mu';

export type InkVoiceKey =
  | '众'
  | '坐'
  | '森'
  | '垚'
  | '焱'
  | '焚'
  | '淡'
  | '品'
  | '晶'
  | '昭'
  | '沼'
  | 'paperweight'
  | 'victory'
  | 'defeat';

export interface InkTextureSpec {
  bundle: InkBundleName;
  /** Cocos Bundle 内不带扩展名的资源相对路径 */
  path: string;
  tiled?: boolean;
}

export interface InkVfxSpec {
  bundle: InkBundleName;
  sheetPath: string;
  manifestPath: string;
  cols: number;
  rows: number;
  frameCount: number;
  frameWidth: number;
  frameHeight: number;
  fps: number;
  loop: boolean;
}

export interface InkVoiceSpec {
  bundle: InkBundleName;
  path: string;
  text: string;
}

export interface LoadedVfxSheet {
  key: InkVfxKey;
  frames: SpriteFrame[];
  cols: number;
  rows: number;
  frameCount: number;
  frameWidth: number;
  frameHeight: number;
  fps: number;
  loop: boolean;
}

export const INK_TEXTURE_MANIFEST: Record<InkTextureKey, InkTextureSpec> = {
  bg_xuan_paper_tile: { bundle: 'main_bundle', path: 'textures/bg/bg_xuan_paper_tile', tiled: true },
  bg_battle_scroll: { bundle: 'main_bundle', path: 'textures/bg/bg_battle_scroll' },
  bg_home_camp: { bundle: 'main_bundle', path: 'textures/bg/bg_home_camp' },

  tile_frame_t1: { bundle: 'main_bundle', path: 'textures/ui/tile_frame_t1' },
  tile_frame_t2: { bundle: 'main_bundle', path: 'textures/ui/tile_frame_t2' },
  tile_frame_t3: { bundle: 'main_bundle', path: 'textures/ui/tile_frame_t3' },
  tile_frame_highlight: { bundle: 'main_bundle', path: 'textures/ui/tile_frame_highlight' },

  ui_inkstone_bench: { bundle: 'main_bundle', path: 'textures/ui/ui_inkstone_bench' },
  ui_ink_pool_btn: { bundle: 'main_bundle', path: 'textures/ui/ui_ink_pool_btn' },
  ui_omni_ink_drop: { bundle: 'main_bundle', path: 'textures/ui/ui_omni_ink_drop' },
  ui_commander_seal_ally: { bundle: 'main_bundle', path: 'textures/ui/ui_commander_seal_ally' },
  ui_commander_seal_enemy: { bundle: 'main_bundle', path: 'textures/ui/ui_commander_seal_enemy' },
  prop_bronze_paperweight: { bundle: 'main_bundle', path: 'textures/ui/prop_bronze_paperweight' },
  stamp_victory: { bundle: 'main_bundle', path: 'textures/ui/stamp_victory' },
  stamp_defeat: { bundle: 'main_bundle', path: 'textures/ui/stamp_defeat' },
  ui_home_btn_campaign: { bundle: 'main_bundle', path: 'textures/ui/ui_home_btn_campaign' },
  ui_home_btn_arena: { bundle: 'main_bundle', path: 'textures/ui/ui_home_btn_arena' },

  share_arena_card: { bundle: 'remote_bundle', path: 'marketing/share_arena_card' },
  game_icon_512: { bundle: 'remote_bundle', path: 'marketing/game_icon_512' },
  splash_cover: { bundle: 'remote_bundle', path: 'marketing/splash_cover' },
};

export const INK_VFX_MANIFEST: Record<InkVfxKey, InkVfxSpec> = {
  merge_cinnabar: {
    bundle: 'main_bundle',
    sheetPath: 'vfx/vfx_merge_cinnabar_sheet',
    manifestPath: 'vfx/vfx_merge_cinnabar',
    cols: 4,
    rows: 3,
    frameCount: 12,
    frameWidth: 160,
    frameHeight: 160,
    fps: 15,
    loop: false,
  },
  brush_slash: {
    bundle: 'main_bundle',
    sheetPath: 'vfx/vfx_brush_slash_sheet',
    manifestPath: 'vfx/vfx_brush_slash',
    cols: 4,
    rows: 3,
    frameCount: 12,
    frameWidth: 160,
    frameHeight: 160,
    fps: 18,
    loop: false,
  },
  fire_pillar_yan: {
    bundle: 'main_bundle',
    sheetPath: 'vfx/vfx_fire_pillar_yan_sheet',
    manifestPath: 'vfx/vfx_fire_pillar_yan',
    cols: 4,
    rows: 3,
    frameCount: 12,
    frameWidth: 160,
    frameHeight: 240,
    fps: 15,
    loop: false,
  },
  wood_detonate_fen: {
    bundle: 'main_bundle',
    sheetPath: 'vfx/vfx_wood_detonate_fen_sheet',
    manifestPath: 'vfx/vfx_wood_detonate_fen',
    cols: 4,
    rows: 3,
    frameCount: 12,
    frameWidth: 160,
    frameHeight: 160,
    fps: 15,
    loop: false,
  },
  meteor_yanyan: {
    bundle: 'remote_bundle',
    sheetPath: 'vfx/vfx_meteor_yanyan_sheet',
    manifestPath: 'vfx/vfx_meteor_yanyan',
    cols: 4,
    rows: 3,
    frameCount: 12,
    frameWidth: 160,
    frameHeight: 160,
    fps: 15,
    loop: false,
  },
  prism_laser_jing: {
    bundle: 'remote_bundle',
    sheetPath: 'vfx/vfx_prism_laser_jing_sheet',
    manifestPath: 'vfx/vfx_prism_laser_jing',
    cols: 4,
    rows: 3,
    frameCount: 12,
    frameWidth: 160,
    frameHeight: 240,
    fps: 16,
    loop: false,
  },
  paperweight_slam: {
    bundle: 'remote_bundle',
    sheetPath: 'vfx/vfx_paperweight_slam_sheet',
    manifestPath: 'vfx/vfx_paperweight_slam',
    cols: 4,
    rows: 3,
    frameCount: 12,
    frameWidth: 160,
    frameHeight: 160,
    fps: 15,
    loop: false,
  },
  heal_cleanse_mu: {
    bundle: 'remote_bundle',
    sheetPath: 'vfx/vfx_heal_cleanse_mu_sheet',
    manifestPath: 'vfx/vfx_heal_cleanse_mu',
    cols: 4,
    rows: 3,
    frameCount: 12,
    frameWidth: 160,
    frameHeight: 160,
    fps: 12,
    loop: false,
  },
};

export const INK_VOICE_MANIFEST: Record<InkVoiceKey, InkVoiceSpec> = {
  众: { bundle: 'remote_bundle', path: 'voices/voice_zhong', text: '铁甲成众！' },
  坐: { bundle: 'remote_bundle', path: 'voices/voice_zuo', text: '泰山压顶！' },
  森: { bundle: 'remote_bundle', path: 'voices/voice_sen', text: '万木成森！' },
  垚: { bundle: 'remote_bundle', path: 'voices/voice_yao', text: '山岳不动！' },
  焱: { bundle: 'remote_bundle', path: 'voices/voice_yanyan', text: '业火燎原！' },
  焚: { bundle: 'remote_bundle', path: 'voices/voice_fen', text: '引木成焚！' },
  淡: { bundle: 'remote_bundle', path: 'voices/voice_dan', text: '水火化淡！' },
  品: { bundle: 'remote_bundle', path: 'voices/voice_pin', text: '三连重炮！' },
  晶: { bundle: 'remote_bundle', path: 'voices/voice_jing', text: '三曜破盾！' },
  昭: { bundle: 'remote_bundle', path: 'voices/voice_zhao', text: '天昭斩决！' },
  沼: { bundle: 'remote_bundle', path: 'voices/voice_zhao_swamp', text: '玄冥毒沼！' },
  paperweight: { bundle: 'remote_bundle', path: 'voices/voice_paperweight', text: '镇纸护印！' },
  victory: { bundle: 'remote_bundle', path: 'voices/voice_victory', text: '大捷！' },
  defeat: { bundle: 'remote_bundle', path: 'voices/voice_defeat', text: '惜败！' },
};

const MAIN_TEXTURE_KEYS = (Object.keys(INK_TEXTURE_MANIFEST) as InkTextureKey[]).filter(
  (k) => INK_TEXTURE_MANIFEST[k].bundle === 'main_bundle'
);
const MAIN_VFX_KEYS = (Object.keys(INK_VFX_MANIFEST) as InkVfxKey[]).filter(
  (k) => INK_VFX_MANIFEST[k].bundle === 'main_bundle'
);
const REMOTE_VFX_KEYS = (Object.keys(INK_VFX_MANIFEST) as InkVfxKey[]).filter(
  (k) => INK_VFX_MANIFEST[k].bundle === 'remote_bundle'
);
const REMOTE_VOICE_KEYS = Object.keys(INK_VOICE_MANIFEST) as InkVoiceKey[];

/**
 * 统一的双分包资源缓存服务：
 * - main_bundle：首屏背景、14 张透明 UI/道具、4 套首局必现高频特效
 * - remote_bundle：4 套中后期高阶特效、14 句国风吟诵配音、渠道分享图
 * 未接入真机 Bundle 或编辑器灰盒环境下全部安全降级为 null，不抛出未捕获异常。
 */
export class InkAssetService {
  private static bundleCache = new Map<InkBundleName, AssetManager.Bundle | null>();
  private static bundlePromises = new Map<InkBundleName, Promise<AssetManager.Bundle | null>>();

  private static spriteCache = new Map<InkTextureKey, SpriteFrame>();
  private static spritePromises = new Map<InkTextureKey, Promise<SpriteFrame | null>>();

  private static vfxCache = new Map<InkVfxKey, LoadedVfxSheet>();
  private static vfxPromises = new Map<InkVfxKey, Promise<LoadedVfxSheet | null>>();

  private static voiceCache = new Map<InkVoiceKey, AudioClip>();
  private static voicePromises = new Map<InkVoiceKey, Promise<AudioClip | null>>();

  private static mainPreloadPromise: Promise<void> | null = null;
  private static remotePreloadPromise: Promise<void> | null = null;

  /** 允许场景 Inspector 手动拖拽的资源直接注入缓存，优先级高于动态加载 */
  public static registerExternalSpriteFrame(key: InkTextureKey, sf: SpriteFrame | null): void {
    if (sf) {
      this.spriteCache.set(key, sf);
    }
  }

  public static registerExternalVoiceClip(key: InkVoiceKey, clip: AudioClip | null): void {
    if (clip) {
      this.voiceCache.set(key, clip);
    }
  }

  public static getSpriteFrame(key: InkTextureKey): SpriteFrame | null {
    return this.spriteCache.get(key) ?? null;
  }

  public static getVfxSheet(key: InkVfxKey): LoadedVfxSheet | null {
    return this.vfxCache.get(key) ?? null;
  }

  public static getVoiceClip(key: InkVoiceKey): AudioClip | null {
    return this.voiceCache.get(key) ?? null;
  }

  /** 并行预热首包全部背景、UI 与 4 套首局核心序列帧特效 */
  public static preloadMainBundle(): Promise<void> {
    if (this.mainPreloadPromise) return this.mainPreloadPromise;
    this.mainPreloadPromise = Promise.all([
      ...MAIN_TEXTURE_KEYS.map((k) => this.loadSpriteFrame(k)),
      ...MAIN_VFX_KEYS.map((k) => this.loadVfxSheet(k)),
    ]).then(() => undefined);
    return this.mainPreloadPromise;
  }

  /** 静默后台预热远程分包：4 套高阶特效 + 14 句国风男声吟诵配音 */
  public static preloadRemoteBundle(): Promise<void> {
    if (this.remotePreloadPromise) return this.remotePreloadPromise;
    this.remotePreloadPromise = Promise.all([
      ...REMOTE_VFX_KEYS.map((k) => this.loadVfxSheet(k)),
      ...REMOTE_VOICE_KEYS.map((k) => this.loadVoiceClip(k)),
    ]).then(() => undefined);
    return this.remotePreloadPromise;
  }

  public static async loadSpriteFrame(key: InkTextureKey): Promise<SpriteFrame | null> {
    const cached = this.spriteCache.get(key);
    if (cached) return cached;

    const inflight = this.spritePromises.get(key);
    if (inflight) return inflight;

    const spec = INK_TEXTURE_MANIFEST[key];
    const p = (async () => {
      const bundle = await this.ensureBundle(spec.bundle);
      if (!bundle) return null;

      // Cocos Creator 3.8 中图片子资产路径为 "<path>/spriteFrame"
      let sf = await this.loadFromBundle(bundle, `${spec.path}/spriteFrame`, SpriteFrame);
      if (!sf) {
        sf = await this.loadFromBundle(bundle, spec.path, SpriteFrame);
      }
      if (!sf) {
        const tex =
          (await this.loadFromBundle(bundle, `${spec.path}/texture`, Texture2D)) ??
          (await this.loadFromBundle(bundle, spec.path, Texture2D));
        if (tex) {
          sf = this.createSpriteFrameFromTexture(tex, 0, 0, tex.width, tex.height);
        }
      }

      if (sf) {
        this.spriteCache.set(key, sf);
      }
      return sf;
    })();

    this.spritePromises.set(key, p);
    return p;
  }

  public static async loadVfxSheet(key: InkVfxKey): Promise<LoadedVfxSheet | null> {
    const cached = this.vfxCache.get(key);
    if (cached) return cached;

    const inflight = this.vfxPromises.get(key);
    if (inflight) return inflight;

    const spec = INK_VFX_MANIFEST[key];
    const p = (async () => {
      const bundle = await this.ensureBundle(spec.bundle);
      if (!bundle) return null;

      const [tex, sf, jsonAsset] = await Promise.all([
        this.loadFromBundle(bundle, `${spec.sheetPath}/texture`, Texture2D).then(
          (t) => t ?? this.loadFromBundle(bundle, spec.sheetPath, Texture2D)
        ),
        this.loadFromBundle(bundle, `${spec.sheetPath}/spriteFrame`, SpriteFrame),
        this.loadFromBundle(bundle, spec.manifestPath, JsonAsset),
      ]);

      const sheetTexture = tex ?? sf?.texture ?? null;
      if (!sheetTexture) return null;

      const j = (jsonAsset?.json ?? {}) as Record<string, any>;
      const cols = Number(j.cols) || spec.cols;
      const rows = Number(j.rows) || spec.rows;
      const frameCount = Number(j.frameCount) || spec.frameCount;
      const fps = Number(j.fps) || spec.fps;
      const loop = typeof j.loop === 'boolean' ? j.loop : spec.loop;

      // 优先以实际加载纹理尺寸按 cols × rows 均分，兼容原图或压缩版切换
      const texW = sheetTexture.width || cols * spec.frameWidth;
      const texH = sheetTexture.height || rows * spec.frameHeight;
      const frameWidth = Math.floor(texW / cols) || spec.frameWidth;
      const frameHeight = Math.floor(texH / rows) || spec.frameHeight;

      const frames: SpriteFrame[] = [];
      for (let i = 0; i < frameCount; i++) {
        const col = i % cols;
        const row = Math.floor(i / cols);
        frames.push(
          this.createSpriteFrameFromTexture(
            sheetTexture,
            col * frameWidth,
            row * frameHeight,
            frameWidth,
            frameHeight
          )
        );
      }

      const loaded: LoadedVfxSheet = {
        key,
        frames,
        cols,
        rows,
        frameCount,
        frameWidth,
        frameHeight,
        fps,
        loop,
      };
      this.vfxCache.set(key, loaded);
      return loaded;
    })();

    this.vfxPromises.set(key, p);
    return p;
  }

  public static async loadVoiceClip(key: InkVoiceKey): Promise<AudioClip | null> {
    const cached = this.voiceCache.get(key);
    if (cached) return cached;

    const inflight = this.voicePromises.get(key);
    if (inflight) return inflight;

    const spec = INK_VOICE_MANIFEST[key];
    const p = (async () => {
      const bundle = await this.ensureBundle(spec.bundle);
      if (!bundle) return null;

      const clip = await this.loadFromBundle(bundle, spec.path, AudioClip);
      if (clip) {
        this.voiceCache.set(key, clip);
      }
      return clip;
    })();

    this.voicePromises.set(key, p);
    return p;
  }

  public static hasVoiceForWord(wordId: string): wordId is InkVoiceKey {
    return Object.prototype.hasOwnProperty.call(INK_VOICE_MANIFEST, wordId);
  }

  /**
   * 便捷工具：将 SpriteFrame 安全贴合到目标节点的 Sprite 组件（保持目标 UITransform 尺寸）
   */
  public static applySpriteToNode(
    node: Node | null,
    sf: SpriteFrame | null,
    options?: { tiled?: boolean; color?: Color }
  ): Sprite | null {
    if (!node || !node.isValid || !sf) return null;
    if (!node.getComponent(UITransform)) {
      node.addComponent(UITransform);
    }
    const sp = node.getComponent(Sprite) ?? node.addComponent(Sprite);
    sp.sizeMode = Sprite.SizeMode.CUSTOM;
    sp.type = options?.tiled ? Sprite.Type.TILED : Sprite.Type.SIMPLE;
    sp.trim = false;
    sp.spriteFrame = sf;
    if (options?.color) {
      sp.color = options.color;
    }
    return sp;
  }

  private static createSpriteFrameFromTexture(
    texture: Texture2D,
    x: number,
    y: number,
    width: number,
    height: number
  ): SpriteFrame {
    const sf = new SpriteFrame();
    sf.reset({
      texture,
      rect: new Rect(x, y, width, height),
      originalSize: new Size(width, height),
      offset: new Vec2(0, 0),
      isRotate: false,
    });
    return sf;
  }

  private static ensureBundle(name: InkBundleName): Promise<AssetManager.Bundle | null> {
    if (this.bundleCache.has(name)) {
      return Promise.resolve(this.bundleCache.get(name) ?? null);
    }
    const inflight = this.bundlePromises.get(name);
    if (inflight) return inflight;

    const p = new Promise<AssetManager.Bundle | null>((resolve) => {
      if (!assetManager || typeof assetManager.loadBundle !== 'function') {
        this.bundleCache.set(name, null);
        resolve(null);
        return;
      }
      const existing = assetManager.getBundle?.(name);
      if (existing) {
        this.bundleCache.set(name, existing);
        resolve(existing);
        return;
      }
      assetManager.loadBundle(name, (err, bundle) => {
        if (err || !bundle) {
          this.bundleCache.set(name, null);
          resolve(null);
          return;
        }
        this.bundleCache.set(name, bundle);
        resolve(bundle);
      });
    });

    this.bundlePromises.set(name, p);
    return p;
  }

  private static loadFromBundle<T extends Asset>(
    bundle: AssetManager.Bundle,
    path: string,
    type: new (...args: any[]) => T
  ): Promise<T | null> {
    return new Promise<T | null>((resolve) => {
      try {
        bundle.load(path, type, (err, asset) => {
          if (err || !asset) {
            resolve(null);
            return;
          }
          resolve(asset);
        });
      } catch {
        resolve(null);
      }
    });
  }
}
