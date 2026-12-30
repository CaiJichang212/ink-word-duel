// assets/scripts/view/BattleSceneController.ts
import {
  _decorator,
  Component,
  Node,
  Prefab,
  JsonAsset,
  Label,
  Graphics,
  Sprite,
  ProgressBar,
  Color,
  Vec2,
  Vec3,
  UITransform,
  UIOpacity,
  NodePool,
  instantiate,
  tween,
  Tween,
  sys,
} from 'cc';
import {
  BattleSim,
  WordsDatabase,
  WordConfig,
  MatchPhase,
  SimEvent,
  SimEventType,
  DirectorMode,
  OMNI_WORD_ID,
} from '../core/BattleSim';
import { InkTileNode } from './InkTileNode';
import { JuiceManager } from './JuiceManager';
import { PlayerProfileService, ArenaFormationPayload } from './HomeSceneController';
import { SoundJuiceService } from './SoundJuiceService';
import { InkAssetService } from './InkAssetManifest';

const { ccclass, property } = _decorator;

/** 激励视频点位枚举，供后续 AdService.ts 对接真机广告单元 ID */
export type AdPlacement = 'OMNI_INK' | 'EXPAND_BENCH' | 'PAPERWEIGHT_RESCUE' | 'SETTLE_MULTIPLIER';

/** 全局明暗主题模式（light 熟宣晴日 / dark 夜墨金笺） */
export type InkThemeMode = 'light' | 'dark';

interface BoardUnitView {
  uid: number;
  owner: 0 | 1;
  rawWordId: string;
  tile: InkTileNode;
  hpBarGraphics: Graphics | null;
  targetLocalPos: Vec3;
  attackAnimLockSec: number;
  maxHp: number;
  hp: number;
}

enum TutorialStep {
  INACTIVE = 0,
  MERGE_FIRE_TO_YAN = 1,    // 0~4s: 引导 火 + 火 -> 炎
  DEPLOY_YAN_TO_BOARD = 2,  // 引导将【炎】拖入中路秒杀敌锋
  WAIT_WAVE1_CLEAR = 3,     // 烈焰灼烧过渡拍
  MERGE_WOOD_TO_LIN = 4,    // 5~10s: 引导 木 + 木 -> 林
  MERGE_FIRE_LIN_TO_FEN = 5,// 引导 火 + 林 -> 焚（跨系进阶）
  DEPLOY_FEN_DETONATE = 6,  // 11~15s: 拖入中路引木成焚清屏破印
  COMPLETED = 7,
}

const STORAGE_TUTORIAL_KEY = 'ink_word_duel_tut_v1';
const STORAGE_MATCH_COUNT_KEY = 'ink_word_duel_matches_v1';
const STORAGE_STAGE_KEY = 'ink_word_duel_stage_v1';
const BOARD_ID_PREFIX = 'BOARD_';

@ccclass('BattleSceneController')
export class BattleSceneController extends Component {
  /**
   * 外部平台激励视频注入钩子（由 platform/AdService.ts 在启动时赋值）
   * 返回 Promise<boolean>：true 表示完整看完可发奖，false 表示中途关闭
   */
  public static adProvider: ((placement: AdPlacement) => Promise<boolean>) | null = null;

  // ==========================================================================
  // Inspector 绑定属性
  // ==========================================================================

  @property({ type: JsonAsset, tooltip: '绑定 assets/main_bundle/configs/words.json' })
  public wordsJsonAsset: JsonAsset | null = null;

  @property({ type: Prefab, tooltip: '挂载了 InkTileNode 的字块预制体（留空则自动用纯代码生成灰盒节点）' })
  public tilePrefab: Prefab | null = null;

  @property({ type: Node, tooltip: '中部 3×5 水墨楚河汉界棋盘层（建议尺寸 540×750，锚点 0.5, 0.5）' })
  public boardLayer: Node | null = null;

  @property({ type: Node, tooltip: '底部砚台手牌容器层（建议锚点 0.5, 0.5）' })
  public benchLayer: Node | null = null;

  @property({ type: Node, tooltip: '顶层引导虚线与大字法术印章飘字层' })
  public overlayGuideLayer: Node | null = null;

  @property({ type: Label, tooltip: '波次与阶段倒计时文本' })
  public waveStatusLabel: Label | null = null;

  @property({ type: Label, tooltip: '当前可用墨滴数量文本' })
  public inkCountLabel: Label | null = null;

  @property({ type: Label, tooltip: '我方主帅【将印】血量文本' })
  public allyHpLabel: Label | null = null;

  @property({ type: Label, tooltip: '敌方主帅【将印】血量文本' })
  public enemyHpLabel: Label | null = null;

  @property({ type: ProgressBar, tooltip: '我方主帅血条（可选）' })
  public allyHpBar: ProgressBar | null = null;

  @property({ type: ProgressBar, tooltip: '敌方主帅血条（可选）' })
  public enemyHpBar: ProgressBar | null = null;

  @property({ type: Node, tooltip: '备战期【直接出击】跳过倒计时按钮节点（可选）' })
  public skipPrepBtnNode: Node | null = null;

  @property({ type: Node, tooltip: '濒死 1 血【镇纸护印】救赎弹窗根节点' })
  public rescuePopupNode: Node | null = null;

  @property({ type: Node, tooltip: '胜负结算面板根节点' })
  public settlementPopupNode: Node | null = null;

  @property({ type: Label, tooltip: '结算朱砂大印文字（大捷 / 惜败；贴图加载后自动切换为真实篆刻印章）' })
  public settlementStampLabel: Label | null = null;

  // --- 可选水墨美术贴图挂载槽（留空时主包加载完毕后将自动兜底挂载或按需应用） ---
  @property({ type: Sprite, tooltip: '可选：9:16 战局水墨卷轴底图 Sprite（自动加载 bg_battle_scroll）' })
  public battleBgSprite: Sprite | null = null;

  @property({ type: Sprite, tooltip: '可选：底部端砚手牌底座 Sprite（自动加载 ui_inkstone_bench）' })
  public benchBgSprite: Sprite | null = null;

  @property({ type: Sprite, tooltip: '可选：抽字墨池按钮 Sprite（自动加载 ui_ink_pool_btn）' })
  public drawInkBtnSprite: Sprite | null = null;

  @property({ type: Sprite, tooltip: '可选：神来之笔·万能墨滴图标 Sprite（自动加载 ui_omni_ink_drop）' })
  public omniInkBtnSprite: Sprite | null = null;

  @property({ type: Sprite, tooltip: '可选：我方主帅青玉将印 Sprite（自动加载 ui_commander_seal_ally）' })
  public allySealSprite: Sprite | null = null;

  @property({ type: Sprite, tooltip: '可选：敌方主帅赤墨将印 Sprite（自动加载 ui_commander_seal_enemy）' })
  public enemySealSprite: Sprite | null = null;

  @property({ type: Sprite, tooltip: '可选：濒死弹窗青铜龙纹镇纸 Sprite（自动加载 prop_bronze_paperweight）' })
  public paperweightPropSprite: Sprite | null = null;

  @property({ type: Sprite, tooltip: '可选：结算大捷/惜败篆刻印章 Sprite（自动加载 stamp_victory / stamp_defeat）' })
  public settlementStampSprite: Sprite | null = null;

  @property({ tooltip: '开发调试开关：勾选后每次进入强制重跑 15 秒首局新手引导' })
  public forceFirstMatchTutorial = false;

  // ==========================================================================
  // 内部运行时状态
  // ==========================================================================

  private db: WordsDatabase | null = null;
  private baseDb: WordsDatabase | null = null;
  private battleSim: BattleSim | null = null;

  private tilePool = new NodePool();
  private floatTextPool = new NodePool();

  private benchTiles: InkTileNode[] = [];
  private boardUnits = new Map<number, BoardUnitView>();

  // 棋盘几何尺寸缓存（默认按 9:16 竖屏 720×1280 下的 540×750 棋盘换算）
  private boardWidth = 540;
  private boardHeight = 750;
  private gridBackgroundGraphics: Graphics | null = null;
  private hasBattleScrollBackdrop = false;
  private themeMode: InkThemeMode = 'light';

  // 15 秒首局新手引导状态机
  private tutorialStep: TutorialStep = TutorialStep.INACTIVE;
  private tutorialSimPaused = false;
  private matchMode: 'TUTORIAL' | 'CAMPAIGN' | 'ARENA_CHALLENGE' = 'CAMPAIGN';
  private currentStageNumber = 1;
  private guideGraphics: Graphics | null = null;
  private guidePointerNode: Node | null = null;
  private guideAnimPhase = 0;
  private isAdRequestBusy = false;

  private tempVec3 = new Vec3();

  // ==========================================================================
  // 生命周期与初始化
  // ==========================================================================

  start(): void {
    if (!this.wordsJsonAsset || !this.wordsJsonAsset.json) {
      console.error('[BattleSceneController] 未绑定 words.json (JsonAsset)，无法初始化战斗！');
      return;
    }

    this.baseDb = this.wordsJsonAsset.json as WordsDatabase;
    this.db = this.baseDb;
    this.cacheBoardDimensions();
    this.drawProceduralBoardGrid();
    this.ensureGuideCanvas();

    // 异步拉起首包贴图与 4 核心序列帧特效，随后静默后台预热远程高阶特效与 14 句国风配音
    void this.loadAndApplyBattleAssets();

    const launchCtx = PlayerProfileService.consumePendingLaunch();
    if (launchCtx) {
      this.db = launchCtx.upgradedDb; // 仅作用于玩家侧（side0Db），敌方保留独立基准表
      if (launchCtx.mode === 'ARENA_CHALLENGE' && launchCtx.arenaChallenge) {
        this.startFriendArenaMatch(launchCtx.arenaChallenge);
        return;
      }
    }

    const shouldRunTutorial =
      this.forceFirstMatchTutorial || sys.localStorage.getItem(STORAGE_TUTORIAL_KEY) !== '1';

    if (shouldRunTutorial) {
      this.startTutorialMatch();
    } else {
      const stageIdx = Math.max(1, Number(sys.localStorage.getItem(STORAGE_STAGE_KEY) || '1'));
      this.startStandardMatch(stageIdx);
    }
  }

  onDestroy(): void {
    this.clearCurrentMatchViews();
    this.tilePool.clear();
    this.floatTextPool.clear();
  }

  update(dt: number): void {
    if (!this.battleSim) return;

    // 1. 经 JuiceManager 过滤 40ms 攻击顿帧后的逻辑时间步长
    const rawSimDtMs = JuiceManager.instance ? JuiceManager.instance.getSimDeltaMs(dt) : dt * 1000;
    const effectiveSimDtMs = this.tutorialSimPaused ? 0 : rawSimDtMs;

    if (effectiveSimDtMs > 0) {
      this.battleSim.step(effectiveSimDtMs);
    }

    // 2. 零分配消费本帧所有战斗事件
    this.battleSim.drainEvents((ev) => this.handleSimEvent(ev));

    // 3. 60FPS 棋盘棋子平滑位移插值（避开挥砍蓄力动画锁定期）
    this.updateBoardUnitsInterpolation(dt);

    // 4. 刷新顶部倒计时与首局引导动态虚线弧
    this.refreshHeaderHud();
    if (this.tutorialStep !== TutorialStep.INACTIVE && this.tutorialStep !== TutorialStep.COMPLETED) {
      this.renderTutorialGuideArc(dt);
    }
  }

  // ==========================================================================
  // 对局启动：15 秒首局冷启动引导 vs 常规段位关卡
  // ==========================================================================

  /**
   * 启动常规关卡（自动根据关数切换信心建立 AI 与近失效应导演 AI）
   */
  public startStandardMatch(stageNumber: number): void {
    if (!this.db) return;
    this.clearCurrentMatchViews();

    this.matchMode = 'CAMPAIGN';
    this.currentStageNumber = Math.max(1, stageNumber);
    this.tutorialStep = TutorialStep.INACTIVE;
    this.tutorialSimPaused = false;
    this.clearGuideVisuals();

    // 第 1 关采用新手温和 AI 建立信心；第 3 关及每逢 3 的波峰关启用近失导演制造看广告钩子
    let aiMode: DirectorMode = 'NORMAL_AI';
    if (this.currentStageNumber === 1) {
      aiMode = 'STAGE1_EASY_AI';
    } else if (this.currentStageNumber % 3 === 0) {
      aiMode = 'STAGE3_NEAR_MISS_AI';
    }

    const playedCount = Number(sys.localStorage.getItem(STORAGE_MATCH_COUNT_KEY) || '0');
    // 前 3 局脆弱期保护：仅在完成前 3 局后开启濒死镇纸救赎强弹窗，避免首日广告压迫
    const enableRescue = playedCount >= 3;

    const enemyDb = this.baseDb ?? this.db;
    this.battleSim = new BattleSim(enemyDb, {
      seed: Date.now() ^ (stageNumber * 7919),
      side0Mode: 'MANUAL_PLAYER',
      side1Mode: aiMode,
      side0Db: this.db,
      side1Db: enemyDb,
      enableRescueFreeze: enableRescue,
    });

    // 立即消费构造函数内触发的第 1 波初始化与敌方落子事件
    this.battleSim.drainEvents((ev) => this.handleSimEvent(ev));
    this.syncBenchUI();
    this.refreshCommanderHud();
  }

  /**
   * 还原好友 30 墨力守擂残阵并发起破阵挑战（纯守擂分波进场，杜绝叠加无限 AI 死阵）
   */
  public startFriendArenaMatch(arena: ArenaFormationPayload): void {
    if (!this.db) return;
    this.clearCurrentMatchViews();
    this.matchMode = 'ARENA_CHALLENGE';
    this.tutorialStep = TutorialStep.INACTIVE;
    this.tutorialSimPaused = false;
    this.clearGuideVisuals();

    const playedCount = Number(sys.localStorage.getItem(STORAGE_MATCH_COUNT_KEY) || '0');
    const enemyDb = this.baseDb ?? this.db;
    this.battleSim = new BattleSim(enemyDb, {
      seed: Date.now(),
      side0Mode: 'MANUAL_PLAYER',
      side1Mode: 'MANUAL_PLAYER',
      side0Db: this.db,
      side1Db: enemyDb,
      arenaDefenseUnits: arena.u,
      side0BonusStartingInk: 2,
      enableRescueFreeze: playedCount >= 3,
    });
    this.battleSim.drainEvents((ev) => this.handleSimEvent(ev));
    this.syncBenchUI();
    this.refreshCommanderHud();
  }

  /**
   * 启动 15 秒零文字直觉首局引导：
   * 第一拍(0~4s): 火+火→炎 秒杀冲锋敌卒
   * 第二拍(5~10s): 木+木→林，火+林→焚 跨系进阶
   * 第三拍(11~15s): 拖入【焚】引木成焚清屏，砸落朱砂“大捷”大印
   */
  public startTutorialMatch(): void {
    if (!this.db) return;
    this.clearCurrentMatchViews();
    this.matchMode = 'TUTORIAL';

    this.battleSim = new BattleSim(this.db, {
      seed: 20270101,
      side0Mode: 'MANUAL_PLAYER',
      side1Mode: 'MANUAL_PLAYER', // 引导局由剧本精准投喂敌军，禁用随机出牌
      enableRescueFreeze: false,
    });
    this.battleSim.drainEvents((ev) => this.handleSimEvent(ev));

    // 设定敌方主帅为轻薄教学血量，确保第三拍【焚】清屏瞬间一击破印
    this.battleSim.sides[1].commanderHp = 260;
    this.battleSim.sides[1].maxCommanderHp = 260;

    // 敌方中路派出 1 名快刀前锋扑向我方主帅，同时在砚台发放两枚【火】字根
    this.battleSim.sides[1].bench.push('刀');
    this.battleSim.deployFromBench(1, 0, 1, 3.1);

    this.battleSim.sides[0].ink = 0;
    this.battleSim.sides[0].bench.length = 0;
    this.battleSim.sides[0].bench.push('火', '火');

    this.battleSim.skipPrepAndStartCombat();
    this.battleSim.drainEvents((ev) => this.handleSimEvent(ev));

    this.tutorialStep = TutorialStep.MERGE_FIRE_TO_YAN;
    this.tutorialSimPaused = true; // 定格画面，高亮引导合并两个【火】
    this.syncBenchUI();
    this.refreshCommanderHud();
  }

  // ==========================================================================
  // UI 按钮事件绑定接口（直接拖拽到 Cocos Button Click Events）
  // ==========================================================================

  /** 点击【抽字墨池】按钮：消耗 1 滴墨抽取基础母字根 */
  public onClickDrawInkRoot(): void {
    if (!this.battleSim || this.tutorialStep !== TutorialStep.INACTIVE) return;
    if (this.battleSim.phase === MatchPhase.FINISHED || this.battleSim.phase === MatchPhase.RESCUE_FREEZE) {
      return;
    }

    const drawn = this.battleSim.drawRootToBench(0);
    if (drawn) {
      SoundJuiceService.ensureInstance().playInkDroplet();
    } else {
      // 墨水不足或砚台已满时轻微抖动提示
      JuiceManager.instance?.triggerScreenShake(2, 0.06);
    }
  }

  /** 点击【直接出击】跳过当前 10 秒备战倒计时 */
  public onClickSkipPrep(): void {
    if (!this.battleSim || this.tutorialStep !== TutorialStep.INACTIVE) return;
    this.battleSim.skipPrepAndStartCombat();
  }

  /** 点击【神来之笔·万能墨滴】（激励视频点位 1） */
  public async onClickAdOmniInk(): Promise<void> {
    if (!this.battleSim || this.isAdRequestBusy || this.tutorialStep !== TutorialStep.INACTIVE) return;
    if (this.battleSim.phase === MatchPhase.FINISHED) return;
    if (this.battleSim.sides[0].omniUsedCount >= BattleSim.MAX_OMNI_PER_MATCH) return;

    const ok = await this.requestRewardedAd('OMNI_INK');
    if (ok && this.battleSim) {
      const slot = this.battleSim.grantOmniInk(0);
      if (slot < 0) return;
      this.battleSim.drainEvents((ev) => this.handleSimEvent(ev));
      const omniTile = this.benchTiles[slot];
      if (omniTile) {
        JuiceManager.instance?.playCinnabarMergeBurst(omniTile.node.worldPosition, 3);
      }
    }
  }

  /** 点击【扩充砚台】（激励视频点位 2：扩至 7 格并赠 2 滴墨水） */
  public async onClickAdExpandBench(): Promise<void> {
    if (!this.battleSim || this.isAdRequestBusy || this.tutorialStep !== TutorialStep.INACTIVE) return;
    if (this.battleSim.sides[0].benchCapacity >= 7) return;

    const ok = await this.requestRewardedAd('EXPAND_BENCH');
    if (ok && this.battleSim) {
      this.battleSim.expandBenchViaAd(0, 7, 2);
      this.battleSim.drainEvents((ev) => this.handleSimEvent(ev));
    }
  }

  /** 濒死弹窗点击【看视频降下青铜镇纸】（激励视频点位 3：回血 50% + 震飞敌军 + 天降三阶神字） */
  public async onClickConfirmPaperweightRescue(): Promise<void> {
    if (!this.battleSim || this.isAdRequestBusy) return;
    if (this.battleSim.phase !== MatchPhase.RESCUE_FREEZE) return;

    const ok = await this.requestRewardedAd('PAPERWEIGHT_RESCUE');
    if (ok && this.battleSim) {
      if (this.rescuePopupNode) this.rescuePopupNode.active = false;
      this.battleSim.triggerPaperweightRescue(0);
      this.battleSim.drainEvents((ev) => this.handleSimEvent(ev));
      this.syncBenchUI();
      this.refreshCommanderHud();
    }
  }

  /** 濒死弹窗点击【放弃护印】直接结算本局 */
  public onClickDeclinePaperweightRescue(): void {
    if (!this.battleSim || this.battleSim.phase !== MatchPhase.RESCUE_FREEZE) return;
    if (this.rescuePopupNode) this.rescuePopupNode.active = false;
    this.battleSim.declineRescue(0);
    this.battleSim.drainEvents((ev) => this.handleSimEvent(ev));
  }

  /** 结算面板点击【下一关 / 再战一局】 */
  public onClickNextMatch(): void {
    if (this.settlementPopupNode) this.settlementPopupNode.active = false;
    const nextStage = Math.max(1, Number(sys.localStorage.getItem(STORAGE_STAGE_KEY) || '1'));
    this.startStandardMatch(nextStage);
  }

  // ==========================================================================
  // 砚台 1+1 合字与 3×5 棋盘坐标换算投放
  // ==========================================================================

  private handleTileMerge = (
    sourceTile: InkTileNode,
    targetTile: InkTileNode,
    _previewResultId: string
  ): void => {
    if (!this.battleSim || sourceTile.zone !== 'BENCH' || targetTile.zone !== 'BENCH') {
      this.syncBenchUI();
      return;
    }

    // 新手引导步骤防误触校验
    if (this.tutorialStep === TutorialStep.DEPLOY_YAN_TO_BOARD || this.tutorialStep === TutorialStep.DEPLOY_FEN_DETONATE) {
      this.syncBenchUI();
      return;
    }

    const fromSlot = sourceTile.slotIndex;
    const toSlot = targetTile.slotIndex;
    const mergedId = this.battleSim.mergeBenchSlots(0, fromSlot, toSlot);

    if (!mergedId) {
      this.syncBenchUI();
      return;
    }

    PlayerProfileService.recordBattleWordDiscovered(mergedId);

    // 原地回收被拖拽字块，保留目标字块播放朱砂盖印弹性砸落动效（语音统一留在上阵/施法高光瞬间播放，防腰斩）
    this.benchTiles.splice(fromSlot, 1);
    this.recycleTileNode(sourceTile);
    this.reindexAndLayoutBenchTiles();
    targetTile.playUpgradeStampAnim(mergedId);

    // 推进新手首局引导状态机
    if (this.tutorialStep === TutorialStep.MERGE_FIRE_TO_YAN && mergedId === '炎') {
      this.tutorialStep = TutorialStep.DEPLOY_YAN_TO_BOARD;
    } else if (this.tutorialStep === TutorialStep.MERGE_WOOD_TO_LIN && mergedId === '林') {
      this.tutorialStep = TutorialStep.MERGE_FIRE_LIN_TO_FEN;
    } else if (this.tutorialStep === TutorialStep.MERGE_FIRE_LIN_TO_FEN && mergedId === '焚') {
      this.tutorialStep = TutorialStep.DEPLOY_FEN_DETONATE;
    }
  };

  private handleTileBoardDrop = (sourceTile: InkTileNode, dropWorldPos: Vec3): boolean => {
    if (!this.battleSim || sourceTile.zone !== 'BENCH') return false;
    if (this.battleSim.phase === MatchPhase.FINISHED || this.battleSim.phase === MatchPhase.RESCUE_FREEZE) {
      return false;
    }

    // 引导合字步骤期间禁止提前把散字扔上棋盘
    if (
      this.tutorialStep === TutorialStep.MERGE_FIRE_TO_YAN ||
      this.tutorialStep === TutorialStep.MERGE_WOOD_TO_LIN ||
      this.tutorialStep === TutorialStep.MERGE_FIRE_LIN_TO_FEN ||
      this.tutorialStep === TutorialStep.WAIT_WAVE1_CLEAR
    ) {
      return false;
    }

    const coord = this.worldToBoardCoord(dropWorldPos, sourceTile.wordId);
    if (!coord) return false; // 落在棋盘矩形外，返回 false 触发 InkTileNode 无惩罚弹性归位

    // 空场无效施法保护：0 目标时弹回砚台免吞牌
    if (this.tutorialStep === TutorialStep.INACTIVE) {
      const check = this.battleSim.canCastSpellMeaningfully(0, sourceTile.wordId);
      if (!check.ok) return false;
    }

    // 引导期锁定投放至中路（col = 1）以精准命中教学敌军
    const deployCol =
      this.tutorialStep === TutorialStep.DEPLOY_YAN_TO_BOARD ||
      this.tutorialStep === TutorialStep.DEPLOY_FEN_DETONATE
        ? 1
        : coord.col;

    const fromSlot = sourceTile.slotIndex;
    const deployedWordId = sourceTile.wordId;

    // 先从砚台视图移除并归还对象池，再驱动逻辑核落子
    this.benchTiles.splice(fromSlot, 1);
    this.recycleTileNode(sourceTile);
    this.reindexAndLayoutBenchTiles();

    const ok = this.battleSim.deployFromBench(0, fromSlot, deployCol, coord.customY);
    if (!ok) {
      this.syncBenchUI();
      return false;
    }

    // 消费落子瞬间产生的召唤或即发法术事件
    this.battleSim.drainEvents((ev) => this.handleSimEvent(ev));

    // 引导拍点推进
    if (this.tutorialStep === TutorialStep.DEPLOY_YAN_TO_BOARD && deployedWordId === '炎') {
      this.tutorialStep = TutorialStep.WAIT_WAVE1_CLEAR;
      this.tutorialSimPaused = false; // 解冻战场，让十字烈焰烧穿前锋
    } else if (this.tutorialStep === TutorialStep.DEPLOY_FEN_DETONATE && deployedWordId === '焚') {
      this.tutorialStep = TutorialStep.COMPLETED;
      this.tutorialSimPaused = false;
      this.clearGuideVisuals();
      // 【焚】引爆木阵清屏后，留足 1.15 秒播放“引木成焚！”配音与爆破特效，再弹出“大捷”大印防掐音
      this.scheduleOnce(() => {
        if (!this.battleSim || this.battleSim.phase === MatchPhase.FINISHED) return;
        this.battleSim.sides[1].commanderHp = 0;
        this.refreshCommanderHud();
        this.presentMatchSettlement(0);
      }, 1.15);
    }

    return true;
  };

  /**
   * 3×5 棋盘逻辑坐标 (col: 0..2, y: 0.0..5.0) → boardLayer 节点本地坐标
   * y = 0.0 为我方底线，y = 2.5 为楚河汉界中线，y = 5.0 为敌方底线
   */
  public boardToLocalPos(col: number, logicalY: number, out = new Vec3()): Vec3 {
    const cols = this.db?.boardSpec.cols ?? 3;
    const rows = this.db?.boardSpec.rows ?? 5;
    const cellW = this.boardWidth / cols;

    const localX = (col - (cols - 1) * 0.5) * cellW;
    const normalizedY = Math.max(0, Math.min(rows, logicalY)) / rows;
    const localY = (normalizedY - 0.5) * this.boardHeight;

    return out.set(localX, localY, 0);
  }

  /**
   * 屏幕触摸世界坐标 → 3×5 棋盘列号与合法落点 Y
   * 士兵/建筑自动钳制在我方楚河汉界半场 [0.45, 2.35]，即发法术/诡道允许全屏投放
   */
  private worldToBoardCoord(
    worldPos: Vec3,
    wordId: string
  ): { col: number; customY?: number } | null {
    if (!this.boardLayer || !this.battleSim) return null;
    const boardTrans = this.boardLayer.getComponent(UITransform);
    if (!boardTrans) return null;

    const local = boardTrans.convertToNodeSpaceAR(worldPos, new Vec3());
    const halfW = this.boardWidth * 0.5;
    const halfH = this.boardHeight * 0.5;

    // 留出 24px 边缘容差提升单手拖拽手感
    if (Math.abs(local.x) > halfW + 24 || Math.abs(local.y) > halfH + 24) {
      return null;
    }

    const cols = this.battleSim.spec.cols;
    const rows = this.battleSim.spec.rows;
    const cellW = this.boardWidth / cols;

    const rawCol = Math.floor((local.x + halfW) / cellW);
    const col = Math.max(0, Math.min(cols - 1, rawCol));
    const rawLogicalY = ((local.y + halfH) / this.boardHeight) * rows;

    const cfg = this.battleSim.getWordConfig(wordId);
    if (!cfg || cfg.spawnCount <= 0) {
      // 范围/指向法术同步传入玩家松手逻辑 Y 坐标，实现精准瞄准
      return { col, customY: Math.max(0.35, Math.min(4.65, rawLogicalY)) };
    }

    // 实体兵种与建筑钳制在我方半场内，哪怕玩家手滑拖过河界也能顺畅落子前线
    const clampedAllyY = Math.max(0.45, Math.min(2.35, rawLogicalY));
    return { col, customY: clampedAllyY };
  }

  // ==========================================================================
  // BattleSim 事件流分发与视图同步
  // ==========================================================================

  private handleSimEvent(ev: Readonly<SimEvent>): void {
    switch (ev.type) {
      case SimEventType.PHASE_CHANGED: {
        if (this.skipPrepBtnNode) {
          this.skipPrepBtnNode.active =
            ev.value === MatchPhase.PREP && this.tutorialStep === TutorialStep.INACTIVE;
        }
        break;
      }

      case SimEventType.BENCH_UPDATED: {
        if (ev.side === 0) {
          this.syncBenchUI();
        }
        break;
      }

      case SimEventType.UNIT_SPAWNED: {
        this.spawnBoardUnitView(ev.uid, ev.side, ev.wordId, ev.col, ev.y, ev.value);
        const spawnedCfg = this.battleSim?.getWordConfig(ev.wordId);
        if (ev.wordId === '坐' || ev.wordId === '垚') {
          const spawnWorld = this.boardCoordToWorldPos(ev.col, ev.y);
          if (spawnWorld) {
            JuiceManager.instance?.playSpellVfx(
              ev.wordId,
              spawnedCfg?.skill.effectKey,
              spawnWorld,
              1.25
            );
          }
        }
        if (ev.side === 0 && (spawnedCfg?.tier ?? 1) >= 3) {
          SoundJuiceService.ensureInstance().playVoiceForWord(ev.wordId);
        }
        break;
      }

      case SimEventType.UNIT_MOVED: {
        const uv = this.boardUnits.get(ev.uid);
        if (uv) {
          this.boardToLocalPos(ev.col, ev.y, uv.targetLocalPos);
        }
        break;
      }

      case SimEventType.UNIT_ATTACK: {
        const attacker = this.boardUnits.get(ev.uid);
        if (attacker) {
          attacker.attackAnimLockSec = 0.35;
          attacker.tile.playAttackStrike(ev.side === 0 ? 1 : -1);
          if (attacker.rawWordId === '晶') {
            const beamWorld = this.boardCoordToWorldPos(ev.col, ev.side === 0 ? ev.y + 1.5 : ev.y - 1.5);
            if (beamWorld) {
              JuiceManager.instance?.playSpellVfx('晶', 'PRISM_PIERCE_LASER', beamWorld, 1.65);
            }
          }
        }
        break;
      }

      case SimEventType.UNIT_DAMAGED: {
        const target = this.boardUnits.get(ev.uid);
        if (target) {
          target.hp = Math.max(0, ev.extra);
          this.redrawUnitHpBar(target);
          this.spawnFloatingValue(
            target.tile.node.worldPosition,
            `-${Math.round(ev.value)}`,
            new Color(198, 42, 28, 255)
          );
        }
        break;
      }

      case SimEventType.UNIT_HEALED: {
        const target = this.boardUnits.get(ev.uid);
        if (target) {
          target.hp = Math.min(target.maxHp, ev.extra);
          this.redrawUnitHpBar(target);
          this.spawnFloatingValue(
            target.tile.node.worldPosition,
            `+${Math.round(ev.value)}`,
            new Color(46, 139, 87, 255)
          );
        }
        break;
      }

      case SimEventType.UNIT_DIED: {
        const dead = this.boardUnits.get(ev.uid);
        if (dead) {
          this.boardUnits.delete(ev.uid);
          if (dead.hpBarGraphics) dead.hpBarGraphics.clear();
          // 还原纯净单字 ID 后执行偏旁拆解飞散与宣纸拓印
          dead.tile.wordId = dead.rawWordId;
          dead.tile.playDeathDecompose(() => {
            this.recycleTileNode(dead.tile);
          });

          // 新手引导第一拍敌锋阵亡后，无缝推入第二拍链式进阶剧本
          if (this.tutorialStep === TutorialStep.WAIT_WAVE1_CLEAR && dead.owner === 1) {
            this.advanceTutorialToWoodChain();
          }
        }
        break;
      }

      case SimEventType.SPELL_CAST: {
        this.playSpellBannerEffect(ev.side, ev.wordId, ev.col, ev.y);
        break;
      }

      case SimEventType.COMMANDER_DAMAGED: {
        this.refreshCommanderHud();
        if (ev.side === 0) {
          JuiceManager.instance?.triggerScreenShake(5.5, 0.16);
        }
        break;
      }

      case SimEventType.RESCUE_PROMPT: {
        // 主帅锁 1 血定格，弹出【镇纸护印】逆天改命窗口
        this.refreshCommanderHud();
        JuiceManager.instance?.triggerHitstop(110);
        JuiceManager.instance?.triggerScreenShake(9, 0.25);
        if (this.rescuePopupNode) {
          this.rescuePopupNode.active = true;
        }
        break;
      }

      case SimEventType.PAPERWEIGHT_SLAM: {
        // 青铜镇纸砸落清场震屏 + 镇纸下砸演出 + 金墨冲击波序列帧 + 高光配音
        JuiceManager.instance?.triggerHitstop(85);
        JuiceManager.instance?.triggerScreenShake(12, 0.34);
        SoundJuiceService.ensureInstance().playCinnabarStamp('HEAVY');
        SoundJuiceService.ensureInstance().playVoice('paperweight', 'HIGH');
        const centerWorld = this.boardCoordToWorldPos(1, 2.5);
        if (centerWorld) {
          JuiceManager.instance?.playPaperweightSlamVfx(centerWorld, 2.2);
        }
        this.playBronzePaperweightDropAnim();
        this.playSpellBannerEffect(ev.side, `镇纸·赐【${ev.wordId}】`, 1, 2.5);
        this.syncBenchUI();
        this.refreshCommanderHud();
        break;
      }

      case SimEventType.MATCH_ENDED: {
        this.refreshCommanderHud();
        this.presentMatchSettlement(ev.side);
        break;
      }
    }
  }

  /**
   * 引导第二拍（5~10s）：敌军双卒压境 + 我方残血木栅阻拦，发放【木、木、火】引导链式合出【焚】
   */
  private advanceTutorialToWoodChain(): void {
    if (!this.battleSim) return;

    this.battleSim.sides[1].bench.push('从');
    this.battleSim.deployFromBench(1, 0, 1, 2.75);

    // 预置一处我方前排木栅作为【引木成焚】的助燃锚点
    this.battleSim.sides[0].bench.push('木');
    this.battleSim.deployFromBench(0, 0, 1, 2.25);

    this.battleSim.sides[0].bench.length = 0;
    this.battleSim.sides[0].bench.push('木', '木', '火');
    this.battleSim.drainEvents((ev) => this.handleSimEvent(ev));

    this.tutorialStep = TutorialStep.MERGE_WOOD_TO_LIN;
    this.tutorialSimPaused = true;
    this.syncBenchUI();
  }

  // ==========================================================================
  // 砚台与棋盘节点对象池管理
  // ==========================================================================

  private syncBenchUI(): void {
    if (!this.battleSim || !this.benchLayer) return;
    const targetBench = this.battleSim.sides[0].bench;

    // 若当前视图与逻辑核手牌序列一致，仅更新坐标与墨滴计数，不打断正在播放的盖印动效
    if (this.benchTiles.length === targetBench.length) {
      let allSame = true;
      for (let i = 0; i < targetBench.length; i++) {
        if (this.benchTiles[i].wordId !== targetBench[i]) {
          allSame = false;
          break;
        }
      }
      if (allSame) {
        this.reindexAndLayoutBenchTiles();
        return;
      }
    }

    // 序列不一致时回收重建
    for (const t of this.benchTiles) {
      this.recycleTileNode(t);
    }
    this.benchTiles.length = 0;

    for (let i = 0; i < targetBench.length; i++) {
      const wordId = targetBench[i];
      const tile = this.acquireTileNode();
      this.benchLayer.addChild(tile.node);
      tile.setup({
        wordId,
        zone: 'BENCH',
        slotIndex: i,
        draggable: true,
        synth: this.battleSim.synth,
        lookup: this.lookupWordConfig,
        onMerge: this.handleTileMerge,
        onBoardDrop: this.handleTileBoardDrop,
      });
      this.benchTiles.push(tile);
    }

    this.reindexAndLayoutBenchTiles();
  }

  private reindexAndLayoutBenchTiles(): void {
    const count = this.benchTiles.length;
    const spacing = count > 5 ? 96 : 112;
    const startX = -((count - 1) * spacing) * 0.5;

    for (let i = 0; i < count; i++) {
      const tile = this.benchTiles[i];
      tile.slotIndex = i;
      tile.node.setPosition(startX + i * spacing, 0, 0);
    }

    if (this.inkCountLabel && this.battleSim) {
      const s0 = this.battleSim.sides[0];
      this.inkCountLabel.string = `墨滴 ${s0.ink}  |  砚台 ${s0.bench.length}/${s0.benchCapacity}`;
    }
  }

  private spawnBoardUnitView(
    uid: number,
    owner: 0 | 1,
    wordId: string,
    col: number,
    y: number,
    hp: number
  ): void {
    if (!this.boardLayer || !this.battleSim) return;

    const tile = this.acquireTileNode();
    this.boardLayer.addChild(tile.node);

    const localPos = this.boardToLocalPos(col, y, new Vec3());
    tile.node.setPosition(localPos);

    tile.setup({
      wordId,
      zone: 'BOARD',
      slotIndex: uid,
      draggable: false,
      synth: this.battleSim.synth,
      lookup: this.lookupWordConfig,
    });

    // 切换为棋盘隔离前缀，防止拖拽手牌时误将场上敌我单位识别为砚台合字目标
    tile.wordId = `${BOARD_ID_PREFIX}${wordId}`;

    // 【森】字跨三列万木荆棘墙横向拓宽表现，常规棋盘单位略微缩放至 0.86 留出走位呼吸感
    const cfg = this.battleSim.getWordConfig(wordId);
    const isThreeColWall = cfg?.skill.effectKey === 'THORN_WALL_3COL';
    Tween.stopAllByTarget(tile.node);
    tile.node.setScale(isThreeColWall ? 2.6 : 0.86, 0.86, 1);

    const hpBarGraphics = this.ensureUnitHpBarNode(tile.node);
    const unitView: BoardUnitView = {
      uid,
      owner,
      rawWordId: wordId,
      tile,
      hpBarGraphics,
      targetLocalPos: localPos.clone(),
      attackAnimLockSec: 0,
      maxHp: Math.max(1, hp),
      hp,
    };

    this.redrawUnitHpBar(unitView);
    this.boardUnits.set(uid, unitView);
  }

  private updateBoardUnitsInterpolation(dt: number): void {
    const lerpFactor = Math.min(1, dt * 15);
    for (const uv of this.boardUnits.values()) {
      if (uv.attackAnimLockSec > 0) {
        uv.attackAnimLockSec -= dt;
        continue;
      }
      uv.tile.node.getPosition(this.tempVec3);
      Vec3.lerp(this.tempVec3, this.tempVec3, uv.targetLocalPos, lerpFactor);
      uv.tile.node.setPosition(this.tempVec3);
    }
  }

  private lookupWordConfig = (id: string): WordConfig | undefined => {
    const cleanId = id.startsWith(BOARD_ID_PREFIX) ? id.slice(BOARD_ID_PREFIX.length) : id;
    return this.battleSim?.getWordConfig(cleanId);
  };

  private acquireTileNode(): InkTileNode {
    let node: Node;
    if (this.tilePool.size() > 0) {
      node = this.tilePool.get()!;
    } else if (this.tilePrefab) {
      node = instantiate(this.tilePrefab);
    } else {
      node = this.createProceduralFallbackTileNode();
    }
    node.active = true;
    node.setScale(1, 1, 1);
    node.setRotationFromEuler(0, 0, 0);
    return node.getComponent(InkTileNode)!;
  }

  private recycleTileNode(tile: InkTileNode): void {
    Tween.stopAllByTarget(tile.node);
    const hpNode = tile.node.getChildByName('UnitHpBar');
    if (hpNode) {
      hpNode.getComponent(Graphics)?.clear();
      hpNode.active = false;
    }
    tile.node.removeFromParent();
    tile.node.active = true;
    this.tilePool.put(tile.node);
  }

  /**
   * 纯代码灰盒字块构建器：未制作 tilePrefab 时自动组装完整的宣纸印章节点结构
   */
  private createProceduralFallbackTileNode(): Node {
    const root = new Node('ProceduralInkTile');
    const rootTrans = root.addComponent(UITransform);
    rootTrans.setContentSize(96, 96);

    const borderNode = new Node('SealBorder');
    borderNode.addComponent(UITransform);
    const borderGraphics = borderNode.addComponent(Graphics);
    root.addChild(borderNode);

    const charNode = new Node('MainChar');
    charNode.addComponent(UITransform);
    const mainLabel = charNode.addComponent(Label);
    if (JuiceManager.instance?.calligraphyFont) {
      mainLabel.font = JuiceManager.instance.calligraphyFont;
    }
    mainLabel.fontSize = 46;
    mainLabel.lineHeight = 52;
    root.addChild(charNode);

    const previewNode = new Node('PreviewOverlay');
    previewNode.addComponent(UITransform);
    previewNode.addComponent(UIOpacity);
    const previewLabel = previewNode.addComponent(Label);
    if (JuiceManager.instance?.calligraphyFont) {
      previewLabel.font = JuiceManager.instance.calligraphyFont;
    }
    previewLabel.fontSize = 22;
    previewLabel.lineHeight = 26;
    previewLabel.color = new Color(196, 43, 28, 255);
    previewNode.active = false;
    root.addChild(previewNode);

    const tileComp = root.addComponent(InkTileNode);
    tileComp.borderGraphics = borderGraphics;
    tileComp.mainCharLabel = mainLabel;
    tileComp.previewOverlay = previewNode;
    tileComp.previewLabel = previewLabel;

    return root;
  }

  // ==========================================================================
  // 战场 HUD、法术印章飘字、15 秒引导虚线与结算表现
  // ==========================================================================

  private ensureUnitHpBarNode(tileRoot: Node): Graphics {
    let barNode = tileRoot.getChildByName('UnitHpBar');
    if (!barNode) {
      barNode = new Node('UnitHpBar');
      barNode.addComponent(UITransform);
      barNode.addComponent(Graphics);
      tileRoot.addChild(barNode);
    }
    barNode.active = true;
    barNode.setPosition(0, -54, 0);
    return barNode.getComponent(Graphics)!;
  }

  private redrawUnitHpBar(uv: BoardUnitView): void {
    if (!uv.hpBarGraphics) return;
    const g = uv.hpBarGraphics;
    g.clear();

    const w = 68;
    const h = 7;
    const ratio = Math.max(0, Math.min(1, uv.hp / uv.maxHp));

    // 底槽与阵营区分色（双主题统一：我方松烟青玉绿 / 敌方鲜明朱砂红）
    const isDark = this.themeMode === 'dark';
    g.fillColor = isDark ? new Color(10, 12, 16, 225) : new Color(30, 30, 30, 185);
    g.roundRect(-w * 0.5 - 1, -h * 0.5 - 1, w + 2, h + 2, 3);
    g.fill();

    g.fillColor =
      uv.owner === 0
        ? isDark
          ? new Color(75, 230, 168, 250)
          : new Color(38, 134, 92, 245)
        : isDark
        ? new Color(255, 95, 77, 250)
        : new Color(208, 48, 34, 245);
    g.roundRect(-w * 0.5, -h * 0.5, w * ratio, h, 3);
    g.fill();
  }

  private playSpellBannerEffect(side: 0 | 1, wordId: string, col: number, logicalY: number): void {
    const layer = this.overlayGuideLayer ?? this.boardLayer;
    if (!layer) return;

    const cfg = this.battleSim?.getWordConfig(wordId);
    const title = cfg ? `${wordId} · ${cfg.tagLabel}` : wordId;
    const pos = this.boardToLocalPos(col, logicalY, new Vec3());

    // 1. 播放对应法术的水墨序列帧特效与三阶神字男声吟诵
    const worldCenter = this.boardCoordToWorldPos(col, logicalY);
    if (worldCenter && cfg) {
      if (wordId === '焱' || cfg.skill.effectKey === 'METEOR_ALL') {
        // 【焱】业火燎原：三列错峰陨火覆盖全屏
        for (let c = 0; c < 3; c++) {
          const colWorld = this.boardCoordToWorldPos(c, side === 0 ? 3.2 : 1.8);
          if (colWorld) {
            this.scheduleOnce(() => {
              JuiceManager.instance?.playSpellVfx('焱', 'METEOR_ALL', colWorld, 1.55);
            }, c * 0.11);
          }
        }
      } else {
        const scale = wordId === '焚' ? 1.8 : wordId === '炎' ? 1.65 : 1.4;
        JuiceManager.instance?.playSpellVfx(wordId, cfg.skill.effectKey, worldCenter, scale);
      }
    }
    if (side === 0) {
      SoundJuiceService.ensureInstance().playVoiceForWord(wordId);
    }

    const banner = this.acquireFloatLabelNode();
    layer.addChild(banner);
    banner.setPosition(pos);
    banner.setScale(1.7, 1.7, 1);

    const lbl = banner.getComponent(Label)!;
    lbl.string = title;
    lbl.fontSize = 42;
    lbl.color = side === 0 ? new Color(192, 36, 24, 255) : new Color(68, 34, 96, 255);

    const op = banner.getComponent(UIOpacity)!;
    op.opacity = 255;

    JuiceManager.instance?.playCinnabarMergeBurst(banner.worldPosition, cfg?.tier ?? 3);

    tween(banner)
      .to(0.14, { scale: new Vec3(1.0, 1.0, 1) }, { easing: 'backOut' })
      .delay(0.32)
      .to(0.26, { position: new Vec3(pos.x, pos.y + 48, 0) }, { easing: 'quadOut' })
      .call(() => {
        banner.removeFromParent();
        this.floatTextPool.put(banner);
      })
      .start();

    tween(op).delay(0.42).to(0.28, { opacity: 0 }).start();
  }

  private spawnFloatingValue(worldPos: Vec3, text: string, color: Color): void {
    const layer = this.overlayGuideLayer ?? this.boardLayer;
    if (!layer) return;
    const layerTrans = layer.getComponent(UITransform);
    if (!layerTrans) return;

    const local = layerTrans.convertToNodeSpaceAR(worldPos, new Vec3());
    const node = this.acquireFloatLabelNode();
    layer.addChild(node);
    node.setPosition(local.x + (Math.random() - 0.5) * 20, local.y + 32, 0);
    node.setScale(1, 1, 1);

    const lbl = node.getComponent(Label)!;
    lbl.string = text;
    lbl.fontSize = 26;
    lbl.color = color;

    const op = node.getComponent(UIOpacity)!;
    op.opacity = 255;

    tween(node)
      .to(0.38, { position: new Vec3(local.x, local.y + 74, 0) }, { easing: 'quadOut' })
      .call(() => {
        node.removeFromParent();
        this.floatTextPool.put(node);
      })
      .start();

    tween(op).delay(0.18).to(0.2, { opacity: 0 }).start();
  }

  private acquireFloatLabelNode(): Node {
    if (this.floatTextPool.size() > 0) {
      const n = this.floatTextPool.get()!;
      Tween.stopAllByTarget(n);
      const op = n.getComponent(UIOpacity);
      if (op) Tween.stopAllByTarget(op);
      return n;
    }
    const n = new Node('InkFloatText');
    n.addComponent(UITransform);
    n.addComponent(UIOpacity);
    const lbl = n.addComponent(Label);
    if (JuiceManager.instance?.calligraphyFont) {
      lbl.font = JuiceManager.instance.calligraphyFont;
    }
    lbl.lineHeight = 46;
    return n;
  }

  private presentMatchSettlement(winnerSide: 0 | 1): void {
    this.tutorialSimPaused = false;
    this.clearGuideVisuals();

    const isWin = winnerSide === 0;
    sys.localStorage.setItem(STORAGE_TUTORIAL_KEY, '1');
    if (!sys.localStorage.getItem(STORAGE_STAGE_KEY)) {
      sys.localStorage.setItem(STORAGE_STAGE_KEY, '1');
    }

    if (this.matchMode !== 'TUTORIAL') {
      const prevCount = Number(sys.localStorage.getItem(STORAGE_MATCH_COUNT_KEY) || '0');
      sys.localStorage.setItem(STORAGE_MATCH_COUNT_KEY, String(prevCount + 1));
    }

    if (this.matchMode === 'CAMPAIGN' && isWin) {
      const curStage = Math.max(1, Number(sys.localStorage.getItem(STORAGE_STAGE_KEY) || '1'));
      if (this.currentStageNumber >= curStage) {
        sys.localStorage.setItem(STORAGE_STAGE_KEY, String(curStage + 1));
      }
    }

    JuiceManager.instance?.triggerScreenShake(isWin ? 9 : 4, 0.25);
    SoundJuiceService.ensureInstance().playCinnabarStamp(isWin ? 'VICTORY' : 'NORMAL');
    SoundJuiceService.ensureInstance().playVoice(isWin ? 'victory' : 'defeat', 'HIGH');
    if (this.matchMode === 'ARENA_CHALLENGE') {
      PlayerProfileService.depositBattleSettlementJade(isWin ? 75 : 12);
    } else if (this.matchMode === 'CAMPAIGN') {
      PlayerProfileService.depositBattleSettlementJade(isWin ? 30 : 10);
    }
    // 若在结算面板新增【返回水墨大营】按钮，回调执行：director.loadScene('Home');

    const stampSf = InkAssetService.getSpriteFrame(isWin ? 'stamp_victory' : 'stamp_defeat');
    const stampTargetSprite = this.resolveSettlementStampSprite();
    if (stampSf && stampTargetSprite) {
      stampTargetSprite.node.active = true;
      stampTargetSprite.spriteFrame = stampSf;
      const stampNode = stampTargetSprite.node;
      Tween.stopAllByTarget(stampNode);
      stampNode.setScale(2.25, 2.25, 1);
      tween(stampNode).to(0.18, { scale: new Vec3(1, 1, 1) }, { easing: 'backOut' }).start();
      if (this.settlementStampLabel) {
        this.settlementStampLabel.node.active = false;
      }
    } else if (this.settlementStampLabel) {
      this.settlementStampLabel.node.active = true;
      this.settlementStampLabel.string = isWin ? '大捷' : '惜败';
      this.settlementStampLabel.color = isWin
        ? new Color(196, 36, 24, 255)
        : new Color(72, 72, 72, 255);
      const stampNode = this.settlementStampLabel.node;
      Tween.stopAllByTarget(stampNode);
      stampNode.setScale(2.1, 2.1, 1);
      tween(stampNode).to(0.18, { scale: new Vec3(1, 1, 1) }, { easing: 'backOut' }).start();
    }

    if (this.settlementPopupNode) {
      this.settlementPopupNode.active = true;
    }
  }

  private refreshHeaderHud(): void {
    if (!this.battleSim || !this.waveStatusLabel) return;
    if (this.tutorialStep !== TutorialStep.INACTIVE && this.tutorialStep !== TutorialStep.COMPLETED) {
      this.waveStatusLabel.string = '第 1 波 · 拆字破阵';
      return;
    }
    const sec = Math.max(0, Math.ceil(this.battleSim.phaseTimerMs / 1000));
    const phaseText =
      this.battleSim.phase === MatchPhase.PREP
        ? `备战拆字 ${sec}秒`
        : this.battleSim.phase === MatchPhase.COMBAT
        ? `水墨交锋 ${sec}秒`
        : this.battleSim.phase === MatchPhase.RESCUE_FREEZE
        ? '将印濒危'
        : '战局已定';
    this.waveStatusLabel.string = `第 ${this.battleSim.currentWave}/${this.battleSim.spec.maxWaves} 波 · ${phaseText}`;
  }

  private refreshCommanderHud(): void {
    if (!this.battleSim) return;
    const s0 = this.battleSim.sides[0];
    const s1 = this.battleSim.sides[1];

    if (this.allyHpLabel) {
      this.allyHpLabel.string = `将印 ${Math.ceil(s0.commanderHp)}/${s0.maxCommanderHp}`;
    }
    if (this.enemyHpLabel) {
      this.enemyHpLabel.string = `敌印 ${Math.ceil(s1.commanderHp)}/${s1.maxCommanderHp}`;
    }
    if (this.allyHpBar) {
      this.allyHpBar.progress = Math.max(0, s0.commanderHp / s0.maxCommanderHp);
    }
    if (this.enemyHpBar) {
      this.enemyHpBar.progress = Math.max(0, s1.commanderHp / s1.maxCommanderHp);
    }
  }

  // ==========================================================================
  // 15 秒零文字动态虚线与光标引导绘制
  // ==========================================================================

  private ensureGuideCanvas(): void {
    const host = this.overlayGuideLayer ?? this.node;
    if (!host.getComponent(UITransform)) {
      host.addComponent(UITransform);
    }

    const gNode = new Node('TutorialGuideGraphics');
    gNode.addComponent(UITransform);
    this.guideGraphics = gNode.addComponent(Graphics);
    host.addChild(gNode);

    const ptr = new Node('TutorialBrushPointer');
    ptr.addComponent(UITransform);
    const ptrGraphics = ptr.addComponent(Graphics);
    // 绘制朱砂笔锋圆点光标，免除外部手指贴图依赖
    ptrGraphics.fillColor = new Color(214, 48, 30, 235);
    ptrGraphics.circle(0, 0, 14);
    ptrGraphics.fill();
    ptrGraphics.strokeColor = new Color(255, 244, 214, 255);
    ptrGraphics.lineWidth = 3;
    ptrGraphics.circle(0, 0, 18);
    ptrGraphics.stroke();
    ptr.active = false;
    host.addChild(ptr);
    this.guidePointerNode = ptr;
  }

  private renderTutorialGuideArc(dt: number): void {
    if (!this.guideGraphics || !this.guidePointerNode) return;
    const host = this.guideGraphics.node.parent;
    const hostTrans = host?.getComponent(UITransform);
    if (!hostTrans) return;

    const endpoints = this.resolveTutorialEndpoints();
    if (!endpoints) {
      this.clearGuideVisuals();
      return;
    }

    const startLocal = hostTrans.convertToNodeSpaceAR(endpoints.fromWorld, new Vec3());
    const endLocal = hostTrans.convertToNodeSpaceAR(endpoints.toWorld, new Vec3());
    const ctrl = new Vec2(
      (startLocal.x + endLocal.x) * 0.5,
      Math.max(startLocal.y, endLocal.y) + 95
    );

    const g = this.guideGraphics;
    g.clear();
    g.strokeColor = new Color(206, 52, 32, 210);
    g.lineWidth = 5;

    // 采样二阶贝塞尔分段绘制朱砂虚线引导轨
    const segments = 18;
    for (let i = 0; i < segments; i += 2) {
      const t0 = i / segments;
      const t1 = (i + 1) / segments;
      const p0 = this.evalQuadBezier(startLocal.x, startLocal.y, ctrl.x, ctrl.y, endLocal.x, endLocal.y, t0);
      const p1 = this.evalQuadBezier(startLocal.x, startLocal.y, ctrl.x, ctrl.y, endLocal.x, endLocal.y, t1);
      g.moveTo(p0.x, p0.y);
      g.lineTo(p1.x, p1.y);
    }
    g.stroke();

    // 循环滑动光标沿曲线从源字块滑向目标点
    this.guideAnimPhase = (this.guideAnimPhase + dt * 0.95) % 1.0;
    const cur = this.evalQuadBezier(
      startLocal.x,
      startLocal.y,
      ctrl.x,
      ctrl.y,
      endLocal.x,
      endLocal.y,
      this.guideAnimPhase
    );
    this.guidePointerNode.active = true;
    this.guidePointerNode.setPosition(cur.x, cur.y, 0);
  }

  private resolveTutorialEndpoints(): { fromWorld: Vec3; toWorld: Vec3 } | null {
    if (!this.boardLayer) return null;
    const boardTrans = this.boardLayer.getComponent(UITransform);
    if (!boardTrans) return null;

    const findBenchTile = (id: string, skipTile?: InkTileNode): InkTileNode | undefined =>
      this.benchTiles.find((t) => t.wordId === id && t !== skipTile);

    if (this.tutorialStep === TutorialStep.MERGE_FIRE_TO_YAN) {
      const a = findBenchTile('火');
      const b = findBenchTile('火', a);
      if (a && b) return { fromWorld: a.node.worldPosition, toWorld: b.node.worldPosition };
    } else if (this.tutorialStep === TutorialStep.DEPLOY_YAN_TO_BOARD) {
      const yan = findBenchTile('炎');
      if (yan) {
        const dropWorld = boardTrans.convertToWorldSpaceAR(this.boardToLocalPos(1, 2.0), new Vec3());
        return { fromWorld: yan.node.worldPosition, toWorld: dropWorld };
      }
    } else if (this.tutorialStep === TutorialStep.MERGE_WOOD_TO_LIN) {
      const a = findBenchTile('木');
      const b = findBenchTile('木', a);
      if (a && b) return { fromWorld: a.node.worldPosition, toWorld: b.node.worldPosition };
    } else if (this.tutorialStep === TutorialStep.MERGE_FIRE_LIN_TO_FEN) {
      const fire = findBenchTile('火');
      const lin = findBenchTile('林');
      if (fire && lin) return { fromWorld: fire.node.worldPosition, toWorld: lin.node.worldPosition };
    } else if (this.tutorialStep === TutorialStep.DEPLOY_FEN_DETONATE) {
      const fen = findBenchTile('焚');
      if (fen) {
        const dropWorld = boardTrans.convertToWorldSpaceAR(this.boardToLocalPos(1, 2.25), new Vec3());
        return { fromWorld: fen.node.worldPosition, toWorld: dropWorld };
      }
    }
    return null;
  }

  private evalQuadBezier(
    x0: number,
    y0: number,
    cx: number,
    cy: number,
    x1: number,
    y1: number,
    t: number
  ): Vec2 {
    const inv = 1 - t;
    return new Vec2(
      inv * inv * x0 + 2 * inv * t * cx + t * t * x1,
      inv * inv * y0 + 2 * inv * t * cy + t * t * y1
    );
  }

  private clearGuideVisuals(): void {
    this.guideGraphics?.clear();
    if (this.guidePointerNode) this.guidePointerNode.active = false;
  }

  // ==========================================================================
  // 宣纸棋盘程序化网格底图、激励广告调用与清理工具
  // ==========================================================================

  private cacheBoardDimensions(): void {
    const trans = this.boardLayer?.getComponent(UITransform);
    if (trans && trans.width > 100 && trans.height > 100) {
      this.boardWidth = trans.width;
      this.boardHeight = trans.height;
    }
  }

  /**
   * 切换深色/浅色主题（同步更新卷轴明暗、半场阵营微光、棋盘网格线与场上全部单位血条对比度）
   */
  public applyThemeMode(mode: InkThemeMode): void {
    this.themeMode = mode;
    const isDark = mode === 'dark';
    const bgNode = this.battleBgSprite?.node ?? this.node.getChildByName('BattleScrollBackdrop');
    const bgSp = bgNode?.getComponent(Sprite);
    if (bgSp) {
      bgSp.color = isDark ? new Color(108, 118, 134, 255) : Color.WHITE;
    }
    this.drawProceduralBoardGrid();
    for (const uv of this.boardUnits.values()) {
      this.redrawUnitHpBar(uv);
    }
  }

  /**
   * 在 boardLayer 底层自动绘制水墨 3×5 暗格线与楚河汉界中线
   */
  private drawProceduralBoardGrid(): void {
    if (!this.boardLayer) return;
    let gridNode = this.boardLayer.getChildByName('InkBoardGrid');
    if (!gridNode) {
      gridNode = new Node('InkBoardGrid');
      gridNode.addComponent(UITransform);
      this.gridBackgroundGraphics = gridNode.addComponent(Graphics);
      this.boardLayer.insertChild(gridNode, 0);
    }

    const g = this.gridBackgroundGraphics;
    if (!g) return;
    g.clear();

    const halfW = this.boardWidth * 0.5;
    const halfH = this.boardHeight * 0.5;
    const cols = this.db?.boardSpec.cols ?? 3;
    const rows = this.db?.boardSpec.rows ?? 5;
    const isDark = this.themeMode === 'dark';

    // 宣纸底色块（若已挂载 9:16 水墨卷轴背景则改为透明轻框，让重彩山水卷轴自然透出）
    if (!this.hasBattleScrollBackdrop) {
      g.fillColor = isDark ? new Color(24, 28, 34, 255) : new Color(244, 239, 226, 255);
      g.roundRect(-halfW, -halfH, this.boardWidth, this.boardHeight, 8);
      g.fill();
    }

    // 敌我半场阵营微光（上敌赤墨 / 下我青玉）
    g.fillColor = isDark ? new Color(255, 86, 68, 22) : new Color(194, 46, 31, 14);
    g.rect(-halfW, 0, this.boardWidth, halfH);
    g.fill();
    g.fillColor = isDark ? new Color(72, 224, 164, 18) : new Color(38, 125, 87, 14);
    g.rect(-halfW, -halfH, this.boardWidth, halfH);
    g.fill();

    // 3×5 浅墨内框线
    g.strokeColor = isDark
      ? new Color(232, 206, 152, 54)
      : new Color(85, 78, 70, this.hasBattleScrollBackdrop ? 52 : 75);
    g.lineWidth = 2;
    for (let c = 0; c <= cols; c++) {
      const x = -halfW + (this.boardWidth / cols) * c;
      g.moveTo(x, -halfH);
      g.lineTo(x, halfH);
    }
    for (let r = 0; r <= rows; r++) {
      const y = -halfH + (this.boardHeight / rows) * r;
      g.moveTo(-halfW, y);
      g.lineTo(halfW, y);
    }
    g.stroke();

    // 中央 y = 2.5（localY = 0）朱砂/鎏金楚河汉界分界线
    g.strokeColor = isDark
      ? new Color(240, 188, 86, 155)
      : new Color(186, 48, 34, this.hasBattleScrollBackdrop ? 95 : 120);
    g.lineWidth = 3;
    g.moveTo(-halfW + 12, 0);
    g.lineTo(halfW - 12, 0);
    g.stroke();
  }

  // ==========================================================================
  // 水墨资产加载、场景贴图换肤与青铜镇纸砸屏演出
  // ==========================================================================

  private async loadAndApplyBattleAssets(): Promise<void> {
    await InkAssetService.preloadMainBundle();
    if (!this.isValid) return;

    this.applyBattleVisualSkins();

    // 刷新场上与砚台现有字块的透明牌底框贴图
    for (const tile of this.benchTiles) {
      tile.refreshArtSkin();
    }
    for (const uv of this.boardUnits.values()) {
      uv.tile.refreshArtSkin();
    }

    // 首包就绪后，后台静默预热远程高阶特效与 14 句国风吟诵配音
    void InkAssetService.preloadRemoteBundle();
  }

  private applyBattleVisualSkins(): void {
    const scrollSf =
      InkAssetService.getSpriteFrame('bg_battle_scroll') ??
      InkAssetService.getSpriteFrame('bg_xuan_paper_tile');
    if (scrollSf) {
      const isTiled = !InkAssetService.getSpriteFrame('bg_battle_scroll');
      if (this.battleBgSprite) {
        InkAssetService.applySpriteToNode(this.battleBgSprite.node, scrollSf, { tiled: isTiled });
      } else {
        let bgNode = this.node.getChildByName('BattleScrollBackdrop');
        if (!bgNode) {
          bgNode = new Node('BattleScrollBackdrop');
          const canvasTrans = this.node.getComponent(UITransform);
          bgNode
            .addComponent(UITransform)
            .setContentSize(canvasTrans?.width || 720, canvasTrans?.height || 1280);
          this.node.insertChild(bgNode, 0);
        }
        InkAssetService.applySpriteToNode(bgNode, scrollSf, { tiled: isTiled });
      }
      this.hasBattleScrollBackdrop = true;
      this.drawProceduralBoardGrid();
    }

    const benchSf = InkAssetService.getSpriteFrame('ui_inkstone_bench');
    if (benchSf) {
      if (this.benchBgSprite) {
        InkAssetService.applySpriteToNode(this.benchBgSprite.node, benchSf);
      } else if (this.benchLayer) {
        let benchBg = this.benchLayer.getChildByName('InkstoneBenchBackdrop');
        if (!benchBg) {
          benchBg = new Node('InkstoneBenchBackdrop');
          const bt = this.benchLayer.getComponent(UITransform);
          benchBg.addComponent(UITransform).setContentSize(bt?.width || 690, Math.max(bt?.height || 120, 148));
          this.benchLayer.insertChild(benchBg, 0);
        }
        InkAssetService.applySpriteToNode(benchBg, benchSf);
      }
    }

    if (this.drawInkBtnSprite) {
      InkAssetService.applySpriteToNode(
        this.drawInkBtnSprite.node,
        InkAssetService.getSpriteFrame('ui_ink_pool_btn')
      );
    }
    if (this.omniInkBtnSprite) {
      InkAssetService.applySpriteToNode(
        this.omniInkBtnSprite.node,
        InkAssetService.getSpriteFrame('ui_omni_ink_drop')
      );
    }
    if (this.allySealSprite) {
      InkAssetService.applySpriteToNode(
        this.allySealSprite.node,
        InkAssetService.getSpriteFrame('ui_commander_seal_ally')
      );
    }
    if (this.enemySealSprite) {
      InkAssetService.applySpriteToNode(
        this.enemySealSprite.node,
        InkAssetService.getSpriteFrame('ui_commander_seal_enemy')
      );
    }
    if (this.paperweightPropSprite) {
      InkAssetService.applySpriteToNode(
        this.paperweightPropSprite.node,
        InkAssetService.getSpriteFrame('prop_bronze_paperweight')
      );
    }
  }

  private boardCoordToWorldPos(col: number, logicalY: number): Vec3 | null {
    if (!this.boardLayer) return null;
    const boardTrans = this.boardLayer.getComponent(UITransform);
    if (!boardTrans) return null;
    return boardTrans.convertToWorldSpaceAR(this.boardToLocalPos(col, logicalY), new Vec3());
  }

  private resolveSettlementStampSprite(): Sprite | null {
    if (this.settlementStampSprite) return this.settlementStampSprite;
    if (!this.settlementStampLabel || !this.settlementStampLabel.node.parent) return null;

    const parent = this.settlementStampLabel.node.parent;
    let stampNode = parent.getChildByName('SettlementSealArt');
    if (!stampNode) {
      stampNode = new Node('SettlementSealArt');
      stampNode.addComponent(UITransform).setContentSize(240, 240);
      stampNode.setPosition(this.settlementStampLabel.node.getPosition(new Vec3()));
      parent.addChild(stampNode);
    }
    const sp = stampNode.getComponent(Sprite) ?? stampNode.addComponent(Sprite);
    sp.sizeMode = Sprite.SizeMode.CUSTOM;
    sp.type = Sprite.Type.SIMPLE;
    sp.trim = false;
    this.settlementStampSprite = sp;
    return sp;
  }

  /** 【镇纸护印】触发时让青铜龙纹镇纸自屏顶重重砸落楚河汉界并渐隐 */
  private playBronzePaperweightDropAnim(): void {
    const sf = InkAssetService.getSpriteFrame('prop_bronze_paperweight');
    const host = this.overlayGuideLayer ?? this.boardLayer;
    if (!sf || !host) return;

    const propNode = new Node('BronzePaperweightSlam');
    propNode.addComponent(UITransform).setContentSize(520, 195);
    const op = propNode.addComponent(UIOpacity);
    op.opacity = 255;
    InkAssetService.applySpriteToNode(propNode, sf);

    host.addChild(propNode);
    propNode.setPosition(0, 420, 0);
    propNode.setScale(1.32, 1.32, 1);

    tween(propNode)
      .to(0.14, { position: new Vec3(0, 0, 0), scale: new Vec3(0.95, 0.95, 1) }, { easing: 'quadIn' })
      .to(0.12, { scale: new Vec3(1.04, 1.04, 1) }, { easing: 'backOut' })
      .delay(0.45)
      .call(() => {
        tween(op)
          .to(0.28, { opacity: 0 }, { easing: 'quadOut' })
          .call(() => {
            if (propNode.isValid) propNode.destroy();
          })
          .start();
      })
      .start();
  }

  private async requestRewardedAd(placement: AdPlacement): Promise<boolean> {
    if (this.isAdRequestBusy) return false;
    this.isAdRequestBusy = true;
    try {
      if (BattleSceneController.adProvider) {
        return await BattleSceneController.adProvider(placement);
      }
      // 未注入微信/抖音 AdService 时的开发态模拟延迟（0.35s 后默认发奖方便联调）
      await new Promise<void>((resolve) => setTimeout(resolve, 350));
      return true;
    } catch (err) {
      console.warn(`[BattleSceneController] 激励视频调用异常 (${placement}):`, err);
      return false;
    } finally {
      this.isAdRequestBusy = false;
    }
  }

  private clearCurrentMatchViews(): void {
    for (const t of this.benchTiles) {
      this.recycleTileNode(t);
    }
    this.benchTiles.length = 0;

    for (const uv of this.boardUnits.values()) {
      this.recycleTileNode(uv.tile);
    }
    this.boardUnits.clear();

    if (this.rescuePopupNode) this.rescuePopupNode.active = false;
    if (this.settlementPopupNode) this.settlementPopupNode.active = false;
  }
}
