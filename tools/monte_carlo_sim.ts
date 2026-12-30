import * as fs from 'node:fs';
import * as path from 'node:path';
import { performance } from 'node:perf_hooks';
import {
  BattleSim,
  WordsDatabase,
  WordConfig,
  MatchPhase,
  SimEventType,
  DirectorMode,
} from '../assets/scripts/core/BattleSim';

// ============================================================================
// 《一字千军》万局蒙特卡洛平衡与 Gate 0 进阶评测套件（直接驱动正式 BattleSim.ts）
// ============================================================================

export type QuadrantLabel = 'Q1_核心/强卡' | 'Q2_隐性黑马' | 'Q3_人气陷阱' | 'Q4_弱势冷门';
export type EvalBotPolicy = 'RANDOM_BOT' | 'HEURISTIC_BOT' | 'COUNTER_BOT';

export interface WordStat {
  id: string;
  name: string;
  tier: number;
  archetype: string;
  appearedGames: number;
  appearedWins: number;
  nonMirrorGames: number;
  nonMirrorWins: number;
  totalDeploys: number;
}

export interface SimulationReport {
  games: number;
  elapsedMs: number;
  side0Wins: number;
  avgWaves: number;
  avgMatchSec: number;
  finishedBeforeTimeoutRate: number;
  wordStats: WordStat[];
  alarms: string[];
  stage1Games: number;
  stage1WinRate: number;
  stage3Games: number;
  stage3WinRate: number;
  stage3NearMissRate: number;
  stage3AdIntentRate: number;
}

export interface QuadrantEntry {
  id: string;
  name: string;
  tier: number;
  archetype: string;
  pickRate: number;
  nonMirrorGames: number;
  nonMirrorWinRate: number;
  quadrant: QuadrantLabel;
  status: string;
}

export interface ArchetypeStat {
  archetype: string;
  wordCount: number;
  avgPickRate: number;
  weightedNonMirrorWinRate: number;
  totalNonMirrorGames: number;
}

export interface BotMatchupResult {
  botA: EvalBotPolicy;
  botB: EvalBotPolicy;
  games: number;
  botAWins: number;
  botAWinRate: number;
  avgWaves: number;
  avgMatchSec: number;
}

export interface UpgradeLevelReport {
  level: number;
  statMult: number;
  games: number;
  side0WinRate: number;
  avgWaves: number;
  avgMatchSec: number;
  alarms: string[];
  biggestShifts: Array<{ id: string; name: string; tier: number; baseWr: number; levelWr: number; deltaPp: number }>;
}

export interface ArenaPreset {
  id: string;
  name: string;
  inkCost: number;
  units: Array<{ w: string; c: number; y: number }>;
}

export interface ArenaStressResult {
  preset: ArenaPreset;
  gamesPerMode: number;
  vsWithAiHeuristicWinRate: number;
  vsWithAiCounterWinRate: number;
  vsPureStaticHeuristicWinRate: number;
  vsPureStaticCounterWinRate: number;
}

export interface AdvancedGate0Report {
  base: SimulationReport;
  quadrants: QuadrantEntry[];
  tierMedians: {
    t2MedianPick: number;
    t3MedianPick: number;
  };
  archetypeStats: ArchetypeStat[];
  botMatrix: BotMatchupResult[];
  upgradeReports: UpgradeLevelReport[];
  arenaResults: ArenaStressResult[];
  gate0Warnings: string[];
}

// 与 HomeSceneController.ts 严格对齐的固定数值型可缩放技能清单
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

const SCALABLE_FLAT_EXTRA_KEYS = new Set<string>([
  'DISPEL_WEAKEN_ALL',
  'SEAL_SINGLE',
  'ROOT_AOE',
  'CLEANSE_TEAM_HEAL',
  'BETRAY_TOP_ATK',
]);

const LEVEL_STAT_GROWTH = 0.08;

export const ARENA_STRESS_PRESETS: ArenaPreset[] = [
  {
    id: 'sen_jing_pin',
    name: '三神阵·森晶品 (反伤墙+破盾光+切后排)',
    inkCost: 30,
    units: [
      { w: '森', c: 1, y: 3.35 },
      { w: '晶', c: 0, y: 4.15 },
      { w: '品', c: 2, y: 4.15 },
    ],
  },
  {
    id: 'sen_jing_jing',
    name: '双曜光墙·森晶晶 (三列荆棘+双穿透激光)',
    inkCost: 30,
    units: [
      { w: '森', c: 1, y: 3.35 },
      { w: '晶', c: 0, y: 4.15 },
      { w: '晶', c: 2, y: 4.15 },
    ],
  },
  {
    id: 'zhong_zuo_yao',
    name: '泰山压顶·众坐垚 (三T3肉搏强推)',
    inkCost: 30,
    units: [
      { w: '垚', c: 1, y: 3.35 },
      { w: '坐', c: 0, y: 3.35 },
      { w: '众', c: 2, y: 3.55 },
    ],
  },
  {
    id: 'sen_zao_xiu_chang',
    name: '永动铁桶·森灶休昌 (反伤+双奶+产墨)',
    inkCost: 28,
    units: [
      { w: '森', c: 1, y: 3.35 },
      { w: '灶', c: 0, y: 4.15 },
      { w: '休', c: 1, y: 3.95 },
      { w: '昌', c: 2, y: 4.15 },
    ],
  },
  {
    id: 'zhong_zhong_ming_ren',
    name: '十人暴击·众众明人 (双人海+暴击图腾)',
    inkCost: 29,
    units: [
      { w: '众', c: 0, y: 3.45 },
      { w: '众', c: 2, y: 3.45 },
      { w: '明', c: 1, y: 4.15 },
      { w: '人', c: 1, y: 3.35 },
    ],
  },
  {
    id: 'pin_jing_lin_kou',
    name: '炮台阵地·品晶林口 (拒马护双神塔)',
    inkCost: 29,
    units: [
      { w: '林', c: 1, y: 3.35 },
      { w: '品', c: 0, y: 4.15 },
      { w: '晶', c: 2, y: 4.15 },
      { w: '口', c: 1, y: 4.15 },
    ],
  },
];

export function loadWordsDatabase(explicitPath?: string): WordsDatabase {
  const candidates = [
    explicitPath,
    path.resolve(process.cwd(), 'assets/main_bundle/configs/words.json'),
    path.resolve(__dirname, '../assets/main_bundle/configs/words.json'),
    path.resolve(process.cwd(), 'words.json'),
  ].filter((p): p is string => Boolean(p));

  for (const p of candidates) {
    if (fs.existsSync(p)) {
      return JSON.parse(fs.readFileSync(p, 'utf-8')) as WordsDatabase;
    }
  }
  throw new Error(`未找到 words.json，已尝试路径: ${candidates.join(', ')}`);
}

/** 按 HomeSceneController.ts 同源逻辑生成全局升至 level 级的数据库副本 */
export function scaleDatabaseUniformLevel(rawDb: WordsDatabase, level: number): WordsDatabase {
  if (level <= 0) return rawDb;
  const mult = 1 + level * LEVEL_STAT_GROWTH;
  const scaleConfig = (w: WordConfig): WordConfig => {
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

interface SingleMatchResult {
  winner: 0 | 1;
  waves: number;
  durationSec: number;
  finishedBeforeTimeout: boolean;
  side0MinHpRatio: number;
  usedBySide0: Set<string>;
  usedBySide1: Set<string>;
  deployCounts: Map<string, number>;
}

function runSingleMatch(
  db: WordsDatabase,
  seed: number,
  side0Mode: DirectorMode,
  side1Mode: DirectorMode,
  includeExpansion: boolean
): SingleMatchResult {
  const sim = new BattleSim(db, {
    seed,
    side0Mode,
    side1Mode,
    includeExpansion,
    enableRescueFreeze: false,
  });

  const usedBySide0 = new Set<string>();
  const usedBySide1 = new Set<string>();
  const deployCounts = new Map<string, number>();
  let side0MinHpRatio = 1.0;
  let elapsedCombatSec = 0;

  const consumeEvents = (): void => {
    sim.drainEvents((ev) => {
      if (ev.type === SimEventType.UNIT_SPAWNED || ev.type === SimEventType.SPELL_CAST) {
        if (ev.side === 0) usedBySide0.add(ev.wordId);
        else usedBySide1.add(ev.wordId);
        deployCounts.set(ev.wordId, (deployCounts.get(ev.wordId) ?? 0) + 1);
      } else if (ev.type === SimEventType.COMMANDER_DAMAGED && ev.side === 0) {
        const ratio = Math.max(0, sim.sides[0].commanderHp) / sim.sides[0].maxCommanderHp;
        if (ratio < side0MinHpRatio) side0MinHpRatio = ratio;
      }
    });
  };

  consumeEvents();

  let guardSteps = 0;
  while (sim.phase !== MatchPhase.FINISHED && guardSteps < 2500) {
    guardSteps++;
    if (sim.phase === MatchPhase.PREP) {
      sim.skipPrepAndStartCombat();
      consumeEvents();
      continue;
    }
    sim.step(sim.spec.tickMs);
    elapsedCombatSec += sim.spec.tickMs / 1000;
    consumeEvents();
  }

  const finalRatio = Math.max(0, sim.sides[0].commanderHp) / sim.sides[0].maxCommanderHp;
  if (finalRatio < side0MinHpRatio) side0MinHpRatio = finalRatio;

  const winner: 0 | 1 = sim.winner === 0 || sim.winner === 1 ? sim.winner : 0;
  const finishedBeforeTimeout =
    sim.sides[0].commanderHp <= 0 || sim.sides[1].commanderHp <= 0;
  const totalSec = elapsedCombatSec + sim.currentWave * (sim.spec.prepDurationMs / 1000) * 0.55;

  return {
    winner,
    waves: sim.currentWave,
    durationSec: totalSec,
    finishedBeforeTimeout,
    side0MinHpRatio,
    usedBySide0,
    usedBySide1,
    deployCounts,
  };
}

// ============================================================================
// 三档策略评估 Bot（通过 MANUAL_PLAYER 公开接口驱动，零侵入 BattleSim.ts）
// ============================================================================

class SimplePrng {
  private state: number;
  constructor(seed: number) {
    this.state = seed >>> 0;
  }
  public next(): number {
    this.state = (this.state + 0x6d2b79f5) | 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  public int(maxExclusive: number): number {
    return Math.floor(this.next() * maxExclusive);
  }
}

interface BoardSituation {
  enemyCount: number;
  enemyWoodCount: number;
  enemySwarmCount: number;
  enemyHeavyOrShieldCount: number;
  enemyTowerCount: number;
  enemyTopThreatAtk: number;
  enemyColPressure: [number, number, number];
  allyCount: number;
  allyWoodCount: number;
  allyStrongUnitCount: number;
  allyColTank: [number, number, number];
}

function inspectBoardForSide(sim: BattleSim, sideId: 0 | 1): BoardSituation {
  const units = sim.getActiveUnits();
  const s: BoardSituation = {
    enemyCount: 0,
    enemyWoodCount: 0,
    enemySwarmCount: 0,
    enemyHeavyOrShieldCount: 0,
    enemyTowerCount: 0,
    enemyTopThreatAtk: 0,
    enemyColPressure: [0, 0, 0],
    allyCount: 0,
    allyWoodCount: 0,
    allyStrongUnitCount: 0,
    allyColTank: [0, 0, 0],
  };

  for (const u of units) {
    if (u.owner !== sideId) {
      s.enemyCount++;
      if (u.isWood) s.enemyWoodCount++;
      if (u.cfg.archetype === 'INFANTRY') s.enemySwarmCount++;
      if (u.cfg.armorType === 'HEAVY' || u.shield > 0 || u.cfg.armorType === 'STRUCTURE') {
        s.enemyHeavyOrShieldCount++;
      }
      if (u.cfg.archetype === 'TOWER') s.enemyTowerCount++;
      if (u.atk > s.enemyTopThreatAtk) s.enemyTopThreatAtk = u.atk;
      if (u.spansAllCols) {
        s.enemyColPressure[0] += 1;
        s.enemyColPressure[1] += 1;
        s.enemyColPressure[2] += 1;
      } else {
        s.enemyColPressure[u.col] += u.cfg.tier + (u.atk > 0 ? 1 : 0.5);
      }
    } else {
      s.allyCount++;
      if (u.isWood) s.allyWoodCount++;
      if (u.cfg.tier >= 2 && u.hp >= 220) s.allyStrongUnitCount++;
      if (u.cfg.archetype === 'TANK') {
        if (u.spansAllCols) {
          s.allyColTank[0]++;
          s.allyColTank[1]++;
          s.allyColTank[2]++;
        } else {
          s.allyColTank[u.col]++;
        }
      }
    }
  }
  return s;
}

function densestCol(arr: [number, number, number], rng: SimplePrng): number {
  let best = 0;
  let bestVal = arr[0];
  for (let c = 1; c < 3; c++) {
    if (arr[c] > bestVal || (arr[c] === bestVal && rng.next() < 0.5)) {
      bestVal = arr[c];
      best = c;
    }
  }
  return best;
}

function safestCol(pressure: [number, number, number], tank: [number, number, number], rng: SimplePrng): number {
  let best = 1;
  let bestScore = -999;
  for (let c = 0; c < 3; c++) {
    const sc = tank[c] * 3 - pressure[c] + rng.next() * 0.25;
    if (sc > bestScore) {
      bestScore = sc;
      best = c;
    }
  }
  return best;
}

function scoreCounterMerge(resCfg: WordConfig, sit: BoardSituation, rng: SimplePrng): number {
  // 高玩合字策略：三阶神字 > 站场节奏引擎/炮台/步兵 > 针对性克制法术 > 纯情境辅助字
  let score = resCfg.tier * 220 + (resCfg.spawnCount > 0 ? 75 : 0) + rng.next() * 6;
  const id = resCfg.id;

  // 三阶神字按盘面针对加权
  if (id === '焱') score += sit.enemyCount >= 2 ? 170 : 110;
  else if (id === '焚') score += sit.allyWoodCount > 0 || sit.enemyWoodCount > 0 ? 185 : 105;
  else if (id === '淡') score += sit.enemyHeavyOrShieldCount >= 1 || sit.enemyCount >= 2 ? 150 : 95;
  else if (id === '晶') score += sit.enemyHeavyOrShieldCount >= 1 ? 145 : 95;
  else if (id === '垚' || id === '森' || id === '众' || id === '坐') score += 135;
  else if (id === '品') score += sit.enemyTowerCount >= 1 ? 140 : 95;
  else if (id === '昭') score += sit.enemyCount >= 2 ? 135 : 85;
  else if (id === '沼') score += sit.enemyCount >= 2 ? 120 : 75;
  // 二阶强势站场引擎与桥接字
  else if (id === '圭' || id === '从' || id === '昌') score += 105;
  else if (id === '召') score += 125;
  else if (id === '休' || id === '吐' || id === '灶' || id === '吕') score += 88;
  else if (id === '困') score += sit.enemyCount >= 2 ? 108 : 55;
  else if (id === '炎') score += sit.enemyCount >= 1 ? 78 : 40;
  else if (id === '林') score += 55;
  // 情境型诡道/辅助字：仅在盘面满足前置条件时合成，避免无脑合掉强势字根
  else if (id === '明' || id === '全' || id === '朋' || id === '沐') {
    score += sit.allyCount >= 2 ? 40 : -95;
  } else if (id === '枉') {
    score += sit.enemyTopThreatAtk >= 32 ? 60 : -85;
  } else if (id === '沓') {
    score += -35;
  } else if (id === '囚' || id === '旺') {
    score += sit.allyCount >= 3 || sit.enemyTopThreatAtk >= 45 ? 10 : -115;
  }

  return score;
}

function executeBotPrepPhase(
  sim: BattleSim,
  sideId: 0 | 1,
  policy: EvalBotPolicy,
  rng: SimplePrng,
  stage: 'UNITS' | 'SPELLS'
): void {
  const side = sim.sides[sideId];

  if (stage === 'UNITS') {
    if (policy === 'RANDOM_BOT') {
      while (side.ink >= 1 && side.bench.length < side.benchCapacity) {
        sim.drawRootToBench(sideId);
      }
      // 随机盲玩：只偶尔发现并合成 35% 的合法对子，不做高阶规划
      for (let step = 0; step < 3; step++) {
        const pairs: Array<[number, number]> = [];
        for (let i = 0; i < side.bench.length; i++) {
          for (let j = i + 1; j < side.bench.length; j++) {
            if (sim.synth.tryMerge(side.bench[i], side.bench[j])) {
              pairs.push([i, j]);
            }
          }
        }
        if (pairs.length === 0 || rng.next() > 0.35) break;
        const [a, b] = pairs[rng.int(pairs.length)];
        sim.mergeBenchSlots(sideId, a, b);
        while (side.ink >= 1 && side.bench.length < side.benchCapacity) {
          sim.drawRootToBench(sideId);
        }
      }
      // 随机顺序部署全部牌（包含过早空放法术）
      while (side.bench.length > 0) {
        const idx = rng.int(side.bench.length);
        if (!sim.deployFromBench(sideId, idx, rng.int(sim.spec.cols))) break;
      }
      return;
    }

    if (policy === 'HEURISTIC_BOT') {
      for (let step = 0; step < 12; step++) {
        while (side.ink >= 1 && side.bench.length < side.benchCapacity) {
          sim.drawRootToBench(sideId);
        }
        let bestI = -1;
        let bestJ = -1;
        let bestScore = -1;
        for (let i = 0; i < side.bench.length; i++) {
          for (let j = i + 1; j < side.bench.length; j++) {
            const res = sim.synth.tryMerge(side.bench[i], side.bench[j]);
            if (!res) continue;
            const cfg = sim.getWordConfig(res)!;
            const sc = cfg.tier * 100 + rng.next() * 25;
            if (sc > bestScore) {
              bestScore = sc;
              bestI = i;
              bestJ = j;
            }
          }
        }
        if (bestI >= 0) sim.mergeBenchSlots(sideId, bestI, bestJ);
        else break;
      }

      for (let idx = side.bench.length - 1; idx >= 0; idx--) {
        if (side.bench[idx] === '沓') {
          sim.deployFromBench(sideId, idx, 1);
          break;
        }
      }
      for (let idx = 0; idx < side.bench.length; ) {
        const cfg = sim.getWordConfig(side.bench[idx]);
        if (cfg && cfg.spawnCount > 0) {
          sim.deployFromBench(sideId, idx, rng.int(sim.spec.cols));
        } else {
          idx++;
        }
      }
      return;
    }

    // COUNTER_BOT：实时读盘、克制合成、保留潜力二阶字并在最优列精准布阵
    const sit = inspectBoardForSide(sim, sideId);
    for (let step = 0; step < 14; step++) {
      while (side.ink >= 1 && side.bench.length < side.benchCapacity) {
        sim.drawRootToBench(sideId);
      }
      let bestI = -1;
      let bestJ = -1;
      let bestScore = -999;
      for (let i = 0; i < side.bench.length; i++) {
        for (let j = i + 1; j < side.bench.length; j++) {
          const res = sim.synth.tryMerge(side.bench[i], side.bench[j]);
          if (!res) continue;
          const cfg = sim.getWordConfig(res)!;
          const sc = scoreCounterMerge(cfg, sit, rng);
          if (sc > bestScore) {
            bestScore = sc;
            bestI = i;
            bestJ = j;
          }
        }
      }
      // 若有优质配方优先合成；否则仅当抽干墨水前才用低分二阶清槽，绝不浪费满槽成弱 T1
      if (bestI >= 0 && (bestScore >= 400 || side.ink === 0 || side.bench.length >= side.benchCapacity)) {
        sim.mergeBenchSlots(sideId, bestI, bestJ);
      } else {
        break;
      }
    }

    // 仅当手牌里有高价值单位（T3 或高攻/强盾 T2）时先拍【沓】双发，避免浪费在 T1 上
    const hasHighValueUnit = side.bench.some((w) => {
      const c = sim.getWordConfig(w);
      return c && c.spawnCount > 0 && c.tier >= 2;
    });
    if (hasHighValueUnit) {
      const taIdx = side.bench.indexOf('沓');
      if (taIdx >= 0) sim.deployFromBench(sideId, taIdx, 1);
    }

    // 按阶位从高到低部署实体单位，精准选列（防空塔被秒、坦克挡强敌列）
    const unitIndices = side.bench
      .map((w, idx) => ({ w, idx, cfg: sim.getWordConfig(w) }))
      .filter((x) => x.cfg && x.cfg.spawnCount > 0)
      .sort((a, b) => (b.cfg!.tier - a.cfg!.tier) || (b.cfg!.hp - a.cfg!.hp));

    // 仅在第 1~3 波且场面已有优势/不吃亏时保留 1 个单张低费 T1/T2 进化胚，避免留牌亏节奏
    const canHoldForEvo = sim.currentWave <= 3;
    const holdableBridge = new Set(['炎', '林', '昌', '从', '吕', '圭', '召']);
    let heldOne = false;

    for (const item of unitIndices) {
      const liveIdx = side.bench.indexOf(item.w);
      if (liveIdx < 0) continue;
      const cfg = item.cfg!;

      if (
        canHoldForEvo &&
        !heldOne &&
        side.bench.length === 1 &&
        sit.allyCount >= sit.enemyCount + 1 &&
        holdableBridge.has(cfg.id) &&
        cfg.tier === 2
      ) {
        heldOne = true;
        continue;
      }

      const freshSit = inspectBoardForSide(sim, sideId);
      let col = 1;
      if (cfg.archetype === 'TOWER') {
        if (cfg.id === '晶' || cfg.id === '吕') {
          col = densestCol(freshSit.enemyColPressure, rng);
        } else {
          col = safestCol(freshSit.enemyColPressure, freshSit.allyColTank, rng);
        }
      } else if (cfg.archetype === 'TANK') {
        col = densestCol(freshSit.enemyColPressure, rng);
      } else {
        // 进攻兵种优先避开满敌硬墙，打对方最薄弱列直切主帅
        let weakestCol = 1;
        let minP = freshSit.enemyColPressure[1];
        for (let c = 0; c < 3; c++) {
          if (freshSit.enemyColPressure[c] < minP) {
            minP = freshSit.enemyColPressure[c];
            weakestCol = c;
          }
        }
        col = cfg.id === '坐' ? densestCol(freshSit.enemyColPressure, rng) : weakestCol;
      }
      sim.deployFromBench(sideId, liveIdx, col);
    }
    return;
  }

  // SPELLS 阶段：等双方实体落子后再释放即发法术
  if (policy === 'RANDOM_BOT') return;

  if (policy === 'HEURISTIC_BOT') {
    while (side.bench.length > 0) {
      const cfg = sim.getWordConfig(side.bench[0]);
      if (cfg && cfg.spawnCount > 0) break;
      if (!sim.deployFromBench(sideId, 0, rng.int(sim.spec.cols))) break;
    }
    return;
  }

  // COUNTER_BOT 法术释放：读双方盘面决定目标列，并避免空场浪费纯辅助/单体控制法术
  const sit = inspectBoardForSide(sim, sideId);
  const canHoldSpell = sim.currentWave < sim.spec.maxWaves;
  for (let idx = 0; idx < side.bench.length; ) {
    const wid = side.bench[idx];
    const cfg = sim.getWordConfig(wid);
    if (!cfg || cfg.spawnCount > 0) {
      idx++;
      continue;
    }
    // 纯敌方目标法术若敌方当前 0 单位且还能留到下波，则保留不空放
    const needsEnemy = ['枉', '囚', '困', '淡', '昭', '炎', '火'].includes(wid);
    const needsAlly = ['全', '旺', '朋', '沐', '水', '日', '王'].includes(wid);
    if (canHoldSpell && side.bench.length <= 2) {
      if (needsEnemy && sit.enemyCount === 0) {
        idx++;
        continue;
      }
      if (needsAlly && sit.allyCount === 0) {
        idx++;
        continue;
      }
      if (wid === '沓') {
        idx++;
        continue;
      }
    }
    const targetCol = densestCol(sit.enemyColPressure, rng);
    if (!sim.deployFromBench(sideId, idx, targetCol)) idx++;
  }
}

function runBotVsBotMatch(
  db: WordsDatabase,
  seed: number,
  policy0: EvalBotPolicy,
  policy1: EvalBotPolicy
): { winner: 0 | 1; waves: number; durationSec: number } {
  const sim = new BattleSim(db, {
    seed,
    side0Mode: 'MANUAL_PLAYER',
    side1Mode: 'MANUAL_PLAYER',
    enableRescueFreeze: false,
  });
  const rng0 = new SimplePrng(seed ^ 0x9e3779b9);
  const rng1 = new SimplePrng(seed ^ 0x85ebca6b);

  let elapsedCombatSec = 0;
  let guardSteps = 0;

  while (sim.phase !== MatchPhase.FINISHED && guardSteps < 2500) {
    guardSteps++;
    if (sim.phase === MatchPhase.PREP) {
      executeBotPrepPhase(sim, 0, policy0, rng0, 'UNITS');
      executeBotPrepPhase(sim, 1, policy1, rng1, 'UNITS');
      if (sim.currentWave % 2 === 1) {
        executeBotPrepPhase(sim, 0, policy0, rng0, 'SPELLS');
        executeBotPrepPhase(sim, 1, policy1, rng1, 'SPELLS');
      } else {
        executeBotPrepPhase(sim, 1, policy1, rng1, 'SPELLS');
        executeBotPrepPhase(sim, 0, policy0, rng0, 'SPELLS');
      }
      sim.skipPrepAndStartCombat();
      sim.drainEvents(() => {});
      continue;
    }
    sim.step(sim.spec.tickMs);
    elapsedCombatSec += sim.spec.tickMs / 1000;
    sim.drainEvents(() => {});
  }

  const winner: 0 | 1 = sim.winner === 0 || sim.winner === 1 ? sim.winner : 0;
  const totalSec = elapsedCombatSec + sim.currentWave * (sim.spec.prepDurationMs / 1000) * 0.55;
  return { winner, waves: sim.currentWave, durationSec: totalSec };
}

function runArenaChallengeMatch(
  db: WordsDatabase,
  seed: number,
  preset: ArenaPreset,
  challengerPolicy: EvalBotPolicy,
  useStagedProductionArena: boolean
): 0 | 1 {
  const sim = new BattleSim(db, {
    seed,
    side0Mode: 'MANUAL_PLAYER',
    side1Mode: useStagedProductionArena ? 'MANUAL_PLAYER' : 'NORMAL_AI',
    arenaDefenseUnits: useStagedProductionArena ? preset.units : undefined,
    side0BonusStartingInk: useStagedProductionArena ? 2 : 0,
    enableRescueFreeze: false,
  });
  sim.drainEvents(() => {});

  if (!useStagedProductionArena) {
    // 保留旧版含 AI 增援对照组，便于对比前后提升
    const enemySide = sim.sides[1];
    for (const snap of preset.units) {
      enemySide.bench.push(snap.w);
      sim.deployFromBench(1, enemySide.bench.length - 1, snap.c, snap.y);
    }
    sim.drainEvents(() => {});
  }

  const rng0 = new SimplePrng(seed ^ 0x517cc1b7);
  let guardSteps = 0;

  while (sim.phase !== MatchPhase.FINISHED && guardSteps < 2500) {
    guardSteps++;
    if (sim.phase === MatchPhase.PREP) {
      executeBotPrepPhase(sim, 0, challengerPolicy, rng0, 'UNITS');
      executeBotPrepPhase(sim, 0, challengerPolicy, rng0, 'SPELLS');
      sim.skipPrepAndStartCombat();
      sim.drainEvents(() => {});
      continue;
    }
    sim.step(sim.spec.tickMs);
    sim.drainEvents(() => {});
  }

  return sim.winner === 0 || sim.winner === 1 ? sim.winner : 0;
}

// ============================================================================
// 基础万局蒙特卡洛套件（保持与 tests/monte_carlo_regression.test.ts 100% 兼容）
// ============================================================================

export function runMonteCarloSuite(
  db: WordsDatabase,
  options?: {
    games?: number;
    funnelGames?: number;
    seed?: number;
    includeExpansion?: boolean;
  }
): SimulationReport {
  const games = options?.games ?? 10000;
  const funnelGames = options?.funnelGames ?? Math.min(2000, Math.max(200, Math.floor(games / 5)));
  const baseSeed = options?.seed ?? 2027;
  const includeExpansion = options?.includeExpansion ?? false;

  const allWords: WordConfig[] = [...db.roots, ...db.synthesized];
  if (includeExpansion && db.optionalExpansion) {
    allWords.push(...db.optionalExpansion.words);
  }

  const statMap = new Map<string, WordStat>();
  for (const w of allWords) {
    statMap.set(w.id, {
      id: w.id,
      name: w.name,
      tier: w.tier,
      archetype: w.archetype,
      appearedGames: 0,
      appearedWins: 0,
      nonMirrorGames: 0,
      nonMirrorWins: 0,
      totalDeploys: 0,
    });
  }

  const t0 = performance.now();
  let side0Wins = 0;
  let totalWaves = 0;
  let totalSec = 0;
  let finishedBeforeTimeout = 0;

  for (let g = 0; g < games; g++) {
    const res = runSingleMatch(db, baseSeed + g * 131, 'NORMAL_AI', 'NORMAL_AI', includeExpansion);
    if (res.winner === 0) side0Wins++;
    if (res.finishedBeforeTimeout) finishedBeforeTimeout++;
    totalWaves += res.waves;
    totalSec += res.durationSec;

    for (const [wid, cnt] of res.deployCounts.entries()) {
      const st = statMap.get(wid);
      if (st) st.totalDeploys += cnt;
    }

    for (const w of allWords) {
      const in0 = res.usedBySide0.has(w.id);
      const in1 = res.usedBySide1.has(w.id);
      if (!in0 && !in1) continue;
      const st = statMap.get(w.id)!;
      if (in0) {
        st.appearedGames++;
        if (res.winner === 0) st.appearedWins++;
      }
      if (in1) {
        st.appearedGames++;
        if (res.winner === 1) st.appearedWins++;
      }
      if (in0 !== in1) {
        st.nonMirrorGames++;
        if ((in0 && res.winner === 0) || (in1 && res.winner === 1)) {
          st.nonMirrorWins++;
        }
      }
    }
  }

  let s1Wins = 0;
  for (let g = 0; g < funnelGames; g++) {
    const res = runSingleMatch(
      db,
      baseSeed + 700001 + g * 97,
      'NORMAL_AI',
      'STAGE1_EASY_AI',
      includeExpansion
    );
    if (res.winner === 0) s1Wins++;
  }

  let s3Wins = 0;
  let s3NearMiss = 0;
  let s3AdIntent = 0;
  for (let g = 0; g < funnelGames; g++) {
    const res = runSingleMatch(
      db,
      baseSeed + 900001 + g * 101,
      'NORMAL_AI',
      'STAGE3_NEAR_MISS_AI',
      includeExpansion
    );
    if (res.winner === 0) s3Wins++;
    if (res.side0MinHpRatio > 0 && res.side0MinHpRatio <= 0.2) {
      s3NearMiss++;
    }
    if (res.winner === 1 || res.side0MinHpRatio <= 0.25) {
      s3AdIntent++;
    }
  }

  const elapsedMs = performance.now() - t0;

  const wordStats = [...statMap.values()].sort((a, b) => {
    if (b.tier !== a.tier) return b.tier - a.tier;
    const wrA = a.nonMirrorGames > 0 ? a.nonMirrorWins / a.nonMirrorGames : 0.5;
    const wrB = b.nonMirrorGames > 0 ? b.nonMirrorWins / b.nonMirrorGames : 0.5;
    return wrB - wrA;
  });

  const alarms: string[] = [];
  for (const st of wordStats) {
    if (st.tier < 2 || st.nonMirrorGames < Math.max(30, games * 0.004)) continue;
    const nonMirrorWr = st.nonMirrorWins / st.nonMirrorGames;
    if (st.tier === 2 && nonMirrorWr > 0.62) {
      alarms.push(
        `[二阶超模] 【${st.id}·${st.name}】非镜像胜率 ${(nonMirrorWr * 100).toFixed(1)}% (>62.0%, n=${st.nonMirrorGames})，建议下调属性或技能持续/数值`
      );
    } else if (st.tier === 2 && nonMirrorWr < 0.38) {
      alarms.push(
        `[二阶偏弱] 【${st.id}·${st.name}】非镜像胜率 ${(nonMirrorWr * 100).toFixed(1)}% (<38.0%, n=${st.nonMirrorGames})，建议加强血攻或技能收益`
      );
    } else if (st.tier === 3 && nonMirrorWr > 0.68) {
      alarms.push(
        `[三阶超模] 【${st.id}·${st.name}】非镜像胜率 ${(nonMirrorWr * 100).toFixed(1)}% (>68.0%, n=${st.nonMirrorGames})，建议适度削弱爆发或控制时长`
      );
    } else if (st.tier === 3 && nonMirrorWr < 0.45) {
      alarms.push(
        `[三阶偏弱] 【${st.id}·${st.name}】非镜像胜率 ${(nonMirrorWr * 100).toFixed(1)}% (<45.0%, n=${st.nonMirrorGames})，建议提升三阶正反馈威力`
      );
    }
  }

  return {
    games,
    elapsedMs,
    side0Wins,
    avgWaves: totalWaves / games,
    avgMatchSec: totalSec / games,
    finishedBeforeTimeoutRate: finishedBeforeTimeout / games,
    wordStats,
    alarms,
    stage1Games: funnelGames,
    stage1WinRate: s1Wins / funnelGames,
    stage3Games: funnelGames,
    stage3WinRate: s3Wins / funnelGames,
    stage3NearMissRate: s3NearMiss / funnelGames,
    stage3AdIntentRate: s3AdIntent / funnelGames,
  };
}

// ============================================================================
// Gate 0 进阶平衡评测主入口（四象限 + 三档 Bot + 墨玉升阶 + 设擂毒瘤阵）
// ============================================================================

function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export function runAdvancedGate0Suite(
  db: WordsDatabase,
  options?: {
    games?: number;
    botGames?: number;
    upgradeGames?: number;
    arenaGames?: number;
    seed?: number;
  }
): AdvancedGate0Report {
  const games = options?.games ?? 10000;
  const botGames = options?.botGames ?? 1000;
  const upgradeGames = options?.upgradeGames ?? 4000;
  const arenaGames = options?.arenaGames ?? 400;
  const seed = options?.seed ?? 2027;

  // 1. 基础 10,000 局对称与商业漏斗
  const base = runMonteCarloSuite(db, { games, seed });
  const synthStats = base.wordStats.filter((s) => s.tier >= 2);
  const totalSides = games * 2;

  const t2Picks = synthStats.filter((s) => s.tier === 2).map((s) => s.appearedGames / totalSides);
  const t3Picks = synthStats.filter((s) => s.tier === 3).map((s) => s.appearedGames / totalSides);
  const t2MedianPick = computeMedian(t2Picks);
  const t3MedianPick = computeMedian(t3Picks);

  // 2. 四象限分类（按阶位独立基准：T2 中线 50%，T3 中线 56%）
  const quadrants: QuadrantEntry[] = synthStats.map((st) => {
    const pickRate = st.appearedGames / totalSides;
    const nmWr = st.nonMirrorGames > 0 ? st.nonMirrorWins / st.nonMirrorGames : 0.5;
    const medPick = st.tier === 3 ? t3MedianPick : t2MedianPick;
    const wrPivot = st.tier === 3 ? 0.56 : 0.5;

    let quadrant: QuadrantLabel;
    if (pickRate >= medPick && nmWr >= wrPivot) quadrant = 'Q1_核心/强卡';
    else if (pickRate < medPick && nmWr >= wrPivot) quadrant = 'Q2_隐性黑马';
    else if (pickRate >= medPick && nmWr < wrPivot) quadrant = 'Q3_人气陷阱';
    else quadrant = 'Q4_弱势冷门';

    let status = '健康';
    if (st.nonMirrorGames >= 30) {
      if ((st.tier === 2 && nmWr > 0.62) || (st.tier === 3 && nmWr > 0.68)) status = '▲ 超模告警';
      else if ((st.tier === 2 && nmWr < 0.38) || (st.tier === 3 && nmWr < 0.45)) status = '▼ 偏弱告警';
      else if (st.tier === 2 && nmWr > 0.58) status = '偏强观察';
      else if (st.tier === 2 && nmWr < 0.43) status = '偏弱观察';
      else if (st.tier === 3 && nmWr > 0.64) status = '偏强观察';
      else if (st.tier === 3 && nmWr < 0.5) status = '偏弱观察';
    }

    return {
      id: st.id,
      name: st.name,
      tier: st.tier,
      archetype: st.archetype,
      pickRate,
      nonMirrorGames: st.nonMirrorGames,
      nonMirrorWinRate: nmWr,
      quadrant,
      status,
    };
  });

  // 3. 定位/派系宏观平衡统计
  const archMap = new Map<string, { words: number; pickSum: number; nmWins: number; nmGames: number }>();
  for (const q of quadrants) {
    const cur = archMap.get(q.archetype) ?? { words: 0, pickSum: 0, nmWins: 0, nmGames: 0 };
    cur.words++;
    cur.pickSum += q.pickRate;
    cur.nmWins += Math.round(q.nonMirrorWinRate * q.nonMirrorGames);
    cur.nmGames += q.nonMirrorGames;
    archMap.set(q.archetype, cur);
  }
  const archetypeStats: ArchetypeStat[] = [...archMap.entries()]
    .map(([archetype, v]) => ({
      archetype,
      wordCount: v.words,
      avgPickRate: v.pickSum / v.words,
      weightedNonMirrorWinRate: v.nmGames > 0 ? v.nmWins / v.nmGames : 0.5,
      totalNonMirrorGames: v.nmGames,
    }))
    .sort((a, b) => b.weightedNonMirrorWinRate - a.weightedNonMirrorWinRate);

  // 4. 三档 Bot 策略深度矩阵（每组上下半场换边消除先手偏差）
  const botPairs: Array<[EvalBotPolicy, EvalBotPolicy]> = [
    ['HEURISTIC_BOT', 'RANDOM_BOT'],
    ['COUNTER_BOT', 'HEURISTIC_BOT'],
    ['COUNTER_BOT', 'RANDOM_BOT'],
  ];
  const botMatrix: BotMatchupResult[] = botPairs.map(([botA, botB], pairIdx) => {
    let aWins = 0;
    let totalWaves = 0;
    let totalSec = 0;
    for (let g = 0; g < botGames; g++) {
      const swap = g % 2 === 1;
      const res = runBotVsBotMatch(
        db,
        seed + 300000 + pairIdx * 50000 + g * 73,
        swap ? botB : botA,
        swap ? botA : botB
      );
      const aWon = swap ? res.winner === 1 : res.winner === 0;
      if (aWon) aWins++;
      totalWaves += res.waves;
      totalSec += res.durationSec;
    }
    return {
      botA,
      botB,
      games: botGames,
      botAWins: aWins,
      botAWinRate: aWins / botGames,
      avgWaves: totalWaves / botGames,
      avgMatchSec: totalSec / botGames,
    };
  });

  // 5. 墨玉局外养成升阶平衡体检（Lv.5 与 Lv.10 对称自博弈，验证固定值缩放 vs 百分比锁定是否破坏平衡）
  const baseWrMap = new Map<string, number>();
  for (const st of synthStats) {
    baseWrMap.set(st.id, st.nonMirrorGames > 0 ? st.nonMirrorWins / st.nonMirrorGames : 0.5);
  }
  const upgradeReports: UpgradeLevelReport[] = [5, 10].map((lv) => {
    const scaledDb = scaleDatabaseUniformLevel(db, lv);
    const rep = runMonteCarloSuite(scaledDb, {
      games: upgradeGames,
      funnelGames: 200,
      seed: seed + lv * 10000,
    });
    const shifts = rep.wordStats
      .filter((s) => s.tier >= 2 && s.nonMirrorGames >= 30)
      .map((s) => {
        const baseWr = baseWrMap.get(s.id) ?? 0.5;
        const levelWr = s.nonMirrorWins / s.nonMirrorGames;
        return {
          id: s.id,
          name: s.name,
          tier: s.tier,
          baseWr,
          levelWr,
          deltaPp: (levelWr - baseWr) * 100,
        };
      })
      .sort((a, b) => Math.abs(b.deltaPp) - Math.abs(a.deltaPp))
      .slice(0, 6);

    return {
      level: lv,
      statMult: 1 + lv * LEVEL_STAT_GROWTH,
      games: upgradeGames,
      side0WinRate: rep.side0Wins / rep.games,
      avgWaves: rep.avgWaves,
      avgMatchSec: rep.avgMatchSec,
      alarms: rep.alarms,
      biggestShifts: shifts,
    };
  });

  // 6. 【设擂斗字】30 墨力极值毒瘤守擂阵压测（同时测试“当前含 AI 增援实现”与“纯静态残阵模式”）
  const arenaResults: ArenaStressResult[] = ARENA_STRESS_PRESETS.map((preset, idx) => {
    let aiHeurWins = 0;
    let aiCounterWins = 0;
    let pureHeurWins = 0;
    let pureCounterWins = 0;

    for (let g = 0; g < arenaGames; g++) {
      const sBase = seed + 600000 + idx * 10000 + g * 59;
      if (runArenaChallengeMatch(db, sBase, preset, 'HEURISTIC_BOT', false) === 0) aiHeurWins++;
      if (runArenaChallengeMatch(db, sBase + 1, preset, 'COUNTER_BOT', false) === 0) aiCounterWins++;
      if (runArenaChallengeMatch(db, sBase + 2, preset, 'HEURISTIC_BOT', true) === 0) pureHeurWins++;
      if (runArenaChallengeMatch(db, sBase + 3, preset, 'COUNTER_BOT', true) === 0) pureCounterWins++;
    }

    return {
      preset,
      gamesPerMode: arenaGames,
      vsWithAiHeuristicWinRate: aiHeurWins / arenaGames,
      vsWithAiCounterWinRate: aiCounterWins / arenaGames,
      vsPureStaticHeuristicWinRate: pureHeurWins / arenaGames,
      vsPureStaticCounterWinRate: pureCounterWins / arenaGames,
    };
  });

  // 7. 汇总 Gate 0 进阶告警
  const gate0Warnings: string[] = [...base.alarms];

  const heurVsRand = botMatrix[0];
  const counterVsHeur = botMatrix[1];
  if (heurVsRand.botAWinRate < 0.72) {
    gate0Warnings.push(
      `[策略梯度偏窄] HEURISTIC vs RANDOM 胜率 ${(heurVsRand.botAWinRate * 100).toFixed(1)}% (<72%)，合字优势不够显著`
    );
  }
  if (counterVsHeur.botAWinRate < 0.56) {
    gate0Warnings.push(
      `[克制深度偏浅] COUNTER vs HEURISTIC 胜率 ${(counterVsHeur.botAWinRate * 100).toFixed(1)}% (<56%)，读盘克制收益偏弱`
    );
  }

  for (const ur of upgradeReports) {
    for (const a of ur.alarms) {
      gate0Warnings.push(`[Lv.${ur.level}养成膨胀] ${a}`);
    }
  }

  for (const ar of arenaResults) {
    if (ar.vsPureStaticCounterWinRate < 0.25) {
      gate0Warnings.push(
        `[设擂死阵风险·正式分波守擂模式] ${ar.preset.name} 面对克制高玩胜率仅 ${(ar.vsPureStaticCounterWinRate * 100).toFixed(1)}% (<25%)`
      );
    } else if (ar.vsPureStaticHeuristicWinRate > 0.85) {
      gate0Warnings.push(
        `[设擂过易风险·正式分波守擂模式] ${ar.preset.name} 面对常规玩家胜率高达 ${(ar.vsPureStaticHeuristicWinRate * 100).toFixed(1)}% (>85%)`
      );
    }
  }

  return {
    base,
    quadrants,
    tierMedians: { t2MedianPick, t3MedianPick },
    archetypeStats,
    botMatrix,
    upgradeReports,
    arenaResults,
    gate0Warnings,
  };
}

// ============================================================================
// 控制台报告格式化输出
// ============================================================================

function formatPct(num: number, den: number): string {
  if (den <= 0) return '  N/A ';
  return `${((num / den) * 100).toFixed(1).padStart(5, ' ')}%`;
}

function formatRatio(r: number): string {
  return `${(r * 100).toFixed(1).padStart(5, ' ')}%`;
}

function printReport(report: SimulationReport, db: WordsDatabase): void {
  console.log('================================================================================');
  console.log(
    `《一字千军》万局蒙特卡洛平衡报告（BattleSim v${db.version} | 10 母字根 + ${db.synthesized.length} 合成字）`
  );
  console.log('================================================================================');
  console.log(
    `对称博弈场次: ${report.games} 局 | 耗时: ${(report.elapsedMs / 1000).toFixed(2)}s | ` +
      `先手(Side0)胜率: ${formatPct(report.side0Wins, report.games)} | ` +
      `平均波次: ${report.avgWaves.toFixed(2)} | 预估局均时长: ${report.avgMatchSec.toFixed(1)}s | ` +
      `5波内分胜负: ${formatRatio(report.finishedBeforeTimeoutRate)}`
  );
  console.log('--------------------------------------------------------------------------------');
  console.log('阶 | 汉字 | 定位      | 出场次  | 全局胜率 | 非镜像场 | 非镜像胜率 | 状态');
  console.log('--------------------------------------------------------------------------------');

  for (const st of report.wordStats) {
    if (st.tier < 2) continue;
    const nmWr = st.nonMirrorGames > 0 ? st.nonMirrorWins / st.nonMirrorGames : 0.5;
    let flag = '正常';
    if (st.nonMirrorGames >= 30) {
      if (st.tier === 2 && nmWr > 0.62) flag = '▲ 超模';
      else if (st.tier === 2 && nmWr < 0.38) flag = '▼ 偏弱';
      else if (st.tier === 3 && nmWr > 0.68) flag = '▲ 超模';
      else if (st.tier === 3 && nmWr < 0.45) flag = '▼ 偏弱';
    }
    console.log(
      `T${st.tier} | ${st.id}   | ${st.archetype.padEnd(9, ' ')} | ${String(st.appearedGames).padStart(7, ' ')} | ` +
        `${formatPct(st.appearedWins, st.appearedGames)}   | ${String(st.nonMirrorGames).padStart(8, ' ')} | ` +
        `${formatPct(st.nonMirrorWins, st.nonMirrorGames)}     | ${flag}`
    );
  }

  console.log('--------------------------------------------------------------------------------');
  console.log('IAA 动态难度漏斗诊断：');
  console.log(
    `  • 第 1 关（新手信心期，n=${report.stage1Games}）：玩家无广告胜率 = ${(report.stage1WinRate * 100).toFixed(1)}%（建议 >80%）`
  );
  console.log(
    `  • 第 3 关（近失卡点期，n=${report.stage3Games}）：玩家无广告胜率 = ${(report.stage3WinRate * 100).toFixed(1)}%，` +
      `险胜/濒死红线触发率(1%~20%HP) = ${(report.stage3NearMissRate * 100).toFixed(1)}%，` +
      `激励视频潜在转化面(败局或<=25%HP) = ${(report.stage3AdIntentRate * 100).toFixed(1)}%`
  );
  console.log('--------------------------------------------------------------------------------');

  if (report.alarms.length === 0) {
    console.log('✅ 全部二阶、三阶合成汉字均处于健康胜率区间，无数值告警！');
  } else {
    console.log(`⚠️ 发现 ${report.alarms.length} 项数值平衡告警：`);
    for (const a of report.alarms) console.log(`  - ${a}`);
  }
  console.log('================================================================================');
}

function printAdvancedGate0Report(adv: AdvancedGate0Report, db: WordsDatabase): void {
  printReport(adv.base, db);

  console.log('\n================================================================================');
  console.log('【Gate 0 进阶评测 1/4】30 合成字 选率(Pick Rate) × 非镜像胜率 四象限表');
  console.log(
    `  基准中位数：T3 出场率中位 = ${formatRatio(adv.tierMedians.t3MedianPick)} (胜率基准 56.0%) | ` +
      `T2 出场率中位 = ${formatRatio(adv.tierMedians.t2MedianPick)} (胜率基准 50.0%)`
  );
  console.log('--------------------------------------------------------------------------------');
  console.log('阶 | 汉字 | 定位      | 出场率 | 非镜像场 | 非镜像胜率 | 四象限定位     | 状态');
  console.log('--------------------------------------------------------------------------------');
  for (const q of adv.quadrants) {
    console.log(
      `T${q.tier} | ${q.id}   | ${q.archetype.padEnd(9, ' ')} | ${formatRatio(q.pickRate)} | ` +
        `${String(q.nonMirrorGames).padStart(8, ' ')} | ${formatRatio(q.nonMirrorWinRate)}     | ` +
        `${q.quadrant.padEnd(11, ' ')} | ${q.status}`
    );
  }

  console.log('\n  [定位宏观分布]');
  for (const a of adv.archetypeStats) {
    console.log(
      `  • ${a.archetype.padEnd(9, ' ')} (${String(a.wordCount).padStart(2, ' ')}字) | ` +
        `单字均出场率 ${formatRatio(a.avgPickRate)} | 加权非镜像胜率 ${formatRatio(a.weightedNonMirrorWinRate)} (n=${a.totalNonMirrorGames})`
    );
  }

  console.log('\n================================================================================');
  console.log('【Gate 0 进阶评测 2/4】三档 Bot 策略深度梯度矩阵（换边去先手偏差）');
  console.log('--------------------------------------------------------------------------------');
  for (const m of adv.botMatrix) {
    console.log(
      `  • ${m.botA.padEnd(13, ' ')} vs ${m.botB.padEnd(13, ' ')} (n=${m.games}) -> ` +
        `${m.botA} 胜率 = ${formatRatio(m.botAWinRate)} | 均波次 ${m.avgWaves.toFixed(2)} | 均时长 ${m.avgMatchSec.toFixed(1)}s`
    );
  }

  console.log('\n================================================================================');
  console.log('【Gate 0 进阶评测 3/4】墨玉局外升阶平衡体检（Lv.5 / Lv.10，+8%/级固定值缩放）');
  console.log('--------------------------------------------------------------------------------');
  for (const ur of adv.upgradeReports) {
    console.log(
      `  ▶ 全局 Lv.${ur.level} (${ur.statMult.toFixed(2)}x 属性，n=${ur.games}) | ` +
        `先手胜率 ${formatRatio(ur.side0WinRate)} | 均波次 ${ur.avgWaves.toFixed(2)} | 均时长 ${ur.avgMatchSec.toFixed(1)}s | ` +
        `告警数: ${ur.alarms.length}`
    );
    if (ur.alarms.length > 0) {
      for (const a of ur.alarms) console.log(`      ⚠️ ${a}`);
    }
    const shiftStr = ur.biggestShifts
      .map((s) => `${s.id}(${s.deltaPp >= 0 ? '+' : ''}${s.deltaPp.toFixed(1)}pp→${(s.levelWr * 100).toFixed(1)}%)`)
      .join(', ');
    console.log(`      胜率漂移 Top6: ${shiftStr}`);
  }

  console.log('\n================================================================================');
  console.log('【Gate 0 进阶评测 4/4】【设擂斗字】30 墨力极值守擂阵破阵率压测');
  console.log('  对比：旧版(预摆+AI增援对照) vs 现网新版(2波集结守擂 + 守擂主场增益)');
  console.log('--------------------------------------------------------------------------------');
  for (const ar of adv.arenaResults) {
    console.log(`  ▶ ${ar.preset.name} [${ar.preset.inkCost}墨, n=${ar.gamesPerMode}]`);
    console.log(
      `      [旧版AI增援对照] 常规玩家破阵率 = ${formatRatio(ar.vsWithAiHeuristicWinRate)} | 克制高玩破阵率 = ${formatRatio(ar.vsWithAiCounterWinRate)}`
    );
    console.log(
      `      [新版分波守擂  ] 常规玩家破阵率 = ${formatRatio(ar.vsPureStaticHeuristicWinRate)} | 克制高玩破阵率 = ${formatRatio(ar.vsPureStaticCounterWinRate)}`
    );
  }

  console.log('\n================================================================================');
  if (adv.gate0Warnings.length === 0) {
    console.log('✅ Gate 0 全部进阶平衡与极值压测项通过，无风险告警！');
  } else {
    console.log(`⚠️ Gate 0 进阶评测共检出 ${adv.gate0Warnings.length} 项重点风险/调优信号：`);
    for (const w of adv.gate0Warnings) console.log(`  - ${w}`);
  }
  console.log('================================================================================');
}

function parseCliArgs(argv: string[]): {
  games: number;
  seed: number;
  includeExpansion: boolean;
  strict: boolean;
  advanced: boolean;
  jsonOut: string | null;
} {
  let games = 10000;
  let seed = 2027;
  let includeExpansion = false;
  let strict = false;
  let advanced = false;
  let jsonOut: string | null = null;

  for (const arg of argv) {
    if (arg.startsWith('--games=')) games = Math.max(100, Number(arg.split('=')[1]) || 10000);
    else if (arg.startsWith('--seed=')) seed = Number(arg.split('=')[1]) || 2027;
    else if (arg === '--include-expansion') includeExpansion = true;
    else if (arg === '--strict') strict = true;
    else if (arg === '--advanced') advanced = true;
    else if (arg.startsWith('--json=')) jsonOut = arg.slice('--json='.length);
  }
  return { games, seed, includeExpansion, strict, advanced, jsonOut };
}

const isDirectEntry =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  path.resolve(process.argv[1]).endsWith('monte_carlo_sim.ts');

if (isDirectEntry) {
  const cli = parseCliArgs(process.argv.slice(2));
  const db = loadWordsDatabase();
  if (cli.advanced) {
    const adv = runAdvancedGate0Suite(db, {
      games: cli.games,
      seed: cli.seed,
    });
    printAdvancedGate0Report(adv, db);
    if (cli.jsonOut) {
      fs.writeFileSync(cli.jsonOut, JSON.stringify(adv, null, 2), 'utf-8');
    }
    if (cli.strict && adv.gate0Warnings.length > 0) {
      process.exitCode = 1;
    }
  } else {
    const report = runMonteCarloSuite(db, {
      games: cli.games,
      seed: cli.seed,
      includeExpansion: cli.includeExpansion,
    });
    printReport(report, db);
    if (cli.jsonOut) {
      fs.writeFileSync(cli.jsonOut, JSON.stringify(report, null, 2), 'utf-8');
    }
    if (cli.strict && report.alarms.length > 0) {
      process.exitCode = 1;
    }
  }
}
