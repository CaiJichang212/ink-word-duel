// assets/scripts/core/BattleSim.ts

export const OMNI_WORD_ID = '★';

export type WordTier = 1 | 2 | 3;
export type Archetype = 'INFANTRY' | 'TANK' | 'SPELL' | 'TOWER' | 'TRICK';
export type ArmorType = 'LIGHT' | 'HEAVY' | 'STRUCTURE' | 'NONE';
export type DirectorMode = 'MANUAL_PLAYER' | 'STAGE1_EASY_AI' | 'NORMAL_AI' | 'STAGE3_NEAR_MISS_AI';

export interface ArenaDefenseUnit {
  w: string;
  c: number;
  y: number;
}

export interface SkillSpec {
  effectKey: string;
  value: number;
  durationMs: number;
  cooldownMs: number;
  radiusCells: number;
  extraParam: number;
}

export interface WordConfig {
  id: string;
  name: string;
  tier: WordTier;
  archetype: Archetype;
  tagLabel: string;
  spawnCount: number;
  hp: number;
  atk: number;
  attackIntervalMs: number;
  moveSpeedCellsPerSec: number;
  rangeCells: number;
  armorType: ArmorType;
  decomposeInto: [string, string] | null;
  skill: SkillSpec;
}

export interface RecipeEntry {
  partA: string;
  partB: string;
  resultId: string;
}

export interface BoardSpec {
  cols: number;
  rows: number;
  tickMs: number;
  maxWaves: number;
  prepDurationMs: number;
  waveDurationMs: number;
  commanderHp: number;
  inkBenchSize: number;
  startingInk: number;
  inkPerWave: number;
}

export interface WordsDatabase {
  version: string;
  boardSpec: BoardSpec;
  roots: WordConfig[];
  synthesized: WordConfig[];
  recipes: RecipeEntry[];
  optionalExpansion?: {
    words: WordConfig[];
    recipes: RecipeEntry[];
  };
}

export enum MatchPhase {
  PREP = 0,
  COMBAT = 1,
  RESCUE_FREEZE = 2, // 主帅锁 1 血等待玩家选择是否看激励视频触发【镇纸护印】
  FINISHED = 3,
}

export enum SimEventType {
  PHASE_CHANGED = 1,
  BENCH_UPDATED = 2,
  UNIT_SPAWNED = 3,
  UNIT_MOVED = 4,
  UNIT_ATTACK = 5,
  UNIT_DAMAGED = 6,
  UNIT_HEALED = 7,
  UNIT_DIED = 8,
  SPELL_CAST = 9,
  COMMANDER_DAMAGED = 10,
  RESCUE_PROMPT = 11,
  PAPERWEIGHT_SLAM = 12,
  MATCH_ENDED = 13,
}

/** 预分配复用事件结构，避免战斗 Tick 内频繁创建对象 */
export interface SimEvent {
  type: SimEventType;
  side: 0 | 1;
  uid: number;
  targetUid: number;
  wordId: string;
  col: number;
  y: number;
  value: number;
  extra: number;
}

export interface UnitSlot {
  active: boolean;
  uid: number;
  wordId: string;
  cfg: WordConfig;
  owner: 0 | 1;
  col: number;
  y: number;
  hp: number;
  maxHp: number;
  atk: number;
  shield: number;
  shieldMs: number;
  atkTimerMs: number;
  skillTimerMs: number;
  stunMs: number;
  rootMs: number;
  burnDps: number;
  burnMs: number;
  poisonDps: number;
  poisonMs: number;
  weakenRatio: number;
  weakenMs: number;
  frenzyBonus: number;
  frenzyMs: number;
  slowRatio: number;
  slowMs: number;
  betrayMs: number;
  spansAllCols: boolean;
  isWood: boolean;
}

export interface CommanderSide {
  id: 0 | 1;
  mode: DirectorMode;
  commanderHp: number;
  maxCommanderHp: number;
  ink: number;
  benchCapacity: number;
  bench: string[];
  doubleNextDeploy: boolean;
  rescueUsed: boolean;
  omniUsedCount: number;
  aiSpellTimerMs: number;
  graveyardWordIds: string[];
  graveyardCols: number[];
  graveyardCount: number;
}

// ============================================================================
// 1. 支持【万能墨滴 ★】通配的 O(1) 二元合成引擎
// ============================================================================

export class SynthesisEngine {
  private pairToResult = new Map<string, string>();
  private adjacencyPreview = new Map<string, Map<string, string>>();
  private omniBestUpgrade = new Map<string, string>();
  private omniCandidates = new Map<string, string[]>();

  constructor(recipes: RecipeEntry[], wordLookup: Map<string, WordConfig>) {
    for (const { partA, partB, resultId } of recipes) {
      const key = this.makeKey(partA, partB);
      this.pairToResult.set(key, resultId);
      this.registerPreview(partA, partB, resultId);
      if (partA !== partB) {
        this.registerPreview(partB, partA, resultId);
      }
      this.registerOmniCandidate(partA, partB, resultId, wordLookup);
      this.registerOmniCandidate(partB, partA, resultId, wordLookup);
    }
    // 按阶位降序整理每个汉字与 ★ 万能墨滴的全部合法分支候选
    for (const [baseWord, list] of this.omniCandidates.entries()) {
      list.sort((a, b) => {
        const ta = wordLookup.get(a)?.tier ?? 1;
        const tb = wordLookup.get(b)?.tier ?? 1;
        if (tb !== ta) return tb - ta;
        const prio = (id: string) => (id === '焚' || id === '焱' || id === '晶' ? 1 : 0);
        return prio(b) - prio(a);
      });
      if (list.length > 0 && !this.omniBestUpgrade.has(baseWord)) {
        this.omniBestUpgrade.set(baseWord, list[0]);
      }
    }
    // 注册 ★ 万能墨滴的全局预览映射表
    this.adjacencyPreview.set(OMNI_WORD_ID, this.omniBestUpgrade);
    for (const [targetWord, bestRes] of this.omniBestUpgrade.entries()) {
      this.registerPreview(targetWord, OMNI_WORD_ID, bestRes);
    }
  }

  private makeKey(a: string, b: string): string {
    return a <= b ? `${a}+${b}` : `${b}+${a}`;
  }

  private registerPreview(src: string, target: string, res: string): void {
    let map = this.adjacencyPreview.get(src);
    if (!map) {
      map = new Map<string, string>();
      this.adjacencyPreview.set(src, map);
    }
    map.set(target, res);
  }

  private registerOmniCandidate(
    baseWord: string,
    partnerWord: string,
    resultId: string,
    lookup: Map<string, WordConfig>
  ): void {
    // ★ 代表任意 1 阶母字根：仅允许匹配另一半为 1 阶母字根的配方，防止 1 阶字直跳 3 阶神字
    const partnerCfg = lookup.get(partnerWord);
    if (partnerCfg && partnerCfg.tier !== 1) {
      return;
    }
    let list = this.omniCandidates.get(baseWord);
    if (!list) {
      list = [];
      this.omniCandidates.set(baseWord, list);
    }
    if (!list.includes(resultId)) {
      list.push(resultId);
    }

    const currentBest = this.omniBestUpgrade.get(baseWord);
    if (!currentBest) {
      this.omniBestUpgrade.set(baseWord, resultId);
      return;
    }
    const curCfg = lookup.get(currentBest);
    const nextCfg = lookup.get(resultId);
    // 默认择优（供 AI 与单结果直合使用）：优先阶位更高或跨系爆发代表字
    if (
      (nextCfg?.tier ?? 0) > (curCfg?.tier ?? 0) ||
      resultId === '焚' ||
      resultId === '焱' ||
      resultId === '晶'
    ) {
      this.omniBestUpgrade.set(baseWord, resultId);
    }
  }

  /** 返回某个字块与 ★ 万能墨滴组合时的全部可选产出汉字（如 林 -> ['焚', '森']，从 -> ['众', '坐']） */
  public getOmniMergeCandidates(baseWord: string): ReadonlyArray<string> {
    if (baseWord === OMNI_WORD_ID) return EMPTY_CANDIDATES;
    return this.omniCandidates.get(baseWord) ?? EMPTY_CANDIDATES;
  }

  /** 返回两个字块 1+1 合成的全部可选结果（含 ★ 多分支） */
  public getMergeCandidates(wordA: string, wordB: string): ReadonlyArray<string> {
    if (wordA === OMNI_WORD_ID && wordB === OMNI_WORD_ID) return EMPTY_CANDIDATES;
    if (wordA === OMNI_WORD_ID) return this.getOmniMergeCandidates(wordB);
    if (wordB === OMNI_WORD_ID) return this.getOmniMergeCandidates(wordA);
    const direct = this.pairToResult.get(this.makeKey(wordA, wordB));
    return direct ? [direct] : EMPTY_CANDIDATES;
  }

  public tryMerge(wordA: string, wordB: string, preferredResultId?: string): string | null {
    if (wordA === OMNI_WORD_ID && wordB === OMNI_WORD_ID) return null;
    if (wordA === OMNI_WORD_ID || wordB === OMNI_WORD_ID) {
      const base = wordA === OMNI_WORD_ID ? wordB : wordA;
      const cands = this.getOmniMergeCandidates(base);
      if (cands.length === 0) return null;
      if (preferredResultId && cands.includes(preferredResultId)) {
        return preferredResultId;
      }
      return this.omniBestUpgrade.get(base) ?? cands[0];
    }
    const direct = this.pairToResult.get(this.makeKey(wordA, wordB)) ?? null;
    if (direct && preferredResultId && preferredResultId !== direct) return null;
    return direct;
  }

  public getHighlightPreviews(heldWord: string): ReadonlyMap<string, string> {
    return this.adjacencyPreview.get(heldWord) ?? EMPTY_PREVIEW_MAP;
  }
}

const EMPTY_PREVIEW_MAP: ReadonlyMap<string, string> = new Map();
const EMPTY_CANDIDATES: ReadonlyArray<string> = [];
const DIVINE_TIER3_POOL = ['焱', '焚', '森', '垚', '晶', '众', '坐', '昭', '沼', '淡', '品'];

// ============================================================================
// 2. 前端低 GC 确定性战斗与动态导演核心
// ============================================================================

export class BattleSim {
  public static readonly MAX_UNITS = 64;
  public static readonly MAX_EVENTS = 256;
  public static readonly MAX_OMNI_PER_MATCH = 2;
  public static readonly OVERTIME_MAX_MS = 16000;
  private static readonly MAX_GRAVEYARD = 12;

  public readonly synth: SynthesisEngine;
  public readonly spec: BoardSpec;
  public readonly sides: [CommanderSide, CommanderSide];

  public phase: MatchPhase = MatchPhase.PREP;
  public currentWave = 1;
  public phaseTimerMs = 0;
  public isOvertime = false;
  public overtimeElapsedMs = 0;
  public pendingRescueSide: -1 | 0 | 1 = -1;
  public winner: -1 | 0 | 1 = -1;

  private wordMap = new Map<string, WordConfig>();
  private sideWordMaps: [Map<string, WordConfig>, Map<string, WordConfig>] = [
    new Map<string, WordConfig>(),
    new Map<string, WordConfig>(),
  ];
  private arenaDefenseWaves: [ArenaDefenseUnit[], ArenaDefenseUnit[], ArenaDefenseUnit[]] = [[], [], []];
  private side0BonusStartingInk = 0;
  private roots: WordConfig[];
  private rngState = 20270101;
  private tickAccumulatorMs = 0;
  private nextUid = 1;
  private enableRescueFreeze: boolean;

  // 预分配单位槽位与单帧无 GC 扫描缓存数组
  private readonly unitPool: UnitSlot[] = [];
  private readonly scratchEffSide0: UnitSlot[] = [];
  private readonly scratchEffSide1: UnitSlot[] = [];
  private effCount0 = 0;
  private effCount1 = 0;
  private rawOwnerCount: [number, number] = [0, 0];
  private critChance: [number, number] = [0, 0];
  private critMult: [number, number] = [1.5, 1.5];
  private scratchLaneCounts = [0, 0, 0];

  // 预分配事件环形队列
  private readonly eventBuffer: SimEvent[] = [];
  private eventCount = 0;

  constructor(
    db: WordsDatabase,
    options?: {
      seed?: number;
      side0Mode?: DirectorMode;
      side1Mode?: DirectorMode;
      side0Db?: WordsDatabase;
      side1Db?: WordsDatabase;
      arenaDefenseUnits?: ArenaDefenseUnit[];
      side0BonusStartingInk?: number;
      includeExpansion?: boolean;
      enableRescueFreeze?: boolean;
    }
  ) {
    this.spec = db.boardSpec;
    this.roots = db.roots;
    this.rngState = (options?.seed ?? Date.now()) >>> 0;
    this.enableRescueFreeze = options?.enableRescueFreeze ?? true;
    this.side0BonusStartingInk = Math.max(0, Math.round(options?.side0BonusStartingInk ?? 0));

    const populateMap = (target: Map<string, WordConfig>, srcDb: WordsDatabase): void => {
      for (const w of srcDb.roots) target.set(w.id, w);
      for (const w of srcDb.synthesized) target.set(w.id, w);
      if (options?.includeExpansion && srcDb.optionalExpansion) {
        for (const w of srcDb.optionalExpansion.words) target.set(w.id, w);
      }
    };

    populateMap(this.sideWordMaps[0], options?.side0Db ?? db);
    populateMap(this.sideWordMaps[1], options?.side1Db ?? db);
    this.wordMap = this.sideWordMaps[0];

    const dummyCfg = db.roots[0];
    const recipes = [...db.recipes];
    if (options?.includeExpansion && db.optionalExpansion) {
      recipes.push(...db.optionalExpansion.recipes);
    }

    this.synth = new SynthesisEngine(recipes, this.wordMap);

    // 若为【设擂斗字】好友残阵挑战，将最多 5 个守擂字按阶位/墨力分 3 波部署，杜绝第 1 波 30 墨齐冲死阵
    if (options?.arenaDefenseUnits && options.arenaDefenseUnits.length > 0) {
      this.scheduleArenaDefenseWaves(options.arenaDefenseUnits);
    }

    // 预分配 64 个单位实体槽与 256 个事件槽
    for (let i = 0; i < BattleSim.MAX_UNITS; i++) {
      this.unitPool.push(this.createEmptySlot(dummyCfg));
      this.scratchEffSide0.push(this.unitPool[i]);
      this.scratchEffSide1.push(this.unitPool[i]);
    }
    for (let i = 0; i < BattleSim.MAX_EVENTS; i++) {
      this.eventBuffer.push({
        type: SimEventType.PHASE_CHANGED,
        side: 0,
        uid: 0,
        targetUid: 0,
        wordId: '',
        col: 0,
        y: 0,
        value: 0,
        extra: 0,
      });
    }

    this.sides = [
      this.createSide(0, options?.side0Mode ?? 'MANUAL_PLAYER'),
      this.createSide(1, options?.side1Mode ?? 'NORMAL_AI'),
    ];

    this.startWavePrep(1);
  }

  public getWordConfig(wordId: string, sideId: 0 | 1 = 0): WordConfig | undefined {
    return this.sideWordMaps[sideId].get(wordId);
  }

  public setRescueFreezeEnabled(enabled: boolean): void {
    this.enableRescueFreeze = enabled;
  }

  /**
   * 兑现 GDD 顶部“敌方当前波次预告气泡”：
   * 读取敌方砚台已蓄势的最高阶奇术/诡道，或敌方场上核心三阶/二阶阵眼，生成战术预警文案。
   */
  public getEnemyWaveForecast(): string {
    if (this.isOvertime) {
      return '天火焚印 · 全军狂暴死斗直至将印碎裂！';
    }
    const enemyBench = this.sides[1].bench;
    let topBenchCfg: WordConfig | null = null;
    for (const wid of enemyBench) {
      const cfg = this.sideWordMaps[1].get(wid);
      if (cfg && (!topBenchCfg || cfg.tier > topBenchCfg.tier)) {
        topBenchCfg = cfg;
      }
    }
    if (topBenchCfg && topBenchCfg.tier >= 3) {
      return `敌阵蓄势三阶【${topBenchCfg.id}·${topBenchCfg.tagLabel}】，开战将发！`;
    }
    if (topBenchCfg && topBenchCfg.tier === 2) {
      return `敌方手握【${topBenchCfg.id}·${topBenchCfg.tagLabel}】，开战后择机施放`;
    }

    let topBoardCfg: WordConfig | null = null;
    for (let i = 0; i < BattleSim.MAX_UNITS; i++) {
      const u = this.unitPool[i];
      if (!u.active || u.hp <= 0 || u.owner !== 1) continue;
      if (!topBoardCfg || u.cfg.tier > topBoardCfg.tier) {
        topBoardCfg = u.cfg;
      }
    }
    if (topBoardCfg && topBoardCfg.tier >= 3) {
      return `敌军三阶【${topBoardCfg.id}·${topBoardCfg.tagLabel}】镇场，宜合奇术破之`;
    }
    if (this.arenaDefenseWaves[1].length > 0 && this.currentWave === 1) {
      const nextW = this.arenaDefenseWaves[1][0].w;
      return `守擂残阵：第 2 波将增援压轴【${nextW}】`;
    }
    return '抽字 1+1 合阵 · 墨战期亦可随时落子施符';
  }

  private scheduleArenaDefenseWaves(units: ArenaDefenseUnit[]): void {
    const valid = units
      .map((u) => ({ u, cfg: this.sideWordMaps[1].get(u.w) }))
      .filter((x): x is { u: ArenaDefenseUnit; cfg: WordConfig } => Boolean(x.cfg && x.cfg.spawnCount > 0));

    // 低阶/前排与阵地先发（第 1 波上限 20 墨），余下压轴高阶第 2 波集结，避免首波 30 墨秒杀又保持守擂压迫感
    valid.sort((a, b) => a.cfg.tier - b.cfg.tier || a.u.y - b.u.y);

    const inkCost = (tier: WordTier): number => (tier === 3 ? 10 : tier === 2 ? 6 : 3);
    let w1Ink = 0;

    for (const item of valid) {
      const cost = inkCost(item.cfg.tier);
      if (this.arenaDefenseWaves[0].length === 0 || w1Ink + cost <= 20) {
        this.arenaDefenseWaves[0].push(item.u);
        w1Ink += cost;
      } else {
        this.arenaDefenseWaves[1].push(item.u);
      }
    }
  }

  /** 返回当前场上所有存活单位的只读快照（用于视图渲染、调试与单元测试） */
  public getActiveUnits(): ReadonlyArray<Readonly<UnitSlot>> {
    const list: UnitSlot[] = [];
    for (let i = 0; i < BattleSim.MAX_UNITS; i++) {
      const u = this.unitPool[i];
      if (u.active && u.hp > 0) {
        list.push(u);
      }
    }
    return list;
  }

  /** 直接在指定格子召唤一枚汉字单位（用于教学残局、测试夹具与调试面板） */
  public spawnUnitDirect(wordId: string, owner: 0 | 1, col: number, customY?: number): UnitSlot | null {
    const cfg = this.sideWordMaps[owner].get(wordId);
    if (!cfg || cfg.spawnCount <= 0) return null;
    const clampedCol = Math.max(0, Math.min(this.spec.cols - 1, col));
    const spawnY = customY ?? this.defaultSpawnY(cfg, owner, 0);
    return this.allocateUnit(cfg, owner, clampedCol, spawnY);
  }

  /**
   * 表现层每帧调用（传入经 JuiceManager.getSimDeltaMs 处理后的毫秒增量）
   */
  public step(dtMs: number): void {
    if (dtMs <= 0 || this.phase === MatchPhase.FINISHED || this.phase === MatchPhase.RESCUE_FREEZE) {
      return;
    }

    if (this.phase === MatchPhase.PREP) {
      this.phaseTimerMs -= dtMs;
      if (this.phaseTimerMs <= 0) {
        this.enterCombatPhase();
      }
      return;
    }

    // COMBAT 固定步长推进（100ms / Tick）
    this.tickAccumulatorMs += dtMs;
    while (this.tickAccumulatorMs >= this.spec.tickMs && this.phase === MatchPhase.COMBAT) {
      this.tickAccumulatorMs -= this.spec.tickMs;
      this.phaseTimerMs -= this.spec.tickMs;
      this.stepCombatTick(this.spec.tickMs);

      if (this.phase !== MatchPhase.COMBAT) break;

      if (this.phaseTimerMs <= 0) {
        if (this.currentWave < this.spec.maxWaves) {
          this.startWavePrep(this.currentWave + 1);
        } else if (!this.isOvertime) {
          this.enterOvertimeSuddenDeath();
        } else {
          this.resolveMatchByRemainingHp();
        }
        break;
      }
    }
  }

  /**
   * 零分配消费当前帧累计的所有战斗事件
   */
  public drainEvents(consumer: (ev: Readonly<SimEvent>) => void): void {
    for (let i = 0; i < this.eventCount; i++) {
      consumer(this.eventBuffer[i]);
    }
    this.eventCount = 0;
  }

  /**
   * 主动跳过备战倒计时直接开战（玩家摆好阵后点击【出击】）
   */
  public skipPrepAndStartCombat(): void {
    if (this.phase === MatchPhase.PREP) {
      this.enterCombatPhase();
    }
  }

  // ==========================================================================
  // 玩家交互接口：抽字、砚台 1+1 合字、拖上 3×5 棋盘
  // ==========================================================================

  public drawRootToBench(sideId: 0 | 1): string | null {
    const side = this.sides[sideId];
    if (side.ink < 1 || side.bench.length >= side.benchCapacity) return null;
    const picked = this.roots[Math.floor(this.nextRandom() * this.roots.length)];
    side.ink -= 1;
    side.bench.push(picked.id);
    this.emitEvent(SimEventType.BENCH_UPDATED, sideId, 0, 0, picked.id, side.bench.length - 1, 0, side.ink, 0);
    return picked.id;
  }

  public mergeBenchSlots(
    sideId: 0 | 1,
    fromSlot: number,
    toSlot: number,
    preferredResultId?: string
  ): string | null {
    const side = this.sides[sideId];
    if (
      fromSlot === toSlot ||
      fromSlot < 0 ||
      toSlot < 0 ||
      fromSlot >= side.bench.length ||
      toSlot >= side.bench.length
    ) {
      return null;
    }
    const resId = this.synth.tryMerge(side.bench[fromSlot], side.bench[toSlot], preferredResultId);
    if (!resId) return null;

    side.bench[toSlot] = resId;
    side.bench.splice(fromSlot, 1);
    const adjustedSlot = fromSlot < toSlot ? toSlot - 1 : toSlot;
    this.emitEvent(SimEventType.BENCH_UPDATED, sideId, 0, 0, resId, adjustedSlot, 0, side.ink, 1);
    return resId;
  }

  /**
   * 校验当前盘面下某张法术/诡道牌是否具有有效作用目标（防止玩家在空场误拖纯增益/单体控制导致白白吞牌）
   */
  public canCastSpellMeaningfully(sideId: 0 | 1, wordId: string): { ok: boolean; reason?: string } {
    const cfg = this.sideWordMaps[sideId].get(wordId);
    if (!cfg || cfg.spawnCount > 0) return { ok: true };

    this.rebuildScratchSlices();
    const allies = sideId === 0 ? this.scratchEffSide0 : this.scratchEffSide1;
    const allyCount = sideId === 0 ? this.effCount0 : this.effCount1;
    const enemyCount = sideId === 0 ? this.effCount1 : this.effCount0;

    switch (cfg.skill.effectKey) {
      case 'SINGLE_HEAL_CLEANSE': {
        if (allyCount === 0) {
          return { ok: false, reason: '场上暂无我方士兵，请先落子再施【水·墨露】！' };
        }
        let anyNeed = false;
        for (let i = 0; i < allyCount; i++) {
          const a = allies[i];
          if (a.hp < a.maxHp || a.stunMs > 0 || a.burnMs > 0 || a.poisonMs > 0) {
            anyNeed = true;
            break;
          }
        }
        if (!anyNeed) {
          return { ok: false, reason: '我方士兵均满血无异常，无需浪费【水·墨露】！' };
        }
        return { ok: true };
      }
      case 'SINGLE_SUN_BLESS':
      case 'MINI_RALLY':
      case 'TEAM_SHIELD':
        if (allyCount === 0) {
          return { ok: false, reason: `场上暂无我方士兵，请先上阵兵马再施【${cfg.id}·${cfg.tagLabel}】！` };
        }
        return { ok: true };
      case 'SEAL_SINGLE':
      case 'ROOT_AOE':
        if (enemyCount === 0) {
          return { ok: false, reason: `敌阵当前空无一兵，留待敌军现身再施【${cfg.id}·${cfg.tagLabel}】！` };
        }
        return { ok: true };
      default:
        return { ok: true };
    }
  }

  public deployFromBench(sideId: 0 | 1, benchSlot: number, col: number, customY?: number): boolean {
    const side = this.sides[sideId];
    if (benchSlot < 0 || benchSlot >= side.bench.length) return false;
    const wordId = side.bench[benchSlot];
    if (wordId === OMNI_WORD_ID) return false;

    const cfg = this.sideWordMaps[sideId].get(wordId);
    if (!cfg) return false;

    side.bench.splice(benchSlot, 1);
    const clampedCol = Math.max(0, Math.min(this.spec.cols - 1, col));
    this.executeDeploy(cfg, side, this.sides[(1 - sideId) as 0 | 1], clampedCol, customY);
    this.emitEvent(SimEventType.BENCH_UPDATED, sideId, 0, 0, wordId, benchSlot, 0, side.ink, 2);
    return true;
  }

  // ==========================================================================
  // 三大 IAA 激励视频变现核心接口
  // ==========================================================================

  /**
   * 【激励视频 1：神来之笔·万能墨滴】
   * 向指定阵营砚台发放一枚通配符 ★（单局上限 MAX_OMNI_PER_MATCH 次，若砚台已满则临时扩容 1 格确保必得；超限返回 -1）
   */
  public grantOmniInk(sideId: 0 | 1, ignoreLimit = false): number {
    const side = this.sides[sideId];
    if (!ignoreLimit && side.omniUsedCount >= BattleSim.MAX_OMNI_PER_MATCH) {
      return -1;
    }
    side.omniUsedCount += 1;
    if (side.bench.length >= side.benchCapacity) {
      side.benchCapacity += 1;
    }
    side.bench.push(OMNI_WORD_ID);
    const slotIdx = side.bench.length - 1;
    this.emitEvent(SimEventType.BENCH_UPDATED, sideId, 0, 0, OMNI_WORD_ID, slotIdx, 0, side.ink, 3);
    return slotIdx;
  }

  /**
   * 【激励视频 2：扩充砚台】
   * 解锁本局第 6、7 格备战槽并赠送 2 滴墨水
   */
  public expandBenchViaAd(sideId: 0 | 1, targetCap = 7, bonusInk = 2): void {
    const side = this.sides[sideId];
    side.benchCapacity = Math.max(side.benchCapacity, targetCap);
    side.ink += bonusInk;
    this.emitEvent(SimEventType.BENCH_UPDATED, sideId, 0, 0, '', side.benchCapacity, 0, side.ink, 4);
  }

  /**
   * 【激励视频 3：镇纸护印（濒死逆天改命）】
   * 主帅回血 50% + 青铜镇纸震飞并眩晕全场敌军 2 秒 + 随机天降一枚三阶神字
   */
  public triggerPaperweightRescue(sideId: 0 | 1): string {
    const side = this.sides[sideId];
    side.rescueUsed = true;
    side.commanderHp = Math.round(side.maxCommanderHp * 0.5);

    if (this.phase === MatchPhase.RESCUE_FREEZE && this.pendingRescueSide === sideId) {
      this.pendingRescueSide = -1;
      this.phase = MatchPhase.COMBAT;
    }

    // 震退并眩晕所有敌方场上单位
    const pushDir = sideId === 0 ? 1 : -1;
    for (let i = 0; i < BattleSim.MAX_UNITS; i++) {
      const u = this.unitPool[i];
      if (!u.active || u.hp <= 0 || u.owner === sideId) continue;
      u.betrayMs = 0;
      u.stunMs = Math.max(u.stunMs, 2000);
      if (u.cfg.moveSpeedCellsPerSec > 0) {
        u.y = this.clampY(u.y + pushDir * 1.4);
      }
      this.applyUnitDamage(u, 140, true);
    }
    this.flushDeadUnits();

    // 随机天降一枚三阶神字（若砚台已满则临时扩容 +1 格稳稳放进砚台，避免法术字静默施放造成“吞字”错觉）
    const divineId = DIVINE_TIER3_POOL[Math.floor(this.nextRandom() * DIVINE_TIER3_POOL.length)];
    if (side.bench.length >= side.benchCapacity) {
      side.benchCapacity += 1;
    }
    side.bench.push(divineId);

    this.emitEvent(SimEventType.PAPERWEIGHT_SLAM, sideId, 0, 0, divineId, 1, 2.5, side.commanderHp, 0);
    return divineId;
  }

  /**
   * 玩家放弃观看【镇纸护印】激励视频，直接结算战败
   */
  public declineRescue(sideId: 0 | 1): void {
    if (this.phase === MatchPhase.RESCUE_FREEZE && this.pendingRescueSide === sideId) {
      this.sides[sideId].commanderHp = 0;
      this.pendingRescueSide = -1;
      this.finishMatch((1 - sideId) as 0 | 1);
    }
  }

  // ==========================================================================
  // 内部波次流转、AI 自动导演与零分配战斗 Tick
  // ==========================================================================

  private startWavePrep(wave: number): void {
    this.currentWave = wave;
    this.phase = MatchPhase.PREP;
    this.phaseTimerMs = this.spec.prepDurationMs;

    const gain = wave === 1 ? this.spec.startingInk : this.spec.inkPerWave;
    const inkBonus = (side: CommanderSide): number => {
      if (side.mode === 'STAGE1_EASY_AI') return wave === 1 ? -2 : -1;
      if (side.mode === 'STAGE3_NEAR_MISS_AI') return wave === 3 || wave === 4 ? 1 : 0;
      if (side.id === 0 && wave === 1) return this.side0BonusStartingInk;
      return 0;
    };
    this.sides[0].ink += Math.max(1, gain + inkBonus(this.sides[0]));
    this.sides[1].ink += Math.max(1, gain + inkBonus(this.sides[1]));

    this.emitEvent(SimEventType.PHASE_CHANGED, 0, 0, 0, '', 0, 0, MatchPhase.PREP, wave);

    // 若配置了好友守擂分波残阵，按波次 1..2 自动部署守擂单位：
    // 驻守建筑/阵地获得较强主场固防增益（1.45x 血 / 1.35x 攻），移动冲锋兵种保持温和增益（1.12x 血 / 1.05x 攻）防冲脸死阵
    if (wave >= 1 && wave <= 3) {
      const scheduled = this.arenaDefenseWaves[wave - 1];
      for (const snap of scheduled) {
        const cfg = this.sideWordMaps[1].get(snap.w);
        if (cfg && cfg.spawnCount > 0) {
          const isStaticGuard = cfg.moveSpeedCellsPerSec === 0;
          const hpMult = isStaticGuard ? 1.45 : 1.12;
          const atkMult = isStaticGuard ? 1.35 : 1.05;
          const garrisonCfg: WordConfig = {
            ...cfg,
            hp: Math.round(cfg.hp * hpMult),
            atk: Math.round(cfg.atk * atkMult),
          };
          this.executeDeploy(garrisonCfg, this.sides[1], this.sides[0], snap.c, snap.y);
        }
      }
    }

    // 若某侧由 AI 接管，备战期仅完成抽字、1+1 合字与驻场兵种布阵；
    // 即发奇术/诡道保留在砚台中供顶部预告，并推迟到进入 COMBAT 开战后按节奏择机释放，彻底杜绝备战 0ms 空放！
    const ai0 = this.sides[0].mode !== 'MANUAL_PLAYER';
    const ai1 = this.sides[1].mode !== 'MANUAL_PLAYER';
    if (ai0) this.runDirectorMergeAndDeployUnits(this.sides[0], this.sides[1]);
    if (ai1) this.runDirectorMergeAndDeployUnits(this.sides[1], this.sides[0]);
  }

  private enterCombatPhase(): void {
    this.phase = MatchPhase.COMBAT;
    this.phaseTimerMs = this.spec.waveDurationMs;
    this.tickAccumulatorMs = 0;
    // 奇偶波次交替首轮 AI 施法微延迟，保持严格先手/后手公平，同时留给玩家开战反应时间
    const firstDelay = 900;
    const secondDelay = 1200;
    if (this.currentWave % 2 === 1) {
      this.sides[0].aiSpellTimerMs = firstDelay;
      this.sides[1].aiSpellTimerMs = secondDelay;
    } else {
      this.sides[1].aiSpellTimerMs = firstDelay;
      this.sides[0].aiSpellTimerMs = secondDelay;
    }
    this.emitEvent(SimEventType.PHASE_CHANGED, 0, 0, 0, '', 0, 0, MatchPhase.COMBAT, this.currentWave);
  }

  /**
   * 第 5 波 12 秒未分胜负时无缝切入【狂暴加时死斗】：
   * 全军攻速/移速激增 + 天火持续灼烧双帅将印，直至一方将印真正碎裂（自然触发玩家 1 血【镇纸护印】救赎点位）
   */
  private enterOvertimeSuddenDeath(): void {
    this.isOvertime = true;
    this.overtimeElapsedMs = 0;
    this.phase = MatchPhase.COMBAT;
    this.phaseTimerMs = BattleSim.OVERTIME_MAX_MS;
    this.sides[0].ink += 2;
    this.sides[1].ink += 2;
    this.emitEvent(
      SimEventType.PHASE_CHANGED,
      0,
      0,
      0,
      '',
      0,
      0,
      MatchPhase.COMBAT,
      this.spec.maxWaves + 1
    );
  }

  private runDirectorMergeAndDeployUnits(self: CommanderSide, enemy: CommanderSide): void {
    // 近失导演控温：当玩家血量已低于 22% 红线时，第 3~5 波收敛三阶追梦，避免一刀秒杀失去纠结感
    const throttleLethal =
      self.mode === 'STAGE3_NEAR_MISS_AI' &&
      this.currentWave >= 3 &&
      enemy.commanderHp / enemy.maxCommanderHp < 0.22;

    // 近失导演读盘克制感知：扫描玩家当前场上阵容特征以便挑选针对性合字
    let enemyUnits = 0;
    let enemyWood = 0;
    let enemyHeavyOrShield = 0;
    let enemyTopAtk = 0;
    if (self.mode === 'STAGE3_NEAR_MISS_AI') {
      for (let k = 0; k < BattleSim.MAX_UNITS; k++) {
        const u = this.unitPool[k];
        if (!u.active || u.hp <= 0 || u.owner === self.id) continue;
        enemyUnits++;
        if (u.isWood) enemyWood++;
        if (u.shield > 0 || u.cfg.armorType === 'HEAVY' || u.cfg.armorType === 'STRUCTURE') {
          enemyHeavyOrShield++;
        }
        if (u.atk > enemyTopAtk) enemyTopAtk = u.atk;
      }
    }

    for (let step = 0; step < 12; step++) {
      while (self.ink >= 1 && self.bench.length < self.benchCapacity) {
        this.drawRootToBench(self.id);
      }

      let bestI = -1;
      let bestJ = -1;
      let bestScore = -1;

      for (let i = 0; i < self.bench.length; i++) {
        for (let j = i + 1; j < self.bench.length; j++) {
          const resId = this.synth.tryMerge(self.bench[i], self.bench[j]);
          if (!resId) continue;
          const cfg = this.sideWordMaps[self.id].get(resId) ?? this.wordMap.get(resId)!;
          if (self.mode === 'STAGE1_EASY_AI' && cfg.tier >= 3) continue;
          if (self.mode === 'STAGE1_EASY_AI' && cfg.tier === 2 && this.nextRandom() < 0.65) continue;
          if (throttleLethal && cfg.tier === 3) continue;

          let score = cfg.tier * 100 + this.nextRandom() * 30;
          if (self.mode === 'STAGE3_NEAR_MISS_AI') {
            if ((resId === '焱' || resId === '沼' || resId === '困') && enemyUnits >= 3) score += 55;
            else if (resId === '焚' && enemyWood > 0) score += 70;
            else if ((resId === '晶' || resId === '淡') && enemyHeavyOrShield > 0) score += 55;
            else if ((resId === '枉' || resId === '囚') && enemyTopAtk >= 35) score += 50;
          }
          if (score > bestScore) {
            bestScore = score;
            bestI = i;
            bestJ = j;
          }
        }
      }

      if (bestI >= 0) {
        this.mergeBenchSlots(self.id, bestI, bestJ);
      } else {
        break;
      }
    }

    // 仅当砚台内有二/三阶实体单位可立即双发时才在备战期先打【沓】；否则留在开战期配合法术释放
    const hasTier2PlusUnit = self.bench.some((wid) => {
      const c = this.sideWordMaps[self.id].get(wid);
      return Boolean(c && c.spawnCount > 0 && c.tier >= 2);
    });
    if (hasTier2PlusUnit) {
      for (let idx = self.bench.length - 1; idx >= 0; idx--) {
        if (self.bench[idx] === '沓') {
          this.deployFromBench(self.id, idx, 1);
          break;
        }
      }
    }

    const maxDeploy = self.mode === 'STAGE1_EASY_AI' ? Math.max(1, self.bench.length - 1) : self.bench.length;
    let deployed = 0;
    for (let idx = 0; idx < self.bench.length && deployed < maxDeploy; ) {
      const cfg = this.sideWordMaps[self.id].get(self.bench[idx]);
      if (cfg && cfg.spawnCount > 0) {
        const col = Math.floor(this.nextRandom() * this.spec.cols);
        this.deployFromBench(self.id, idx, col);
        deployed++;
      } else {
        idx++;
      }
    }
  }

  /**
   * 开战期（COMBAT）AI 按节奏择机释放即发法术与消耗【昌】产出的墨滴补牌：
   * 杜绝备战 0ms 对空盘面浪费【囚/困/水】，并赋予战斗真实的技能交锋节奏。
   */
  private stepDirectorCombatActions(self: CommanderSide, dtMs: number): void {
    if (self.mode === 'MANUAL_PLAYER' || this.phase !== MatchPhase.COMBAT) return;

    self.aiSpellTimerMs -= dtMs;
    if (self.aiSpellTimerMs > 0) return;
    self.aiSpellTimerMs = self.mode === 'STAGE1_EASY_AI' ? 1900 : 1250;

    // 若战斗中【昌】产出了新墨滴（或加时死斗获赠墨滴），AI 可在战中抽字、合字并补兵
    if (self.ink >= 1 && self.bench.length < self.benchCapacity) {
      const enemy = this.sides[(1 - self.id) as 0 | 1];
      this.runDirectorMergeAndDeployUnits(self, enemy);
      this.rebuildScratchSlices();
    }

    const reserveCount = self.mode === 'STAGE1_EASY_AI' ? 1 : 0;
    if (self.bench.length <= reserveCount) return;

    const allies = self.id === 0 ? this.scratchEffSide0 : this.scratchEffSide1;
    const allyCount = self.id === 0 ? this.effCount0 : this.effCount1;
    const enemies = self.id === 0 ? this.scratchEffSide1 : this.scratchEffSide0;
    const enemyCount = self.id === 0 ? this.effCount1 : this.effCount0;
    const benchFullPressure = self.bench.length >= self.benchCapacity && self.ink >= 1;
    const lateWaveElapsed = this.isOvertime || this.phaseTimerMs <= this.spec.waveDurationMs - 4500;

    // 若手牌有【沓】且还有另一张可打出的牌，优先开启【沓】双发
    const taIdx = self.bench.indexOf('沓');
    if (taIdx >= 0 && self.bench.length >= 2) {
      this.deployFromBench(self.id, taIdx, 1);
      return;
    }

    for (let idx = 0; idx < self.bench.length; idx++) {
      const wid = self.bench[idx];
      const cfg = this.sideWordMaps[self.id].get(wid);
      if (!cfg) continue;

      if (cfg.spawnCount > 0) {
        const col = Math.floor(this.nextRandom() * this.spec.cols);
        this.deployFromBench(self.id, idx, col);
        return;
      }

      const sk = cfg.skill.effectKey;
      let shouldCast = true;

      if (sk === 'SINGLE_HEAL_CLEANSE') {
        let hurtOrDebuffed = false;
        for (let i = 0; i < allyCount; i++) {
          const a = allies[i];
          if (a.hp < a.maxHp * 0.9 || a.stunMs > 0 || a.burnMs > 0 || a.poisonMs > 0) {
            hurtOrDebuffed = true;
            break;
          }
        }
        shouldCast = hurtOrDebuffed || benchFullPressure;
      } else if (sk === 'CLEANSE_TEAM_HEAL') {
        let hurtOrDebuffed = false;
        for (let i = 0; i < allyCount; i++) {
          const a = allies[i];
          if (
            a.hp < a.maxHp * 0.88 ||
            a.stunMs > 0 ||
            a.rootMs > 0 ||
            a.burnMs > 0 ||
            a.poisonMs > 0 ||
            a.weakenMs > 0
          ) {
            hurtOrDebuffed = true;
            break;
          }
        }
        shouldCast =
          hurtOrDebuffed ||
          (allyCount === 0 && self.commanderHp < self.maxCommanderHp * 0.85) ||
          benchFullPressure;
      } else if (sk === 'SEAL_SINGLE' || sk === 'ROOT_AOE') {
        shouldCast = enemyCount > 0 || benchFullPressure;
      } else if (sk === 'TEAM_SHIELD' || sk === 'MINI_RALLY' || sk === 'SINGLE_SUN_BLESS') {
        shouldCast = allyCount > 0 || benchFullPressure;
      } else if (sk === 'BETRAY_TOP_ATK') {
        let hasAttacker = false;
        for (let i = 0; i < enemyCount; i++) {
          if (enemies[i].atk > 0) {
            hasAttacker = true;
            break;
          }
        }
        shouldCast = hasAttacker || (enemyCount === 0 && lateWaveElapsed) || benchFullPressure;
      } else if (
        sk === 'SINGLE_BURN' ||
        sk === 'COLUMN_BURN' ||
        sk === 'METEOR_ALL' ||
        sk === 'DETONATE_WOOD' ||
        sk === 'DISPEL_WEAKEN_ALL' ||
        sk === 'EXECUTE_GREATSWORD' ||
        sk === 'POISON_SWAMP'
      ) {
        shouldCast = enemyCount > 0 || lateWaveElapsed || benchFullPressure;
      }

      if (shouldCast) {
        const targetCol = enemyCount > 0 ? this.findDensestColumn(enemies, enemyCount) : 1;
        this.deployFromBench(self.id, idx, targetCol);
        return;
      }
    }
  }

  private stepCombatTick(dtMs: number): void {
    const dtSec = dtMs / 1000;

    // 单遍零分配扫描：填充双方有效阵营切片、人数光环与暴击图腾
    this.rebuildScratchSlices();

    // AI 开战期按节奏择机释放奇术与补兵
    if (this.sides[0].mode !== 'MANUAL_PLAYER') {
      this.stepDirectorCombatActions(this.sides[0], dtMs);
      if (this.phase !== MatchPhase.COMBAT) return;
    }
    if (this.sides[1].mode !== 'MANUAL_PLAYER') {
      this.stepDirectorCombatActions(this.sides[1], dtMs);
      if (this.phase !== MatchPhase.COMBAT) return;
    }

    // 决胜加时死斗：天火持续灼烧双帅将印（先结算当前血量较低一侧，若玩家濒死则正常触发 1 血【镇纸护印】！）
    if (this.isOvertime && this.phase === MatchPhase.COMBAT) {
      this.overtimeElapsedMs += dtMs;
      const otSec = this.overtimeElapsedMs / 1000;
      const scorchDps = otSec < 5 ? 95 : otSec < 10 ? 170 : 280;
      const scorchDmg = scorchDps * dtSec;
      const firstSide: 0 | 1 = this.sides[0].commanderHp <= this.sides[1].commanderHp ? 0 : 1;
      const secondSide: 0 | 1 = (1 - firstSide) as 0 | 1;
      this.damageCommander(firstSide, scorchDmg, '焱', true);
      if (this.phase !== MatchPhase.COMBAT) return;
      this.damageCommander(secondSide, scorchDmg, '焱', true);
      if (this.phase !== MatchPhase.COMBAT) return;
    }

    this.rebuildScratchSlices();
    const overtimeMult = this.isOvertime ? 1.65 : 1.0;

    for (let i = 0; i < BattleSim.MAX_UNITS; i++) {
      const u = this.unitPool[i];
      if (!u.active || u.hp <= 0) continue;

      if (u.burnMs > 0) {
        u.burnMs = Math.max(0, u.burnMs - dtMs);
        const tickBurn = u.burnDps * dtSec;
        if (u.burnMs <= 0) u.burnDps = 0;
        this.applyUnitDamage(u, tickBurn, true);
        if (u.hp <= 0) {
          this.handleUnitDeath(u);
          continue;
        }
      }

      if (u.poisonMs > 0) {
        u.poisonMs = Math.max(0, u.poisonMs - dtMs);
        const tickPoison = u.poisonDps * dtSec;
        if (u.poisonMs <= 0) u.poisonDps = 0;
        this.applyUnitDamage(u, tickPoison, true);
        if (u.hp <= 0) {
          this.handleUnitDeath(u);
          continue;
        }
      }

      if (u.shieldMs > 0) {
        u.shieldMs = Math.max(0, u.shieldMs - dtMs);
        if (u.shieldMs <= 0) {
          u.shield = 0;
        }
      }

      if (u.weakenMs > 0) {
        u.weakenMs = Math.max(0, u.weakenMs - dtMs);
        if (u.weakenMs <= 0) u.weakenRatio = 0;
      }
      if (u.frenzyMs > 0) {
        u.frenzyMs = Math.max(0, u.frenzyMs - dtMs);
        if (u.frenzyMs <= 0) u.frenzyBonus = 0;
      }
      if (u.slowMs > 0) {
        u.slowMs = Math.max(0, u.slowMs - dtMs);
        if (u.slowMs <= 0) u.slowRatio = 0;
      }
      if (u.betrayMs > 0) u.betrayMs = Math.max(0, u.betrayMs - dtMs);
      if (u.rootMs > 0) u.rootMs = Math.max(0, u.rootMs - dtMs);

      if (u.stunMs > 0) {
        u.stunMs = Math.max(0, u.stunMs - dtMs);
        continue;
      }

      const effOwner: 0 | 1 = u.betrayMs > 0 ? ((1 - u.owner) as 0 | 1) : u.owner;
      const allies = effOwner === 0 ? this.scratchEffSide0 : this.scratchEffSide1;
      const allyCount = effOwner === 0 ? this.effCount0 : this.effCount1;
      const enemies = effOwner === 0 ? this.scratchEffSide1 : this.scratchEffSide0;
      const enemyCount = effOwner === 0 ? this.effCount1 : this.effCount0;

      const speedMult =
        overtimeMult *
        (1 + (u.frenzyMs > 0 ? u.frenzyBonus : 0)) *
        (1 - (u.slowMs > 0 ? u.slowRatio : 0));

      // 周期性建筑与巨像技能结算（决胜加时死斗期不再额外产墨，避免产墨台在加时无限爆费）
      const sk = u.cfg.skill;
      if (sk.cooldownMs > 0 && !(this.isOvertime && sk.effectKey === 'INK_GENERATOR')) {
        u.skillTimerMs -= dtMs * speedMult;
        if (u.skillTimerMs <= 0) {
          u.skillTimerMs = sk.cooldownMs;
          this.triggerPeriodicUnitSkill(u, effOwner, allies, allyCount, enemies, enemyCount);
        }
      }

      // 索敌、普攻与行军推进（射程够到敌帅的攻城车/远程炮塔在无兵阻挡时亦可轰击敌帅）
      const target = this.acquireTargetInSlice(u, enemies, enemyCount);
      const enemyBaseY = effOwner === 0 ? 4.8 : 0.2;
      const canHitBase =
        !target &&
        u.atk > 0 &&
        Math.abs(enemyBaseY - u.y) <= Math.max(0.8, u.cfg.rangeCells);

      if (target || canHitBase) {
        if (u.atk > 0 && u.cfg.attackIntervalMs > 0) {
          u.atkTimerMs -= dtMs * speedMult;
          if (u.atkTimerMs <= 0) {
            u.atkTimerMs = u.cfg.attackIntervalMs;
            let dmg = u.atk * (u.weakenMs > 0 ? 1 - u.weakenRatio : 1);
            if (this.critChance[effOwner] > 0 && this.nextRandom() < this.critChance[effOwner]) {
              dmg *= this.critMult[effOwner];
            }

            if (target) {
              this.emitEvent(SimEventType.UNIT_ATTACK, effOwner, u.uid, target.uid, u.wordId, u.col, u.y, dmg, 0);
              this.performAttackOnSlice(u, target, dmg, effOwner, enemies, enemyCount);
            } else if (canHitBase) {
              this.emitEvent(SimEventType.UNIT_ATTACK, effOwner, u.uid, 0, u.wordId, u.col, u.y, dmg, 1);
              this.damageCommander((1 - effOwner) as 0 | 1, dmg, u.wordId);
              if (this.phase !== MatchPhase.COMBAT) return;
            }
          }
        }
      } else if (u.cfg.moveSpeedCellsPerSec > 0 && u.rootMs <= 0) {
        const dir = effOwner === 0 ? 1 : -1;
        const nextY = this.clampY(u.y + dir * u.cfg.moveSpeedCellsPerSec * speedMult * dtSec);
        if (nextY !== u.y) {
          u.y = nextY;
          this.emitEvent(SimEventType.UNIT_MOVED, u.owner, u.uid, 0, u.wordId, u.col, u.y, 0, 0);
        }
      }
    }

    // 统一回收本 Tick 阵亡槽位
    this.flushDeadUnits();
  }

  private flushDeadUnits(): void {
    for (let i = 0; i < BattleSim.MAX_UNITS; i++) {
      const u = this.unitPool[i];
      if (u.active && u.hp <= 0) {
        this.handleUnitDeath(u);
      }
    }
  }

  private rebuildScratchSlices(): void {
    this.effCount0 = 0;
    this.effCount1 = 0;
    this.rawOwnerCount[0] = 0;
    this.rawOwnerCount[1] = 0;
    this.critChance[0] = 0;
    this.critChance[1] = 0;
    this.critMult[0] = 1.5;
    this.critMult[1] = 1.5;

    for (let i = 0; i < BattleSim.MAX_UNITS; i++) {
      const u = this.unitPool[i];
      if (!u.active || u.hp <= 0) continue;
      this.rawOwnerCount[u.owner]++;

      const effOwner: 0 | 1 = u.betrayMs > 0 ? ((1 - u.owner) as 0 | 1) : u.owner;
      if (effOwner === 0) {
        this.scratchEffSide0[this.effCount0++] = u;
      } else {
        this.scratchEffSide1[this.effCount1++] = u;
      }

      if (u.cfg.skill.effectKey === 'CRIT_TOTEM') {
        if (u.cfg.skill.value > this.critChance[effOwner]) this.critChance[effOwner] = u.cfg.skill.value;
        const cm = u.cfg.skill.extraParam || 1.75;
        if (cm > this.critMult[effOwner]) this.critMult[effOwner] = cm;
      }
    }
  }

  private executeDeploy(
    cfg: WordConfig,
    self: CommanderSide,
    enemy: CommanderSide,
    col: number,
    customY?: number
  ): void {
    let repeat = 1;
    if (self.doubleNextDeploy && cfg.skill.effectKey !== 'DOUBLE_NEXT_DEPLOY') {
      repeat = 2;
      self.doubleNextDeploy = false;
    }

    this.rebuildScratchSlices();
    const allies = self.id === 0 ? this.scratchEffSide0 : this.scratchEffSide1;
    const allyCount = self.id === 0 ? this.effCount0 : this.effCount1;
    const enemies = self.id === 0 ? this.scratchEffSide1 : this.scratchEffSide0;
    const enemyCount = self.id === 0 ? this.effCount1 : this.effCount0;

    for (let r = 0; r < repeat; r++) {
      if (cfg.spawnCount > 0) {
        for (let s = 0; s < cfg.spawnCount; s++) {
          const spawnCol = cfg.spawnCount >= 3 ? (col + s) % this.spec.cols : col;
          // 手动拖放多兵编队（从/众）时保留轻微前后排错位，防止完全叠在同一逻辑坐标点
          const staggerOffset =
            customY !== undefined && cfg.spawnCount > 1
              ? ((s % 2 === 0 ? -1 : 1) * 0.11 * (self.id === 0 ? 1 : -1))
              : 0;
          const spawnY =
            customY !== undefined ? this.clampY(customY + staggerOffset) : this.defaultSpawnY(cfg, self.id, s);
          const u = this.allocateUnit(cfg, self.id, spawnCol, spawnY);
          if (!u) break;

          if (cfg.skill.effectKey === 'ENTRY_SLAM_STUN') {
            for (let k = 0; k < enemyCount; k++) {
              const e = enemies[k];
              if (e.hp > 0 && this.cellDistance(u, e) <= cfg.skill.radiusCells) {
                this.applyUnitDamage(e, cfg.skill.value, false);
                if (e.cfg.skill.effectKey !== 'COLOSSUS_QUAKE') {
                  e.stunMs = Math.max(e.stunMs, cfg.skill.durationMs);
                }
              }
            }
          }
        }
      } else {
        const hitPos = this.executeImmediateSpell(
          cfg,
          self,
          enemy,
          allies,
          allyCount,
          enemies,
          enemyCount,
          col,
          customY
        );
        this.emitEvent(
          SimEventType.SPELL_CAST,
          self.id,
          0,
          0,
          cfg.id,
          hitPos.col,
          hitPos.y,
          cfg.skill.value,
          0
        );
      }
    }
    this.flushDeadUnits();
  }

  private executeImmediateSpell(
    cfg: WordConfig,
    self: CommanderSide,
    enemy: CommanderSide,
    allies: UnitSlot[],
    allyCount: number,
    enemies: UnitSlot[],
    enemyCount: number,
    castCol: number,
    castY?: number
  ): { col: number; y: number } {
    const sk = cfg.skill;
    const isManual = self.mode === 'MANUAL_PLAYER';
    let fxCol = castCol;
    let fxY = castY ?? 2.5;

    switch (sk.effectKey) {
      case 'DOUBLE_NEXT_DEPLOY':
        self.doubleNextDeploy = true;
        fxY = self.id === 0 ? 1.1 : 3.9;
        break;
      case 'SINGLE_BURN': {
        const tgt =
          (isManual ? this.findHighestThreatInCol(enemies, enemyCount, castCol) : null) ??
          this.findHighestThreat(enemies, enemyCount);
        if (tgt) {
          fxCol = tgt.col;
          fxY = tgt.y;
          this.applyUnitDamage(tgt, sk.value * 0.5, false);
          tgt.burnDps = Math.max(tgt.burnDps, (sk.value * 0.5) / (sk.durationMs / 1000));
          tgt.burnMs = Math.max(tgt.burnMs, sk.durationMs);
        } else {
          fxCol = 1;
          fxY = enemy.id === 1 ? 4.5 : 0.5;
          this.damageCommander(enemy.id, sk.value * 0.6, cfg.id);
        }
        break;
      }
      case 'SINGLE_HEAL_CLEANSE': {
        const hurt =
          (isManual ? this.findMostInjuredInCol(allies, allyCount, castCol) : null) ??
          this.findMostInjured(allies, allyCount);
        if (hurt) {
          fxCol = hurt.col;
          fxY = hurt.y;
          hurt.stunMs = 0;
          hurt.burnMs = 0;
          hurt.burnDps = 0;
          hurt.poisonMs = 0;
          hurt.poisonDps = 0;
          this.healUnit(hurt, sk.value);
        } else {
          fxY = self.id === 0 ? 1.2 : 3.8;
        }
        break;
      }
      case 'SINGLE_SUN_BLESS': {
        const front =
          (isManual ? this.findFrontmostAllyInCol(allies, allyCount, self.id, castCol) : null) ??
          this.findFrontmostAlly(allies, allyCount, self.id);
        if (front) {
          fxCol = front.col;
          fxY = front.y;
          this.addUnitShield(front, sk.value, sk.durationMs > 0 ? sk.durationMs : 4000);
          front.frenzyBonus = Math.max(front.frenzyBonus, sk.extraParam);
          front.frenzyMs = Math.max(front.frenzyMs, sk.durationMs);
        }
        break;
      }
      case 'MINI_RALLY':
      case 'FRENZY_ALL':
        fxCol = 1;
        fxY = self.id === 0 ? 1.6 : 3.4;
        if (allyCount === 0 && sk.effectKey === 'FRENZY_ALL') {
          const vanguardCfg = this.sideWordMaps[self.id].get('人');
          if (vanguardCfg) {
            const spawned = this.allocateUnit(vanguardCfg, self.id, 1, self.id === 0 ? 1.4 : 3.6);
            if (spawned) {
              spawned.frenzyBonus = Math.max(spawned.frenzyBonus, sk.value);
              spawned.frenzyMs = Math.max(spawned.frenzyMs, sk.durationMs);
            }
          }
        } else {
          for (let i = 0; i < allyCount; i++) {
            allies[i].frenzyBonus = Math.max(allies[i].frenzyBonus, sk.value);
            allies[i].frenzyMs = Math.max(allies[i].frenzyMs, sk.durationMs);
          }
        }
        break;
      case 'TEAM_SHIELD':
        fxCol = 1;
        fxY = self.id === 0 ? 1.6 : 3.4;
        for (let i = 0; i < allyCount; i++) {
          this.addUnitShield(allies[i], sk.value, sk.durationMs > 0 ? sk.durationMs : 8000);
        }
        break;
      case 'COLUMN_BURN': {
        // 手动玩家优先尊重拖入列（若该列存在敌军直接灼烧该列，否则智能兜底至敌军最密列防手滑空烧），并回传真实命中列给 VFX
        let targetCol = this.findDensestColumn(enemies, enemyCount);
        if (isManual) {
          let hasEnemyInCastCol = false;
          for (let i = 0; i < enemyCount; i++) {
            if (enemies[i].col === castCol || enemies[i].spansAllCols) {
              hasEnemyInCastCol = true;
              break;
            }
          }
          if (hasEnemyInCastCol || enemyCount === 0) {
            targetCol = castCol;
          }
        }
        fxCol = targetCol;
        fxY = 2.5;
        let hitAny = false;
        for (let i = 0; i < enemyCount; i++) {
          const e = enemies[i];
          if (e.col === targetCol || e.spansAllCols) {
            e.burnDps = Math.max(e.burnDps, sk.value);
            e.burnMs = Math.max(e.burnMs, sk.durationMs);
            hitAny = true;
          }
        }
        if (!hitAny) this.damageCommander(enemy.id, sk.value * 1.5, cfg.id);
        break;
      }
      case 'METEOR_ALL':
        fxCol = 1;
        fxY = 2.5;
        for (let i = 0; i < enemyCount; i++) {
          this.applyUnitDamage(enemies[i], sk.value, false);
        }
        this.damageCommander(enemy.id, sk.value * 0.25, cfg.id);
        break;
      case 'DETONATE_WOOD': {
        // 彻底修复【焚】负联动：
        // 1) 优先引爆敌方木阵（手动玩家优先 castCol）；
        // 2) 友方木阵仅在其爆炸半径内确实存在敌军时才作为助燃锚点引爆（并消耗友方木栅/拒马换取 1.2x 爆发）；
        // 3) 绝不再把远离敌军的己方后排/旁列木栅当成空大锚点！
        let woodAnchor: UnitSlot | null = null;
        let bestWoodScore = -1;
        for (let i = 0; i < BattleSim.MAX_UNITS; i++) {
          const u = this.unitPool[i];
          if (!u.active || u.hp <= 0 || !u.isWood) continue;
          const anchorCol = u.spansAllCols ? castCol : u.col;
          let nearbyEnemies = 0;
          for (let k = 0; k < enemyCount; k++) {
            const e = enemies[k];
            const d = e.spansAllCols
              ? Math.abs(u.y - e.y)
              : this.pointDistance(anchorCol, u.y, e.col, e.y);
            if (d <= sk.radiusCells) nearbyEnemies++;
          }
          // 友方木阵周围若无任何敌军，绝不引爆以免空大
          if (u.owner === self.id && nearbyEnemies === 0) continue;

          let sc = nearbyEnemies * 20 + (u.owner === enemy.id ? 35 : 10);
          if (isManual && (u.col === castCol || u.spansAllCols)) sc += 50;
          if (sc > bestWoodScore) {
            bestWoodScore = sc;
            woodAnchor = u;
          }
        }

        const mult = woodAnchor ? sk.extraParam : 1.0;
        let centerPos: { col: number; y: number } | null = null;
        if (woodAnchor) {
          centerPos = { col: woodAnchor.spansAllCols ? castCol : woodAnchor.col, y: woodAnchor.y };
          if (woodAnchor.owner === enemy.id) {
            this.applyUnitDamage(woodAnchor, sk.value * mult, true);
          } else if (!woodAnchor.spansAllCols) {
            // 引爆己方单列【木/林】助燃（【森】跨三列巨墙仅灼损 30% 最大生命而不直接销毁）
            this.applyUnitDamage(woodAnchor, woodAnchor.hp + woodAnchor.shield, true);
          } else {
            this.applyUnitDamage(woodAnchor, woodAnchor.maxHp * 0.3, true);
          }
        } else {
          centerPos = this.resolveAimedOrClusterCenter(
            enemies,
            enemyCount,
            isManual,
            castCol,
            castY,
            sk.radiusCells
          );
        }

        if (centerPos) {
          fxCol = centerPos.col;
          fxY = centerPos.y;
          for (let i = 0; i < enemyCount; i++) {
            const e = enemies[i];
            const dist = e.spansAllCols
              ? Math.abs(centerPos.y - e.y)
              : this.pointDistance(centerPos.col, centerPos.y, e.col, e.y);
            if (e !== woodAnchor && dist <= sk.radiusCells) {
              this.applyUnitDamage(e, sk.value * mult, true);
            }
          }
        } else {
          fxCol = 1;
          fxY = enemy.id === 1 ? 4.4 : 0.6;
          this.damageCommander(enemy.id, sk.value * 0.45, cfg.id);
        }
        break;
      }
      case 'DISPEL_WEAKEN_ALL':
        fxCol = 1;
        fxY = enemy.id === 1 ? 3.2 : 1.8;
        for (let i = 0; i < enemyCount; i++) {
          const e = enemies[i];
          e.shield = 0;
          e.shieldMs = 0;
          e.frenzyMs = 0;
          e.frenzyBonus = 0;
          e.weakenRatio = Math.max(e.weakenRatio, sk.value);
          e.weakenMs = Math.max(e.weakenMs, sk.durationMs);
          if (sk.extraParam > 0) {
            this.applyUnitDamage(e, sk.extraParam, false);
          }
        }
        if (enemyCount === 0 && sk.extraParam > 0) {
          this.damageCommander(enemy.id, sk.extraParam * 0.5, cfg.id);
        }
        break;
      case 'BETRAY_TOP_ATK': {
        let topEnemy: UnitSlot | null = null;
        if (isManual) {
          for (let i = 0; i < enemyCount; i++) {
            const e = enemies[i];
            if ((e.col === castCol || e.spansAllCols) && e.atk > 0 && (!topEnemy || e.atk > topEnemy.atk)) {
              topEnemy = e;
            }
          }
        }
        if (!topEnemy) {
          for (let i = 0; i < enemyCount; i++) {
            const e = enemies[i];
            if (e.atk > 0 && (!topEnemy || e.atk > topEnemy.atk)) topEnemy = e;
          }
        }
        if (topEnemy) {
          fxCol = topEnemy.col;
          fxY = topEnemy.y;
          topEnemy.betrayMs = sk.durationMs;
          topEnemy.stunMs = 0;
        } else if (sk.extraParam > 0) {
          fxCol = 1;
          fxY = enemy.id === 1 ? 4.4 : 0.6;
          this.damageCommander(enemy.id, sk.extraParam, cfg.id);
        }
        break;
      }
      case 'CLONE_STRONGEST': {
        let bestAlly: UnitSlot | null = null;
        let bestPower = -1;
        for (let i = 0; i < allyCount; i++) {
          const a = allies[i];
          if (a.spansAllCols) continue;
          const colBonus = isManual && a.col === castCol ? 5000 : 0;
          const p = colBonus + a.cfg.tier * 1000 + a.maxHp + a.atk * 4;
          if (p > bestPower) {
            bestPower = p;
            bestAlly = a;
          }
        }
        if (bestAlly) {
          fxCol = bestAlly.col;
          fxY = bestAlly.y;
          const clone = this.allocateUnit(
            bestAlly.cfg,
            self.id,
            (bestAlly.col + 1) % this.spec.cols,
            bestAlly.y
          );
          if (clone) {
            clone.maxHp = Math.round(clone.maxHp * sk.value);
            clone.hp = clone.maxHp;
            clone.atk = Math.round(clone.atk * sk.value);
          }
        } else {
          fxCol = 1;
          fxY = self.id === 0 ? 1.35 : 3.65;
          const shadowCfg = this.sideWordMaps[self.id].get('月');
          if (shadowCfg) {
            this.allocateUnit(shadowCfg, self.id, 0, self.id === 0 ? 1.35 : 3.65);
            this.allocateUnit(shadowCfg, self.id, 2, self.id === 0 ? 1.35 : 3.65);
          }
        }
        break;
      }
      case 'CLEANSE_TEAM_HEAL':
        fxCol = 1;
        fxY = self.id === 0 ? 1.6 : 3.4;
        if (allyCount === 0) {
          self.commanderHp = Math.min(self.maxCommanderHp, self.commanderHp + Math.round(sk.value * 0.6));
        } else {
          for (let i = 0; i < allyCount; i++) {
            const a = allies[i];
            a.stunMs = 0;
            a.rootMs = 0;
            a.burnMs = 0;
            a.burnDps = 0;
            a.poisonMs = 0;
            a.poisonDps = 0;
            a.weakenMs = 0;
            a.weakenRatio = 0;
            a.slowMs = 0;
            a.slowRatio = 0;
            this.healUnit(a, sk.value);
            if (sk.extraParam > 0) {
              this.addUnitShield(a, sk.extraParam, 8000);
            }
          }
        }
        break;
      case 'SEAL_SINGLE': {
        const threat =
          (isManual ? this.findHighestThreatInCol(enemies, enemyCount, castCol) : null) ??
          this.findHighestThreat(enemies, enemyCount);
        if (threat) {
          fxCol = threat.col;
          fxY = threat.y;
          if (sk.extraParam > 0) {
            this.applyUnitDamage(threat, sk.extraParam, false);
          }
          if (threat.hp > 0 && threat.cfg.skill.effectKey !== 'COLOSSUS_QUAKE') {
            threat.stunMs = Math.max(threat.stunMs, sk.durationMs);
          }
        }
        break;
      }
      case 'SOUL_RESURRECT': {
        fxCol = 1;
        fxY = self.id === 0 ? 1.4 : 3.6;
        const maxRevive = Math.max(1, Math.round(sk.extraParam));
        let revived = 0;
        while (self.graveyardCount > 0 && revived < maxRevive) {
          self.graveyardCount--;
          const deadWordId = self.graveyardWordIds[self.graveyardCount];
          const deadCol = self.graveyardCols[self.graveyardCount];
          const deadCfg = this.sideWordMaps[self.id].get(deadWordId);
          if (deadCfg && deadCfg.spawnCount > 0) {
            const sp = this.allocateUnit(deadCfg, self.id, deadCol, self.id === 0 ? 1.3 : 3.7);
            if (sp) {
              sp.maxHp = Math.round(sp.maxHp * sk.value);
              sp.hp = sp.maxHp;
              revived++;
            }
          }
        }
        const fallbackCfg = this.sideWordMaps[self.id].get('刀');
        while (fallbackCfg && revived < maxRevive) {
          this.allocateUnit(fallbackCfg, self.id, revived % this.spec.cols, self.id === 0 ? 1.4 : 3.6);
          revived++;
        }
        break;
      }
      case 'EXECUTE_GREATSWORD': {
        const center = this.resolveAimedOrClusterCenter(
          enemies,
          enemyCount,
          isManual,
          castCol,
          castY,
          sk.radiusCells
        );
        if (center) {
          fxCol = center.col;
          fxY = center.y;
          for (let i = 0; i < enemyCount; i++) {
            const e = enemies[i];
            const dist = e.spansAllCols
              ? Math.abs(center.y - e.y)
              : this.pointDistance(center.col, center.y, e.col, e.y);
            if (dist <= sk.radiusCells) {
              this.applyUnitDamage(e, sk.value, false);
              if (e.hp > 0 && e.hp / e.maxHp <= sk.extraParam) {
                this.applyUnitDamage(e, e.hp + e.shield, true);
              }
            }
          }
        } else {
          fxCol = 1;
          fxY = enemy.id === 1 ? 4.4 : 0.6;
          this.damageCommander(enemy.id, sk.value * 0.5, cfg.id);
        }
        break;
      }
      case 'ROOT_AOE': {
        const center = this.resolveAimedOrClusterCenter(
          enemies,
          enemyCount,
          isManual,
          castCol,
          castY,
          sk.radiusCells
        );
        if (center) {
          fxCol = center.col;
          fxY = center.y;
          for (let i = 0; i < enemyCount; i++) {
            const e = enemies[i];
            const dist = e.spansAllCols
              ? Math.abs(center.y - e.y)
              : this.pointDistance(center.col, center.y, e.col, e.y);
            if (dist <= sk.radiusCells) {
              e.rootMs = Math.max(e.rootMs, sk.durationMs);
              if (sk.extraParam > 0) {
                this.applyUnitDamage(e, sk.extraParam, false);
              }
            }
          }
        }
        break;
      }
      case 'POISON_SWAMP': {
        const center = this.resolveAimedOrClusterCenter(
          enemies,
          enemyCount,
          isManual,
          castCol,
          castY,
          sk.radiusCells
        );
        if (center) {
          fxCol = center.col;
          fxY = center.y;
          for (let i = 0; i < enemyCount; i++) {
            const e = enemies[i];
            const dist = e.spansAllCols
              ? Math.abs(center.y - e.y)
              : this.pointDistance(center.col, center.y, e.col, e.y);
            if (dist <= sk.radiusCells) {
              e.poisonDps = Math.max(e.poisonDps, sk.value);
              e.poisonMs = Math.max(e.poisonMs, sk.durationMs);
              e.slowRatio = Math.max(e.slowRatio, sk.extraParam);
              e.slowMs = Math.max(e.slowMs, sk.durationMs);
            }
          }
        } else {
          fxCol = 1;
          fxY = enemy.id === 1 ? 4.4 : 0.6;
          this.damageCommander(enemy.id, sk.value * 1.2, cfg.id);
        }
        break;
      }
    }

    return { col: fxCol, y: fxY };
  }

  private triggerPeriodicUnitSkill(
    u: UnitSlot,
    effOwner: 0 | 1,
    allies: UnitSlot[],
    allyCount: number,
    enemies: UnitSlot[],
    enemyCount: number
  ): void {
    const sk = u.cfg.skill;
    if (sk.effectKey === 'INK_GENERATOR') {
      this.sides[effOwner].ink += sk.value;
      this.emitEvent(
        SimEventType.BENCH_UPDATED,
        effOwner,
        u.uid,
        0,
        u.wordId,
        0,
        0,
        this.sides[effOwner].ink,
        5
      );
    } else if (sk.effectKey === 'PERIODIC_SINGLE_HEAL') {
      const hurt = this.findMostInjured(allies, allyCount);
      if (hurt) this.healUnit(hurt, sk.value);
    } else if (sk.effectKey === 'AOE_REGEN_CAMP') {
      for (let i = 0; i < allyCount; i++) {
        if (this.cellDistance(u, allies[i]) <= sk.radiusCells) {
          this.healUnit(allies[i], sk.value);
        }
      }
    } else if (sk.effectKey === 'COLOSSUS_QUAKE') {
      const pushDir = effOwner === 0 ? 1 : -1;
      for (let i = 0; i < enemyCount; i++) {
        const e = enemies[i];
        if (this.cellDistance(u, e) <= sk.radiusCells) {
          this.applyUnitDamage(e, sk.value, false);
          if (e.cfg.moveSpeedCellsPerSec > 0) {
            e.y = this.clampY(e.y + pushDir * sk.extraParam);
          }
        }
      }
    }
  }

  private performAttackOnSlice(
    attacker: UnitSlot,
    primary: UnitSlot,
    dmg: number,
    effOwner: 0 | 1,
    enemies: UnitSlot[],
    enemyCount: number
  ): void {
    const sk = attacker.cfg.skill;

    if (sk.effectKey === 'PRISM_PIERCE_LASER') {
      for (let i = 0; i < enemyCount; i++) {
        const e = enemies[i];
        if (e.col === primary.col || e.spansAllCols) {
          const doubleHit = e.shield > 0 || e.cfg.armorType === 'HEAVY' || e.cfg.armorType === 'STRUCTURE';
          this.applyUnitDamage(e, doubleHit ? dmg * sk.value : dmg, false);
        }
      }
      return;
    }

    if (sk.effectKey === 'TRIPLE_BACKLINE_VOLLEY') {
      // 零分配挑出射程内最靠后的敌方目标连射 3 发
      let backTarget = primary;
      for (let i = 0; i < enemyCount; i++) {
        const e = enemies[i];
        if (this.cellDistance(attacker, e) > attacker.cfg.rangeCells) continue;
        if ((effOwner === 0 && e.y > backTarget.y) || (effOwner === 1 && e.y < backTarget.y)) {
          backTarget = e;
        }
      }
      const shots = Math.max(1, Math.round(sk.value));
      for (let s = 0; s < shots; s++) {
        this.applyUnitDamage(backTarget.hp > 0 ? backTarget : primary, dmg, false);
      }
      return;
    }

    this.applyUnitDamage(primary, dmg, false);

    if (sk.effectKey === 'KNOCKBACK_SHOT' && primary.hp > 0 && primary.cfg.moveSpeedCellsPerSec > 0) {
      primary.y = this.clampY(primary.y + (effOwner === 0 ? 1 : -1) * sk.value);
    }

    if (sk.effectKey === 'CATAPULT_SIEGE') {
      for (let i = 0; i < enemyCount; i++) {
        const e = enemies[i];
        if (e !== primary && this.cellDistance(primary, e) <= sk.radiusCells) {
          this.applyUnitDamage(e, dmg * sk.value, false);
        }
      }
    }

    if (
      primary.cfg.skill.effectKey === 'THORN_WALL_3COL' &&
      attacker.cfg.rangeCells <= 1.3 &&
      attacker.hp > 0
    ) {
      this.applyUnitDamage(attacker, dmg * primary.cfg.skill.value, true);
    }
  }

  private acquireTargetInSlice(u: UnitSlot, enemies: UnitSlot[], enemyCount: number): UnitSlot | null {
    if (u.atk <= 0 && u.cfg.moveSpeedCellsPerSec <= 0) return null;
    const detectRange = Math.max(1.05, u.cfg.rangeCells);
    let best: UnitSlot | null = null;
    let bestScore = 1e9;

    for (let i = 0; i < enemyCount; i++) {
      const e = enemies[i];
      if (e.hp <= 0) continue;
      const sameLane = e.col === u.col || e.spansAllCols || u.spansAllCols;
      const tauntPull = e.cfg.skill.effectKey === 'TAUNT_ADJACENT' && Math.abs(e.col - u.col) <= 1;
      if (u.cfg.rangeCells <= 1.3 && !sameLane && !tauntPull) continue;

      const dist = this.cellDistance(u, e);
      if (dist > detectRange) continue;

      let score = dist;
      if (tauntPull) score -= 0.6;
      if (u.cfg.skill.effectKey === 'CATAPULT_SIEGE' && e.cfg.armorType === 'STRUCTURE') score -= 2.5;
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    return best;
  }

  private addUnitShield(target: UnitSlot, amount: number, durationMs: number): void {
    if (amount <= 0) return;
    target.shield += amount;
    target.shieldMs = Math.max(target.shieldMs, durationMs);
  }

  private countNearbyAllies(target: UnitSlot, radius: number): number {
    const r = radius > 0 ? radius : 2.0;
    let count = 0;
    for (let i = 0; i < BattleSim.MAX_UNITS; i++) {
      const u = this.unitPool[i];
      if (!u.active || u.hp <= 0 || u.owner !== target.owner) continue;
      if (this.cellDistance(target, u) <= r) count++;
    }
    return count;
  }

  private applyUnitDamage(target: UnitSlot, rawDmg: number, isTrueDamage: boolean): void {
    if (!target.active || target.hp <= 0 || rawDmg <= 0) return;
    let dmg = rawDmg;

    if (!isTrueDamage) {
      if (target.cfg.armorType === 'HEAVY') {
        dmg *= 0.92;
      } else if (target.cfg.armorType === 'STRUCTURE') {
        dmg *= 0.9;
      }

      if (
        target.cfg.skill.effectKey === 'PHALANX_AURA' &&
        this.countNearbyAllies(target, target.cfg.skill.radiusCells) >= target.cfg.skill.extraParam
      ) {
        dmg *= 1 - target.cfg.skill.value;
      }
    }

    if (!isTrueDamage && target.shield > 0) {
      const absorbed = Math.min(target.shield, dmg);
      target.shield -= absorbed;
      dmg -= absorbed;
      if (target.shield <= 0) {
        target.shield = 0;
        target.shieldMs = 0;
      }
    }

    const loss = Math.min(target.hp, dmg);
    target.hp -= loss;
    if (loss > 0) {
      this.emitEvent(
        SimEventType.UNIT_DAMAGED,
        target.owner,
        target.uid,
        0,
        target.wordId,
        target.col,
        target.y,
        loss,
        target.hp
      );
    }
  }

  private healUnit(target: UnitSlot, amount: number): void {
    if (!target.active || target.hp <= 0) return;
    const healed = Math.max(0, Math.min(target.maxHp - target.hp, amount));
    if (healed > 0) {
      target.hp += healed;
      this.emitEvent(
        SimEventType.UNIT_HEALED,
        target.owner,
        target.uid,
        0,
        target.wordId,
        target.col,
        target.y,
        healed,
        target.hp
      );
    }
  }

  private damageCommander(sideId: 0 | 1, dmg: number, sourceWordId: string, silentTick = false): void {
    if (dmg <= 0 || this.phase === MatchPhase.FINISHED) return;
    const side = this.sides[sideId];
    const prevIntHp = Math.ceil(side.commanderHp);
    side.commanderHp -= dmg;

    // 玩家首次濒死触发【镇纸护印】1 血慢动作救赎弹窗（含第 5 波结束后的加时死斗期）
    if (
      side.commanderHp <= 0 &&
      this.enableRescueFreeze &&
      side.mode === 'MANUAL_PLAYER' &&
      !side.rescueUsed
    ) {
      side.commanderHp = 1;
      this.phase = MatchPhase.RESCUE_FREEZE;
      this.pendingRescueSide = sideId;
      this.emitEvent(SimEventType.RESCUE_PROMPT, sideId, 0, 0, sourceWordId, 1, 0, 1, 0);
      return;
    }

    // 加时天火每 100ms 持续扣血仅在跨越 60 点整数阈值或致死时发飘字事件，避免每帧刷屏震动
    const nextIntHp = Math.max(0, Math.ceil(side.commanderHp));
    if (!silentTick || side.commanderHp <= 0 || Math.floor(prevIntHp / 60) !== Math.floor(nextIntHp / 60)) {
      this.emitEvent(
        SimEventType.COMMANDER_DAMAGED,
        sideId,
        0,
        0,
        sourceWordId,
        1,
        sideId === 0 ? 0 : 5,
        silentTick ? Math.max(15, Math.round(dmg * 6)) : dmg,
        Math.max(0, side.commanderHp)
      );
    }

    if (side.commanderHp <= 0) {
      side.commanderHp = 0;
      this.finishMatch((1 - sideId) as 0 | 1);
    }
  }

  private handleUnitDeath(u: UnitSlot): void {
    if (!u.active) return;
    u.active = false;
    const ownerSide = this.sides[u.owner];
    if (!u.spansAllCols && ownerSide.graveyardCount < BattleSim.MAX_GRAVEYARD) {
      ownerSide.graveyardWordIds[ownerSide.graveyardCount] = u.cfg.id;
      ownerSide.graveyardCols[ownerSide.graveyardCount] = u.col;
      ownerSide.graveyardCount++;
    }
    this.emitEvent(SimEventType.UNIT_DIED, u.owner, u.uid, 0, u.wordId, u.col, u.y, 0, 0);
  }

  private resolveMatchByRemainingHp(): void {
    if (this.sides[0].commanderHp !== this.sides[1].commanderHp) {
      this.finishMatch(this.sides[0].commanderHp > this.sides[1].commanderHp ? 0 : 1);
      return;
    }
    let hp0 = 0;
    let hp1 = 0;
    for (let i = 0; i < BattleSim.MAX_UNITS; i++) {
      const u = this.unitPool[i];
      if (!u.active || u.hp <= 0) continue;
      if (u.owner === 0) hp0 += u.hp;
      else hp1 += u.hp;
    }
    this.finishMatch(hp0 >= hp1 ? 0 : 1);
  }

  private finishMatch(winner: 0 | 1): void {
    this.winner = winner;
    this.phase = MatchPhase.FINISHED;
    this.emitEvent(SimEventType.MATCH_ENDED, winner, 0, 0, '', 0, 0, this.sides[0].commanderHp, this.sides[1].commanderHp);
  }

  // ==========================================================================
  // 对象池分配、零分配查找与确定性 PRNG
  // ==========================================================================

  private allocateUnit(cfg: WordConfig, owner: 0 | 1, col: number, y: number): UnitSlot | null {
    for (let i = 0; i < BattleSim.MAX_UNITS; i++) {
      const slot = this.unitPool[i];
      if (!slot.active) {
        const spansAll = cfg.skill.effectKey === 'THORN_WALL_3COL';
        slot.active = true;
        slot.uid = this.nextUid++;
        slot.wordId = cfg.id;
        slot.cfg = cfg;
        slot.owner = owner;
        slot.col = spansAll ? 1 : col;
        slot.y = this.clampY(y);
        slot.hp = cfg.hp;
        slot.maxHp = cfg.hp;
        slot.atk = cfg.atk;
        slot.shield = 0;
        slot.shieldMs = 0;
        slot.atkTimerMs = Math.round(cfg.attackIntervalMs * 0.35);
        slot.skillTimerMs = cfg.skill.cooldownMs > 0 ? cfg.skill.cooldownMs : 0;
        slot.stunMs = 0;
        slot.rootMs = 0;
        slot.burnDps = 0;
        slot.burnMs = 0;
        slot.poisonDps = 0;
        slot.poisonMs = 0;
        slot.weakenRatio = 0;
        slot.weakenMs = 0;
        slot.frenzyBonus = 0;
        slot.frenzyMs = 0;
        slot.slowRatio = 0;
        slot.slowMs = 0;
        slot.betrayMs = 0;
        slot.spansAllCols = spansAll;
        slot.isWood = cfg.skill.effectKey === 'WOOD_BARRICADE' || spansAll;

        this.emitEvent(SimEventType.UNIT_SPAWNED, owner, slot.uid, 0, cfg.id, slot.col, slot.y, slot.hp, cfg.tier);
        return slot;
      }
    }
    return null;
  }

  private emitEvent(
    type: SimEventType,
    side: 0 | 1,
    uid: number,
    targetUid: number,
    wordId: string,
    col: number,
    y: number,
    value: number,
    extra: number
  ): void {
    if (this.eventCount >= BattleSim.MAX_EVENTS) return;
    const ev = this.eventBuffer[this.eventCount++];
    ev.type = type;
    ev.side = side;
    ev.uid = uid;
    ev.targetUid = targetUid;
    ev.wordId = wordId;
    ev.col = col;
    ev.y = y;
    ev.value = value;
    ev.extra = extra;
  }

  private findHighestThreatInCol(slice: UnitSlot[], count: number, col: number): UnitSlot | null {
    let best: UnitSlot | null = null;
    let bestVal = -1;
    for (let i = 0; i < count; i++) {
      const u = slice[i];
      if (u.hp <= 0 || (u.col !== col && !u.spansAllCols)) continue;
      const v = u.atk * 3 + u.hp;
      if (v > bestVal) {
        bestVal = v;
        best = u;
      }
    }
    return best;
  }

  private findMostInjuredInCol(slice: UnitSlot[], count: number, col: number): UnitSlot | null {
    let best: UnitSlot | null = null;
    let lowestRatio = 1.0;
    for (let i = 0; i < count; i++) {
      const u = slice[i];
      if (u.hp <= 0 || u.hp >= u.maxHp || (u.col !== col && !u.spansAllCols)) continue;
      const r = u.hp / u.maxHp;
      if (r < lowestRatio) {
        lowestRatio = r;
        best = u;
      }
    }
    return best;
  }

  private findFrontmostAllyInCol(slice: UnitSlot[], count: number, owner: 0 | 1, col: number): UnitSlot | null {
    let best: UnitSlot | null = null;
    for (let i = 0; i < count; i++) {
      const u = slice[i];
      if (u.hp <= 0 || (u.col !== col && !u.spansAllCols)) continue;
      if (!best || (owner === 0 ? u.y > best.y : u.y < best.y)) best = u;
    }
    return best;
  }

  /**
   * 手动玩家投放范围法术（焚/昭/困/沼）时：
   * 1) 若玩家指定了 (castCol, castY) 且其作用半径内存在敌军，精准以玩家落点为圆心结算（实现真正“指哪打哪”）；
   * 2) 若仅命中该列敌军，则以该列敌军中心结算；
   * 3) 若所选区域空无一人，智能兜底至敌军最密集簇，避免手滑空大。
   */
  private resolveAimedOrClusterCenter(
    enemies: UnitSlot[],
    enemyCount: number,
    isManual: boolean,
    castCol: number,
    castY: number | undefined,
    radius: number
  ): { col: number; y: number } | null {
    if (enemyCount <= 0) return null;
    if (isManual) {
      if (castY !== undefined) {
        for (let i = 0; i < enemyCount; i++) {
          const e = enemies[i];
          if (e.hp <= 0) continue;
          const dist = e.spansAllCols
            ? Math.abs(castY - e.y)
            : this.pointDistance(castCol, castY, e.col, e.y);
          if (dist <= radius) {
            return { col: castCol, y: castY };
          }
        }
      }
      let colBest: UnitSlot | null = null;
      let colBestNeighbors = -1;
      for (let i = 0; i < enemyCount; i++) {
        const cand = enemies[i];
        if (cand.hp <= 0 || (cand.col !== castCol && !cand.spansAllCols)) continue;
        let n = 0;
        for (let j = 0; j < enemyCount; j++) {
          if (enemies[j].hp > 0 && this.cellDistance(cand, enemies[j]) <= radius) n++;
        }
        if (n > colBestNeighbors) {
          colBestNeighbors = n;
          colBest = cand;
        }
      }
      if (colBest) {
        return { col: castCol, y: colBest.y };
      }
    }
    const cluster = this.findClusterCenter(enemies, enemyCount);
    return cluster ? { col: cluster.col, y: cluster.y } : null;
  }

  private findHighestThreat(slice: UnitSlot[], count: number): UnitSlot | null {
    let best: UnitSlot | null = null;
    let bestVal = -1;
    for (let i = 0; i < count; i++) {
      const u = slice[i];
      if (u.hp <= 0) continue;
      const v = u.atk * 3 + u.hp;
      if (v > bestVal) {
        bestVal = v;
        best = u;
      }
    }
    return best;
  }

  private findMostInjured(slice: UnitSlot[], count: number): UnitSlot | null {
    let best: UnitSlot | null = null;
    let lowestRatio = 1.0;
    for (let i = 0; i < count; i++) {
      const u = slice[i];
      if (u.hp <= 0 || u.hp >= u.maxHp) continue;
      const r = u.hp / u.maxHp;
      if (r < lowestRatio) {
        lowestRatio = r;
        best = u;
      }
    }
    return best;
  }

  private findFrontmostAlly(slice: UnitSlot[], count: number, owner: 0 | 1): UnitSlot | null {
    let best: UnitSlot | null = null;
    for (let i = 0; i < count; i++) {
      const u = slice[i];
      if (u.hp <= 0) continue;
      if (!best || (owner === 0 ? u.y > best.y : u.y < best.y)) best = u;
    }
    return best;
  }

  private findDensestColumn(slice: UnitSlot[], count: number): number {
    this.scratchLaneCounts[0] = 0;
    this.scratchLaneCounts[1] = 0;
    this.scratchLaneCounts[2] = 0;
    for (let i = 0; i < count; i++) {
      const e = slice[i];
      if (e.hp <= 0) continue;
      if (e.spansAllCols) {
        this.scratchLaneCounts[0]++;
        this.scratchLaneCounts[1]++;
        this.scratchLaneCounts[2]++;
      } else {
        this.scratchLaneCounts[e.col]++;
      }
    }
    let bestCol = 1;
    let bestCount = -1;
    for (let c = 0; c < 3; c++) {
      if (this.scratchLaneCounts[c] > bestCount) {
        bestCount = this.scratchLaneCounts[c];
        bestCol = c;
      }
    }
    return bestCol;
  }

  private findClusterCenter(slice: UnitSlot[], count: number): UnitSlot | null {
    let best: UnitSlot | null = null;
    let maxNeighbors = -1;
    for (let i = 0; i < count; i++) {
      const cand = slice[i];
      if (cand.hp <= 0) continue;
      let n = 0;
      for (let j = 0; j < count; j++) {
        if (slice[j].hp > 0 && this.cellDistance(cand, slice[j]) <= 1.6) n++;
      }
      if (n > maxNeighbors) {
        maxNeighbors = n;
        best = cand;
      }
    }
    return best;
  }

  private defaultSpawnY(cfg: WordConfig, owner: 0 | 1, idx: number): number {
    let offset = 1.25 + (idx % 2) * 0.15 + (this.nextRandom() - 0.5) * 0.1;
    if (cfg.archetype === 'TOWER') offset = 0.65;
    else if (cfg.archetype === 'TANK' && cfg.moveSpeedCellsPerSec === 0) offset = 1.85;
    return owner === 0 ? offset : 5.0 - offset;
  }

  private cellDistance(a: UnitSlot, b: UnitSlot): number {
    const dx = a.spansAllCols || b.spansAllCols ? 0 : (a.col - b.col) * 0.85;
    return Math.hypot(dx, a.y - b.y);
  }

  private pointDistance(colA: number, yA: number, colB: number, yB: number): number {
    return Math.hypot((colA - colB) * 0.85, yA - yB);
  }

  private clampY(y: number): number {
    return Math.max(0.25, Math.min(4.75, y));
  }

  private nextRandom(): number {
    this.rngState = (this.rngState + 0x6d2b79f5) | 0;
    let t = Math.imul(this.rngState ^ (this.rngState >>> 15), 1 | this.rngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  private createSide(id: 0 | 1, mode: DirectorMode): CommanderSide {
    return {
      id,
      mode,
      commanderHp: this.spec.commanderHp,
      maxCommanderHp: this.spec.commanderHp,
      ink: 0,
      benchCapacity: this.spec.inkBenchSize,
      bench: [],
      doubleNextDeploy: false,
      rescueUsed: false,
      omniUsedCount: 0,
      aiSpellTimerMs: 0,
      graveyardWordIds: new Array<string>(BattleSim.MAX_GRAVEYARD).fill(''),
      graveyardCols: new Array<number>(BattleSim.MAX_GRAVEYARD).fill(0),
      graveyardCount: 0,
    };
  }

  private createEmptySlot(dummyCfg: WordConfig): UnitSlot {
    return {
      active: false,
      uid: 0,
      wordId: '',
      cfg: dummyCfg,
      owner: 0,
      col: 0,
      y: 0,
      hp: 0,
      maxHp: 0,
      atk: 0,
      shield: 0,
      shieldMs: 0,
      atkTimerMs: 0,
      skillTimerMs: 0,
      stunMs: 0,
      rootMs: 0,
      burnDps: 0,
      burnMs: 0,
      poisonDps: 0,
      poisonMs: 0,
      weakenRatio: 0,
      weakenMs: 0,
      frenzyBonus: 0,
      frenzyMs: 0,
      slowRatio: 0,
      slowMs: 0,
      betrayMs: 0,
      spansAllCols: false,
      isWood: false,
    };
  }
}
