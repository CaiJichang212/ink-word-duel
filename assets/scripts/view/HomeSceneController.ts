// assets/scripts/view/HomeSceneController.ts
import {
  _decorator,
  Component,
  Node,
  JsonAsset,
  Label,
  Graphics,
  Sprite,
  ProgressBar,
  Color,
  Vec3,
  UITransform,
  UIOpacity,
  Font,
  director,
  tween,
  Tween,
  sys,
} from 'cc';
import { WordsDatabase, WordConfig, WordTier, RecipeEntry } from '../core/BattleSim';
import { BattleSceneController, AdPlacement } from './BattleSceneController';
import { InkAssetService } from './InkAssetManifest';
import { SoundJuiceService } from './SoundJuiceService';

const { ccclass, property } = _decorator;

// ============================================================================
// 1. 跨场景存档、设擂快照与启动上下文数据结构
// ============================================================================

/** 守擂单兵快照：采用单字母短键确保 JSON 序列化后稳居 500 字节以内 */
export interface ArenaUnitSnap {
  /** 汉字 ID */
  w: string;
  /** 列号 0..2 */
  c: number;
  /** 换算为敌方半场的逻辑 Y 坐标 (3.2 ~ 4.3) */
  y: number;
}

/** 好友分享卡片携带的紧凑残阵载荷（典型体积 90 ~ 180 Bytes） */
export interface ArenaFormationPayload {
  v: 1;
  /** 擂主昵称（截断至 8 字以内防超长） */
  n: string;
  /** 守擂方当前闯关层数 */
  s: number;
  /** 最多 5 个守擂汉字坐标 */
  u: ArenaUnitSnap[];
}

export interface MatchLaunchContext {
  mode: 'CAMPAIGN' | 'ARENA_CHALLENGE';
  stageNumber: number;
  upgradedDb: WordsDatabase;
  arenaChallenge: ArenaFormationPayload | null;
}

interface PersistedProfileData {
  inkJade: number;
  pendingSettlementJade: number;
  lastDailyStipendDate: string;
  activeDays: string[];
  discoveredWords: string[];
  claimedRubbingRewards: string[];
  wordLevels: Record<string, number>;
  savedDefenseUnits: ArenaUnitSnap[];
}

// 与 BattleSceneController 保持严格一致的关卡存储键
const STORAGE_STAGE_KEY = 'ink_word_duel_stage_v1';
const STORAGE_PROFILE_KEY = 'ink_word_duel_profile_v1';

// 只对固定数值型技能随墨玉等级放大，百分比减伤/反伤/策反时长保持不变以维护平衡
const SCALABLE_FLAT_SKILL_KEYS = new Set<string>([
  'SINGLE_BURN',
  'SINGLE_HEAL_CLEANSE',
  'SINGLE_SUN_BLESS',
  'ENTRY_SLAM_STUN',
  'COLOSSUS_QUAKE',
  'TEAM_SHIELD',
  'COLUMN_BURN',
  'METEOR_ALL',
  'DETONATE_WOOD',
  'PERIODIC_SINGLE_HEAL',
  'AOE_REGEN_CAMP',
  'CLEANSE_TEAM_HEAL',
  'EXECUTE_GREATSWORD',
  'POISON_SWAMP',
]);

// 附带固定直伤/护盾在 extraParam 中的技能（同步随墨玉升阶放大，防高练度掉线）
const SCALABLE_FLAT_EXTRA_KEYS = new Set<string>([
  'DISPEL_WEAKEN_ALL',
  'SEAL_SINGLE',
  'ROOT_AOE',
  'CLEANSE_TEAM_HEAL',
  'BETRAY_TOP_ATK',
]);

/** 各阶汉字在【设擂斗字】中的墨力占费（上限 30 点，最多摆 5 字） */
export function getWordArenaInkCost(tier: WordTier): number {
  return tier === 3 ? 10 : tier === 2 ? 6 : 3;
}

/** 兼容小游戏老旧 JS 容器的纯代码 UTF-8 字节长度计算 */
export function computeUtf8ByteLength(str: string): number {
  let bytes = 0;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code <= 0x7f) bytes += 1;
    else if (code <= 0x7ff) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i++;
    } else bytes += 3;
  }
  return bytes;
}

// ============================================================================
// 2. 玩家养成档案、28 字解锁与动态广告倍率核心服务（跨场景静态单例）
// ============================================================================

export class PlayerProfileService {
  public static readonly MAX_WORD_LEVEL = 10;
  public static readonly LEVEL_STAT_GROWTH = 0.08; // 每升 1 级属性 +8%
  public static readonly RUBBING_FIRST_JADE = 35;  // 初次点亮名帖拓印奖励
  public static readonly DAILY_BASE_STIPEND = 50;  // 每日基础翰林墨玉俸禄
  public static readonly ARENA_MAX_INK = 30;
  public static readonly ARENA_MAX_UNITS = 5;

  private static pendingLaunch: MatchLaunchContext | null = null;
  private static cachedData: PersistedProfileData | null = null;

  public static getCurrentStage(): number {
    return Math.max(1, Number(sys.localStorage.getItem(STORAGE_STAGE_KEY) || '1'));
  }

  public static getProfile(): PersistedProfileData {
    if (!this.cachedData) {
      const raw = sys.localStorage.getItem(STORAGE_PROFILE_KEY);
      if (raw) {
        try {
          this.cachedData = JSON.parse(raw) as PersistedProfileData;
        } catch {
          this.cachedData = null;
        }
      }
      if (!this.cachedData) {
        this.cachedData = {
          inkJade: 80, // 初始赠送 80 墨玉方便首日体验第 1 次研习升级
          pendingSettlementJade: 0,
          lastDailyStipendDate: '',
          activeDays: [],
          discoveredWords: ['炎', '林'], // 首局 15 秒引导默认点亮
          claimedRubbingRewards: [],
          wordLevels: {},
          savedDefenseUnits: [
            { w: '林', c: 1, y: 3.35 },
            { w: '土', c: 0, y: 3.35 },
            { w: '口', c: 2, y: 4.15 },
          ],
        };
      }
    }
    this.touchTodayActive(this.cachedData);
    return this.cachedData;
  }

  public static saveProfile(): void {
    if (!this.cachedData) return;
    sys.localStorage.setItem(STORAGE_PROFILE_KEY, JSON.stringify(this.cachedData));
  }

  /**
   * 登记今日活跃并计算动态激励视频翻倍系数：
   * 首日 1.5x -> 第 2 日 1.75x -> 第 3 日 2.0x ... -> 第 7 日及以后封顶 3.0x
   */
  public static getActiveDaysCount(): number {
    return Math.max(1, this.getProfile().activeDays.length);
  }

  public static getDynamicAdMultiplier(): number {
    const days = this.getActiveDaysCount();
    const mult = 1.5 + (days - 1) * 0.25;
    return Math.min(3.0, Number(mult.toFixed(2)));
  }

  /**
   * 同步关卡里程碑解锁（每过 3 关自动解锁《千字兵谱》下一帖合成汉字）
   * 返回当前所有已解锁的合成汉字集合（上限 28 字）
   */
  public static syncAndGetUnlockedSynthesized(db: WordsDatabase): Set<string> {
    const profile = this.getProfile();
    const clearedStages = Math.max(0, this.getCurrentStage() - 1);
    const milestoneQuota = Math.floor(clearedStages / 3);

    const unlocked = new Set<string>(profile.discoveredWords);
    // 按 words.json 中 synthesized 顺序依次按通关里程碑补齐解锁
    let autoGranted = 0;
    for (const word of db.synthesized) {
      if (word.id === '炎' || word.id === '林') {
        unlocked.add(word.id);
        continue;
      }
      if (autoGranted < milestoneQuota) {
        unlocked.add(word.id);
        autoGranted++;
      }
    }

    if (unlocked.size !== profile.discoveredWords.length) {
      profile.discoveredWords = Array.from(unlocked);
      this.saveProfile();
    }
    return unlocked;
  }

  /** 供战斗内首次合出新三阶/二阶汉字时即时点亮兵谱 */
  public static recordBattleWordDiscovered(wordId: string): boolean {
    const profile = this.getProfile();
    if (!profile.discoveredWords.includes(wordId)) {
      profile.discoveredWords.push(wordId);
      this.saveProfile();
      return true;
    }
    return false;
  }

  /** 供战斗结算时写入待领墨玉（玩家可在结算页或回首页后按动态倍率看视频翻倍领取） */
  public static depositBattleSettlementJade(baseJade: number): void {
    if (baseJade <= 0) return;
    const profile = this.getProfile();
    profile.pendingSettlementJade += Math.round(baseJade);
    this.saveProfile();
  }

  /** 计算当前可领取的墨玉池（含待结算战利品 + 每日首次登录基础俸禄） */
  public static getClaimableJadePool(): { baseAmount: number; hasDailyStipend: boolean } {
    const profile = this.getProfile();
    const today = this.formatTodayKey();
    const hasDaily = profile.lastDailyStipendDate !== today;
    const baseAmount = profile.pendingSettlementJade + (hasDaily ? this.DAILY_BASE_STIPEND : 0);
    return { baseAmount, hasDailyStipend: hasDaily };
  }

  /** 领取墨玉池（watchAd = true 时应用 1.5x ~ 3.0x 活跃天数动态倍率） */
  public static claimJadePool(watchAd: boolean): number {
    const profile = this.getProfile();
    const { baseAmount, hasDailyStipend } = this.getClaimableJadePool();
    if (baseAmount <= 0) return 0;

    const mult = watchAd ? this.getDynamicAdMultiplier() : 1.0;
    const finalGain = Math.round(baseAmount * mult);

    profile.inkJade += finalGain;
    profile.pendingSettlementJade = 0;
    if (hasDailyStipend) {
      profile.lastDailyStipendDate = this.formatTodayKey();
    }
    this.saveProfile();
    return finalGain;
  }

  /** 领取《千字兵谱》新字初次拓印奖励 */
  public static claimFirstRubbingJade(wordId: string): number {
    const profile = this.getProfile();
    if (
      !profile.discoveredWords.includes(wordId) ||
      profile.claimedRubbingRewards.includes(wordId)
    ) {
      return 0;
    }
    profile.claimedRubbingRewards.push(wordId);
    profile.inkJade += this.RUBBING_FIRST_JADE;
    this.saveProfile();
    return this.RUBBING_FIRST_JADE;
  }

  public static getWordLevel(wordId: string): number {
    return this.getProfile().wordLevels[wordId] ?? 0;
  }

  public static getUpgradeCost(wordId: string, tier: WordTier): number {
    const lv = this.getWordLevel(wordId);
    return 35 * tier + lv * 30;
  }

  public static tryUpgradeWord(wordId: string, tier: WordTier): boolean {
    const profile = this.getProfile();
    const lv = profile.wordLevels[wordId] ?? 0;
    if (lv >= this.MAX_WORD_LEVEL) return false;

    const cost = this.getUpgradeCost(wordId, tier);
    if (profile.inkJade < cost) return false;

    profile.inkJade -= cost;
    profile.wordLevels[wordId] = lv + 1;
    this.saveProfile();
    return true;
  }

  /**
   * 生成注入了玩家墨玉研习等级加成的 WordsDatabase 副本，直接传给 new BattleSim(db)
   */
  public static buildUpgradedWordsDatabase(rawDb: WordsDatabase): WordsDatabase {
    const profile = this.getProfile();
    const scaleConfig = (w: WordConfig): WordConfig => {
      const lv = profile.wordLevels[w.id] ?? 0;
      if (lv <= 0) return w;
      const mult = 1 + lv * this.LEVEL_STAT_GROWTH;
      const clonedSkill = { ...w.skill };
      if (SCALABLE_FLAT_SKILL_KEYS.has(clonedSkill.effectKey) && clonedSkill.value > 0) {
        clonedSkill.value = Math.round(clonedSkill.value * mult);
      }
      if (SCALABLE_FLAT_EXTRA_KEYS.has(clonedSkill.effectKey) && clonedSkill.extraParam > 0) {
        clonedSkill.extraParam = Math.round(clonedSkill.extraParam * mult);
      }
      return {
        ...w,
        hp: w.hp > 0 ? Math.round(w.hp * mult) : 0,
        atk: w.atk > 0 ? Math.round(w.atk * mult) : 0,
        skill: clonedSkill,
      };
    };

    return {
      ...rawDb,
      roots: rawDb.roots.map(scaleConfig),
      synthesized: rawDb.synthesized.map(scaleConfig),
      optionalExpansion: rawDb.optionalExpansion
        ? {
            ...rawDb.optionalExpansion,
            words: rawDb.optionalExpansion.words.map(scaleConfig),
          }
        : undefined,
    };
  }

  public static setPendingLaunch(ctx: MatchLaunchContext): void {
    this.pendingLaunch = ctx;
  }

  public static consumePendingLaunch(): MatchLaunchContext | null {
    const ctx = this.pendingLaunch;
    this.pendingLaunch = null;
    return ctx;
  }

  private static touchTodayActive(profile: PersistedProfileData): void {
    const today = this.formatTodayKey();
    if (!profile.activeDays.includes(today)) {
      profile.activeDays.push(today);
      // 保留最近 30 个活跃日记录即可满足 7 日封顶阶梯计算
      if (profile.activeDays.length > 30) {
        profile.activeDays.shift();
      }
      sys.localStorage.setItem(STORAGE_PROFILE_KEY, JSON.stringify(profile));
    }
  }

  private static formatTodayKey(): string {
    const d = new Date();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${m}-${day}`;
  }
}

// ============================================================================
// 3. 首页双一级入口、《千字兵谱》与【设擂斗字】主控制器
// ============================================================================

@ccclass('HomeSceneController')
export class HomeSceneController extends Component {
  /**
   * 外部云开发与微信/抖音分享桥接钩子（后续由 platform/ArenaCloud.ts 注入）
   * 传入紧凑残阵 JSON 与分享文案，负责上传云数据库并拉起 wx.shareAppMessage
   */
  public static arenaShareProvider:
    | ((payloadJson: string, shareTitle: string) => Promise<boolean>)
    | null = null;

  @property({ type: JsonAsset, tooltip: '绑定 assets/main_bundle/configs/words.json' })
  public wordsJsonAsset: JsonAsset | null = null;

  @property({ type: Font, tooltip: '绑定 subset_calligraphy.ttf 子集书法字体' })
  public calligraphyFont: Font | null = null;

  @property({ tooltip: '战斗场景名称（与 Battle.scene 文件名一致）' })
  public battleSceneName = 'Battle';

  // --- 顶部资源与双一级入口 HUD ---
  @property({ type: Label, tooltip: '玩家段位与当前关卡展示文本' })
  public rankAndStageLabel: Label | null = null;

  @property({ type: Label, tooltip: '当前拥有墨玉数量文本' })
  public inkJadeBalanceLabel: Label | null = null;

  @property({ type: Label, tooltip: '活跃天数与动态广告翻倍标签，如：活跃第3天·视频2.0倍' })
  public dynamicMultiplierBadgeLabel: Label | null = null;

  @property({ type: Label, tooltip: '一级入口【破阵闯关】副标题（显示当前第 X 关）' })
  public campaignBtnSubLabel: Label | null = null;

  @property({ type: Label, tooltip: '一级入口【设擂斗字】副标题（显示当前守擂阵容摘要）' })
  public arenaBtnSubLabel: Label | null = null;

  // --- 可选首页水墨贴图挂载槽（留空时主包就绪后自动兜底挂载） ---
  @property({ type: Sprite, tooltip: '可选：9:16 首页水墨大营背景 Sprite（自动加载 bg_home_camp）' })
  public homeBgSprite: Sprite | null = null;

  @property({ type: Sprite, tooltip: '可选：【破阵闯关】按钮重彩牌匾 Sprite（自动加载 ui_home_btn_campaign）' })
  public campaignBtnBgSprite: Sprite | null = null;

  @property({ type: Sprite, tooltip: '可选：【设擂斗字】按钮重彩牌匾 Sprite（自动加载 ui_home_btn_arena）' })
  public arenaBtnBgSprite: Sprite | null = null;

  @property({ type: Node, tooltip: '墨玉俸禄/战利品动态翻倍领取弹窗或浮条节点（可选）' })
  public jadeClaimBannerNode: Node | null = null;

  @property({ type: Label, tooltip: '待领墨玉与看视频翻倍预览数字文本' })
  public jadeClaimPreviewLabel: Label | null = null;

  // --- 《千字兵谱》28 字图鉴与升级抽屉 ---
  @property({ type: Node, tooltip: '《千字兵谱》全屏/半屏面板根节点' })
  public codexPanelNode: Node | null = null;

  @property({ type: Label, tooltip: '兵谱收集进度文本，如：已点亮 8/28 帖（再闯 2 关解锁新帖）' })
  public codexProgressLabel: Label | null = null;

  @property({ type: ProgressBar, tooltip: '兵谱 28 字进度条（可选）' })
  public codexProgressBar: ProgressBar | null = null;

  @property({ type: Node, tooltip: '承载 28 张名帖字卡的网格父容器（建议尺寸 640×560）' })
  public codexGridContainer: Node | null = null;

  @property({ type: Label, tooltip: '选中字帖详情：大字与定位名称' })
  public detailTitleLabel: Label | null = null;

  @property({ type: Label, tooltip: '选中字帖详情：1+1 合成配方与解锁条件' })
  public detailRecipeLabel: Label | null = null;

  @property({ type: Label, tooltip: '选中字帖详情：当前研习等级与加成后属性' })
  public detailStatsLabel: Label | null = null;

  @property({ type: Label, tooltip: '研习升级按钮上的消耗墨玉文案' })
  public detailUpgradeBtnLabel: Label | null = null;

  @property({ type: Node, tooltip: '初次点亮【拓印领 +35 墨玉】红点按钮节点' })
  public detailRubbingRewardBtnNode: Node | null = null;

  // --- 一级入口【设擂斗字】布阵与好友战书面板 ---
  @property({ type: Node, tooltip: '【设擂斗字】30 墨力布阵面板根节点' })
  public arenaSetupPanelNode: Node | null = null;

  @property({ type: Node, tooltip: '3 列 × 2 排守擂布阵盘容器（建议尺寸 520×300）' })
  public arenaGridContainer: Node | null = null;

  @property({ type: Node, tooltip: '底部可选已解锁汉字候选条容器（建议尺寸 640×180）' })
  public arenaPaletteContainer: Node | null = null;

  @property({ type: Label, tooltip: '守擂墨力预算与字数提示，如：墨力 26/30 · 阵位 3/5' })
  public arenaBudgetLabel: Label | null = null;

  @property({ type: Node, tooltip: '好友分享卡片点入时的【接下战书】弹窗根节点' })
  public incomingChallengePopupNode: Node | null = null;

  @property({ type: Label, tooltip: '好友战书阵型描述文本' })
  public incomingChallengeDescLabel: Label | null = null;

  // --- 内部运行时状态 ---
  private db: WordsDatabase | null = null;
  private wordMap = new Map<string, WordConfig>();
  private recipeByResult = new Map<string, RecipeEntry>();
  private unlockedSynthesized = new Set<string>();

  private selectedCodexWordId = '炎';
  private codexCardNodes = new Map<string, Node>();

  // 设擂编辑态：3 列 × 2 排（索引 0..5，对应 col = idx % 3, row = Math.floor(idx / 3)）
  private arenaDraftCells: Array<string | null> = [null, null, null, null, null, null];
  private selectedPaletteWordId = '林';
  private pendingFriendArena: ArenaFormationPayload | null = null;
  private isAdBusy = false;

  // ==========================================================================
  // 生命周期与启动拦截
  // ==========================================================================

  start(): void {
    if (!this.wordsJsonAsset || !this.wordsJsonAsset.json) {
      console.error('[HomeSceneController] 请先在 Inspector 中绑定 words.json！');
      return;
    }

    this.db = this.wordsJsonAsset.json as WordsDatabase;
    for (const w of this.db.roots) this.wordMap.set(w.id, w);
    for (const w of this.db.synthesized) this.wordMap.set(w.id, w);
    for (const r of this.db.recipes) this.recipeByResult.set(r.resultId, r);

    this.unlockedSynthesized = PlayerProfileService.syncAndGetUnlockedSynthesized(this.db);
    this.loadSavedDefenseToGrid();

    if (this.codexPanelNode) this.codexPanelNode.active = false;
    if (this.arenaSetupPanelNode) this.arenaSetupPanelNode.active = false;
    if (this.incomingChallengePopupNode) this.incomingChallengePopupNode.active = false;

    this.refreshHomeHud();
    this.buildProceduralCodexGrid();
    this.selectCodexWord(this.selectedCodexWordId);

    // 异步拉起首页重彩贴图与兵谱牌底框，同时后台预热远程高阶特效与 14 句国风配音
    void this.loadAndApplyHomeAssets();

    // 检测是否从微信/抖音好友分享的【设擂斗字】卡片点入
    this.detectIncomingFriendArenaQuery();
  }

  private async loadAndApplyHomeAssets(): Promise<void> {
    await InkAssetService.preloadMainBundle();
    if (!this.isValid) return;

    const homeBgSf = InkAssetService.getSpriteFrame('bg_home_camp');
    if (homeBgSf) {
      if (this.homeBgSprite) {
        InkAssetService.applySpriteToNode(this.homeBgSprite.node, homeBgSf);
      } else {
        let bgNode = this.node.getChildByName('HomeCampBackdrop');
        if (!bgNode) {
          bgNode = new Node('HomeCampBackdrop');
          const canvasTrans = this.node.getComponent(UITransform);
          bgNode
            .addComponent(UITransform)
            .setContentSize(canvasTrans?.width || 720, canvasTrans?.height || 1280);
          this.node.insertChild(bgNode, 0);
        }
        InkAssetService.applySpriteToNode(bgNode, homeBgSf);
      }
    }

    if (this.campaignBtnBgSprite) {
      InkAssetService.applySpriteToNode(
        this.campaignBtnBgSprite.node,
        InkAssetService.getSpriteFrame('ui_home_btn_campaign')
      );
    }
    if (this.arenaBtnBgSprite) {
      InkAssetService.applySpriteToNode(
        this.arenaBtnBgSprite.node,
        InkAssetService.getSpriteFrame('ui_home_btn_arena')
      );
    }

    // 刷新《千字兵谱》全部名帖卡片使用真实水墨牌底框贴图
    this.refreshCodexGridStates();

    // 在首页停留期间静默后台预热远程分包（高阶特效 + 14 句国风配音），确保进局即播
    void InkAssetService.preloadRemoteBundle();
  }

  // ==========================================================================
  // 首页双一级入口与墨玉动态翻倍交互（绑定至 Cocos Button）
  // ==========================================================================

  /**
   * 【一级入口 1：破阵闯关】
   * 自动注入玩家当前墨玉研习属性加成并跳转至 Battle 场景
   */
  public onClickPrimaryCampaign(): void {
    if (!this.db) return;
    const stage = PlayerProfileService.getCurrentStage();
    const upgradedDb = PlayerProfileService.buildUpgradedWordsDatabase(this.db);

    PlayerProfileService.setPendingLaunch({
      mode: 'CAMPAIGN',
      stageNumber: stage,
      upgradedDb,
      arenaChallenge: null,
    });

    director.loadScene(this.battleSceneName);
  }

  /**
   * 【一级入口 2：设擂斗字】（承接 2027 微信 IAA 好友互动玩法一级入口要求）
   * 打开 30 墨力五字残阵编辑器
   */
  public onClickPrimaryArenaSetup(): void {
    if (!this.db) return;
    this.unlockedSynthesized = PlayerProfileService.syncAndGetUnlockedSynthesized(this.db);
    if (this.arenaSetupPanelNode) {
      this.arenaSetupPanelNode.active = true;
    }
    this.rebuildArenaSetupViews();
  }

  public onClickCloseArenaSetup(): void {
    if (this.arenaSetupPanelNode) {
      this.arenaSetupPanelNode.active = false;
    }
    this.refreshHomeHud();
  }

  /** 打开《千字兵谱》28 字图鉴与墨玉研习面板 */
  public onClickOpenCodex(): void {
    if (!this.db) return;
    this.unlockedSynthesized = PlayerProfileService.syncAndGetUnlockedSynthesized(this.db);
    if (this.codexPanelNode) {
      this.codexPanelNode.active = true;
    }
    this.refreshCodexGridStates();
    this.selectCodexWord(this.selectedCodexWordId);
  }

  public onClickCloseCodex(): void {
    if (this.codexPanelNode) {
      this.codexPanelNode.active = false;
    }
    this.refreshHomeHud();
  }

  /** 普通一倍领取待结算墨玉 / 每日俸禄 */
  public onClickClaimJadeNormal(): void {
    const gained = PlayerProfileService.claimJadePool(false);
    if (gained > 0) {
      this.refreshHomeHud();
    }
  }

  /** 看激励视频按活跃天数（1.5x ~ 3.0x）动态翻倍领取墨玉 */
  public async onClickClaimJadeDynamicAd(): Promise<void> {
    if (this.isAdBusy) return;
    const { baseAmount } = PlayerProfileService.getClaimableJadePool();
    if (baseAmount <= 0) return;

    const ok = await this.invokeRewardedAd('SETTLE_MULTIPLIER');
    if (ok) {
      const gained = PlayerProfileService.claimJadePool(true);
      if (gained > 0) {
        this.refreshHomeHud();
        this.selectCodexWord(this.selectedCodexWordId);
      }
    }
  }

  // ==========================================================================
  // 《千字兵谱》28 字解锁、初见拓印与墨玉属性升级
  // ==========================================================================

  private buildProceduralCodexGrid(): void {
    if (!this.codexGridContainer || !this.db) return;
    this.codexGridContainer.removeAllChildren();
    this.codexCardNodes.clear();

    const list = this.db.synthesized; // 严格对应 28 个核心合成汉字
    const cols = 7;
    const cellW = 86;
    const cellH = 98;
    const startX = -((cols - 1) * cellW) * 0.5;
    const rows = Math.ceil(list.length / cols);
    const startY = ((rows - 1) * cellH) * 0.5;

    list.forEach((wordCfg, index) => {
      const c = index % cols;
      const r = Math.floor(index / cols);

      const card = new Node(`CodexCard_${wordCfg.id}`);
      const trans = card.addComponent(UITransform);
      trans.setContentSize(78, 88);
      card.setPosition(startX + c * cellW, startY - r * cellH, 0);

      const bgNode = new Node('Bg');
      bgNode.addComponent(UITransform).setContentSize(78, 88);
      bgNode.addComponent(Graphics);
      card.addChild(bgNode);

      const frameNode = new Node('FrameArt');
      frameNode.addComponent(UITransform).setContentSize(82, 92);
      const frameSp = frameNode.addComponent(Sprite);
      frameSp.sizeMode = Sprite.SizeMode.CUSTOM;
      frameSp.type = Sprite.Type.SIMPLE;
      frameSp.trim = false;
      frameNode.active = false;
      card.addChild(frameNode);

      const hlNode = new Node('HighlightArt');
      hlNode.addComponent(UITransform).setContentSize(88, 98);
      const hlSp = hlNode.addComponent(Sprite);
      hlSp.sizeMode = Sprite.SizeMode.CUSTOM;
      hlSp.type = Sprite.Type.SIMPLE;
      hlSp.trim = false;
      hlNode.active = false;
      card.addChild(hlNode);

      const charNode = new Node('CharLabel');
      charNode.addComponent(UITransform);
      charNode.setPosition(0, 8, 0);
      const charLbl = charNode.addComponent(Label);
      if (this.calligraphyFont) charLbl.font = this.calligraphyFont;
      charLbl.fontSize = 36;
      charLbl.lineHeight = 40;
      card.addChild(charNode);

      const lvNode = new Node('LvLabel');
      lvNode.addComponent(UITransform);
      lvNode.setPosition(0, -26, 0);
      const lvLbl = lvNode.addComponent(Label);
      lvLbl.fontSize = 15;
      lvLbl.lineHeight = 18;
      card.addChild(lvNode);

      const dotNode = new Node('UnclaimedDot');
      dotNode.addComponent(UITransform);
      dotNode.addComponent(Graphics);
      card.addChild(dotNode);

      card.on(
        Node.EventType.TOUCH_END,
        () => {
          this.selectCodexWord(wordCfg.id);
        },
        this
      );

      this.codexGridContainer!.addChild(card);
      this.codexCardNodes.set(wordCfg.id, card);
    });

    this.refreshCodexGridStates();
  }

  private refreshCodexGridStates(): void {
    if (!this.db) return;
    const profile = PlayerProfileService.getProfile();
    const total = this.db.synthesized.length;
    const unlockedCount = this.unlockedSynthesized.size;

    const stage = PlayerProfileService.getCurrentStage();
    const cleared = Math.max(0, stage - 1);
    const remainToNext = 3 - (cleared % 3);

    if (this.codexProgressLabel) {
      this.codexProgressLabel.string =
        unlockedCount >= total
          ? `《千字兵谱》${total} 帖已尽数点亮`
          : `《千字兵谱》已点亮 ${unlockedCount}/${total} 帖（再闯 ${remainToNext} 关解锁新帖）`;
    }
    if (this.codexProgressBar) {
      this.codexProgressBar.progress = total > 0 ? unlockedCount / total : 0;
    }

    for (const wordCfg of this.db.synthesized) {
      const card = this.codexCardNodes.get(wordCfg.id);
      if (!card) continue;

      const isUnlocked = this.unlockedSynthesized.has(wordCfg.id);
      const isSelected = this.selectedCodexWordId === wordCfg.id;
      const hasUnclaimedJade =
        isUnlocked && !profile.claimedRubbingRewards.includes(wordCfg.id);
      const lv = PlayerProfileService.getWordLevel(wordCfg.id);

      const g = card.getChildByName('Bg')?.getComponent(Graphics);
      const frameNode = card.getChildByName('FrameArt');
      const frameSp = frameNode?.getComponent(Sprite);
      const hlNode = card.getChildByName('HighlightArt');
      const hlSp = hlNode?.getComponent(Sprite);

      const frameSf = InkAssetService.getSpriteFrame(
        wordCfg.tier === 3 ? 'tile_frame_t3' : 'tile_frame_t2'
      );
      const hlSf = InkAssetService.getSpriteFrame('tile_frame_highlight');

      if (frameSf && frameNode && frameSp) {
        frameNode.active = true;
        frameSp.spriteFrame = frameSf;
        frameSp.color = isUnlocked
          ? new Color(255, 255, 255, 255)
          : new Color(185, 178, 168, 210);
        if (hlNode && hlSp) {
          hlNode.active = Boolean(isSelected && hlSf);
          if (isSelected && hlSf) {
            hlSp.spriteFrame = hlSf;
          }
        }
        if (g) {
          g.clear();
        }
      } else {
        if (frameNode) frameNode.active = false;
        if (hlNode) hlNode.active = false;
        if (g) {
          g.clear();
          // 宣纸明暗底色区分已点亮与未拓印状态（灰盒兜底）
          g.fillColor = isUnlocked
            ? new Color(246, 241, 228, 255)
            : new Color(205, 199, 186, 190);
          g.roundRect(-39, -44, 78, 88, 8);
          g.fill();

          g.lineWidth = isSelected ? 4 : 2;
          g.strokeColor = isSelected
            ? new Color(204, 44, 28, 255)
            : wordCfg.tier === 3 && isUnlocked
            ? new Color(178, 56, 38, 200)
            : new Color(96, 88, 78, 170);
          g.roundRect(-39, -44, 78, 88, 8);
          g.stroke();
        }
      }

      const dotG = card.getChildByName('UnclaimedDot')?.getComponent(Graphics);
      if (dotG) {
        dotG.clear();
        if (hasUnclaimedJade) {
          dotG.fillColor = new Color(214, 38, 24, 255);
          dotG.circle(28, 33, 6);
          dotG.fill();
        }
      }

      const charLbl = card.getChildByName('CharLabel')?.getComponent(Label);
      if (charLbl) {
        charLbl.string = isUnlocked ? wordCfg.id : '？';
        charLbl.color = isUnlocked
          ? wordCfg.tier === 3
            ? new Color(184, 34, 22, 255)
            : new Color(28, 28, 28, 255)
          : new Color(110, 104, 96, 200);
      }

      const lvLbl = card.getChildByName('LvLabel')?.getComponent(Label);
      if (lvLbl) {
        lvLbl.string = isUnlocked ? (lv > 0 ? `+${lv}阶` : wordCfg.tagLabel) : '未拓印';
        lvLbl.color = lv > 0 ? new Color(182, 52, 26, 255) : new Color(90, 84, 76, 255);
      }
    }
  }

  private selectCodexWord(wordId: string): void {
    const cfg = this.wordMap.get(wordId);
    if (!cfg || !this.db) return;

    this.selectedCodexWordId = wordId;
    const isUnlocked = this.unlockedSynthesized.has(wordId);
    const recipe = this.recipeByResult.get(wordId);
    const profile = PlayerProfileService.getProfile();
    const lv = PlayerProfileService.getWordLevel(wordId);
    const mult = 1 + lv * PlayerProfileService.LEVEL_STAT_GROWTH;

    if (this.detailTitleLabel) {
      this.detailTitleLabel.string = isUnlocked
        ? `【${cfg.id}】${cfg.name} · ${cfg.tagLabel}（${cfg.tier}阶）`
        : `【？】未拓印墨帖 · ${cfg.tagLabel}（${cfg.tier}阶）`;
    }

    if (this.detailRecipeLabel) {
      if (isUnlocked && recipe) {
        this.detailRecipeLabel.string = `合成兵法：${recipe.partA} + ${recipe.partB} → ${cfg.id}`;
      } else if (recipe) {
        // 未解锁时半遮盖配方留出探索悬念，并精确跳过初始已默认点亮的 炎/林 计算里程碑关数
        let milestoneIdx = 0;
        for (const w of this.db.synthesized) {
          if (w.id === '炎' || w.id === '林') continue;
          milestoneIdx++;
          if (w.id === wordId) break;
        }
        const unlockStage = Math.max(3, milestoneIdx * 3);
        this.detailRecipeLabel.string = `拆字线索：${recipe.partA} + ？ → ？  |  闯过第 ${unlockStage} 关或实战合出即点亮`;
      }
    }

    if (this.detailStatsLabel) {
      const scaledHp = Math.round(cfg.hp * mult);
      const scaledAtk = Math.round(cfg.atk * mult);
      const bonusPct = Math.round(lv * PlayerProfileService.LEVEL_STAT_GROWTH * 100);
      if (cfg.spawnCount > 0) {
        this.detailStatsLabel.string =
          `研习 ${lv}/${PlayerProfileService.MAX_WORD_LEVEL} 阶（属性 +${bonusPct}%） | ` +
          `兵力×${cfg.spawnCount}  生命 ${scaledHp}  攻击 ${scaledAtk}`;
      } else {
        const skillVal = SCALABLE_FLAT_SKILL_KEYS.has(cfg.skill.effectKey)
          ? Math.round(cfg.skill.value * mult)
          : cfg.skill.value;
        this.detailStatsLabel.string =
          `研习 ${lv}/${PlayerProfileService.MAX_WORD_LEVEL} 阶（威力 +${bonusPct}%） | ` +
          `即发奇术 · 核心效能 ${skillVal}`;
      }
    }

    if (this.detailUpgradeBtnLabel) {
      if (!isUnlocked) {
        this.detailUpgradeBtnLabel.string = '点亮名帖后可研习';
      } else if (lv >= PlayerProfileService.MAX_WORD_LEVEL) {
        this.detailUpgradeBtnLabel.string = '已臻化境（满阶）';
      } else {
        const cost = PlayerProfileService.getUpgradeCost(wordId, cfg.tier);
        this.detailUpgradeBtnLabel.string = `消耗 ${cost} 墨玉 · 升至 ${lv + 1} 阶`;
      }
    }

    if (this.detailRubbingRewardBtnNode) {
      this.detailRubbingRewardBtnNode.active =
        isUnlocked && !profile.claimedRubbingRewards.includes(wordId);
    }

    this.refreshCodexGridStates();
  }

  /** 点击详情页【消耗墨玉 · 研习升阶】按钮 */
  public onClickUpgradeSelectedWord(): void {
    const cfg = this.wordMap.get(this.selectedCodexWordId);
    if (!cfg || !this.unlockedSynthesized.has(cfg.id)) return;

    const ok = PlayerProfileService.tryUpgradeWord(cfg.id, cfg.tier);
    if (ok) {
      SoundJuiceService.ensureInstance().playInkDroplet();
      const card = this.codexCardNodes.get(cfg.id);
      if (card) {
        Tween.stopAllByTarget(card);
        card.setScale(1.18, 1.18, 1);
        tween(card).to(0.16, { scale: new Vec3(1, 1, 1) }, { easing: 'backOut' }).start();
      }
      this.refreshHomeHud();
      this.selectCodexWord(cfg.id);
    }
  }

  /** 点击详情页【初见拓印 +35 墨玉】按钮 */
  public onClickClaimSelectedRubbingJade(): void {
    const gain = PlayerProfileService.claimFirstRubbingJade(this.selectedCodexWordId);
    if (gain > 0) {
      SoundJuiceService.ensureInstance().playInkDroplet();
      this.refreshHomeHud();
      this.selectCodexWord(this.selectedCodexWordId);
    }
  }

  // ==========================================================================
  // 【设擂斗字】30 墨力守擂布阵与低于 500 字节 JSON 分享/应战闭环
  // ==========================================================================

  private loadSavedDefenseToGrid(): void {
    this.arenaDraftCells.fill(null);
    const saved = PlayerProfileService.getProfile().savedDefenseUnits;
    for (const u of saved) {
      const row = u.y >= 3.8 ? 0 : 1; // row 0 为后排(y≈4.15)，row 1 为前排(y≈3.35)
      const col = Math.max(0, Math.min(2, u.c));
      const idx = row * 3 + col;
      if (this.wordMap.has(u.w)) {
        this.arenaDraftCells[idx] = u.w;
      }
    }
  }

  private calculateDraftInkAndCount(): { usedInk: number; unitCount: number } {
    let usedInk = 0;
    let unitCount = 0;
    for (const wid of this.arenaDraftCells) {
      if (!wid) continue;
      const cfg = this.wordMap.get(wid);
      if (cfg) {
        usedInk += getWordArenaInkCost(cfg.tier);
        unitCount++;
      }
    }
    return { usedInk, unitCount };
  }

  private rebuildArenaSetupViews(): void {
    this.renderArenaFormationBoard();
    this.renderArenaUnlockedPalette();
    this.refreshArenaBudgetHeader();
  }

  private refreshArenaBudgetHeader(): void {
    if (!this.arenaBudgetLabel) return;
    const { usedInk, unitCount } = this.calculateDraftInkAndCount();
    this.arenaBudgetLabel.string =
      `守擂墨力 ${usedInk}/${PlayerProfileService.ARENA_MAX_INK}  |  ` +
      `阵位 ${unitCount}/${PlayerProfileService.ARENA_MAX_UNITS}（当前执子：【${this.selectedPaletteWordId}】）`;
  }

  private renderArenaFormationBoard(): void {
    if (!this.arenaGridContainer) return;
    this.arenaGridContainer.removeAllChildren();

    const cellW = 156;
    const cellH = 122;

    for (let idx = 0; idx < 6; idx++) {
      const col = idx % 3;
      const row = Math.floor(idx / 3); // row 0 后排，row 1 前锋
      const occupantId = this.arenaDraftCells[idx];
      const cfg = occupantId ? this.wordMap.get(occupantId) : undefined;

      const cell = new Node(`ArenaCell_${idx}`);
      cell.addComponent(UITransform).setContentSize(142, 108);
      cell.setPosition((col - 1) * cellW, (0.5 - row) * cellH, 0);

      const g = cell.addComponent(Graphics);
      g.fillColor = occupantId ? new Color(248, 241, 224, 255) : new Color(234, 228, 214, 180);
      g.roundRect(-71, -54, 142, 108, 8);
      g.fill();
      g.lineWidth = occupantId ? 3 : 1.8;
      g.strokeColor = occupantId ? new Color(186, 42, 28, 235) : new Color(110, 102, 92, 140);
      g.roundRect(-71, -54, 142, 108, 8);
      g.stroke();

      const lblNode = new Node('CellText');
      lblNode.addComponent(UITransform);
      const lbl = lblNode.addComponent(Label);
      if (this.calligraphyFont) lbl.font = this.calligraphyFont;
      lbl.fontSize = occupantId ? 36 : 20;
      lbl.lineHeight = 40;
      lbl.string = occupantId
        ? `${occupantId}\n(${getWordArenaInkCost(cfg?.tier ?? 1)}墨)`
        : row === 0
        ? '后排阵位'
        : '前锋阵位';
      lbl.color = occupantId ? new Color(28, 28, 28, 255) : new Color(130, 122, 112, 200);
      cell.addChild(lblNode);

      cell.on(
        Node.EventType.TOUCH_END,
        () => {
          this.toggleArenaCellPlacement(idx);
        },
        this
      );

      this.arenaGridContainer.addChild(cell);
    }
  }

  private renderArenaUnlockedPalette(): void {
    if (!this.arenaPaletteContainer || !this.db) return;
    this.arenaPaletteContainer.removeAllChildren();

    // 允许上阵守擂的池子：驻场实体兵种/建筑 + 已解锁合成实体字（纯即发法术不驻留空阵，防摆出空城）
    const candidates: WordConfig[] = [];
    for (const w of this.db.synthesized) {
      if (w.spawnCount > 0 && this.unlockedSynthesized.has(w.id)) {
        candidates.push(w);
      }
    }
    for (const r of this.db.roots) {
      if (r.spawnCount > 0) candidates.push(r);
    }

    const cols = 7;
    const totalRows = Math.max(1, Math.ceil(candidates.length / cols));
    const stepX = 86;
    const stepY = totalRows > 2 ? 64 : 76;
    const startX = -((cols - 1) * stepX) * 0.5;
    const startY = ((totalRows - 1) * stepY) * 0.5;

    candidates.forEach((cfg, i) => {
      const c = i % cols;
      const r = Math.floor(i / cols);
      const isPicked = cfg.id === this.selectedPaletteWordId;
      const cost = getWordArenaInkCost(cfg.tier);

      const chip = new Node(`Palette_${cfg.id}`);
      const chipH = totalRows > 2 ? 56 : 68;
      chip.addComponent(UITransform).setContentSize(78, chipH);
      chip.setPosition(startX + c * stepX, startY - r * stepY, 0);

      const g = chip.addComponent(Graphics);
      g.fillColor = isPicked ? new Color(255, 243, 210, 255) : new Color(244, 239, 226, 255);
      g.roundRect(-39, -chipH * 0.5, 78, chipH, 6);
      g.fill();
      g.lineWidth = isPicked ? 3.5 : 1.8;
      g.strokeColor = isPicked ? new Color(204, 42, 26, 255) : new Color(100, 94, 86, 170);
      g.roundRect(-39, -chipH * 0.5, 78, chipH, 6);
      g.stroke();

      const lblNode = new Node('Txt');
      lblNode.addComponent(UITransform);
      const lbl = lblNode.addComponent(Label);
      if (this.calligraphyFont) lbl.font = this.calligraphyFont;
      lbl.fontSize = 22;
      lbl.lineHeight = 26;
      lbl.string = `${cfg.id}·${cost}墨`;
      lbl.color = cfg.tier === 3 ? new Color(184, 34, 22, 255) : new Color(32, 32, 32, 255);
      chip.addChild(lblNode);

      chip.on(
        Node.EventType.TOUCH_END,
        () => {
          this.selectedPaletteWordId = cfg.id;
          this.rebuildArenaSetupViews();
        },
        this
      );

      this.arenaPaletteContainer!.addChild(chip);
    });
  }

  private toggleArenaCellPlacement(cellIdx: number): void {
    // 若点击已有字且与当前选中字相同，则卸下该阵位退还墨力
    if (this.arenaDraftCells[cellIdx] === this.selectedPaletteWordId) {
      this.arenaDraftCells[cellIdx] = null;
      this.rebuildArenaSetupViews();
      return;
    }

    const nextCfg = this.wordMap.get(this.selectedPaletteWordId);
    if (!nextCfg) return;

    const prevId = this.arenaDraftCells[cellIdx];
    const prevCost = prevId ? getWordArenaInkCost(this.wordMap.get(prevId)!.tier) : 0;
    const nextCost = getWordArenaInkCost(nextCfg.tier);

    const { usedInk, unitCount } = this.calculateDraftInkAndCount();
    const projectedUnits = prevId ? unitCount : unitCount + 1;
    const projectedInk = usedInk - prevCost + nextCost;

    if (
      projectedUnits > PlayerProfileService.ARENA_MAX_UNITS ||
      projectedInk > PlayerProfileService.ARENA_MAX_INK
    ) {
      // 超出 30 点墨力或 5 字上限时弹性闪烁预算栏提示
      if (this.arenaBudgetLabel) {
        const n = this.arenaBudgetLabel.node;
        Tween.stopAllByTarget(n);
        n.setScale(1.12, 1.12, 1);
        tween(n).to(0.15, { scale: new Vec3(1, 1, 1) }).start();
      }
      return;
    }

    this.arenaDraftCells[cellIdx] = nextCfg.id;
    this.rebuildArenaSetupViews();
  }

  /**
   * 点击【保存残阵并邀微信/抖音好友破阵】按钮
   */
  public async onClickSaveAndShareArena(): Promise<void> {
    const units: ArenaUnitSnap[] = [];
    for (let idx = 0; idx < 6; idx++) {
      const wid = this.arenaDraftCells[idx];
      if (!wid) continue;
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      units.push({
        w: wid,
        c: col,
        y: row === 0 ? 4.15 : 3.35,
      });
    }

    if (units.length === 0) return;

    const profile = PlayerProfileService.getProfile();
    profile.savedDefenseUnits = units;
    PlayerProfileService.saveProfile();

    const payload: ArenaFormationPayload = {
      v: 1,
      n: '墨客擂主',
      s: PlayerProfileService.getCurrentStage(),
      u: units,
    };

    const compactJson = JSON.stringify(payload);
    const byteSize = computeUtf8ByteLength(compactJson);
    if (byteSize > 500) {
      console.warn(`[HomeSceneController] 残阵 JSON 超出 500 字节预算 (${byteSize}B)，请检查昵称字段！`);
      return;
    }

    const signatureWords = units
      .slice(0, 3)
      .map((item) => item.w)
      .join('·');
    const shareTitle = `我摆下了【${signatureWords}】绝杀阵，至今无人三合破阵！`;

    if (HomeSceneController.arenaShareProvider) {
      await HomeSceneController.arenaShareProvider(compactJson, shareTitle);
    } else {
      // 未接入 ArenaCloud 时的微信/抖音原生直连分享降级（query 携带 URI 编码的紧凑 JSON）
      this.fallbackNativeMiniGameShare(compactJson, shareTitle);
    }

    this.refreshHomeHud();
  }

  /** 在本地直接试打自己刚摆好的守擂残阵（验阵调优） */
  public onClickSelfTestArenaDraft(): void {
    const profile = PlayerProfileService.getProfile();
    if (profile.savedDefenseUnits.length === 0 || !this.db) return;

    this.launchArenaChallengeMatch({
      v: 1,
      n: '自我验阵',
      s: PlayerProfileService.getCurrentStage(),
      u: profile.savedDefenseUnits,
    });
  }

  /** 好友战书弹窗点击【立即挥毫破阵】 */
  public onClickAcceptIncomingChallenge(): void {
    if (!this.pendingFriendArena) return;
    const target = this.pendingFriendArena;
    this.pendingFriendArena = null;
    if (this.incomingChallengePopupNode) {
      this.incomingChallengePopupNode.active = false;
    }
    this.launchArenaChallengeMatch(target);
  }

  public onClickDismissIncomingChallenge(): void {
    this.pendingFriendArena = null;
    if (this.incomingChallengePopupNode) {
      this.incomingChallengePopupNode.active = false;
    }
  }

  private launchArenaChallengeMatch(payload: ArenaFormationPayload): void {
    if (!this.db) return;
    const upgradedDb = PlayerProfileService.buildUpgradedWordsDatabase(this.db);
    PlayerProfileService.setPendingLaunch({
      mode: 'ARENA_CHALLENGE',
      stageNumber: payload.s,
      upgradedDb,
      arenaChallenge: payload,
    });
    director.loadScene(this.battleSceneName);
  }

  // ==========================================================================
  // 平台分享参数解析与首页 HUD 刷新
  // ==========================================================================

  private detectIncomingFriendArenaQuery(): void {
    let encodedArena = '';
    const g = globalThis as Record<string, any>;

    // 兼容微信 wx / 抖音 tt 冷启动参数提取
    const miniApi = g.wx ?? g.tt;
    if (miniApi && typeof miniApi.getLaunchOptionsSync === 'function') {
      try {
        const opts = miniApi.getLaunchOptionsSync();
        if (opts?.query?.arena) {
          encodedArena = String(opts.query.arena);
        }
      } catch {
        // 忽略桌面模拟器权限异常
      }
    }

    // 兼容浏览器 H5 预览联调 URL: ?arena=%7B...%7D
    if (!encodedArena && typeof window !== 'undefined' && window.location?.search) {
      const params = new URLSearchParams(window.location.search);
      encodedArena = params.get('arena') ?? '';
    }

    if (!encodedArena) return;

    try {
      const decoded = decodeURIComponent(encodedArena);
      if (computeUtf8ByteLength(decoded) > 500) return;
      const parsed = JSON.parse(decoded) as ArenaFormationPayload;
      if (
        parsed.v !== 1 ||
        !Array.isArray(parsed.u) ||
        parsed.u.length === 0 ||
        parsed.u.length > PlayerProfileService.ARENA_MAX_UNITS
      ) {
        return;
      }

      const cleanUnits: ArenaUnitSnap[] = [];
      let totalInk = 0;
      for (const item of parsed.u) {
        if (!item || typeof item.w !== 'string') return;
        const cfg = this.wordMap.get(item.w);
        if (!cfg || cfg.spawnCount <= 0) return;
        totalInk += getWordArenaInkCost(cfg.tier);
        if (totalInk > PlayerProfileService.ARENA_MAX_INK) return;
        cleanUnits.push({
          w: cfg.id,
          c: Math.max(0, Math.min(2, Math.round(Number(item.c) || 0))),
          y: Math.max(3.2, Math.min(4.3, Number(item.y) || 3.35)),
        });
      }

      if (cleanUnits.length > 0) {
        this.pendingFriendArena = {
          v: 1,
          n: String(parsed.n || '墨客擂主').slice(0, 8),
          s: Math.max(1, Math.floor(Number(parsed.s) || 1)),
          u: cleanUnits,
        };
        const summary = cleanUnits.map((item) => item.w).join(' · ');
        if (this.incomingChallengeDescLabel) {
          this.incomingChallengeDescLabel.string =
            `【${this.pendingFriendArena.n}】（第 ${this.pendingFriendArena.s} 关段位）设下守擂残阵：\n【${summary}】\n破阵大捷可获 75 墨玉（含 +45 破擂重赏）！`;
        }
        if (this.incomingChallengePopupNode) {
          this.incomingChallengePopupNode.active = true;
        }
      }
    } catch (e) {
      console.warn('[HomeSceneController] 解析好友擂台分享参数失败:', e);
    }
  }

  private fallbackNativeMiniGameShare(compactJson: string, title: string): void {
    const queryStr = `arena=${encodeURIComponent(compactJson)}`;
    const g = globalThis as Record<string, any>;
    const miniApi = g.wx ?? g.tt;

    if (miniApi && typeof miniApi.shareAppMessage === 'function') {
      miniApi.shareAppMessage({
        title,
        query: queryStr,
        imageUrl: 'assets/remote_bundle/marketing/share_arena_card.webp',
      });
    } else {
      console.log(`[开发态设擂分享模拟] 标题: ${title}\nQuery(${computeUtf8ByteLength(compactJson)}B): ?${queryStr}`);
    }
  }

  private refreshHomeHud(): void {
    const profile = PlayerProfileService.getProfile();
    const stage = PlayerProfileService.getCurrentStage();
    const activeDays = PlayerProfileService.getActiveDaysCount();
    const adMult = PlayerProfileService.getDynamicAdMultiplier();

    if (this.rankAndStageLabel) {
      this.rankAndStageLabel.string = `${this.resolveScholarRankTitle(stage)} · 第 ${stage} 关`;
    }
    if (this.inkJadeBalanceLabel) {
      this.inkJadeBalanceLabel.string = `墨玉 ${profile.inkJade}`;
    }
    if (this.dynamicMultiplierBadgeLabel) {
      this.dynamicMultiplierBadgeLabel.string = `活跃第 ${activeDays} 天 · 视频墨玉 ${adMult} 倍`;
    }
    if (this.campaignBtnSubLabel) {
      this.campaignBtnSubLabel.string = `破阵闯关 · 第 ${stage} 阵`;
    }
    if (this.arenaBtnSubLabel) {
      const defSummary = profile.savedDefenseUnits.map((u) => u.w).join('·') || '未布阵';
      this.arenaBtnSubLabel.string = `设擂斗字 · 守阵【${defSummary}】`;
    }

    const { baseAmount, hasDailyStipend } = PlayerProfileService.getClaimableJadePool();
    if (this.jadeClaimBannerNode) {
      this.jadeClaimBannerNode.active = baseAmount > 0;
    }
    if (this.jadeClaimPreviewLabel && baseAmount > 0) {
      const tag = hasDailyStipend ? '今日翰林俸禄+战利品' : '破阵待领墨玉';
      const boosted = Math.round(baseAmount * adMult);
      this.jadeClaimPreviewLabel.string = `${tag}：${baseAmount} 墨玉（看视频领 ${boosted} 墨玉 · ${adMult}倍）`;
    }
  }

  private resolveScholarRankTitle(stage: number): string {
    if (stage < 4) return '初执墨客';
    if (stage < 10) return '拆字校尉';
    if (stage < 20) return '破阵参军';
    if (stage < 35) return '翰林督帅';
    return '一字宗师';
  }

  private async invokeRewardedAd(placement: AdPlacement): Promise<boolean> {
    if (this.isAdBusy) return false;
    this.isAdBusy = true;
    try {
      if (BattleSceneController.adProvider) {
        return await BattleSceneController.adProvider(placement);
      }
      await new Promise<void>((resolve) => setTimeout(resolve, 350));
      return true;
    } finally {
      this.isAdBusy = false;
    }
  }
}
