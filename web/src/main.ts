// web/src/main.ts
import {
  BattleSim,
  DirectorMode,
  MatchPhase,
  OMNI_WORD_ID,
  RecipeEntry,
  SimEvent,
  SimEventType,
  UnitSlot,
  WordConfig,
  WordsDatabase,
} from '../../assets/scripts/core/BattleSim';
import rawWordsDb from '../../assets/main_bundle/configs/words.json';
import { WebInkSoundEngine } from './sound';
import {
  resolveWebVfxForWord,
  WEB_VFX_SHEETS,
  WebAssetPreloader,
  WebVfxKey,
} from './assets';
import {
  ArenaFormationPayload,
  BattleMatchKind,
  computeUtf8ByteLength,
  describeWordTacticalDetail,
  getArchetypeRoleBadge,
  getWordArenaInkCost,
  WebProfileService,
} from './profile';

const WORDS_DB = rawWordsDb as unknown as WordsDatabase;
const STORAGE_THEME_KEY = 'ink_word_duel_theme_v1';

type ThemeMode = 'light' | 'dark';
type FloatKind = 'enemy_dmg' | 'ally_dmg' | 'heal' | 'commander';

enum TutorialStep {
  INACTIVE = 0,
  MERGE_FIRE_TO_YAN = 1,
  DEPLOY_YAN_TO_BOARD = 2,
  WAIT_WAVE1_CLEAR = 3,
  MERGE_WOOD_TO_LIN = 4,
  MERGE_FIRE_LIN_TO_FEN = 5,
  DEPLOY_FEN_DETONATE = 6,
  COMPLETED = 7,
}

interface UnitAnimState {
  uid: number;
  renderX: number;
  renderY: number;
  strikeTimeSec: number;
  strikeDir: 1 | -1;
  hitFlashSec: number;
  spawnPopSec: number;
}

interface InkParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  life: number;
  maxLife: number;
  cinnabar: boolean;
}

interface FloatingNum {
  x: number;
  y: number;
  text: string;
  kind: FloatKind;
  life: number;
  maxLife: number;
  big: boolean;
}

interface RadicalShard {
  char: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  vAngle: number;
  life: number;
  maxLife: number;
}

interface PaperStain {
  char: string;
  x: number;
  y: number;
  angle: number;
}

interface SpellFxRing {
  x: number;
  y: number;
  maxR: number;
  color: string;
  life: number;
  maxLife: number;
  colHighlight?: number;
}

interface ActiveSpriteVfx {
  key: WebVfxKey;
  x: number;
  y: number;
  scale: number;
  rotationRad: number;
  elapsedSec: number;
}

interface DragState {
  pointerId: number;
  slotIndex: number;
  wordId: string;
  startX: number;
  startY: number;
  curX: number;
  curY: number;
  maxMovePx: number;
  ghostEl: HTMLDivElement;
  hoveredBenchSlot: number | null;
  hoveredBoardCol: number | null;
  hoveredBoardY: number | null;
}

const GLOBAL_SPELL_KEYS = new Set<string>([
  'METEOR_ALL',
  'DISPEL_WEAKEN_ALL',
  'TEAM_SHIELD',
  'FRENZY_ALL',
  'CLEANSE_TEAM_HEAL',
  'MINI_RALLY',
  'DOUBLE_NEXT_DEPLOY',
  'SOUL_RESURRECT',
]);

const AOE_CIRCLE_SPELL_KEYS = new Set<string>([
  'DETONATE_WOOD',
  'EXECUTE_GREATSWORD',
  'ROOT_AOE',
  'POISON_SWAMP',
]);

class InkWordDuelWebApp {
  private readonly sound = new WebInkSoundEngine();
  private readonly assets = new WebAssetPreloader();
  private readonly baseWordMap = new Map<string, WordConfig>();
  private readonly recipeByResult = new Map<string, RecipeEntry>();
  private sim!: BattleSim;

  // Screen & outer-loop DOM references
  private readonly stageEl = document.getElementById('game-stage') as HTMLElement;
  private readonly homeScreenEl = document.getElementById('home-screen') as HTMLElement;
  private readonly battleScreenEl = document.getElementById('battle-screen') as HTMLElement;
  private readonly codexPanelEl = document.getElementById('codex-panel') as HTMLElement;
  private readonly arenaPanelEl = document.getElementById('arena-panel') as HTMLElement;
  private readonly globalToastEl = document.getElementById('global-toast') as HTMLElement;

  // Home HUD elements
  private readonly homeRankBadgeEl = document.getElementById('home-rank-badge') as HTMLElement;
  private readonly homeStageTextEl = document.getElementById('home-stage-text') as HTMLElement;
  private readonly homeJadeCountEl = document.getElementById('home-jade-count') as HTMLElement;
  private readonly homeActiveMultEl = document.getElementById('home-active-mult') as HTMLElement;
  private readonly homeJadeBannerEl = document.getElementById('home-jade-banner') as HTMLElement;
  private readonly homeClaimTitleEl = document.getElementById('home-claim-title') as HTMLElement;
  private readonly homeClaimAmountEl = document.getElementById('home-claim-amount') as HTMLElement;
  private readonly btnClaimAdMainEl = document.getElementById('btn-claim-ad-main') as HTMLElement;
  private readonly btnClaimAdSubEl = document.getElementById('btn-claim-ad-sub') as HTMLElement;
  private readonly homeCampaignSubEl = document.getElementById('home-campaign-sub') as HTMLElement;
  private readonly homeArenaSubEl = document.getElementById('home-arena-sub') as HTMLElement;
  private readonly homeCodexProgressEl = document.getElementById('home-codex-progress') as HTMLElement;
  private readonly homeCodexReddotEl = document.getElementById('home-codex-reddot') as HTMLElement;
  private readonly homeThemeBtn = document.getElementById('btn-home-theme') as HTMLButtonElement;
  private readonly homeMuteBtn = document.getElementById('btn-home-mute') as HTMLButtonElement;

  // Codex elements
  private readonly codexHeaderSubEl = document.getElementById('codex-header-sub') as HTMLElement;
  private readonly codexJadeCountEl = document.getElementById('codex-jade-count') as HTMLElement;
  private readonly codexRootsStripEl = document.getElementById('codex-roots-strip') as HTMLElement;
  private readonly codexGridEl = document.getElementById('codex-grid') as HTMLElement;
  private readonly codexDetailSealEl = document.getElementById('codex-detail-seal') as HTMLElement;
  private readonly codexDetailNameEl = document.getElementById('codex-detail-name') as HTMLElement;
  private readonly codexDetailRoleEl = document.getElementById('codex-detail-role') as HTMLElement;
  private readonly codexDetailRecipeEl = document.getElementById('codex-detail-recipe') as HTMLElement;
  private readonly codexDetailStatsEl = document.getElementById('codex-detail-stats') as HTMLElement;
  private readonly codexDetailDescEl = document.getElementById('codex-detail-desc') as HTMLElement;
  private readonly btnCodexRubbingEl = document.getElementById('btn-codex-rubbing') as HTMLButtonElement;
  private readonly btnCodexUpgradeEl = document.getElementById('btn-codex-upgrade') as HTMLButtonElement;
  private readonly btnCodexUpgradeTextEl = document.getElementById('btn-codex-upgrade-text') as HTMLElement;

  // Arena elements
  private readonly arenaBudgetTextEl = document.getElementById('arena-budget-text') as HTMLElement;
  private readonly arenaPickedHintEl = document.getElementById('arena-picked-hint') as HTMLElement;
  private readonly arenaGridEl = document.getElementById('arena-grid') as HTMLElement;
  private readonly arenaPaletteEl = document.getElementById('arena-palette') as HTMLElement;
  private readonly arenaChallengeModalEl = document.getElementById('arena-challenge-modal') as HTMLElement;
  private readonly arenaChallengeTitleEl = document.getElementById('arena-challenge-title') as HTMLElement;
  private readonly arenaChallengeDescEl = document.getElementById('arena-challenge-desc') as HTMLElement;

  // Battle DOM references
  private readonly shakeRootEl = document.getElementById('shake-root') as HTMLElement;
  private readonly canvas = document.getElementById('battle-canvas') as HTMLCanvasElement;
  private readonly ctx = this.canvas.getContext('2d')!;
  private readonly benchTrayEl = document.getElementById('bench-tray') as HTMLElement;
  private readonly dragGhostLayerEl = document.getElementById('drag-ghost-layer') as HTMLElement;
  private readonly spellBannerLayerEl = document.getElementById('spell-banner-layer') as HTMLElement;
  private readonly paperweightSlamLayerEl = document.getElementById('paperweight-slam-layer') as HTMLElement;
  private readonly tileInspectBarEl = document.getElementById('tile-inspect-bar') as HTMLElement;

  private readonly omniChoiceBackdropEl = document.getElementById('omni-choice-backdrop') as HTMLElement;
  private readonly omniChoicePopoverEl = document.getElementById('omni-choice-popover') as HTMLElement;
  private readonly omniChoiceTitleEl = document.getElementById('omni-choice-title') as HTMLElement;
  private readonly omniChoiceListEl = document.getElementById('omni-choice-list') as HTMLElement;
  private readonly recipeQuickSheetEl = document.getElementById('recipe-quick-sheet') as HTMLElement;
  private readonly playerRecipeListEl = document.getElementById('player-recipe-list') as HTMLElement;

  private readonly stageTitleEl = document.getElementById('stage-title') as HTMLElement;
  private readonly enemyHpTextEl = document.getElementById('enemy-hp-text') as HTMLElement;
  private readonly enemyHpFillEl = document.getElementById('enemy-hp-fill') as HTMLElement;
  private readonly allyHpTextEl = document.getElementById('ally-hp-text') as HTMLElement;
  private readonly allyHpFillEl = document.getElementById('ally-hp-fill') as HTMLElement;
  private readonly waveStatusEl = document.getElementById('wave-status') as HTMLElement;
  private readonly forecastPillEl = document.getElementById('forecast-pill') as HTMLElement;
  private readonly inkCountEl = document.getElementById('ink-count') as HTMLElement;
  private readonly doubleBadgeEl = document.getElementById('double-badge') as HTMLElement;
  private readonly guideBannerEl = document.getElementById('guide-banner') as HTMLElement;
  private readonly guideTextEl = document.getElementById('guide-text') as HTMLElement;
  private readonly skipTutBtn = document.getElementById('btn-skip-tut') as HTMLButtonElement;
  private readonly guidePathEl = document.getElementById('guide-path') as unknown as SVGPathElement;
  private readonly guideDotEl = document.getElementById('guide-dot') as unknown as SVGCircleElement;

  private readonly drawBtn = document.getElementById('btn-draw') as HTMLButtonElement;
  private readonly skipPrepBtn = document.getElementById('btn-skip-prep') as HTMLButtonElement;
  private readonly adOmniBtn = document.getElementById('btn-ad-omni') as HTMLButtonElement;
  private readonly adOmniSubEl = document.getElementById('btn-ad-omni-sub') as HTMLElement;
  private readonly adExpandBtn = document.getElementById('btn-ad-expand') as HTMLButtonElement;
  private readonly themeBtn = document.getElementById('btn-theme') as HTMLButtonElement;
  private readonly muteBtn = document.getElementById('btn-mute') as HTMLButtonElement;

  private readonly rescueModalEl = document.getElementById('rescue-modal') as HTMLElement;
  private readonly settleModalEl = document.getElementById('settlement-modal') as HTMLElement;
  private readonly settleStampEl = document.getElementById('settle-stamp') as HTMLElement;
  private readonly settleSubtitleEl = document.getElementById('settle-subtitle') as HTMLElement;
  private readonly settleJadeRewardEl = document.getElementById('settle-jade-reward') as HTMLElement;
  private readonly settleStatsEl = document.getElementById('settle-stats') as HTMLElement;
  private readonly nextLabelEl = document.getElementById('btn-next-label') as HTMLElement;
  private readonly replayBtnEl = document.getElementById('btn-replay-match') as HTMLButtonElement;

  private readonly debugDrawerEl = document.getElementById('debug-drawer') as HTMLElement;
  private readonly debugWordSelect = document.getElementById('debug-word-select') as HTMLSelectElement;
  private readonly debugSpeedBtn = document.getElementById('btn-debug-speed') as HTMLButtonElement;
  private readonly debugRecipeListEl = document.getElementById('debug-recipe-list') as HTMLElement;

  // Game & outer-loop state
  private activeScreen: 'HOME' | 'BATTLE' = 'BATTLE';
  private matchKind: BattleMatchKind = 'CAMPAIGN';
  private activeArenaChallenge: ArenaFormationPayload | null = null;
  private incomingFriendArena: ArenaFormationPayload | null = null;
  private selectedCodexWordId = '炎';
  private arenaDraftCells: Array<string | null> = [null, null, null, null, null, null];
  private selectedArenaPaletteWord = '林';

  private themeMode: ThemeMode = 'light';
  private currentStage = 1;
  private tutorialStep: TutorialStep = TutorialStep.INACTIVE;
  private tutorialPaused = false;
  private tutorialWave1Timer = 0;
  private speedMult = 1;
  private mergeCountThisMatch = 0;
  private deployCountThisMatch = 0;
  private settlementShown = false;
  private pendingTutorialSettleTimer: number | null = null;
  private inspectHideTimer: number | null = null;
  private toastHideTimer: number | null = null;

  // Canvas geometry
  private canvasW = 380;
  private canvasH = 440;
  private dpr = 1;

  // Juice & animation state
  private hitstopEndMs = 0;
  private shakeRemainSec = 0;
  private shakeDurationSec = 0.1;
  private shakeAmpPx = 0;
  private comboCount = 0;
  private lastComboMs = 0;
  private lastFrameMs = performance.now();
  private totalTimeSec = 0;
  private stampHighlightSlot: number | null = null;

  private readonly unitAnims = new Map<number, UnitAnimState>();
  private readonly particles: InkParticle[] = [];
  private readonly floats: FloatingNum[] = [];
  private readonly shards: RadicalShard[] = [];
  private readonly paperStains: PaperStain[] = [];
  private readonly spellRings: SpellFxRing[] = [];
  private readonly activeVfx: ActiveSpriteVfx[] = [];
  private readonly MAX_PAPER_STAINS = 48;

  private drag: DragState | null = null;

  constructor() {
    for (const w of WORDS_DB.roots) this.baseWordMap.set(w.id, w);
    for (const w of WORDS_DB.synthesized) this.baseWordMap.set(w.id, w);
    for (const r of WORDS_DB.recipes) this.recipeByResult.set(r.resultId, r);

    this.initTheme();
    this.initCanvasSize();
    this.bindUiEvents();
    this.populateDebugAndPlayerRecipes();
    this.loadSavedDefenseToArenaDraft();

    this.currentStage = WebProfileService.getCurrentStage();

    // 初始化一个保底 BattleSim 实例确保画布与 HUD 随时安全可用
    this.sim = new BattleSim(WORDS_DB, {
      seed: 2027001,
      side0Mode: 'MANUAL_PLAYER',
      side1Mode: 'STAGE1_EASY_AI',
      enableRescueFreeze: false,
    });
    this.sim.drainEvents(() => {});

    const incomingArena = this.detectIncomingArenaFromUrl();
    if (incomingArena) {
      this.showHomeScreen();
      this.presentIncomingArenaModal(incomingArena);
    } else if (!WebProfileService.isTutorialDone()) {
      this.startTutorialMatch();
    } else {
      this.showHomeScreen();
    }

    window.addEventListener('resize', () => this.initCanvasSize());
    requestAnimationFrame((ts) => this.frameLoop(ts));
  }

  // ==========================================================================
  // 0. 水墨大营首页、《千字兵谱》与【设擂斗字】外围完整循环
  // ==========================================================================

  public showHomeScreen(): void {
    this.resetVisualState();
    this.activeScreen = 'HOME';
    this.codexPanelEl.classList.add('hidden');
    this.arenaPanelEl.classList.add('hidden');
    this.homeScreenEl.classList.remove('hidden');
    this.refreshHomeView();
  }

  private enterBattleScreen(): void {
    this.activeScreen = 'BATTLE';
    this.homeScreenEl.classList.add('hidden');
    this.codexPanelEl.classList.add('hidden');
    this.arenaPanelEl.classList.add('hidden');
    this.arenaChallengeModalEl.classList.add('hidden');
    this.initCanvasSize();
    requestAnimationFrame(() => this.initCanvasSize());
  }

  private refreshHomeView(): void {
    const profile = WebProfileService.getProfile();
    const stage = WebProfileService.getCurrentStage();
    this.currentStage = stage;
    const rank = WebProfileService.resolveScholarRankTitle(stage);
    const activeDays = WebProfileService.getActiveDaysCount();
    const mult = WebProfileService.getDynamicAdMultiplier();
    const unlocked = WebProfileService.syncAndGetUnlockedSynthesized(WORDS_DB);
    const unclaimedCount = WebProfileService.getUnclaimedRubbingCount(WORDS_DB);
    const upgradedCount = WebProfileService.getTotalUpgradedWordCount();

    this.homeRankBadgeEl.textContent = rank;
    this.homeStageTextEl.textContent = `第 ${stage} 关`;
    this.homeJadeCountEl.textContent = String(profile.inkJade);
    this.homeActiveMultEl.textContent = `活跃第 ${activeDays} 天 · 视频墨玉 ${mult} 倍`;

    const { baseAmount, hasDailyStipend } = WebProfileService.getClaimableJadePool();
    this.homeJadeBannerEl.classList.toggle('hidden', baseAmount <= 0);
    if (baseAmount > 0) {
      this.homeClaimTitleEl.textContent = hasDailyStipend
        ? profile.pendingSettlementJade > 0
          ? '今日翰林俸禄 + 破阵战利品'
          : '今日翰林俸禄待领'
        : '破阵待领战利品墨玉';
      this.homeClaimAmountEl.textContent = `+${baseAmount} 墨玉`;
      this.btnClaimAdMainEl.textContent = `视频领 ${Math.round(baseAmount * mult)} 玉`;
      this.btnClaimAdSubEl.textContent = `${mult}x 动态加成`;
    }

    const modeTag = stage === 1 ? '新手试锋' : stage % 3 === 0 ? '近失劲敌' : '常规墨阵';
    this.homeCampaignSubEl.textContent =
      upgradedCount > 0
        ? `第 ${stage} 阵(${modeTag}) · 已强化 ${upgradedCount} 字`
        : `挑战第 ${stage} 阵 · ${modeTag}`;

    const defWords = profile.savedDefenseUnits.map((u) => u.w).join('·') || '未布阵';
    const defInk = profile.savedDefenseUnits.reduce((acc, u) => {
      const c = this.baseWordMap.get(u.w);
      return acc + (c ? getWordArenaInkCost(c.tier) : 0);
    }, 0);
    this.homeArenaSubEl.textContent = `${defInk}墨守阵：${defWords}`;

    this.homeCodexProgressEl.textContent = `已点亮 ${unlocked.size} / ${WORDS_DB.synthesized.length} 帖 · 升阶强化我军`;
    this.homeCodexReddotEl.textContent = String(unclaimedCount);
    this.homeCodexReddotEl.classList.toggle('hidden', unclaimedCount <= 0);
  }

  private openCodexPanel(): void {
    this.codexPanelEl.classList.remove('hidden');
    this.renderCodexPanel();
  }

  private renderCodexPanel(): void {
    const profile = WebProfileService.getProfile();
    const unlocked = WebProfileService.syncAndGetUnlockedSynthesized(WORDS_DB);
    const total = WORDS_DB.synthesized.length;
    const stage = WebProfileService.getCurrentStage();
    const remainToNext = 3 - ((stage - 1) % 3);

    this.codexJadeCountEl.textContent = String(profile.inkJade);
    this.codexHeaderSubEl.textContent =
      unlocked.size >= total
        ? `《千字兵谱》${total} 帖已尽数点亮！`
        : `已点亮 ${unlocked.size}/${total} 帖（再闯 ${remainToNext} 关或实战合出解锁新帖）`;

    // 顶部 10 母字根速查条（支持点选研习母字根！）
    this.codexRootsStripEl.innerHTML = '';
    for (const rootCfg of WORDS_DB.roots) {
      const lv = WebProfileService.getWordLevel(rootCfg.id);
      const chip = document.createElement('button');
      chip.className = 'root-mini-chip';
      if (this.selectedCodexWordId === rootCfg.id) chip.classList.add('active');
      chip.textContent = lv > 0 ? `${rootCfg.id}+${lv}` : `母·${rootCfg.id}`;
      chip.addEventListener('click', () => {
        this.sound.playUiTapOrBounce(false);
        this.selectedCodexWordId = rootCfg.id;
        this.renderCodexPanel();
      });
      this.codexRootsStripEl.appendChild(chip);
    }

    // 30 合成汉字五列网格
    this.codexGridEl.innerHTML = '';
    for (const w of WORDS_DB.synthesized) {
      const isUnlocked = unlocked.has(w.id);
      const lv = WebProfileService.getWordLevel(w.id);
      const hasDot = isUnlocked && !profile.claimedRubbingRewards.includes(w.id);
      const role = getArchetypeRoleBadge(w.archetype);

      const card = document.createElement('button');
      card.className = `codex-card tier-${w.tier}`;
      if (!isUnlocked) card.classList.add('locked');
      if (this.selectedCodexWordId === w.id) card.classList.add('selected');

      const charEl = document.createElement('span');
      charEl.className = 'codex-card-char';
      charEl.textContent = isUnlocked ? w.id : '？';
      card.appendChild(charEl);

      const subEl = document.createElement('span');
      subEl.className = 'codex-card-sub';
      subEl.textContent = isUnlocked ? (lv > 0 ? `+${lv}阶·${role.short}` : `${role.short}·${w.tagLabel}`) : '未拓印';
      card.appendChild(subEl);

      if (hasDot) {
        const dot = document.createElement('span');
        dot.className = 'codex-card-dot';
        card.appendChild(dot);
      }

      card.addEventListener('click', () => {
        this.sound.playUiTapOrBounce(false);
        this.selectedCodexWordId = w.id;
        this.renderCodexPanel();
      });
      this.codexGridEl.appendChild(card);
    }

    this.renderCodexDetailCard(unlocked);
  }

  private renderCodexDetailCard(unlocked: Set<string>): void {
    const cfg = this.baseWordMap.get(this.selectedCodexWordId);
    if (!cfg) return;
    const profile = WebProfileService.getProfile();
    const isRoot = cfg.tier === 1;
    const isUnlocked = isRoot || unlocked.has(cfg.id);
    const lv = WebProfileService.getWordLevel(cfg.id);
    const mult = 1 + lv * WebProfileService.LEVEL_STAT_GROWTH;
    const role = getArchetypeRoleBadge(cfg.archetype);
    const recipe = this.recipeByResult.get(cfg.id);

    this.codexDetailSealEl.textContent = isUnlocked ? cfg.id : '？';
    this.codexDetailNameEl.textContent = isUnlocked
      ? `【${cfg.id}】${cfg.name}`
      : `【？】未拓印名帖 · ${cfg.tagLabel}`;
    this.codexDetailRoleEl.textContent = `${cfg.tier}阶 · ${role.label}`;
    this.codexDetailRoleEl.classList.toggle('spell', role.isSpell);

    if (isRoot) {
      const followups = WORDS_DB.recipes
        .filter((r) => r.partA === cfg.id || r.partB === cfg.id)
        .map((r) => `${r.partA}+${r.partB}→${r.resultId}`)
        .join('、');
      this.codexDetailRecipeEl.textContent = `基础母字根｜可衍生：${followups}`;
    } else if (isUnlocked && recipe) {
      this.codexDetailRecipeEl.textContent = `合成兵法：${recipe.partA} + ${recipe.partB} → ${cfg.id}`;
    } else if (recipe) {
      const unlockStage = WebProfileService.getMilestoneUnlockStage(WORDS_DB, cfg.id);
      this.codexDetailRecipeEl.textContent = `拆字线索：${recipe.partA} + ？ → ？｜闯过第 ${unlockStage} 关或实战合出点亮`;
    }

    const bonusPct = Math.round(lv * WebProfileService.LEVEL_STAT_GROWTH * 100);
    if (cfg.spawnCount > 0) {
      this.codexDetailStatsEl.textContent = `研习 ${lv}/${WebProfileService.MAX_WORD_LEVEL} 阶(+${bonusPct}%)｜兵×${cfg.spawnCount} · 血 ${Math.round(cfg.hp * mult)} · 攻 ${Math.round(cfg.atk * mult)}`;
    } else {
      this.codexDetailStatsEl.textContent = `研习 ${lv}/${WebProfileService.MAX_WORD_LEVEL} 阶（技能威力 +${bonusPct}%）`;
    }

    this.codexDetailDescEl.textContent = isUnlocked
      ? describeWordTacticalDetail(cfg, lv)
      : '实战中通过 1+1 拆字合出该汉字，即可提前揭晓真容并领取 +35 墨玉拓印礼。';

    const canClaimRubbing = !isRoot && isUnlocked && !profile.claimedRubbingRewards.includes(cfg.id);
    this.btnCodexRubbingEl.classList.toggle('hidden', !canClaimRubbing);

    if (!isUnlocked) {
      this.btnCodexUpgradeEl.disabled = true;
      this.btnCodexUpgradeTextEl.textContent = '点亮名帖后可研习';
    } else if (lv >= WebProfileService.MAX_WORD_LEVEL) {
      this.btnCodexUpgradeEl.disabled = true;
      this.btnCodexUpgradeTextEl.textContent = '已臻化境（满阶）';
    } else {
      const cost = WebProfileService.getUpgradeCost(cfg.id, cfg.tier);
      this.btnCodexUpgradeEl.disabled = profile.inkJade < cost;
      this.btnCodexUpgradeTextEl.textContent = `消耗 ${cost} 墨玉 · 升至 ${lv + 1} 阶`;
    }
  }

  private loadSavedDefenseToArenaDraft(): void {
    this.arenaDraftCells.fill(null);
    const saved = WebProfileService.getProfile().savedDefenseUnits;
    for (const u of saved) {
      const row = u.y >= 3.8 ? 0 : 1;
      const col = Math.max(0, Math.min(2, u.c));
      const idx = row * 3 + col;
      const cfg = this.baseWordMap.get(u.w);
      if (cfg && cfg.spawnCount > 0) {
        this.arenaDraftCells[idx] = cfg.id;
      }
    }
  }

  private openArenaPanel(): void {
    this.loadSavedDefenseToArenaDraft();
    this.arenaPanelEl.classList.remove('hidden');
    this.renderArenaPanel();
  }

  private computeArenaDraftUsage(): { usedInk: number; unitCount: number } {
    let usedInk = 0;
    let unitCount = 0;
    for (const wid of this.arenaDraftCells) {
      if (!wid) continue;
      const cfg = this.baseWordMap.get(wid);
      if (cfg) {
        usedInk += getWordArenaInkCost(cfg.tier);
        unitCount++;
      }
    }
    return { usedInk, unitCount };
  }

  private renderArenaPanel(): void {
    const unlocked = WebProfileService.syncAndGetUnlockedSynthesized(WORDS_DB);
    const { usedInk, unitCount } = this.computeArenaDraftUsage();
    const pickedCfg = this.baseWordMap.get(this.selectedArenaPaletteWord);

    this.arenaBudgetTextEl.textContent = `守擂墨力 ${usedInk} / ${WebProfileService.ARENA_MAX_INK} · 阵位 ${unitCount} / ${WebProfileService.ARENA_MAX_UNITS}`;
    this.arenaPickedHintEl.textContent = pickedCfg
      ? `执子：【${pickedCfg.id} · ${getWordArenaInkCost(pickedCfg.tier)}墨】`
      : '';

    this.arenaGridEl.innerHTML = '';
    for (let idx = 0; idx < 6; idx++) {
      const row = Math.floor(idx / 3);
      const occupant = this.arenaDraftCells[idx];
      const cfg = occupant ? this.baseWordMap.get(occupant) : null;

      const cell = document.createElement('button');
      cell.className = 'arena-cell';
      if (cfg) {
        cell.classList.add('occupied');
        cell.innerHTML = `<span class="arena-cell-char">${cfg.id}</span><span class="arena-cell-cost">${cfg.tagLabel} · ${getWordArenaInkCost(cfg.tier)}墨</span>`;
      } else {
        cell.innerHTML = `<span class="arena-cell-cost">${row === 0 ? '后排阵位' : '前锋阵位'}</span>`;
      }

      cell.addEventListener('click', () => this.toggleArenaCell(idx));
      this.arenaGridEl.appendChild(cell);
    }

    const candidates: WordConfig[] = [];
    for (const w of WORDS_DB.synthesized) {
      if (w.spawnCount > 0 && unlocked.has(w.id)) candidates.push(w);
    }
    for (const r of WORDS_DB.roots) {
      if (r.spawnCount > 0) candidates.push(r);
    }

    this.arenaPaletteEl.innerHTML = '';
    for (const cfg of candidates) {
      const chip = document.createElement('button');
      chip.className = `arena-chip tier-${cfg.tier}`;
      if (cfg.id === this.selectedArenaPaletteWord) chip.classList.add('picked');
      chip.innerHTML = `<span class="arena-chip-char">${cfg.id}</span><span class="arena-chip-meta">${cfg.tagLabel}·${getWordArenaInkCost(cfg.tier)}墨</span>`;
      chip.addEventListener('click', () => {
        this.sound.playUiTapOrBounce(false);
        this.selectedArenaPaletteWord = cfg.id;
        this.renderArenaPanel();
      });
      this.arenaPaletteEl.appendChild(chip);
    }
  }

  private toggleArenaCell(idx: number): void {
    if (this.arenaDraftCells[idx] === this.selectedArenaPaletteWord) {
      this.arenaDraftCells[idx] = null;
      this.sound.playUiTapOrBounce(false);
      this.renderArenaPanel();
      return;
    }

    const nextCfg = this.baseWordMap.get(this.selectedArenaPaletteWord);
    if (!nextCfg || nextCfg.spawnCount <= 0) return;

    const prevId = this.arenaDraftCells[idx];
    const prevCost = prevId ? getWordArenaInkCost(this.baseWordMap.get(prevId)!.tier) : 0;
    const nextCost = getWordArenaInkCost(nextCfg.tier);
    const { usedInk, unitCount } = this.computeArenaDraftUsage();
    const projectedUnits = prevId ? unitCount : unitCount + 1;
    const projectedInk = usedInk - prevCost + nextCost;

    if (projectedUnits > WebProfileService.ARENA_MAX_UNITS) {
      this.sound.playUiTapOrBounce(true);
      this.showGlobalToast('最多只能布放 5 枚守擂汉字（点同名格可卸下）');
      return;
    }
    if (projectedInk > WebProfileService.ARENA_MAX_INK) {
      this.sound.playUiTapOrBounce(true);
      this.showGlobalToast(`超出 30 墨力上限（需 ${projectedInk} 墨）！`);
      return;
    }

    this.arenaDraftCells[idx] = nextCfg.id;
    this.sound.playInkDroplet();
    this.renderArenaPanel();
  }

  private buildDraftArenaUnits(): Array<{ w: string; c: number; y: number }> {
    const list: Array<{ w: string; c: number; y: number }> = [];
    for (let idx = 0; idx < 6; idx++) {
      const wid = this.arenaDraftCells[idx];
      if (!wid) continue;
      list.push({
        w: wid,
        c: idx % 3,
        y: Math.floor(idx / 3) === 0 ? 4.15 : 3.35,
      });
    }
    return list;
  }

  private saveCurrentArenaDraft(): ArenaFormationPayload | null {
    const units = this.buildDraftArenaUnits();
    if (units.length === 0) {
      this.sound.playUiTapOrBounce(true);
      this.showGlobalToast('请至少在棋盘布放 1 枚守擂汉字！');
      return null;
    }
    const profile = WebProfileService.getProfile();
    profile.savedDefenseUnits = units;
    WebProfileService.saveProfile();
    return {
      v: 1,
      n: '墨客擂主',
      s: WebProfileService.getCurrentStage(),
      u: units,
    };
  }

  private async shareCurrentArenaDraft(): Promise<void> {
    const payload = this.saveCurrentArenaDraft();
    if (!payload) return;

    const json = JSON.stringify(payload);
    const bytes = computeUtf8ByteLength(json);
    const shareUrl = `${window.location.origin}${window.location.pathname}?arena=${encodeURIComponent(json)}`;
    const sig = payload.u.map((u) => u.w).join('·');
    const shareText = `我在《一字千军》摆下【${sig}】守擂残阵（${bytes}B），敢来破阵赢 75 墨玉吗？ ${shareUrl}`;

    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(shareUrl);
        this.showGlobalToast(`已保存并复制战书链接（载荷 ${bytes}B < 500B）！`);
      } else {
        this.showGlobalToast(`已保存守擂阵【${sig}】（载荷 ${bytes}B）`);
      }
    } catch {
      console.log('[设擂分享战书]', shareText);
      this.showGlobalToast(`已保存守擂阵【${sig}】（载荷 ${bytes}B）`);
    }
    this.sound.playCinnabarStamp('NORMAL');
    this.refreshHomeView();
  }

  private detectIncomingArenaFromUrl(): ArenaFormationPayload | null {
    if (!window.location.search) return null;
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('arena');
    if (!raw) return null;
    return WebProfileService.parseAndValidateArenaQuery(raw, WORDS_DB);
  }

  private presentIncomingArenaModal(payload: ArenaFormationPayload): void {
    this.incomingFriendArena = payload;
    const words = payload.u.map((x) => x.w).join(' · ');
    const inkSum = payload.u.reduce((s, x) => {
      const c = this.baseWordMap.get(x.w);
      return s + (c ? getWordArenaInkCost(c.tier) : 0);
    }, 0);
    this.arenaChallengeTitleEl.textContent = `【${payload.n}】（第 ${payload.s} 关）设擂下战书！`;
    this.arenaChallengeDescEl.textContent = `守擂残阵（${inkSum} 墨力）：【${words}】（分 2 波集结并享驻防固守加成）。破阵大捷可获 75 墨玉（含 +45 破擂重赏）！`;
    this.arenaChallengeModalEl.classList.remove('hidden');
  }

  // ==========================================================================
  // 1. 局内初始化：15 秒首局冷启动引导 / 主线闯关 / 好友擂台应战
  // ==========================================================================

  private resetVisualState(): void {
    if (this.pendingTutorialSettleTimer !== null) {
      window.clearTimeout(this.pendingTutorialSettleTimer);
      this.pendingTutorialSettleTimer = null;
    }
    this.unitAnims.clear();
    this.particles.length = 0;
    this.floats.length = 0;
    this.shards.length = 0;
    this.paperStains.length = 0;
    this.spellRings.length = 0;
    this.activeVfx.length = 0;
    this.spellBannerLayerEl.innerHTML = '';
    this.paperweightSlamLayerEl.innerHTML = '';
    this.paperweightSlamLayerEl.classList.add('hidden');
    this.tileInspectBarEl.classList.add('hidden');
    this.rescueModalEl.classList.add('hidden');
    this.settleModalEl.classList.add('hidden');
    this.recipeQuickSheetEl.classList.add('hidden');
    this.closeOmniChoicePopover();
    this.settlementShown = false;
    this.mergeCountThisMatch = 0;
    this.deployCountThisMatch = 0;
    this.stampHighlightSlot = null;
    this.cancelActiveDrag();
  }

  public startTutorialMatch(): void {
    this.enterBattleScreen();
    this.resetVisualState();
    this.matchKind = 'TUTORIAL';
    this.activeArenaChallenge = null;
    this.tutorialStep = TutorialStep.MERGE_FIRE_TO_YAN;
    this.tutorialPaused = true;
    this.tutorialWave1Timer = 0;

    this.sim = new BattleSim(WORDS_DB, {
      seed: 2027001,
      side0Mode: 'MANUAL_PLAYER',
      side1Mode: 'MANUAL_PLAYER',
      enableRescueFreeze: false,
    });
    this.sim.drainEvents(() => {});
    this.sim.sides[0].ink = 0;
    this.sim.sides[0].bench = ['火', '火'];
    this.sim.sides[1].commanderHp = 320;
    this.sim.sides[1].maxCommanderHp = 320;

    const vanguard = this.sim.spawnUnitDirect('刀', 1, 1, 3.25);
    if (vanguard) {
      vanguard.maxHp = 110;
      vanguard.hp = 110;
    }
    this.sim.drainEvents((ev) => this.handleSimEvent(ev));

    this.stageTitleEl.textContent = '首局演武 · 15秒上手引导';
    this.forecastPillEl.textContent = '按住拖动实现 1+1 合字';
    this.skipTutBtn.classList.remove('hidden');
    this.updateTutorialUi();
    this.renderBench();
    this.refreshHud();
  }

  public startStandardMatch(stageNumber: number): void {
    this.enterBattleScreen();
    this.resetVisualState();
    this.matchKind = 'CAMPAIGN';
    this.activeArenaChallenge = null;
    this.currentStage = Math.max(1, stageNumber);
    this.tutorialStep = TutorialStep.INACTIVE;
    this.tutorialPaused = false;
    this.skipTutBtn.classList.add('hidden');
    this.guideBannerEl.classList.add('hidden');
    this.hideGuideArrow();

    let aiMode: DirectorMode = 'NORMAL_AI';
    let modeLabel = '常规墨阵 AI';
    if (this.currentStage === 1) {
      aiMode = 'STAGE1_EASY_AI';
      modeLabel = '新手试锋 AI';
    } else if (this.currentStage % 3 === 0) {
      aiMode = 'STAGE3_NEAR_MISS_AI';
      modeLabel = '近失导演 · 劲敌';
    }

    const upgradedSide0Db = WebProfileService.buildUpgradedWordsDatabase(WORDS_DB);
    const enableRescue = WebProfileService.shouldEnableRescuePopup();

    this.sim = new BattleSim(WORDS_DB, {
      seed: (Date.now() ^ (this.currentStage * 7919)) >>> 0,
      side0Mode: 'MANUAL_PLAYER',
      side1Mode: aiMode,
      side0Db: upgradedSide0Db,
      side1Db: WORDS_DB,
      enableRescueFreeze: enableRescue,
    });
    this.sim.drainEvents((ev) => this.handleSimEvent(ev));

    this.stageTitleEl.textContent = `第 ${this.currentStage} 关 · ${modeLabel}`;
    this.renderBench();
    this.refreshHud();
  }

  public startArenaMatch(payload: ArenaFormationPayload, isSelfTest: boolean): void {
    this.enterBattleScreen();
    this.resetVisualState();
    this.matchKind = isSelfTest ? 'ARENA_SELF_TEST' : 'ARENA_CHALLENGE';
    this.activeArenaChallenge = payload;
    this.tutorialStep = TutorialStep.INACTIVE;
    this.tutorialPaused = false;
    this.skipTutBtn.classList.add('hidden');
    this.guideBannerEl.classList.add('hidden');
    this.hideGuideArrow();

    const upgradedSide0Db = WebProfileService.buildUpgradedWordsDatabase(WORDS_DB);

    this.sim = new BattleSim(WORDS_DB, {
      seed: Date.now() >>> 0,
      side0Mode: 'MANUAL_PLAYER',
      side1Mode: 'MANUAL_PLAYER',
      side0Db: upgradedSide0Db,
      side1Db: WORDS_DB,
      arenaDefenseUnits: payload.u,
      side0BonusStartingInk: 2,
      enableRescueFreeze: !isSelfTest && WebProfileService.shouldEnableRescuePopup(),
    });
    this.sim.drainEvents((ev) => this.handleSimEvent(ev));

    const sig = payload.u.map((u) => u.w).join('·');
    this.stageTitleEl.textContent = isSelfTest
      ? `自我验阵 · 【${sig}】`
      : `破擂【${payload.n}】· ${sig}`;
    this.renderBench();
    this.refreshHud();
  }

  // ==========================================================================
  // 2. 主循环（60FPS 表现层 + 40ms 顿帧防断触 + 10Hz BattleSim 确定性核）
  // ==========================================================================

  private frameLoop(nowMs: number): void {
    const rawDtSec = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;
    this.totalTimeSec += rawDtSec;

    if (this.activeScreen !== 'BATTLE') {
      requestAnimationFrame((ts) => this.frameLoop(ts));
      return;
    }

    if (this.shakeRemainSec > 0) {
      this.shakeRemainSec = Math.max(0, this.shakeRemainSec - rawDtSec);
      const decay = this.shakeRemainSec / this.shakeDurationSec;
      const amp = this.shakeAmpPx * decay;
      const phase = this.shakeRemainSec * 190;
      const sx = Math.sin(phase) * amp;
      const sy = Math.cos(phase * 1.37) * amp;
      this.shakeRootEl.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)`;
    } else if (this.shakeRootEl.style.transform) {
      this.shakeRootEl.style.transform = '';
    }

    const isHitstop = nowMs < this.hitstopEndMs;
    const isOmniModalPause = !this.omniChoicePopoverEl.classList.contains('hidden');
    if (!isHitstop && !this.tutorialPaused && !isOmniModalPause && this.sim.phase !== MatchPhase.FINISHED) {
      this.sim.step(rawDtSec * 1000 * this.speedMult);
      this.sim.drainEvents((ev) => this.handleSimEvent(ev));
    }

    if (this.tutorialStep === TutorialStep.WAIT_WAVE1_CLEAR) {
      this.tutorialWave1Timer += rawDtSec;
      const enemiesLeft = this.sim.getActiveUnits().filter((u) => u.owner === 1).length;
      if (enemiesLeft === 0 || this.tutorialWave1Timer >= 2.2) {
        this.advanceTutorialToWave2();
      }
    }

    this.updateParticlesAndAnims(rawDtSec);
    this.renderCanvas();
    this.refreshHud();
    if (this.tutorialStep !== TutorialStep.INACTIVE && this.tutorialStep !== TutorialStep.COMPLETED) {
      this.updateGuideArrowPositions();
    }

    requestAnimationFrame((ts) => this.frameLoop(ts));
  }

  private handleSimEvent(ev: Readonly<SimEvent>): void {
    switch (ev.type) {
      case SimEventType.PHASE_CHANGED:
        this.renderBench();
        if (ev.value === MatchPhase.COMBAT) {
          if (ev.extra > this.sim.spec.maxWaves) {
            this.showSpellBanner('决胜死斗 · 天火焚印！', true);
            this.sound.playCinnabarStamp('HEAVY');
            this.triggerShake(8, 0.22);
          } else {
            this.showSpellBanner(`第 ${ev.extra} 波 · 开战！`);
            this.sound.playCinnabarStamp('NORMAL');
          }
        }
        break;

      case SimEventType.BENCH_UPDATED:
        if (ev.side === 0) {
          this.renderBench();
        }
        break;

      case SimEventType.UNIT_SPAWNED: {
        const pos = this.boardToCanvas(ev.col, ev.y);
        this.unitAnims.set(ev.uid, {
          uid: ev.uid,
          renderX: pos.x,
          renderY: pos.y,
          strikeTimeSec: 0,
          strikeDir: ev.side === 0 ? -1 : 1,
          hitFlashSec: 0,
          spawnPopSec: 0.22,
        });
        this.spawnInkDroplets(pos.x, pos.y, ev.extra >= 3 ? 10 : 5, ev.side === 0 && ev.extra >= 3);
        const spawnedCfg = this.sim.getWordConfig(ev.wordId, ev.side);
        if (ev.wordId === '坐' || ev.wordId === '垚') {
          this.spawnSpriteVfx('paperweight_slam', pos.x, pos.y, 0.95);
        }
        if (ev.side === 0 && (spawnedCfg?.tier ?? 1) >= 3) {
          this.sound.playVoiceForWord(ev.wordId);
        }
        break;
      }

      case SimEventType.UNIT_ATTACK: {
        const anim = this.unitAnims.get(ev.uid);
        if (anim) {
          anim.strikeTimeSec = 0.26;
          anim.strikeDir = ev.side === 0 ? -1 : 1;
          this.spawnSpriteVfx(
            'brush_slash',
            anim.renderX,
            anim.renderY + anim.strikeDir * 14,
            ev.value >= 65 ? 0.88 : 0.68,
            ev.side === 0 ? 0 : Math.PI
          );
          if (ev.wordId === '晶') {
            const beamEndY = ev.side === 0 ? 18 : this.canvasH - 18;
            const beamMidY = (anim.renderY + beamEndY) * 0.5;
            this.spawnSpriteVfx(
              'prism_laser_jing',
              anim.renderX,
              beamMidY,
              1.15,
              ev.side === 0 ? 0 : Math.PI
            );
          }
        }
        this.sound.playBrushSlash(ev.value >= 65);
        this.triggerHitstop(ev.value >= 80 ? 52 : 34);
        this.triggerShake(ev.value >= 80 ? 5 : 2.5, 0.09);
        this.sound.playInkHit(ev.value >= 80);
        break;
      }

      case SimEventType.UNIT_DAMAGED: {
        const anim = this.unitAnims.get(ev.uid);
        const pos = anim
          ? { x: anim.renderX, y: anim.renderY }
          : this.boardToCanvas(ev.col, ev.y);
        if (anim) anim.hitFlashSec = 0.14;
        if (ev.value >= 6) {
          this.floats.push({
            x: pos.x + (ev.side === 1 ? 16 : -16) + (Math.random() - 0.5) * 8,
            y: pos.y - 26,
            text: `-${Math.round(ev.value)}`,
            kind: ev.side === 1 ? 'enemy_dmg' : 'ally_dmg',
            life: 0.65,
            maxLife: 0.65,
            big: ev.value >= 120,
          });
        }
        this.spawnInkDroplets(pos.x, pos.y, ev.value >= 120 ? 8 : 4, ev.value >= 180);
        break;
      }

      case SimEventType.UNIT_HEALED: {
        const anim = this.unitAnims.get(ev.uid);
        const pos = anim
          ? { x: anim.renderX, y: anim.renderY }
          : this.boardToCanvas(ev.col, ev.y);
        this.floats.push({
          x: pos.x,
          y: pos.y - 26,
          text: `+${Math.round(ev.value)}`,
          kind: 'heal',
          life: 0.72,
          maxLife: 0.72,
          big: false,
        });
        break;
      }

      case SimEventType.UNIT_DIED: {
        const anim = this.unitAnims.get(ev.uid);
        const pos = anim
          ? { x: anim.renderX, y: anim.renderY }
          : this.boardToCanvas(ev.col, ev.y);
        this.unitAnims.delete(ev.uid);
        this.spawnRadicalDecompose(ev.wordId, pos.x, pos.y);
        this.sound.playPaperDecompose();
        break;
      }

      case SimEventType.SPELL_CAST: {
        const cfg = this.sim.getWordConfig(ev.wordId, ev.side);
        const pos = this.boardToCanvas(ev.col, ev.y > 0 ? ev.y : 2.5);
        const isHeavy = (cfg?.tier ?? 1) >= 3;
        this.spellRings.push({
          x: pos.x,
          y: pos.y,
          maxR: isHeavy ? this.canvasW * 0.68 : this.canvasW * 0.42,
          color: ev.wordId === '沼' ? 'rgba(42, 118, 72, 0.7)' : 'rgba(194, 46, 31, 0.72)',
          life: 0.55,
          maxLife: 0.55,
          colHighlight: ev.wordId === '炎' ? ev.col : undefined,
        });
        if (ev.wordId === '焱' || cfg?.skill.effectKey === 'METEOR_ALL') {
          for (let c = 0; c < 3; c++) {
            const mp = this.boardToCanvas(c, ev.side === 0 ? 3.2 : 1.8);
            window.setTimeout(() => {
              this.spawnSpriteVfx('meteor_yanyan', mp.x, mp.y, 1.3);
            }, c * 110);
          }
        } else {
          const vfxKey = resolveWebVfxForWord(ev.wordId, cfg?.skill.effectKey);
          if (vfxKey) {
            const sc = ev.wordId === '焚' ? 1.55 : ev.wordId === '炎' ? 1.35 : 1.15;
            this.spawnSpriteVfx(vfxKey, pos.x, pos.y, sc);
          } else {
            this.spawnSpriteVfx('merge_cinnabar', pos.x, pos.y, isHeavy ? 1.25 : 0.95);
          }
        }
        if (ev.side === 0 || isHeavy || (cfg?.tier ?? 1) >= 2) {
          const label = cfg ? `${cfg.id} · ${cfg.name}` : ev.wordId;
          this.showSpellBanner(ev.side === 0 ? label : `敌阵 · ${label}`);
        }
        this.spawnInkDroplets(pos.x, pos.y, isHeavy ? 14 : 8, true);
        this.triggerHitstop(isHeavy ? 60 : 32);
        this.triggerShake(isHeavy ? 7 : 3.5, isHeavy ? 0.18 : 0.1);
        this.sound.playCinnabarStamp(isHeavy ? 'HEAVY' : 'NORMAL');
        if (ev.side === 0) {
          this.sound.playVoiceForWord(ev.wordId);
        }
        break;
      }

      case SimEventType.COMMANDER_DAMAGED: {
        this.triggerShake(ev.side === 0 ? 5.5 : 3.5, 0.12);
        const y = ev.side === 0 ? this.canvasH - 22 : 22;
        this.floats.push({
          x: this.canvasW * 0.5 + (Math.random() - 0.5) * 28,
          y,
          text: `${this.sim.isOvertime ? '天火' : '将印'} -${Math.round(ev.value)}`,
          kind: 'commander',
          life: 0.85,
          maxLife: 0.85,
          big: true,
        });
        break;
      }

      case SimEventType.RESCUE_PROMPT: {
        this.debugDrawerEl.classList.add('hidden');
        this.recipeQuickSheetEl.classList.add('hidden');
        this.closeOmniChoicePopover();
        this.triggerHitstop(110);
        this.triggerShake(9, 0.25);
        this.sound.playCinnabarStamp('HEAVY');
        this.rescueModalEl.classList.remove('hidden');
        break;
      }

      case SimEventType.PAPERWEIGHT_SLAM: {
        this.rescueModalEl.classList.add('hidden');
        this.triggerHitstop(90);
        this.triggerShake(11, 0.28);
        this.spellRings.push({
          x: this.canvasW * 0.5,
          y: this.canvasH * 0.5,
          maxR: this.canvasW * 0.85,
          color: 'rgba(201, 147, 42, 0.82)',
          life: 0.65,
          maxLife: 0.65,
        });
        this.spawnSpriteVfx('paperweight_slam', this.canvasW * 0.5, this.canvasH * 0.5, 2.0);
        this.triggerPaperweightDropOverlay();
        this.showSpellBanner(`镇纸护印 · 天降【${ev.wordId}】`, true);
        this.sound.playCinnabarStamp('HEAVY');
        this.sound.playVoice('paperweight', 'HIGH');
        this.renderBench();
        break;
      }

      case SimEventType.MATCH_ENDED: {
        if (!this.settlementShown) {
          this.showSettlement(ev.side === 0);
        }
        break;
      }
    }
  }

  // ==========================================================================
  // 3. 砚台手牌渲染（含兵/盾/塔/符/策区分）、点选速览与 ★ 多分支气泡合成
  // ==========================================================================

  private renderBench(): void {
    const side0 = this.sim.sides[0];
    this.benchTrayEl.classList.toggle('expanded-7', side0.benchCapacity >= 6);
    this.benchTrayEl.innerHTML = '';

    for (let i = 0; i < side0.benchCapacity; i++) {
      const slotEl = document.createElement('div');
      slotEl.className = 'bench-slot';
      slotEl.dataset.slot = String(i);

      const wordId = side0.bench[i];
      if (wordId) {
        const cfg = this.sim.getWordConfig(wordId, 0);
        const isOmni = wordId === OMNI_WORD_ID;
        const role = cfg ? getArchetypeRoleBadge(cfg.archetype) : null;

        const tileEl = document.createElement('div');
        tileEl.className = 'bench-tile';
        if (isOmni) tileEl.classList.add('omni-tile');
        else if (cfg) {
          tileEl.classList.add(`tier-${cfg.tier}`);
          if (role?.isSpell) tileEl.classList.add('spell-card');
        }

        if (this.stampHighlightSlot === i) {
          tileEl.classList.add('stamp-pop');
        }
        if (this.drag && this.drag.slotIndex === i) {
          tileEl.classList.add('dragging-source');
        }

        // 若正在拖拽另一张牌且可与当前牌 1+1 合成 → 高亮金边 + 悬浮结果/多分支预览气泡
        if (this.drag && this.drag.slotIndex !== i) {
          const candidates = this.sim.synth.getMergeCandidates(this.drag.wordId, wordId);
          if (candidates.length > 0) {
            tileEl.classList.add('highlight-target');
            if (this.drag.hoveredBenchSlot === i) {
              tileEl.classList.add('highlight-focus');
            }
            const bubble = document.createElement('div');
            bubble.className = 'preview-bubble';
            if (candidates.length === 1) {
              const resCfg = this.sim.getWordConfig(candidates[0], 0);
              bubble.textContent = resCfg ? `${candidates[0]}·${resCfg.tagLabel}` : candidates[0];
            } else if (candidates.length === 2) {
              bubble.textContent = `${candidates[0]} / ${candidates[1]} ▾`;
            } else {
              bubble.textContent = `${candidates[0]}/${candidates[1]}…${candidates.length}选▾`;
            }
            tileEl.appendChild(bubble);
          }
        }

        if (role && !isOmni) {
          const roleBadge = document.createElement('span');
          roleBadge.className = role.isSpell ? 'tile-role-badge is-spell' : 'tile-role-badge';
          roleBadge.textContent = role.short;
          tileEl.appendChild(roleBadge);
        }

        const charSpan = document.createElement('span');
        charSpan.className = 'tile-char';
        charSpan.textContent = isOmni ? '墨' : wordId;
        tileEl.appendChild(charSpan);

        const tagSpan = document.createElement('span');
        tagSpan.className = 'tile-tag';
        tagSpan.textContent = isOmni ? '★万能' : (cfg?.tagLabel ?? '字根');
        tileEl.appendChild(tagSpan);

        tileEl.addEventListener('pointerdown', (e) => this.handleTilePointerDown(e, i, wordId));
        slotEl.appendChild(tileEl);
      }

      this.benchTrayEl.appendChild(slotEl);
    }

    this.stampHighlightSlot = null;
  }

  private showTileInspector(wordId: string): void {
    if (this.inspectHideTimer !== null) {
      window.clearTimeout(this.inspectHideTimer);
      this.inspectHideTimer = null;
    }

    if (wordId === OMNI_WORD_ID) {
      this.tileInspectBarEl.textContent =
        '【★神来之笔·万能墨滴】可拖给砚台任意1阶或2阶字块合成进阶；遇双分支（如林→森/焚、从→众/坐）松手可自选！';
    } else {
      const cfg = this.sim.getWordConfig(wordId, 0);
      if (!cfg) return;
      const role = getArchetypeRoleBadge(cfg.archetype);
      const lv = WebProfileService.getWordLevel(wordId);
      const followups = WORDS_DB.recipes
        .filter((r) => r.partA === wordId || r.partB === wordId)
        .map((r) => `${r.partA === wordId ? r.partB : r.partA}→${r.resultId}`);
      const nextHint = followups.length > 0 ? `｜可合：+${followups.join('、+')}` : '｜终阶';
      const statHint = cfg.spawnCount > 0 ? `血${cfg.hp}/攻${cfg.atk} · ` : '';
      this.tileInspectBarEl.textContent = `【${cfg.id}·${cfg.name}】${cfg.tier}阶${role.label}${lv > 0 ? `(+${lv}阶)` : ''}｜${statHint}${describeWordTacticalDetail(cfg, 0)}${nextHint}`;
    }

    this.tileInspectBarEl.classList.remove('hidden');
    this.inspectHideTimer = window.setTimeout(() => {
      this.tileInspectBarEl.classList.add('hidden');
      this.inspectHideTimer = null;
    }, 4500);
  }

  private handleTilePointerDown(e: PointerEvent, slotIndex: number, wordId: string): void {
    if (this.sim.phase === MatchPhase.FINISHED || this.sim.phase === MatchPhase.RESCUE_FREEZE) return;
    e.preventDefault();
    this.closeOmniChoicePopover();
    this.sound.unlock();
    this.sound.playUiTapOrBounce(false);

    const stageRect = this.stageEl.getBoundingClientRect();
    const x = e.clientX - stageRect.left;
    const y = e.clientY - stageRect.top;

    const cfg = this.sim.getWordConfig(wordId, 0);
    const role = cfg ? getArchetypeRoleBadge(cfg.archetype) : null;
    const ghost = document.createElement('div');
    ghost.className = 'drag-ghost-tile';
    if (wordId === OMNI_WORD_ID) ghost.classList.add('omni-tile');
    else if (cfg) ghost.classList.add(`tier-${cfg.tier}`);
    ghost.style.left = `${x}px`;
    ghost.style.top = `${y}px`;
    ghost.innerHTML = `${
      role && wordId !== OMNI_WORD_ID
        ? `<span class="tile-role-badge ${role.isSpell ? 'is-spell' : ''}">${role.short}</span>`
        : ''
    }<span class="tile-char">${wordId === OMNI_WORD_ID ? '墨' : wordId}</span><span class="tile-tag">${
      wordId === OMNI_WORD_ID ? '★万能' : (cfg?.tagLabel ?? '')
    }</span>`;
    this.dragGhostLayerEl.innerHTML = '';
    this.dragGhostLayerEl.appendChild(ghost);

    this.drag = {
      pointerId: e.pointerId,
      slotIndex,
      wordId,
      startX: x,
      startY: y,
      curX: x,
      curY: y,
      maxMovePx: 0,
      ghostEl: ghost,
      hoveredBenchSlot: null,
      hoveredBoardCol: null,
      hoveredBoardY: null,
    };

    window.addEventListener('pointermove', this.onGlobalPointerMove);
    window.addEventListener('pointerup', this.onGlobalPointerUp);
    window.addEventListener('pointercancel', this.onGlobalPointerUp);
    this.renderBench();
  }

  private readonly onGlobalPointerMove = (e: PointerEvent): void => {
    if (!this.drag || e.pointerId !== this.drag.pointerId) return;
    const stageRect = this.stageEl.getBoundingClientRect();
    const x = e.clientX - stageRect.left;
    const y = e.clientY - stageRect.top;
    this.drag.curX = x;
    this.drag.curY = y;
    this.drag.maxMovePx = Math.max(this.drag.maxMovePx, Math.hypot(x - this.drag.startX, y - this.drag.startY));
    this.drag.ghostEl.style.left = `${x}px`;
    this.drag.ghostEl.style.top = `${y}px`;

    let nearestSlot: number | null = null;
    let nearestDist = 56;
    const slotEls = this.benchTrayEl.querySelectorAll<HTMLElement>('.bench-slot');
    slotEls.forEach((el) => {
      const idx = Number(el.dataset.slot);
      if (idx === this.drag!.slotIndex) return;
      const targetWord = this.sim.sides[0].bench[idx];
      if (!targetWord) return;
      if (this.sim.synth.getMergeCandidates(this.drag!.wordId, targetWord).length === 0) return;
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const dist = Math.hypot(e.clientX - cx, e.clientY - cy);
      if (dist < nearestDist) {
        nearestDist = dist;
        nearestSlot = idx;
      }
    });

    const boardRect = this.canvas.getBoundingClientRect();
    if (
      nearestSlot === null &&
      e.clientX >= boardRect.left &&
      e.clientX <= boardRect.right &&
      e.clientY >= boardRect.top &&
      e.clientY <= boardRect.bottom
    ) {
      const rx = (e.clientX - boardRect.left) / boardRect.width;
      const ry = (e.clientY - boardRect.top) / boardRect.height;
      this.drag.hoveredBoardCol = Math.max(0, Math.min(2, Math.floor(rx * 3)));
      this.drag.hoveredBoardY = Math.max(0.35, Math.min(4.65, (1 - ry) * 5));
    } else {
      this.drag.hoveredBoardCol = null;
      this.drag.hoveredBoardY = null;
    }

    if (nearestSlot !== this.drag.hoveredBenchSlot) {
      this.drag.hoveredBenchSlot = nearestSlot;
      this.renderBench();
    }
  };

  private readonly onGlobalPointerUp = (e: PointerEvent): void => {
    if (!this.drag || e.pointerId !== this.drag.pointerId) return;
    const finishedDrag = this.drag;
    this.cancelActiveDrag();

    // 分支 1：命中可合成砚台槽 → 单结果直合，多分支（如 林+★ → 森/焚）弹出轻量二选一字帖气泡！
    if (finishedDrag.hoveredBenchSlot !== null) {
      const fromSlot = finishedDrag.slotIndex;
      const toSlot = finishedDrag.hoveredBenchSlot;
      const wordA = this.sim.sides[0].bench[fromSlot];
      const wordB = this.sim.sides[0].bench[toSlot];
      if (wordA && wordB) {
        const candidates = this.sim.synth.getMergeCandidates(wordA, wordB);
        if (candidates.length === 1) {
          this.completeBenchMerge(fromSlot, toSlot, candidates[0]);
          return;
        } else if (candidates.length >= 2) {
          this.openOmniChoicePopover(fromSlot, toSlot, candidates);
          this.renderBench();
          return;
        }
      }
    }

    // 分支 2：拖入 3×5 棋盘上阵 / 施法
    if (finishedDrag.hoveredBoardCol !== null) {
      if (finishedDrag.wordId === OMNI_WORD_ID) {
        this.sound.playUiTapOrBounce(true);
        this.showSpellBanner('★ 万能墨滴须拖给砚台字块合成！', true);
        this.renderBench();
        return;
      }

      if (
        this.tutorialStep === TutorialStep.MERGE_FIRE_TO_YAN ||
        this.tutorialStep === TutorialStep.MERGE_WOOD_TO_LIN ||
        this.tutorialStep === TutorialStep.MERGE_FIRE_LIN_TO_FEN
      ) {
        this.sound.playUiTapOrBounce(true);
        this.renderBench();
        return;
      }

      // 空场无效施法保护：场上 0 友军拖出【全/水/日/王】或 0 敌军拖出【囚/困】时弹回免吞牌！
      if (this.tutorialStep === TutorialStep.INACTIVE) {
        const castCheck = this.sim.canCastSpellMeaningfully(0, finishedDrag.wordId);
        if (!castCheck.ok) {
          this.sound.playUiTapOrBounce(true);
          this.showSpellBanner(castCheck.reason ?? '场上暂无有效目标', true);
          this.renderBench();
          return;
        }
      }

      const cfg = this.sim.getWordConfig(finishedDrag.wordId, 0);
      const isSpell = (cfg?.spawnCount ?? 0) === 0;
      // 实体兵种限制在我方半场 [0.55, 2.35]，范围/指向法术传入真实松手坐标实现“指哪打哪”！
      const customY = isSpell
        ? (finishedDrag.hoveredBoardY ?? 2.5)
        : Math.max(0.55, Math.min(2.35, finishedDrag.hoveredBoardY ?? 1.35));

      const ok = this.sim.deployFromBench(0, finishedDrag.slotIndex, finishedDrag.hoveredBoardCol, customY);
      if (ok) {
        this.deployCountThisMatch++;
        this.sound.playUiTapOrBounce(false);
        this.sim.drainEvents((ev) => this.handleSimEvent(ev));
        this.onTutorialDeployed(finishedDrag.wordId);
        this.renderBench();
        return;
      }
    }

    // 分支 3：原地轻触点选（位移 < 9px）→ 展示战术属性与进阶配方浮条，不误判为错误落点
    if (finishedDrag.maxMovePx < 9) {
      this.showTileInspector(finishedDrag.wordId);
      this.renderBench();
      return;
    }

    // 分支 4：非法区域 → 无惩罚弹性归位 + 木鱼轻叩
    this.sound.playUiTapOrBounce(true);
    this.renderBench();
  };

  private completeBenchMerge(fromSlot: number, toSlot: number, chosenResultId?: string): void {
    const merged = this.sim.mergeBenchSlots(0, fromSlot, toSlot, chosenResultId);
    if (!merged) {
      this.renderBench();
      return;
    }
    this.mergeCountThisMatch++;
    const newlyDiscovered = WebProfileService.recordBattleWordDiscovered(merged);
    const adjustedSlot = fromSlot < toSlot ? toSlot - 1 : toSlot;
    this.stampHighlightSlot = adjustedSlot;
    const cfg = this.sim.getWordConfig(merged, 0);
    const tier: 1 | 2 | 3 = cfg?.tier === 3 ? 3 : cfg?.tier === 2 ? 2 : 1;
    this.sound.playComboMerge(this.nextComboPitch(), tier);
    this.triggerHitstop(tier === 3 ? 52 : 24);
    this.triggerShake(tier === 3 ? 6 : 2.5, 0.12);
    this.sim.drainEvents((ev) => this.handleSimEvent(ev));
    this.onTutorialMerged(merged);
    this.renderBench();
    this.spawnBenchMergeBurst(adjustedSlot, tier);
    this.showTileInspector(merged);
    if (newlyDiscovered && this.tutorialStep === TutorialStep.INACTIVE) {
      this.showGlobalToast(`新名帖点亮：【${merged}】已录入《千字兵谱》（可领+35墨玉）！`);
    }
  }

  private openOmniChoicePopover(
    fromSlot: number,
    toSlot: number,
    candidates: ReadonlyArray<string>
  ): void {
    const baseWord =
      this.sim.sides[0].bench[fromSlot] === OMNI_WORD_ID
        ? this.sim.sides[0].bench[toSlot]
        : this.sim.sides[0].bench[fromSlot];
    this.omniChoiceTitleEl.textContent = `【${baseWord} + ★万能墨滴】择一化字（点空白处取消）`;
    this.omniChoiceListEl.innerHTML = '';

    for (const resId of candidates) {
      const cfg = this.sim.getWordConfig(resId, 0);
      if (!cfg) continue;
      const role = getArchetypeRoleBadge(cfg.archetype);
      const btn = document.createElement('button');
      btn.className = `omni-choice-card tier-${cfg.tier}`;
      btn.dataset.choiceWord = resId;
      btn.innerHTML = `
        <span class="omni-choice-char">${cfg.id}</span>
        <span class="omni-choice-meta">${cfg.tier}阶${role.short} · ${cfg.tagLabel}</span>
      `;
      btn.addEventListener('click', () => {
        this.closeOmniChoicePopover();
        this.completeBenchMerge(fromSlot, toSlot, resId);
      });
      this.omniChoiceListEl.appendChild(btn);
    }

    this.omniChoiceBackdropEl.classList.remove('hidden');
    this.omniChoicePopoverEl.classList.remove('hidden');
  }

  private closeOmniChoicePopover(): void {
    this.omniChoiceBackdropEl.classList.add('hidden');
    this.omniChoicePopoverEl.classList.add('hidden');
  }

  private cancelActiveDrag(): void {
    if (!this.drag) return;
    window.removeEventListener('pointermove', this.onGlobalPointerMove);
    window.removeEventListener('pointerup', this.onGlobalPointerUp);
    window.removeEventListener('pointercancel', this.onGlobalPointerUp);
    this.dragGhostLayerEl.innerHTML = '';
    this.drag = null;
  }

  // ==========================================================================
  // 4. 15 秒首局冷启动分镜状态机
  // ==========================================================================

  private onTutorialMerged(mergedWordId: string): void {
    if (this.tutorialStep === TutorialStep.MERGE_FIRE_TO_YAN && mergedWordId === '炎') {
      this.tutorialStep = TutorialStep.DEPLOY_YAN_TO_BOARD;
      this.updateTutorialUi();
    } else if (this.tutorialStep === TutorialStep.MERGE_WOOD_TO_LIN && mergedWordId === '林') {
      this.tutorialStep = TutorialStep.MERGE_FIRE_LIN_TO_FEN;
      this.updateTutorialUi();
    } else if (this.tutorialStep === TutorialStep.MERGE_FIRE_LIN_TO_FEN && mergedWordId === '焚') {
      this.tutorialStep = TutorialStep.DEPLOY_FEN_DETONATE;
      this.updateTutorialUi();
    }
  }

  private onTutorialDeployed(wordId: string): void {
    if (this.tutorialStep === TutorialStep.DEPLOY_YAN_TO_BOARD && wordId === '炎') {
      this.tutorialStep = TutorialStep.WAIT_WAVE1_CLEAR;
      this.tutorialPaused = false;
      this.tutorialWave1Timer = 0;
      this.sim.skipPrepAndStartCombat();
      this.sim.drainEvents((ev) => this.handleSimEvent(ev));
      this.updateTutorialUi();
    } else if (this.tutorialStep === TutorialStep.DEPLOY_FEN_DETONATE && wordId === '焚') {
      this.tutorialStep = TutorialStep.COMPLETED;
      WebProfileService.markTutorialDone();
      this.hideGuideArrow();
      this.guideBannerEl.classList.add('hidden');
      this.skipTutBtn.classList.add('hidden');
      this.pendingTutorialSettleTimer = window.setTimeout(() => {
        this.pendingTutorialSettleTimer = null;
        this.sim.sides[1].commanderHp = 0;
        if (!this.settlementShown) {
          this.showSettlement(true, true);
        }
      }, 1150);
    }
  }

  private advanceTutorialToWave2(): void {
    this.tutorialStep = TutorialStep.MERGE_WOOD_TO_LIN;
    this.tutorialPaused = true;

    this.sim.spawnUnitDirect('林', 1, 1, 3.0);
    this.sim.spawnUnitDirect('从', 1, 0, 3.3);
    this.sim.spawnUnitDirect('从', 1, 2, 3.3);
    this.sim.drainEvents((ev) => this.handleSimEvent(ev));

    this.sim.sides[0].bench = ['木', '木', '火'];
    this.renderBench();
    this.updateTutorialUi();
  }

  private updateTutorialUi(): void {
    const prompts: Partial<Record<TutorialStep, string>> = {
      [TutorialStep.MERGE_FIRE_TO_YAN]: '① 按住【火】拖到另一【火】上 → 合出【炎】',
      [TutorialStep.DEPLOY_YAN_TO_BOARD]: '② 将【炎】拖入棋盘，火柱灼烧敌锋！',
      [TutorialStep.WAIT_WAVE1_CLEAR]: '烈焰焚敌中……',
      [TutorialStep.MERGE_WOOD_TO_LIN]: '③ 把【木】拖给【木】→ 合出二阶【林】',
      [TutorialStep.MERGE_FIRE_LIN_TO_FEN]: '④ 跨系进阶：把【火】拖给【林】→ 合出【焚】',
      [TutorialStep.DEPLOY_FEN_DETONATE]: '⑤ 将三阶【焚】拖入棋盘中央，清屏破印！',
    };
    const msg = prompts[this.tutorialStep];
    if (msg) {
      this.guideBannerEl.classList.remove('hidden');
      this.guideTextEl.textContent = msg;
    } else {
      this.guideBannerEl.classList.add('hidden');
    }
    this.updateGuideArrowPositions();
  }

  private updateGuideArrowPositions(): void {
    const stageRect = this.stageEl.getBoundingClientRect();
    const slotRect = (idx: number) => {
      const el = this.benchTrayEl.querySelector<HTMLElement>(`.bench-slot[data-slot="${idx}"]`);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width * 0.5 - stageRect.left, y: r.top + r.height * 0.5 - stageRect.top };
    };
    const boardCenter = () => {
      const r = this.canvas.getBoundingClientRect();
      return { x: r.left + r.width * 0.5 - stageRect.left, y: r.top + r.height * 0.45 - stageRect.top };
    };

    let from: { x: number; y: number } | null = null;
    let to: { x: number; y: number } | null = null;
    const bench = this.sim.sides[0].bench;

    if (this.tutorialStep === TutorialStep.MERGE_FIRE_TO_YAN) {
      from = slotRect(0);
      to = slotRect(1);
    } else if (this.tutorialStep === TutorialStep.DEPLOY_YAN_TO_BOARD) {
      const idx = bench.indexOf('炎');
      if (idx >= 0) {
        from = slotRect(idx);
        to = boardCenter();
      }
    } else if (this.tutorialStep === TutorialStep.MERGE_WOOD_TO_LIN) {
      const a = bench.indexOf('木');
      const b = bench.indexOf('木', a + 1);
      if (a >= 0 && b >= 0) {
        from = slotRect(a);
        to = slotRect(b);
      }
    } else if (this.tutorialStep === TutorialStep.MERGE_FIRE_LIN_TO_FEN) {
      const fireIdx = bench.indexOf('火');
      const linIdx = bench.indexOf('林');
      if (fireIdx >= 0 && linIdx >= 0) {
        from = slotRect(fireIdx);
        to = slotRect(linIdx);
      }
    } else if (this.tutorialStep === TutorialStep.DEPLOY_FEN_DETONATE) {
      const fenIdx = bench.indexOf('焚');
      if (fenIdx >= 0) {
        from = slotRect(fenIdx);
        to = boardCenter();
      }
    }

    if (!from || !to || this.drag !== null) {
      this.hideGuideArrow();
      return;
    }

    const midX = (from.x + to.x) * 0.5;
    const midY = Math.min(from.y, to.y) - 38;
    const d = `M ${from.x.toFixed(1)} ${from.y.toFixed(1)} Q ${midX.toFixed(1)} ${midY.toFixed(1)} ${to.x.toFixed(1)} ${to.y.toFixed(1)}`;
    this.guidePathEl.setAttribute('d', d);
    this.guidePathEl.classList.remove('hidden');

    const t = (this.totalTimeSec * 0.85) % 1;
    const inv = 1 - t;
    const dotX = inv * inv * from.x + 2 * inv * t * midX + t * t * to.x;
    const dotY = inv * inv * from.y + 2 * inv * t * midY + t * t * to.y;
    this.guideDotEl.setAttribute('cx', dotX.toFixed(1));
    this.guideDotEl.setAttribute('cy', dotY.toFixed(1));
    this.guideDotEl.classList.remove('hidden');
  }

  private hideGuideArrow(): void {
    this.guidePathEl.classList.add('hidden');
    this.guideDotEl.classList.add('hidden');
  }

  // ==========================================================================
  // 5. Canvas 水墨棋盘、真实范围瞄准光圈、单位形变与特效渲染
  // ==========================================================================

  private initCanvasSize(): void {
    const rect = this.shakeRootEl.getBoundingClientRect();
    if (rect.width < 40 || rect.height < 40) return;
    this.canvasW = Math.max(240, Math.floor(rect.width));
    this.canvasH = Math.max(260, Math.floor(rect.height));
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.floor(this.canvasW * this.dpr);
    this.canvas.height = Math.floor(this.canvasH * this.dpr);
  }

  private boardToCanvas(col: number, logicY: number): { x: number; y: number } {
    const cellW = this.canvasW / 3;
    return {
      x: (col + 0.5) * cellW,
      y: this.canvasH - (logicY / 5) * this.canvasH,
    };
  }

  private updateParticlesAndAnims(dt: number): void {
    for (const anim of this.unitAnims.values()) {
      if (anim.strikeTimeSec > 0) anim.strikeTimeSec = Math.max(0, anim.strikeTimeSec - dt);
      if (anim.hitFlashSec > 0) anim.hitFlashSec = Math.max(0, anim.hitFlashSec - dt);
      if (anim.spawnPopSec > 0) anim.spawnPopSec = Math.max(0, anim.spawnPopSec - dt);
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.92;
      p.vy *= 0.92;
    }

    for (let i = this.shards.length - 1; i >= 0; i--) {
      const s = this.shards[i];
      s.life -= dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.angle += s.vAngle * dt;
      if (s.life <= 0) {
        this.paperStains.push({ char: s.char, x: s.x, y: s.y, angle: s.angle });
        if (this.paperStains.length > this.MAX_PAPER_STAINS) this.paperStains.shift();
        this.shards.splice(i, 1);
      }
    }

    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i];
      f.life -= dt;
      f.y -= 28 * dt;
      if (f.life <= 0) this.floats.splice(i, 1);
    }

    for (let i = this.spellRings.length - 1; i >= 0; i--) {
      const r = this.spellRings[i];
      r.life -= dt;
      if (r.life <= 0) this.spellRings.splice(i, 1);
    }

    for (let i = this.activeVfx.length - 1; i >= 0; i--) {
      const fx = this.activeVfx[i];
      fx.elapsedSec += dt;
      const meta = WEB_VFX_SHEETS[fx.key];
      if (fx.elapsedSec >= meta.frameCount / meta.fps) {
        this.activeVfx.splice(i, 1);
      }
    }
  }

  private renderCanvas(): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    ctx.clearRect(0, 0, this.canvasW, this.canvasH);

    const cellW = this.canvasW / 3;
    const cellH = this.canvasH / 5;
    const isDark = this.themeMode === 'dark';

    // 1. 阵营半场微光 + 决胜死斗期天火炽边
    ctx.fillStyle = isDark ? 'rgba(255, 86, 68, 0.085)' : 'rgba(194, 46, 31, 0.055)';
    ctx.fillRect(0, 0, this.canvasW, this.canvasH * 0.5);
    ctx.fillStyle = isDark ? 'rgba(72, 224, 164, 0.07)' : 'rgba(38, 125, 87, 0.055)';
    ctx.fillRect(0, this.canvasH * 0.5, this.canvasW, this.canvasH * 0.5);

    if (this.sim.isOvertime) {
      const pulse = 0.22 + 0.14 * Math.sin(this.totalTimeSec * 6.5);
      ctx.strokeStyle = `rgba(218, 56, 24, ${pulse.toFixed(2)})`;
      ctx.lineWidth = 7;
      ctx.strokeRect(3.5, 3.5, this.canvasW - 7, this.canvasH - 7);
    }

    ctx.strokeStyle = isDark ? 'rgba(232, 206, 152, 0.18)' : 'rgba(68, 58, 46, 0.16)';
    ctx.lineWidth = 1;
    for (let c = 1; c < 3; c++) {
      ctx.beginPath();
      ctx.moveTo(c * cellW, 0);
      ctx.lineTo(c * cellW, this.canvasH);
      ctx.stroke();
    }
    for (let r = 1; r < 5; r++) {
      ctx.beginPath();
      ctx.moveTo(0, r * cellH);
      ctx.lineTo(this.canvasW, r * cellH);
      ctx.stroke();
    }

    ctx.strokeStyle = isDark ? 'rgba(240, 188, 86, 0.58)' : 'rgba(186, 46, 31, 0.38)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(8, this.canvasH * 0.5);
    ctx.lineTo(this.canvasW - 8, this.canvasH * 0.5);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = isDark ? 'rgba(240, 214, 162, 0.28)' : 'rgba(72, 60, 48, 0.18)';
    ctx.font = '700 22px "Kaiti SC", "STKaiti", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('楚 河     汉 界', this.canvasW * 0.5, this.canvasH * 0.5);

    // 1.5 精准拖拽悬停指示器：区分全屏奇术、圆形 AoE 瞄准圈、列指向奇术、跨三列兵阵与炮塔射程线
    if (this.drag && this.drag.hoveredBoardCol !== null && this.drag.wordId !== OMNI_WORD_ID) {
      this.drawDragBoardPreview(ctx, cellW, cellH, isDark);
    }

    // 2. 阵亡残墨拓印
    for (const stain of this.paperStains) {
      ctx.save();
      ctx.translate(stain.x, stain.y);
      ctx.rotate(stain.angle);
      ctx.fillStyle = isDark ? 'rgba(232, 210, 164, 0.2)' : 'rgba(34, 30, 26, 0.15)';
      ctx.font = '700 30px "Kaiti SC", "STKaiti", serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(stain.char, 0, 0);
      ctx.restore();
    }

    // 3. 法术冲击波与火柱列特效
    for (const ring of this.spellRings) {
      const p = 1 - ring.life / ring.maxLife;
      const alpha = Math.max(0, 1 - p);
      if (ring.colHighlight !== undefined) {
        ctx.fillStyle = isDark
          ? `rgba(255, 110, 62, ${(alpha * 0.3).toFixed(2)})`
          : `rgba(210, 62, 28, ${(alpha * 0.25).toFixed(2)})`;
        ctx.fillRect(ring.colHighlight * cellW, 0, cellW, this.canvasH);
      }
      ctx.strokeStyle = isDark && ring.color.includes('194, 46, 31') ? 'rgba(255, 112, 82, 0.88)' : ring.color;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 4 * (1 - p * 0.6);
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, ring.maxR * p, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // 4. 活跃汉字单位
    const activeUnits = [...this.sim.getActiveUnits()];
    const sepOffsets = this.computeUnitSeparationOffsets(activeUnits, cellW);

    activeUnits.sort((a, b) => {
      if (a.spansAllCols !== b.spansAllCols) return a.spansAllCols ? -1 : 1;
      const aStruct = a.cfg.moveSpeedCellsPerSec === 0 ? 0 : 1;
      const bStruct = b.cfg.moveSpeedCellsPerSec === 0 ? 0 : 1;
      if (aStruct !== bStruct) return aStruct - bStruct;
      if (Math.abs(a.y - b.y) > 0.04) return b.y - a.y;
      if (a.owner !== b.owner) return b.owner - a.owner;
      return a.uid - b.uid;
    });

    for (const u of activeUnits) {
      const basePos = this.boardToCanvas(u.col, u.y);
      const off = sepOffsets.get(u.uid);
      const targetX = Math.max(26, Math.min(this.canvasW - 26, basePos.x + (off?.dx ?? 0)));
      const targetY = Math.max(28, Math.min(this.canvasH - 28, basePos.y + (off?.dy ?? 0)));

      let anim = this.unitAnims.get(u.uid);
      if (!anim) {
        anim = {
          uid: u.uid,
          renderX: targetX,
          renderY: targetY,
          strikeTimeSec: 0,
          strikeDir: u.owner === 0 ? -1 : 1,
          hitFlashSec: 0,
          spawnPopSec: 0,
        };
        this.unitAnims.set(u.uid, anim);
      } else {
        anim.renderX += (targetX - anim.renderX) * 0.28;
        anim.renderY += (targetY - anim.renderY) * 0.28;
      }

      this.drawBoardUnit(ctx, u, anim, cellW);
    }

    // 5. 阵亡拆字偏旁飞散碎片
    for (const shard of this.shards) {
      const alpha = Math.max(0.22, shard.life / shard.maxLife);
      ctx.save();
      ctx.translate(shard.x, shard.y);
      ctx.rotate(shard.angle);
      ctx.fillStyle = isDark
        ? `rgba(242, 222, 178, ${alpha.toFixed(2)})`
        : `rgba(30, 26, 22, ${alpha.toFixed(2)})`;
      ctx.font = '700 28px "Kaiti SC", "STKaiti", serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(shard.char, 0, 0);
      ctx.restore();
    }

    // 6. 水墨/朱砂飞溅粒子
    for (const pt of this.particles) {
      const alpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.cinnabar
        ? isDark
          ? `rgba(255, 98, 74, ${alpha.toFixed(2)})`
          : `rgba(196, 43, 28, ${alpha.toFixed(2)})`
        : isDark
        ? `rgba(240, 206, 132, ${alpha.toFixed(2)})`
        : `rgba(28, 25, 22, ${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r * (0.4 + 0.6 * alpha), 0, Math.PI * 2);
      ctx.fill();
    }

    // 6.5 透明序列帧水墨特效
    for (const fx of this.activeVfx) {
      const meta = WEB_VFX_SHEETS[fx.key];
      const sheetImg = this.assets.getReadyImage(`vfx:${fx.key}`);
      if (!sheetImg) continue;
      const frame = Math.min(meta.frameCount - 1, Math.floor(fx.elapsedSec * meta.fps));
      const col = frame % meta.cols;
      const row = Math.floor(frame / meta.cols);
      const drawW = meta.frameWidth * fx.scale;
      const drawH = meta.frameHeight * fx.scale;
      ctx.save();
      ctx.translate(fx.x, fx.y);
      if (fx.rotationRad !== 0) ctx.rotate(fx.rotationRad);
      if (isDark) {
        ctx.shadowColor =
          fx.key === 'heal_cleanse_mu' || fx.key === 'prism_laser_jing'
            ? 'rgba(116, 238, 204, 0.62)'
            : 'rgba(255, 214, 144, 0.62)';
        ctx.shadowBlur = 12;
      }
      ctx.drawImage(
        sheetImg,
        col * meta.frameWidth,
        row * meta.frameHeight,
        meta.frameWidth,
        meta.frameHeight,
        -drawW * 0.5,
        -drawH * 0.5,
        drawW,
        drawH
      );
      ctx.restore();
    }

    // 7. 飘血/回血数字
    for (const fl of this.floats) {
      const alpha = Math.max(0, fl.life / fl.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = fl.big ? '800 15px var(--font-ui)' : '700 12px var(--font-ui)';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = isDark ? 'rgba(10, 12, 16, 0.92)' : 'rgba(255, 250, 240, 0.94)';
      ctx.strokeText(fl.text, fl.x, fl.y);
      ctx.fillStyle = this.resolveFloatColor(fl.kind, isDark);
      ctx.fillText(fl.text, fl.x, fl.y);
      ctx.restore();
    }

    ctx.restore();
  }

  private drawDragBoardPreview(
    ctx: CanvasRenderingContext2D,
    cellW: number,
    cellH: number,
    isDark: boolean
  ): void {
    const drag = this.drag!;
    const col = drag.hoveredBoardCol!;
    const hoverY = drag.hoveredBoardY ?? 1.5;
    const cfg = this.sim.getWordConfig(drag.wordId, 0);
    if (!cfg) return;

    const isSpell = cfg.spawnCount === 0;
    const skKey = cfg.skill.effectKey;

    if (isSpell) {
      if (GLOBAL_SPELL_KEYS.has(skKey)) {
        // 全屏奇术/全局增益：全盘金朱外框高亮
        ctx.fillStyle = isDark ? 'rgba(255, 96, 74, 0.16)' : 'rgba(194, 46, 31, 0.11)';
        ctx.fillRect(0, 0, this.canvasW, this.canvasH);
        ctx.strokeStyle = isDark ? 'rgba(255, 168, 92, 0.72)' : 'rgba(194, 46, 31, 0.52)';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(3, 3, this.canvasW - 6, this.canvasH - 6);
      } else if (AOE_CIRCLE_SPELL_KEYS.has(skKey)) {
        // 圆形范围奇术（焚/昭/困/沼）：跟随指针绘制真实爆炸/定身/毒沼作用半径圈！
        const center = this.boardToCanvas(col, hoverY);
        const radiusPx = Math.max(42, (cfg.skill.radiusCells || 1.6) * cellH);
        const isPoison = drag.wordId === '沼';
        ctx.save();
        ctx.fillStyle = isPoison
          ? 'rgba(46, 158, 96, 0.2)'
          : isDark
          ? 'rgba(255, 96, 74, 0.2)'
          : 'rgba(194, 46, 31, 0.16)';
        ctx.strokeStyle = isPoison
          ? 'rgba(62, 206, 128, 0.85)'
          : isDark
          ? 'rgba(255, 132, 96, 0.85)'
          : 'rgba(194, 46, 31, 0.78)';
        ctx.lineWidth = 2.2;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.arc(center.x, center.y, radiusPx, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      } else {
        // 单列优先指向奇术（炎/火/囚/枉/水/日/朋）：高亮所指整列
        ctx.fillStyle = isDark ? 'rgba(255, 96, 74, 0.2)' : 'rgba(194, 46, 31, 0.14)';
        ctx.fillRect(col * cellW, 0, cellW, this.canvasH);
      }
      return;
    }

    // 驻场兵种/建筑：森与众横跨三列，常规单位高亮单列下半场，远程炮塔同步展示射程覆盖线
    const spansThreeCols = skKey === 'THORN_WALL_3COL' || cfg.spawnCount >= 3;
    ctx.fillStyle = isDark ? 'rgba(72, 224, 164, 0.18)' : 'rgba(38, 125, 87, 0.15)';
    if (spansThreeCols) {
      ctx.fillRect(0, this.canvasH * 0.5, this.canvasW, this.canvasH * 0.5);
    } else {
      ctx.fillRect(col * cellW, this.canvasH * 0.5, cellW, this.canvasH * 0.5);
    }

    const clampedY = Math.max(0.55, Math.min(2.35, hoverY));
    const dropPos = this.boardToCanvas(spansThreeCols && skKey === 'THORN_WALL_3COL' ? 1 : col, clampedY);
    ctx.strokeStyle = isDark ? 'rgba(82, 236, 174, 0.82)' : 'rgba(34, 126, 86, 0.78)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(dropPos.x, dropPos.y, 20, 0, Math.PI * 2);
    ctx.stroke();

    if (cfg.rangeCells >= 2.8) {
      const reachY = Math.min(4.95, clampedY + cfg.rangeCells);
      const reachCanvas = this.boardToCanvas(col, reachY);
      ctx.save();
      ctx.strokeStyle = isDark ? 'rgba(240, 198, 96, 0.75)' : 'rgba(182, 112, 22, 0.72)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(dropPos.x, dropPos.y - 18);
      ctx.lineTo(dropPos.x, reachCanvas.y);
      ctx.moveTo(col * cellW + 10, reachCanvas.y);
      ctx.lineTo((col + 1) * cellW - 10, reachCanvas.y);
      ctx.stroke();
      ctx.restore();
    }
  }

  private resolveFloatColor(kind: FloatKind, isDark: boolean): string {
    if (kind === 'heal') return isDark ? '#54efb2' : '#1f7a50';
    if (kind === 'commander') return isDark ? '#ff6f5c' : '#b82518';
    if (kind === 'enemy_dmg') return isDark ? '#ff7c68' : '#b82518';
    return isDark ? '#f7ecd6' : '#26211c';
  }

  private computeUnitSeparationOffsets(
    units: ReadonlyArray<Readonly<UnitSlot>>,
    cellW: number
  ): Map<number, { dx: number; dy: number }> {
    const offsets = new Map<number, { dx: number; dy: number }>();
    const maxSpread = Math.min(28, Math.max(16, (cellW - 44) * 0.42));

    for (let col = 0; col < 3; col++) {
      const lane = units
        .filter((u) => !u.spansAllCols && u.col === col)
        .sort((a, b) => a.y - b.y || a.owner - b.owner || a.uid - b.uid);

      let i = 0;
      while (i < lane.length) {
        const cluster: Readonly<UnitSlot>[] = [lane[i]];
        let j = i + 1;
        while (j < lane.length && Math.abs(lane[j].y - cluster[cluster.length - 1].y) < 0.72) {
          cluster.push(lane[j]);
          j++;
        }

        if (cluster.length === 2) {
          const [a, b] = cluster;
          const signA = a.owner !== b.owner ? (a.owner === 0 ? -1 : 1) : -1;
          offsets.set(a.uid, { dx: signA * Math.min(20, maxSpread), dy: a.owner === 0 ? 5 : -5 });
          offsets.set(b.uid, { dx: -signA * Math.min(20, maxSpread), dy: b.owner === 0 ? 5 : -5 });
        } else if (cluster.length >= 3) {
          const n = cluster.length;
          for (let k = 0; k < n; k++) {
            const frac = n > 1 ? (k / (n - 1)) * 2 - 1 : 0;
            const rowJitter = (k % 2 === 0 ? -1 : 1) * 7;
            offsets.set(cluster[k].uid, {
              dx: frac * maxSpread,
              dy: rowJitter,
            });
          }
        }
        i = j;
      }
    }
    return offsets;
  }

  private drawBoardUnit(
    ctx: CanvasRenderingContext2D,
    u: Readonly<UnitSlot>,
    anim: UnitAnimState,
    cellW: number
  ): void {
    const isDark = this.themeMode === 'dark';
    const isWall = u.spansAllCols;
    const baseW = isWall ? Math.min(this.canvasW - 24, cellW * 2.65) : u.cfg.tier === 3 ? 52 : 44;
    const baseH = isWall ? 38 : u.cfg.tier === 3 ? 52 : 44;

    const breath = Math.sin(this.totalTimeSec * 4.2 + u.uid) * 0.035;
    let scaleX = 1 + breath;
    let scaleY = 1 - breath;
    let offsetY = 0;
    let rot = 0;

    if (anim.spawnPopSec > 0) {
      const p = anim.spawnPopSec / 0.22;
      scaleX *= 1 + p * 0.4;
      scaleY *= 1 + p * 0.4;
    }

    if (anim.strikeTimeSec > 0) {
      const elapsed = 0.26 - anim.strikeTimeSec;
      if (elapsed < 0.08) {
        offsetY = -anim.strikeDir * 6;
        rot = -0.18 * anim.strikeDir;
        scaleX = 0.92;
      } else if (elapsed < 0.15) {
        offsetY = anim.strikeDir * 15;
        rot = 0.12 * anim.strikeDir;
        scaleX = 1.24;
        scaleY = 0.86;
      }
    }

    ctx.save();
    ctx.translate(anim.renderX, anim.renderY + offsetY);
    ctx.rotate(rot);
    ctx.scale(scaleX, scaleY);

    const halfW = baseW * 0.5;
    const halfH = baseH * 0.5;
    const frameKey =
      u.cfg.tier === 3 ? 'tileFrameT3' : u.cfg.tier === 2 ? 'tileFrameT2' : 'tileFrameT1';
    const frameImg = this.assets.getReadyImage(frameKey);
    const factionStroke =
      u.betrayMs > 0
        ? isDark
          ? '#d07cff'
          : '#8b32b8'
        : u.owner === 0
        ? isDark
          ? '#4be6a8'
          : '#258259'
        : isDark
        ? '#ff5f4d'
        : '#c22b1e';

    if (frameImg && !isWall) {
      if (isDark) {
        ctx.save();
        ctx.shadowColor = u.owner === 0 ? 'rgba(72, 230, 168, 0.58)' : 'rgba(255, 88, 70, 0.62)';
        ctx.shadowBlur = 10;
        ctx.drawImage(frameImg, -halfW - 4, -halfH - 4, baseW + 8, baseH + 8);
        ctx.restore();
      } else {
        ctx.drawImage(frameImg, -halfW - 4, -halfH - 4, baseW + 8, baseH + 8);
      }

      if (u.owner === 1) {
        this.roundRect(ctx, -halfW + 3, -halfH + 3, baseW - 6, baseH - 6, 6);
        ctx.fillStyle =
          anim.hitFlashSec > 0
            ? 'rgba(255, 190, 170, 0.78)'
            : isDark
            ? 'rgba(56, 20, 20, 0.9)'
            : 'rgba(38, 26, 24, 0.86)';
        ctx.fill();
      } else if (anim.hitFlashSec > 0) {
        this.roundRect(ctx, -halfW + 3, -halfH + 3, baseW - 6, baseH - 6, 6);
        ctx.fillStyle = 'rgba(255, 196, 176, 0.65)';
        ctx.fill();
      }

      this.roundRect(ctx, -halfW - 1, -halfH - 1, baseW + 2, baseH + 2, 9);
      ctx.strokeStyle = factionStroke;
      ctx.lineWidth = u.owner === 1 || u.betrayMs > 0 ? 2.4 : 2.0;
      ctx.stroke();
    } else {
      const fill =
        anim.hitFlashSec > 0
          ? '#ffd8cc'
          : u.owner === 0
          ? isDark
            ? '#f2ead8'
            : '#fbf5e6'
          : isDark
          ? '#3b1919'
          : '#2b2220';

      this.roundRect(ctx, -halfW, -halfH, baseW, baseH, 8);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = u.cfg.tier === 3 || u.betrayMs > 0 || u.owner === 1 ? 2.6 : 2.0;
      ctx.strokeStyle = factionStroke;
      ctx.stroke();
    }

    if (u.shield > 0) {
      this.roundRect(ctx, -halfW - 3.5, -halfH - 3.5, baseW + 7, baseH + 7, 10);
      ctx.strokeStyle = isDark ? 'rgba(255, 208, 92, 0.96)' : 'rgba(220, 162, 34, 0.92)';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }

    if (u.poisonMs > 0) {
      ctx.fillStyle = 'rgba(46, 168, 96, 0.3)';
      this.roundRect(ctx, -halfW, -halfH, baseW, baseH, 8);
      ctx.fill();
    }
    if (u.burnMs > 0) {
      ctx.fillStyle = 'rgba(236, 82, 34, 0.28)';
      this.roundRect(ctx, -halfW, -halfH, baseW, baseH, 8);
      ctx.fill();
    }
    if (u.frenzyMs > 0) {
      ctx.strokeStyle = 'rgba(250, 192, 54, 0.92)';
      ctx.lineWidth = 2.2;
      this.roundRect(ctx, -halfW - 1.5, -halfH - 1.5, baseW + 3, baseH + 3, 9);
      ctx.stroke();
    }

    ctx.fillStyle =
      u.owner === 0
        ? u.cfg.tier === 3
          ? '#b22215'
          : '#1c1916'
        : '#fff1dc';
    ctx.font = `700 ${isWall ? 26 : u.cfg.tier === 3 ? 28 : 24}px "Kaiti SC", "STKaiti", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(u.wordId, 0, 1);

    const statusTag =
      u.betrayMs > 0
        ? '叛'
        : u.stunMs > 0
        ? '晕'
        : u.rootMs > 0
        ? '缚'
        : u.weakenMs > 0
        ? '弱'
        : u.poisonMs > 0
        ? '毒'
        : '';
    if (statusTag) {
      ctx.fillStyle =
        u.betrayMs > 0 ? '#8e32c9' : statusTag === '毒' ? '#1f8452' : '#c42b1c';
      ctx.beginPath();
      ctx.arc(halfW - 2, -halfH + 2, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff9ee';
      ctx.font = '700 10px sans-serif';
      ctx.fillText(statusTag, halfW - 2, -halfH + 2.5);
    }

    ctx.restore();

    const barW = Math.min(54, baseW);
    const barX = anim.renderX - barW * 0.5;
    const barY = anim.renderY - halfH - 10;
    const hpRatio = Math.max(0, Math.min(1, u.hp / u.maxHp));
    ctx.fillStyle = isDark ? 'rgba(8, 10, 14, 0.85)' : 'rgba(28, 24, 20, 0.55)';
    ctx.fillRect(barX - 1, barY - 1, barW + 2, 6);
    ctx.fillStyle =
      u.owner === 0
        ? isDark
          ? '#4be6a8'
          : '#25875c'
        : isDark
        ? '#ff5f4d'
        : '#d63222';
    ctx.fillRect(barX, barY, barW * hpRatio, 4);
    if (u.shield > 0) {
      const shRatio = Math.min(1, u.shield / u.maxHp);
      ctx.fillStyle = '#ffd159';
      ctx.fillRect(barX, barY - 3, barW * shRatio, 2);
    }
  }

  private roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ): void {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  private spawnInkDroplets(x: number, y: number, count: number, isCinnabar: boolean): void {
    for (let i = 0; i < count; i++) {
      const angle = ((Math.PI * 2) / count) * i + (Math.random() - 0.5) * 0.5;
      const speed = 75 + Math.random() * 115;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        r: 2.5 + (i % 3) * 1.4,
        life: 0.28 + Math.random() * 0.12,
        maxLife: 0.4,
        cinnabar: isCinnabar && i % 3 !== 0,
      });
    }
  }

  private spawnRadicalDecompose(wordId: string, x: number, y: number): void {
    const cfg = this.sim.getWordConfig(wordId);
    const parts = cfg?.decomposeInto ?? [wordId, ''];
    parts.forEach((ch, idx) => {
      if (!ch) return;
      const dir = idx === 0 ? -1 : 1;
      this.shards.push({
        char: ch,
        x: x + dir * 6,
        y,
        vx: dir * (55 + Math.random() * 38),
        vy: 18 + Math.random() * 24,
        angle: 0,
        vAngle: dir * (1.8 + Math.random() * 1.5),
        life: 0.38,
        maxLife: 0.38,
      });
    });
  }

  private spawnSpriteVfx(
    key: WebVfxKey,
    x: number,
    y: number,
    scale = 1.0,
    rotationRad = 0
  ): void {
    this.activeVfx.push({
      key,
      x,
      y,
      scale,
      rotationRad,
      elapsedSec: 0,
    });
  }

  private spawnBenchMergeBurst(slotIndex: number, tier: 1 | 2 | 3): void {
    const slotEl = this.benchTrayEl.querySelector<HTMLElement>(`.bench-slot[data-slot="${slotIndex}"]`);
    if (!slotEl) return;
    const stageRect = this.stageEl.getBoundingClientRect();
    const slotRect = slotEl.getBoundingClientRect();
    const burst = document.createElement('div');
    burst.className = tier >= 3 ? 'bench-merge-burst tier-3' : 'bench-merge-burst';
    burst.style.left = `${(slotRect.left + slotRect.width * 0.5 - stageRect.left).toFixed(1)}px`;
    burst.style.top = `${(slotRect.top + slotRect.height * 0.5 - stageRect.top).toFixed(1)}px`;
    this.stageEl.appendChild(burst);
    window.setTimeout(() => burst.remove(), 460);
  }

  private triggerPaperweightDropOverlay(): void {
    this.paperweightSlamLayerEl.innerHTML = '<div class="paperweight-slam-prop"></div>';
    this.paperweightSlamLayerEl.classList.remove('hidden');
    window.setTimeout(() => {
      this.paperweightSlamLayerEl.classList.add('hidden');
      this.paperweightSlamLayerEl.innerHTML = '';
    }, 1080);
  }

  private showSpellBanner(text: string, topToast = false): void {
    this.spellBannerLayerEl.innerHTML = '';
    const el = document.createElement('div');
    el.className = topToast ? 'spell-stamp-pop top-toast' : 'spell-stamp-pop';
    el.textContent = text;
    this.spellBannerLayerEl.appendChild(el);
    window.setTimeout(() => el.remove(), 950);
  }

  private showGlobalToast(text: string): void {
    if (this.toastHideTimer !== null) {
      window.clearTimeout(this.toastHideTimer);
    }
    this.globalToastEl.textContent = text;
    this.globalToastEl.classList.remove('hidden');
    this.toastHideTimer = window.setTimeout(() => {
      this.globalToastEl.classList.add('hidden');
      this.toastHideTimer = null;
    }, 2400);
  }

  private triggerHitstop(ms: number): void {
    const end = performance.now() + ms;
    if (end > this.hitstopEndMs) this.hitstopEndMs = end;
  }

  private triggerShake(ampPx: number, durationSec: number): void {
    if (ampPx >= this.shakeAmpPx || this.shakeRemainSec <= 0) {
      this.shakeAmpPx = ampPx;
      this.shakeDurationSec = Math.max(0.04, durationSec);
      this.shakeRemainSec = this.shakeDurationSec;
    }
  }

  private nextComboPitch(): number {
    const now = performance.now();
    if (now - this.lastComboMs > 4000) this.comboCount = 0;
    this.lastComboMs = now;
    const pitch = 1.0 + Math.min(this.comboCount, 8) * 0.07;
    this.comboCount++;
    return pitch;
  }

  // ==========================================================================
  // 6. HUD 刷新、结算大印与按钮交互
  // ==========================================================================

  private refreshHud(): void {
    const s0 = this.sim.sides[0];
    const s1 = this.sim.sides[1];

    const hp0 = Math.max(0, Math.round(s0.commanderHp));
    const hp1 = Math.max(0, Math.round(s1.commanderHp));
    this.allyHpTextEl.textContent = `${hp0} / ${s0.maxCommanderHp}`;
    this.enemyHpTextEl.textContent = `${hp1} / ${s1.maxCommanderHp}`;
    this.allyHpFillEl.style.width = `${Math.max(0, Math.min(100, (hp0 / s0.maxCommanderHp) * 100))}%`;
    this.enemyHpFillEl.style.width = `${Math.max(0, Math.min(100, (hp1 / s1.maxCommanderHp) * 100))}%`;

    this.inkCountEl.textContent = String(s0.ink);
    this.doubleBadgeEl.classList.toggle('hidden', !s0.doubleNextDeploy);

    const inTut = this.tutorialStep !== TutorialStep.INACTIVE && this.tutorialStep !== TutorialStep.COMPLETED;
    const sec = Math.max(0, this.sim.phaseTimerMs / 1000).toFixed(1);
    this.waveStatusEl.classList.toggle('overtime', this.sim.isOvertime && !inTut);

    if (inTut) {
      this.waveStatusEl.textContent = '首局演武 · 新手引导';
    } else if (this.sim.isOvertime && this.sim.phase === MatchPhase.COMBAT) {
      this.waveStatusEl.textContent = `决胜死斗 · 天火焚印 ${sec}s`;
    } else if (this.sim.phase === MatchPhase.PREP) {
      this.waveStatusEl.textContent = `第 ${this.sim.currentWave}/${this.sim.spec.maxWaves} 波 · 备战 ${sec}s`;
    } else if (this.sim.phase === MatchPhase.COMBAT) {
      this.waveStatusEl.textContent = `第 ${this.sim.currentWave}/${this.sim.spec.maxWaves} 波 · 墨战 ${sec}s`;
    } else if (this.sim.phase === MatchPhase.RESCUE_FREEZE) {
      this.waveStatusEl.textContent = '主帅垂危 · 镇纸护印定格';
    } else {
      this.waveStatusEl.textContent = '战局已定';
    }

    if (!inTut) {
      this.forecastPillEl.textContent = this.sim.getEnemyWaveForecast();
    }

    const remainOmni = Math.max(0, BattleSim.MAX_OMNI_PER_MATCH - s0.omniUsedCount);
    this.adOmniSubEl.textContent = remainOmni > 0 ? `本局剩余 ${remainOmni}/${BattleSim.MAX_OMNI_PER_MATCH}` : '本局已用尽';

    this.drawBtn.disabled = inTut || s0.ink < 1 || s0.bench.length >= s0.benchCapacity;
    this.skipPrepBtn.disabled = inTut || this.sim.phase !== MatchPhase.PREP;
    this.adOmniBtn.disabled = inTut || remainOmni <= 0 || this.sim.phase === MatchPhase.FINISHED;
    this.adExpandBtn.disabled = inTut || s0.benchCapacity >= 7 || this.sim.phase === MatchPhase.FINISHED;
  }

  private showSettlement(isWin: boolean, fromTutorial = false): void {
    this.settlementShown = true;
    this.debugDrawerEl.classList.add('hidden');
    this.recipeQuickSheetEl.classList.add('hidden');
    this.closeOmniChoicePopover();

    const kind: BattleMatchKind = fromTutorial ? 'TUTORIAL' : this.matchKind;
    const { earnedJade, nextCampaignStage } = WebProfileService.recordMatchSettlement(
      kind,
      isWin,
      this.currentStage
    );

    this.sound.playCinnabarStamp(isWin ? 'VICTORY' : 'NORMAL');
    this.sound.playVoice(isWin ? 'victory' : 'defeat', 'HIGH');
    this.settleStampEl.textContent = isWin ? '大捷' : '惜败';
    this.settleStampEl.classList.toggle('defeat', !isWin);

    if (kind === 'TUTORIAL') {
      this.settleSubtitleEl.textContent = '演武大捷 · 已悟 1+1 拆合之道';
      this.settleJadeRewardEl.textContent = '水墨大营已开启 · 初始获赠 80 墨玉';
      this.nextLabelEl.textContent = '进入第 1 关正式博弈';
      this.replayBtnEl.classList.remove('hidden');
    } else if (kind === 'ARENA_SELF_TEST') {
      this.settleSubtitleEl.textContent = isWin
        ? '验阵结果：你的守擂阵被攻破（可继续调优阵位）'
        : '验阵结果：守擂残阵固若金汤！';
      this.settleJadeRewardEl.textContent = '自我验阵免损耗（不影响主线关数）';
      this.nextLabelEl.textContent = '返回设擂台继续调阵';
      this.replayBtnEl.classList.remove('hidden');
    } else if (kind === 'ARENA_CHALLENGE') {
      this.settleSubtitleEl.textContent = isWin
        ? `破擂大捷！成功击碎【${this.activeArenaChallenge?.n ?? '擂主'}】残阵`
        : '攻擂惜败 · 调整克制合字再破此阵';
      this.settleJadeRewardEl.textContent = isWin
        ? `+${earnedJade} 墨玉（含 +45 破擂重赏）已入大营待领池`
        : `+${earnedJade} 墨玉慰劳已入大营待领池`;
      this.nextLabelEl.textContent = isWin ? '返回水墨大营领赏' : '再战此擂';
      this.replayBtnEl.classList.toggle('hidden', !isWin);
    } else {
      this.settleSubtitleEl.textContent = isWin
        ? `第 ${this.currentStage} 关破阵成功！`
        : `第 ${this.currentStage} 关功亏一篑，可回大营研习升阶再战`;
      this.settleJadeRewardEl.textContent = `+${earnedJade} 墨玉战利品已入大营待领池`;
      this.nextLabelEl.textContent = isWin ? `挑战第 ${nextCampaignStage} 关` : '再战本关';
      this.replayBtnEl.classList.toggle('hidden', !isWin);
    }

    this.settleStatsEl.innerHTML = `
      <div><span class="settle-stat-val">${this.sim.isOvertime ? '死斗' : this.sim.currentWave}</span>波次</div>
      <div><span class="settle-stat-val">${this.mergeCountThisMatch}</span>合字次数</div>
      <div><span class="settle-stat-val">${this.deployCountThisMatch}</span>上阵字数</div>
    `;

    this.settleModalEl.classList.remove('hidden');
  }

  private bindUiEvents(): void {
    // 首页入口与操作
    document.getElementById('btn-home-campaign')?.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playCinnabarStamp('NORMAL');
      this.startStandardMatch(WebProfileService.getCurrentStage());
    });

    document.getElementById('btn-home-arena')?.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playUiTapOrBounce(false);
      this.openArenaPanel();
    });

    document.getElementById('btn-open-codex')?.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playUiTapOrBounce(false);
      this.openCodexPanel();
    });

    document.getElementById('btn-home-tutorial')?.addEventListener('click', () => {
      this.sound.unlock();
      this.startTutorialMatch();
    });

    document.getElementById('btn-claim-normal')?.addEventListener('click', () => {
      this.sound.unlock();
      const gain = WebProfileService.claimJadePool(false);
      if (gain > 0) {
        this.sound.playInkDroplet();
        this.showGlobalToast(`入库 +${gain} 墨玉！`);
        this.refreshHomeView();
      }
    });

    document.getElementById('btn-claim-ad')?.addEventListener('click', () => {
      this.sound.unlock();
      const mult = WebProfileService.getDynamicAdMultiplier();
      const gain = WebProfileService.claimJadePool(true);
      if (gain > 0) {
        this.sound.playCinnabarStamp('NORMAL');
        this.showGlobalToast(`动态 ${mult}x 翻倍入库 +${gain} 墨玉！`);
        this.refreshHomeView();
      }
    });

    // 《千字兵谱》面板按钮
    document.getElementById('btn-close-codex')?.addEventListener('click', () => {
      this.sound.playUiTapOrBounce(false);
      this.codexPanelEl.classList.add('hidden');
      this.refreshHomeView();
    });

    this.btnCodexRubbingEl.addEventListener('click', () => {
      this.sound.unlock();
      const gain = WebProfileService.claimFirstRubbingJade(this.selectedCodexWordId);
      if (gain > 0) {
        this.sound.playCinnabarStamp('NORMAL');
        this.showGlobalToast(`初见拓印礼：+${gain} 墨玉！`);
        this.renderCodexPanel();
        this.refreshHomeView();
      }
    });

    this.btnCodexUpgradeEl.addEventListener('click', () => {
      this.sound.unlock();
      const cfg = this.baseWordMap.get(this.selectedCodexWordId);
      if (!cfg) return;
      if (WebProfileService.tryUpgradeWord(cfg.id, cfg.tier)) {
        const lv = WebProfileService.getWordLevel(cfg.id);
        this.sound.playComboMerge(1.14, cfg.tier);
        this.showGlobalToast(`【${cfg.id}】研习升至 +${lv} 阶（属性 +${lv * 8}%）！`);
        this.renderCodexPanel();
        this.refreshHomeView();
      } else {
        this.sound.playUiTapOrBounce(true);
      }
    });

    // 【设擂斗字】面板按钮
    document.getElementById('btn-close-arena')?.addEventListener('click', () => {
      this.sound.playUiTapOrBounce(false);
      this.arenaPanelEl.classList.add('hidden');
      this.refreshHomeView();
    });

    document.getElementById('btn-arena-selftest')?.addEventListener('click', () => {
      this.sound.unlock();
      const saved = this.saveCurrentArenaDraft();
      if (saved) {
        this.startArenaMatch(saved, true);
      }
    });

    document.getElementById('btn-arena-share')?.addEventListener('click', () => {
      this.sound.unlock();
      void this.shareCurrentArenaDraft();
    });

    document.getElementById('btn-accept-challenge')?.addEventListener('click', () => {
      this.sound.unlock();
      if (this.incomingFriendArena) {
        const target = this.incomingFriendArena;
        this.incomingFriendArena = null;
        this.startArenaMatch(target, false);
      }
    });

    document.getElementById('btn-dismiss-challenge')?.addEventListener('click', () => {
      this.sound.playUiTapOrBounce(false);
      this.arenaChallengeModalEl.classList.add('hidden');
      this.showHomeScreen();
    });

    // 局内顶部与主操按钮
    document.getElementById('btn-go-home')?.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playUiTapOrBounce(false);
      this.showHomeScreen();
    });

    document.getElementById('btn-recipe-book')?.addEventListener('click', () => {
      this.sound.playUiTapOrBounce(false);
      this.debugDrawerEl.classList.add('hidden');
      this.recipeQuickSheetEl.classList.toggle('hidden');
    });

    document.getElementById('btn-recipe-close')?.addEventListener('click', () => {
      this.recipeQuickSheetEl.classList.add('hidden');
    });

    this.omniChoiceBackdropEl.addEventListener('click', () => {
      this.sound.playUiTapOrBounce(true);
      this.closeOmniChoicePopover();
    });

    this.drawBtn.addEventListener('click', () => {
      this.sound.unlock();
      const drawn = this.sim.drawRootToBench(0);
      if (drawn) {
        this.sound.playInkDroplet();
        this.sim.drainEvents((ev) => this.handleSimEvent(ev));
        this.renderBench();
      } else {
        this.sound.playUiTapOrBounce(true);
      }
    });

    this.skipPrepBtn.addEventListener('click', () => {
      this.sound.unlock();
      this.sim.skipPrepAndStartCombat();
      this.sim.drainEvents((ev) => this.handleSimEvent(ev));
    });

    this.adOmniBtn.addEventListener('click', () => {
      this.sound.unlock();
      const slot = this.sim.grantOmniInk(0);
      if (slot >= 0) {
        this.sound.playCinnabarStamp('NORMAL');
        this.showSpellBanner('神来之笔 · 获【★万能墨滴】', true);
        this.sim.drainEvents((ev) => this.handleSimEvent(ev));
        this.renderBench();
      } else {
        this.sound.playUiTapOrBounce(true);
        this.showSpellBanner('本局神来之笔已达 2 次上限', true);
      }
    });

    this.adExpandBtn.addEventListener('click', () => {
      this.sound.unlock();
      this.sim.expandBenchViaAd(0, 7, 2);
      this.sound.playInkDroplet();
      this.showSpellBanner('扩充砚台 · 7 格 + 2 墨', true);
      this.sim.drainEvents((ev) => this.handleSimEvent(ev));
      this.renderBench();
    });

    const toggleThemeHandler = () => {
      this.sound.unlock();
      this.sound.playUiTapOrBounce(false);
      const next: ThemeMode = this.themeMode === 'dark' ? 'light' : 'dark';
      localStorage.setItem(STORAGE_THEME_KEY, next);
      this.applyTheme(next);
    };
    this.themeBtn.addEventListener('click', toggleThemeHandler);
    this.homeThemeBtn.addEventListener('click', toggleThemeHandler);

    const toggleMuteHandler = () => {
      const muted = this.sound.toggleMute();
      for (const btn of [this.muteBtn, this.homeMuteBtn]) {
        btn.classList.toggle('muted', muted);
        btn.textContent = muted ? '静' : '音';
        btn.setAttribute('aria-pressed', String(muted));
        btn.title = muted ? '已静音（点击开启音效）' : '静音/开启音效';
      }
    };
    this.muteBtn.addEventListener('click', toggleMuteHandler);
    this.homeMuteBtn.addEventListener('click', toggleMuteHandler);

    this.skipTutBtn.addEventListener('click', () => {
      this.sound.unlock();
      WebProfileService.markTutorialDone();
      this.startStandardMatch(1);
    });

    document.getElementById('btn-confirm-rescue')?.addEventListener('click', () => {
      this.sound.unlock();
      this.sim.triggerPaperweightRescue(0);
      this.sim.drainEvents((ev) => this.handleSimEvent(ev));
      this.renderBench();
    });

    document.getElementById('btn-decline-rescue')?.addEventListener('click', () => {
      this.sound.unlock();
      this.rescueModalEl.classList.add('hidden');
      this.sim.declineRescue(0);
      this.sim.drainEvents((ev) => this.handleSimEvent(ev));
    });

    document.getElementById('btn-next-match')?.addEventListener('click', () => {
      this.sound.unlock();
      if (this.matchKind === 'TUTORIAL') {
        this.startStandardMatch(1);
      } else if (this.matchKind === 'ARENA_SELF_TEST') {
        this.showHomeScreen();
        this.openArenaPanel();
      } else if (this.matchKind === 'ARENA_CHALLENGE') {
        if (this.sim.winner === 0 || !this.activeArenaChallenge) {
          this.showHomeScreen();
        } else {
          this.startArenaMatch(this.activeArenaChallenge, false);
        }
      } else {
        this.startStandardMatch(WebProfileService.getCurrentStage());
      }
    });

    document.getElementById('btn-replay-match')?.addEventListener('click', () => {
      this.sound.unlock();
      if (this.matchKind === 'TUTORIAL') {
        this.startTutorialMatch();
      } else if (this.matchKind === 'ARENA_SELF_TEST' && this.activeArenaChallenge) {
        this.startArenaMatch(this.activeArenaChallenge, true);
      } else if (this.matchKind === 'ARENA_CHALLENGE' && this.activeArenaChallenge) {
        this.startArenaMatch(this.activeArenaChallenge, false);
      } else {
        this.startStandardMatch(this.currentStage);
      }
    });

    document.getElementById('btn-settle-home')?.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playUiTapOrBounce(false);
      this.showHomeScreen();
    });

    // 调试抽屉开关与按钮
    document.getElementById('btn-debug-toggle')?.addEventListener('click', () => {
      this.recipeQuickSheetEl.classList.add('hidden');
      this.debugDrawerEl.classList.toggle('hidden');
    });
    document.getElementById('btn-debug-close')?.addEventListener('click', () => {
      this.debugDrawerEl.classList.add('hidden');
    });

    this.debugDrawerEl.querySelectorAll<HTMLButtonElement>('[data-stage]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.stage;
        if (key === 'home') {
          WebProfileService.markTutorialDone();
          this.showHomeScreen();
        } else if (key === 'tut') {
          this.startTutorialMatch();
        } else {
          WebProfileService.markTutorialDone();
          this.startStandardMatch(Number(key) || 1);
        }
        this.debugDrawerEl.classList.add('hidden');
      });
    });

    document.getElementById('btn-debug-grant')?.addEventListener('click', () => {
      const wid = this.debugWordSelect.value;
      if (!wid) return;
      const s0 = this.sim.sides[0];
      if (s0.bench.length >= s0.benchCapacity) s0.benchCapacity++;
      s0.bench.push(wid);
      this.renderBench();
    });

    document.getElementById('btn-debug-ink')?.addEventListener('click', () => {
      this.sim.sides[0].ink += 5;
      this.refreshHud();
    });

    document.getElementById('btn-debug-overtime')?.addEventListener('click', () => {
      if (this.tutorialStep !== TutorialStep.INACTIVE) {
        this.startStandardMatch(3);
      }
      this.sim.currentWave = this.sim.spec.maxWaves;
      this.sim.skipPrepAndStartCombat();
      this.sim.phaseTimerMs = 100;
      this.sim.step(100);
      this.sim.drainEvents((ev) => this.handleSimEvent(ev));
      this.debugDrawerEl.classList.add('hidden');
    });

    document.getElementById('btn-debug-rescue')?.addEventListener('click', () => {
      if (this.tutorialStep !== TutorialStep.INACTIVE) {
        this.startStandardMatch(3);
      }
      this.sim.setRescueFreezeEnabled(true);
      this.sim.skipPrepAndStartCombat();
      this.sim.sides[0].rescueUsed = false;
      this.sim.sides[0].commanderHp = 30;
      this.sim.sides[1].bench.push('焱');
      this.sim.deployFromBench(1, this.sim.sides[1].bench.length - 1, 1);
      this.sim.drainEvents((ev) => this.handleSimEvent(ev));
      this.debugDrawerEl.classList.add('hidden');
    });

    this.debugSpeedBtn.addEventListener('click', () => {
      this.speedMult = this.speedMult === 1 ? 2 : 1;
      this.debugSpeedBtn.textContent = `速度: ${this.speedMult}x`;
    });
  }

  private initTheme(): void {
    const saved = localStorage.getItem(STORAGE_THEME_KEY);
    if (saved === 'light' || saved === 'dark') {
      this.applyTheme(saved);
    } else {
      const prefersDark =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-color-scheme: dark)').matches;
      this.applyTheme(prefersDark ? 'dark' : 'light');
    }

    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      mq.addEventListener?.('change', (ev) => {
        if (!localStorage.getItem(STORAGE_THEME_KEY)) {
          this.applyTheme(ev.matches ? 'dark' : 'light');
        }
      });
    }
  }

  private applyTheme(mode: ThemeMode): void {
    this.themeMode = mode;
    document.documentElement.dataset.theme = mode;
    const isDark = mode === 'dark';
    for (const btn of [this.themeBtn, this.homeThemeBtn]) {
      if (!btn) continue;
      btn.textContent = isDark ? '昼' : '夜';
      btn.setAttribute('aria-pressed', String(isDark));
      btn.title = isDark ? '当前深色模式（点击切至浅色熟宣）' : '当前浅色模式（点击切至深色夜墨）';
    }
  }

  private populateDebugAndPlayerRecipes(): void {
    const options: Array<{ value: string; label: string }> = [
      { value: OMNI_WORD_ID, label: '★ 万能墨滴（通配）' },
      ...WORDS_DB.roots.map((w) => ({ value: w.id, label: `[1阶] ${w.id} · ${w.name}` })),
      ...WORDS_DB.synthesized.map((w) => ({
        value: w.id,
        label: `[${w.tier}阶] ${w.id} · ${w.name} (${w.tagLabel})`,
      })),
    ];
    this.debugWordSelect.innerHTML = options
      .map((o) => `<option value="${o.value}">${o.label}</option>`)
      .join('');

    this.debugRecipeListEl.innerHTML = WORDS_DB.recipes
      .map((r) => `<div class="recipe-item">${r.partA}+${r.partB}=${r.resultId}</div>`)
      .join('');

    this.playerRecipeListEl.innerHTML = WORDS_DB.recipes
      .map((r) => {
        const cfg = this.baseWordMap.get(r.resultId);
        const role = cfg ? getArchetypeRoleBadge(cfg.archetype) : null;
        return `<div class="player-recipe-chip">
          <span class="player-recipe-formula">${r.partA} + ${r.partB} → 【${r.resultId}】</span>
          <span class="player-recipe-tag">${cfg?.tier ?? 2}阶${role?.short ?? ''}·${cfg?.tagLabel ?? ''}</span>
        </div>`;
      })
      .join('');
  }
}

new InkWordDuelWebApp();
