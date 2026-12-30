// web/src/profile.ts
// 浏览器端完整外围存档服务：水墨大营段位、墨玉俸禄与动态视频倍率、《千字兵谱》30字解锁升阶、【设擂斗字】安全序列化

import {
  Archetype,
  ArenaDefenseUnit,
  WordConfig,
  WordsDatabase,
  WordTier,
} from '../../assets/scripts/core/BattleSim';

export const STORAGE_STAGE_KEY = 'ink_word_duel_web_stage_v1';
export const STORAGE_TUT_DONE_KEY = 'ink_word_duel_web_tut_v1';
export const STORAGE_PROFILE_KEY = 'ink_word_duel_web_profile_v1';

export type BattleMatchKind = 'TUTORIAL' | 'CAMPAIGN' | 'ARENA_CHALLENGE' | 'ARENA_SELF_TEST';

export interface ArenaFormationPayload {
  v: 1;
  n: string;
  s: number;
  u: ArenaDefenseUnit[];
}

export interface WebPersistedProfile {
  inkJade: number;
  pendingSettlementJade: number;
  lastDailyStipendDate: string;
  activeDays: string[];
  playedMatches: number;
  discoveredWords: string[];
  claimedRubbingRewards: string[];
  wordLevels: Record<string, number>;
  savedDefenseUnits: ArenaDefenseUnit[];
}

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

export function getWordArenaInkCost(tier: WordTier): number {
  return tier === 3 ? 10 : tier === 2 ? 6 : 3;
}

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

export function getArchetypeRoleBadge(archetype: Archetype): { short: string; label: string; isSpell: boolean } {
  switch (archetype) {
    case 'INFANTRY':
      return { short: '兵', label: '驻场兵锋', isSpell: false };
    case 'TANK':
      return { short: '盾', label: '驻场守御', isSpell: false };
    case 'TOWER':
      return { short: '塔', label: '驻场炮塔', isSpell: false };
    case 'SPELL':
      return { short: '符', label: '即发奇术', isSpell: true };
    case 'TRICK':
      return { short: '策', label: '即发诡道', isSpell: true };
  }
}

export function describeWordTacticalDetail(cfg: WordConfig, level = 0): string {
  const mult = 1 + level * WebProfileService.LEVEL_STAT_GROWTH;
  const sk = cfg.skill;
  const val = SCALABLE_FLAT_SKILL_KEYS.has(sk.effectKey) ? Math.round(sk.value * mult) : sk.value;
  const ext = SCALABLE_FLAT_EXTRA_KEYS.has(sk.effectKey) ? Math.round(sk.extraParam * mult) : sk.extraParam;

  switch (sk.effectKey) {
    case 'NONE':
      return cfg.moveSpeedCellsPerSec > 0
        ? `召唤 ${cfg.spawnCount} 名士兵推进交锋（射程 ${cfg.rangeCells} 格）`
        : `后排远程驻射（射程 ${cfg.rangeCells} 格）`;
    case 'WOOD_BARRICADE':
      return '原地驻守阻挡同列敌军冲锋，可作【焚】助燃锚点';
    case 'THORN_WALL_3COL':
      return `横跨三列巨型荆棘木墙，受近战攻击反弹 ${Math.round(sk.value * 100)}% 真实伤害`;
    case 'PHALANX_AURA':
      return `三列展开 5 人枪阵；周围 ${sk.radiusCells} 格友军≥${sk.extraParam} 时获 ${Math.round(sk.value * 100)}% 减伤`;
    case 'ENTRY_SLAM_STUN':
      return `入场重砸震晕 ${sk.radiusCells} 格内敌军 ${(sk.durationMs / 1000).toFixed(1)}s 并造成 ${val} 伤害`;
    case 'TAUNT_ADJACENT':
      return '厚土重甲稳步推进，强制吸引相邻列近战敌军仇恨';
    case 'COLOSSUS_QUAKE':
      return `免晕霸体巨像，每 ${(sk.cooldownMs / 1000).toFixed(1)}s 震地造成 ${val} 伤害并击退前方敌军`;
    case 'SINGLE_BURN':
      return `优先攻击所选列最高威胁敌军，总计造成 ${val} 点火焰灼烧伤害`;
    case 'SINGLE_HEAL_CLEANSE':
      return `净化所选列最虚弱友军眩晕/灼烧/毒伤，并恢复 ${val} 点生命`;
    case 'SINGLE_SUN_BLESS':
      return `赐予所选列最前排友军 ${val} 护盾与 +${Math.round(sk.extraParam * 100)}% 狂暴攻移速`;
    case 'MINI_RALLY':
      return `鼓舞全场友军，攻速与移速提升 ${Math.round(sk.value * 100)}%（持续 ${(sk.durationMs / 1000).toFixed(1)}s）`;
    case 'TEAM_SHIELD':
      return `为场上全体友军施加 ${val} 点护盾（持续 ${(sk.durationMs / 1000).toFixed(0)}s）`;
    case 'COLUMN_BURN':
      return `烈焰贯穿目标整列，每秒造成 ${val} 点灼烧真伤（持续 ${(sk.durationMs / 1000).toFixed(0)}s）`;
    case 'METEOR_ALL':
      return `天降三列陨火覆盖全屏敌军造成 ${val} 伤害，并灼伤敌帅将印`;
    case 'DETONATE_WOOD':
      return `对目标范围造成 ${val} 真实伤害；若引爆近敌木阵则飙升至 ${Math.round(val * sk.extraParam)} 真伤`;
    case 'DISPEL_WEAKEN_ALL':
      return `驱散敌军全部护盾与狂暴，全体造成 ${ext} 伤害并减攻 ${Math.round(sk.value * 100)}%`;
    case 'KNOCKBACK_SHOT':
      return `远程震音射击（射程 ${cfg.rangeCells} 格），每次命中击退敌军 ${sk.value} 格`;
    case 'TRIPLE_BACKLINE_VOLLEY':
      return `超远射程 ${cfg.rangeCells} 格，每次齐射 3 发墨弹优先狙杀敌方后排炮塔`;
    case 'INK_GENERATOR':
      return `后排聚墨建筑，每 ${(sk.cooldownMs / 1000).toFixed(1)}s 额外产出 ${sk.value} 滴抽字墨水`;
    case 'PRISM_PIERCE_LASER':
      return `贯穿整列激光（射程 ${cfg.rangeCells} 格），对护盾/重甲/建筑造成 ${sk.value} 倍破盾伤害`;
    case 'CATAPULT_SIEGE':
      return `超远攻城飞石（射程 ${cfg.rangeCells} 格），优先砸击敌方建筑并溅射周围`;
    case 'PERIODIC_SINGLE_HEAL':
      return `每 ${(sk.cooldownMs / 1000).toFixed(1)}s 向全场最虚弱友军投喂恢复 ${val} 点生命`;
    case 'BETRAY_TOP_ATK':
      return `策反目标列攻击最高敌军倒戈内讧 ${(sk.durationMs / 1000).toFixed(1)}s（无兵则直击敌帅 ${ext}）`;
    case 'CLONE_STRONGEST':
      return `在相邻列复制场上最强友军幻影（继承 ${Math.round(sk.value * 100)}% 血攻；空场召双月影）`;
    case 'DOUBLE_NEXT_DEPLOY':
      return '使你本局下一张拖入棋盘的士兵或奇术直接双倍触发！';
    case 'FRENZY_ALL':
      return `全军狂暴 ${(sk.durationMs / 1000).toFixed(0)}s，攻速移速激增 ${Math.round(sk.value * 100)}%（空场自动召先锋墨卒）`;
    case 'CRIT_TOTEM':
      return `驻场光环旗：全体友军获得 ${Math.round(sk.value * 100)}% 暴击率（${sk.extraParam}x 暴击伤害）`;
    case 'AOE_REGEN_CAMP':
      return `驻营群疗：每秒为周围 ${sk.radiusCells} 格内全部友军恢复 ${val} 点生命`;
    case 'CLEANSE_TEAM_HEAL':
      return `驱散全体友军一切控制/减益，恢复 ${val} 生命并附加 ${ext} 护盾（空场疗主帅）`;
    case 'SEAL_SINGLE':
      return `画地为牢：对所选列最高威胁敌军造成 ${ext} 伤害并封印眩晕 ${(sk.durationMs / 1000).toFixed(1)}s`;
    case 'SOUL_RESURRECT':
      return `招魂唤刃：复活最近 ${sk.extraParam} 名阵亡友军再战（无亡魂则召 2 名快刀客）`;
    case 'EXECUTE_GREATSWORD':
      return `对目标范围造成 ${val} 伤害；生命低于 ${Math.round(sk.extraParam * 100)}% 的敌军无视护盾直接斩杀`;
    case 'ROOT_AOE':
      return `木牢群缚：对目标范围敌军造成 ${ext} 伤害并定身禁足 ${(sk.durationMs / 1000).toFixed(1)}s`;
    case 'POISON_SWAMP':
      return `玄冥毒沼：目标范围每秒 ${val} 独立毒伤并减速 ${Math.round(sk.extraParam * 100)}%（持续 ${(sk.durationMs / 1000).toFixed(0)}s）`;
    default:
      return `${cfg.name} · ${cfg.tagLabel}`;
  }
}

export class WebProfileService {
  public static readonly MAX_WORD_LEVEL = 10;
  public static readonly LEVEL_STAT_GROWTH = 0.08;
  public static readonly RUBBING_FIRST_JADE = 35;
  public static readonly DAILY_BASE_STIPEND = 50;
  public static readonly ARENA_WIN_BONUS_JADE = 45;
  public static readonly ARENA_MAX_INK = 30;
  public static readonly ARENA_MAX_UNITS = 5;

  private static cached: WebPersistedProfile | null = null;

  public static isTutorialDone(): boolean {
    return localStorage.getItem(STORAGE_TUT_DONE_KEY) === '1';
  }

  public static markTutorialDone(): void {
    localStorage.setItem(STORAGE_TUT_DONE_KEY, '1');
    if (!localStorage.getItem(STORAGE_STAGE_KEY)) {
      localStorage.setItem(STORAGE_STAGE_KEY, '1');
    }
  }

  public static getCurrentStage(): number {
    const raw = Number(localStorage.getItem(STORAGE_STAGE_KEY) || '1');
    return Number.isFinite(raw) && raw >= 1 ? Math.floor(raw) : 1;
  }

  public static setCurrentStage(stage: number): void {
    localStorage.setItem(STORAGE_STAGE_KEY, String(Math.max(1, Math.floor(stage))));
  }

  public static getProfile(): WebPersistedProfile {
    if (!this.cached) {
      const raw = localStorage.getItem(STORAGE_PROFILE_KEY);
      if (raw) {
        try {
          this.cached = JSON.parse(raw) as WebPersistedProfile;
        } catch {
          this.cached = null;
        }
      }
      if (!this.cached) {
        this.cached = {
          inkJade: 80,
          pendingSettlementJade: 0,
          lastDailyStipendDate: '',
          activeDays: [],
          playedMatches: 0,
          discoveredWords: ['炎', '林'],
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
    this.touchTodayActive(this.cached);
    return this.cached;
  }

  public static saveProfile(): void {
    if (!this.cached) return;
    localStorage.setItem(STORAGE_PROFILE_KEY, JSON.stringify(this.cached));
  }

  /** 前 3 局新手脆弱期保护：完成至少 3 局正式对战后才开启濒死【镇纸护印】强弹窗 */
  public static shouldEnableRescuePopup(): boolean {
    return this.getProfile().playedMatches >= 3;
  }

  public static getActiveDaysCount(): number {
    return Math.max(1, this.getProfile().activeDays.length);
  }

  public static getDynamicAdMultiplier(): number {
    const days = this.getActiveDaysCount();
    const mult = 1.5 + (days - 1) * 0.25;
    return Math.min(3.0, Number(mult.toFixed(2)));
  }

  public static resolveScholarRankTitle(stage: number): string {
    if (stage < 4) return '初执墨客';
    if (stage < 10) return '拆字校尉';
    if (stage < 20) return '破阵参军';
    if (stage < 35) return '翰林督帅';
    return '一字宗师';
  }

  /** 精确计算某合成汉字的通关里程碑解锁关数（跳过初始已默认点亮的 炎/林，彻底消除跳号误差） */
  public static getMilestoneUnlockStage(db: WordsDatabase, targetWordId: string): number {
    if (targetWordId === '炎' || targetWordId === '林') return 1;
    let milestoneIndex = 0;
    for (const w of db.synthesized) {
      if (w.id === '炎' || w.id === '林') continue;
      milestoneIndex++;
      if (w.id === targetWordId) {
        return milestoneIndex * 3;
      }
    }
    return 3;
  }

  public static syncAndGetUnlockedSynthesized(db: WordsDatabase): Set<string> {
    const profile = this.getProfile();
    const clearedStages = Math.max(0, this.getCurrentStage() - 1);
    const milestoneQuota = Math.floor(clearedStages / 3);

    const unlocked = new Set<string>(profile.discoveredWords);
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

  public static recordBattleWordDiscovered(wordId: string): boolean {
    const profile = this.getProfile();
    if (!profile.discoveredWords.includes(wordId)) {
      profile.discoveredWords.push(wordId);
      this.saveProfile();
      return true;
    }
    return false;
  }

  public static getUnclaimedRubbingCount(db: WordsDatabase): number {
    const unlocked = this.syncAndGetUnlockedSynthesized(db);
    const claimed = new Set(this.getProfile().claimedRubbingRewards);
    let count = 0;
    for (const w of db.synthesized) {
      if (unlocked.has(w.id) && !claimed.has(w.id)) count++;
    }
    return count;
  }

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

  /**
   * 战斗结算统一记账：
   * - TUTORIAL: 标记引导完成，进第 1 关，不计入正式场次
   * - CAMPAIGN: 获胜且打的是当前最高关则推进关数，胜 +30 / 败 +10 墨玉
   * - ARENA_CHALLENGE: 好友破阵大捷兑现 +75 墨玉（30 基础 + 45 破擂重赏），绝不污染主线关数
   * - ARENA_SELF_TEST: 自我验阵纯免费试玩，不刷墨玉、不涨主线关数（封堵刷关漏洞）
   */
  public static recordMatchSettlement(
    kind: BattleMatchKind,
    isWin: boolean,
    playedStage: number
  ): { earnedJade: number; nextCampaignStage: number } {
    const profile = this.getProfile();

    if (kind === 'TUTORIAL') {
      this.markTutorialDone();
      return { earnedJade: 0, nextCampaignStage: this.getCurrentStage() };
    }

    if (kind === 'ARENA_SELF_TEST') {
      return { earnedJade: 0, nextCampaignStage: this.getCurrentStage() };
    }

    profile.playedMatches += 1;
    let earnedJade = 0;

    if (kind === 'CAMPAIGN') {
      earnedJade = isWin ? 30 : 10;
      const curStage = this.getCurrentStage();
      if (isWin && playedStage >= curStage) {
        this.setCurrentStage(playedStage + 1);
      }
    } else if (kind === 'ARENA_CHALLENGE') {
      earnedJade = isWin ? 30 + this.ARENA_WIN_BONUS_JADE : 12;
    }

    profile.pendingSettlementJade += earnedJade;
    this.saveProfile();
    return { earnedJade, nextCampaignStage: this.getCurrentStage() };
  }

  public static getClaimableJadePool(): { baseAmount: number; hasDailyStipend: boolean } {
    const profile = this.getProfile();
    const today = this.formatTodayKey();
    const hasDaily = profile.lastDailyStipendDate !== today;
    const baseAmount = profile.pendingSettlementJade + (hasDaily ? this.DAILY_BASE_STIPEND : 0);
    return { baseAmount, hasDailyStipend: hasDaily };
  }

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

  public static getWordLevel(wordId: string): number {
    return this.getProfile().wordLevels[wordId] ?? 0;
  }

  public static getUpgradeCost(wordId: string, tier: WordTier): number {
    const lv = this.getWordLevel(wordId);
    return 35 * tier + lv * 30;
  }

  public static getTotalUpgradedWordCount(): number {
    const levels = this.getProfile().wordLevels;
    return Object.values(levels).filter((lv) => lv > 0).length;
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

  /** 生成仅对玩家侧生效（side0Db）的墨玉强化字库，敌方保持基准字库确保真实养成正反馈 */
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

  /**
   * 严格安全校验外部好友分享的 ?arena= 参数：
   * 限制 ≤500 字节、1..5 个合法驻场实体字、总墨力 ≤30、列号 0..2、敌方半场 Y ∈ [3.2, 4.3]，彻底杜绝 URL 篡改死阵或贴脸偷家注入！
   */
  public static parseAndValidateArenaQuery(
    encodedOrRaw: string,
    db: WordsDatabase
  ): ArenaFormationPayload | null {
    if (!encodedOrRaw) return null;
    try {
      const decoded = encodedOrRaw.trim().startsWith('{')
        ? encodedOrRaw.trim()
        : decodeURIComponent(encodedOrRaw);
      if (computeUtf8ByteLength(decoded) > 500) return null;

      const parsed = JSON.parse(decoded) as Partial<ArenaFormationPayload>;
      if (parsed.v !== 1 || !Array.isArray(parsed.u) || parsed.u.length === 0) return null;
      if (parsed.u.length > this.ARENA_MAX_UNITS) return null;

      const wordLookup = new Map<string, WordConfig>();
      for (const w of db.roots) wordLookup.set(w.id, w);
      for (const w of db.synthesized) wordLookup.set(w.id, w);

      const cleanUnits: ArenaDefenseUnit[] = [];
      const usedCells = new Set<string>();
      let totalInk = 0;

      for (const item of parsed.u) {
        if (!item || typeof item.w !== 'string') return null;
        const cfg = wordLookup.get(item.w);
        if (!cfg || cfg.spawnCount <= 0) return null;
        totalInk += getWordArenaInkCost(cfg.tier);
        if (totalInk > this.ARENA_MAX_INK) return null;

        const c = Math.max(0, Math.min(2, Math.round(Number(item.c) || 0)));
        const rawY = Number(item.y);
        const y = Number.isFinite(rawY) ? Math.max(3.2, Math.min(4.3, Number(rawY.toFixed(2)))) : 3.35;
        const cellKey = `${c}:${y >= 3.8 ? 0 : 1}`;
        if (usedCells.has(cellKey)) continue;
        usedCells.add(cellKey);
        cleanUnits.push({ w: cfg.id, c, y });
      }

      if (cleanUnits.length === 0) return null;
      const safeName = String(parsed.n || '墨客擂主').slice(0, 8);
      const safeStage = Math.max(1, Math.min(999, Math.floor(Number(parsed.s) || 1)));

      return {
        v: 1,
        n: safeName,
        s: safeStage,
        u: cleanUnits,
      };
    } catch {
      return null;
    }
  }

  private static touchTodayActive(profile: WebPersistedProfile): void {
    const today = this.formatTodayKey();
    if (!profile.activeDays.includes(today)) {
      profile.activeDays.push(today);
      if (profile.activeDays.length > 30) {
        profile.activeDays.shift();
      }
      localStorage.setItem(STORAGE_PROFILE_KEY, JSON.stringify(profile));
    }
  }

  private static formatTodayKey(): string {
    const d = new Date();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${m}-${day}`;
  }
}
