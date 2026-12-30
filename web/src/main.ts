// web/src/main.ts
import {
  BattleSim,
  DirectorMode,
  MatchPhase,
  OMNI_WORD_ID,
  SimEvent,
  SimEventType,
  UnitSlot,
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

const WORDS_DB = rawWordsDb as unknown as WordsDatabase;
const STORAGE_STAGE_KEY = 'ink_word_duel_web_stage_v1';
const STORAGE_TUT_DONE_KEY = 'ink_word_duel_web_tut_v1';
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
  ghostEl: HTMLDivElement;
  hoveredBenchSlot: number | null;
  hoveredBoardCol: number | null;
  hoveredBoardY: number | null;
}

class InkWordDuelWebApp {
  private readonly sound = new WebInkSoundEngine();
  private readonly assets = new WebAssetPreloader();
  private sim!: BattleSim;

  // DOM references
  private readonly stageEl = document.getElementById('game-stage') as HTMLElement;
  private readonly shakeRootEl = document.getElementById('shake-root') as HTMLElement;
  private readonly canvas = document.getElementById('battle-canvas') as HTMLCanvasElement;
  private readonly ctx = this.canvas.getContext('2d')!;
  private readonly benchTrayEl = document.getElementById('bench-tray') as HTMLElement;
  private readonly dragGhostLayerEl = document.getElementById('drag-ghost-layer') as HTMLElement;
  private readonly spellBannerLayerEl = document.getElementById('spell-banner-layer') as HTMLElement;
  private readonly paperweightSlamLayerEl = document.getElementById('paperweight-slam-layer') as HTMLElement;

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
  private readonly adExpandBtn = document.getElementById('btn-ad-expand') as HTMLButtonElement;
  private readonly themeBtn = document.getElementById('btn-theme') as HTMLButtonElement;
  private readonly muteBtn = document.getElementById('btn-mute') as HTMLButtonElement;

  private readonly rescueModalEl = document.getElementById('rescue-modal') as HTMLElement;
  private readonly settleModalEl = document.getElementById('settlement-modal') as HTMLElement;
  private readonly settleStampEl = document.getElementById('settle-stamp') as HTMLElement;
  private readonly settleSubtitleEl = document.getElementById('settle-subtitle') as HTMLElement;
  private readonly settleStatsEl = document.getElementById('settle-stats') as HTMLElement;
  private readonly nextLabelEl = document.getElementById('btn-next-label') as HTMLElement;
  private readonly replayBtnEl = document.getElementById('btn-replay-match') as HTMLButtonElement;

  private readonly debugDrawerEl = document.getElementById('debug-drawer') as HTMLElement;
  private readonly debugWordSelect = document.getElementById('debug-word-select') as HTMLSelectElement;
  private readonly debugSpeedBtn = document.getElementById('btn-debug-speed') as HTMLButtonElement;
  private readonly debugRecipeListEl = document.getElementById('debug-recipe-list') as HTMLElement;

  // Game & visual state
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
    this.initTheme();
    this.initCanvasSize();
    this.bindUiEvents();
    this.populateDebugTools();

    const savedStage = Number(localStorage.getItem(STORAGE_STAGE_KEY) || '1');
    this.currentStage = Number.isFinite(savedStage) && savedStage >= 1 ? savedStage : 1;

    const tutDone = localStorage.getItem(STORAGE_TUT_DONE_KEY) === '1';
    if (!tutDone) {
      this.startTutorialMatch();
    } else {
      this.startStandardMatch(this.currentStage);
    }

    window.addEventListener('resize', () => this.initCanvasSize());
    requestAnimationFrame((ts) => this.frameLoop(ts));
  }

  // ==========================================================================
  // 1. 局内初始化：15 秒首局冷启动引导 vs 标准波次对局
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
    this.rescueModalEl.classList.add('hidden');
    this.settleModalEl.classList.add('hidden');
    this.settlementShown = false;
    this.mergeCountThisMatch = 0;
    this.deployCountThisMatch = 0;
    this.stampHighlightSlot = null;
    this.cancelActiveDrag();
  }

  public startTutorialMatch(): void {
    this.resetVisualState();
    this.tutorialStep = TutorialStep.MERGE_FIRE_TO_YAN;
    this.tutorialPaused = true;
    this.tutorialWave1Timer = 0;

    this.sim = new BattleSim(WORDS_DB, {
      seed: 2027001,
      side0Mode: 'MANUAL_PLAYER',
      side1Mode: 'MANUAL_PLAYER',
      enableRescueFreeze: true,
    });
    this.sim.drainEvents(() => {});
    this.sim.sides[0].ink = 0;
    this.sim.sides[0].bench = ['火', '火'];
    this.sim.sides[1].commanderHp = 320;
    this.sim.sides[1].maxCommanderHp = 320;

    // 敌方孤锋【刀】直扑中路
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
    this.resetVisualState();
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

    this.sim = new BattleSim(WORDS_DB, {
      seed: (Date.now() ^ (this.currentStage * 7919)) >>> 0,
      side0Mode: 'MANUAL_PLAYER',
      side1Mode: aiMode,
      enableRescueFreeze: true,
    });
    this.sim.drainEvents((ev) => this.handleSimEvent(ev));

    this.stageTitleEl.textContent = `第 ${this.currentStage} 关 · ${modeLabel}`;
    this.forecastPillEl.textContent =
      aiMode === 'STAGE3_NEAR_MISS_AI'
        ? '敌军攻势凌厉 · 巧用 1+1 三阶反杀'
        : '抽字合阵 · 拖上棋盘自动交锋';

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

    // 震屏衰减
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

    // 逻辑核推进（顿帧期间仅冻结 BattleSim，指针拖拽依然 60FPS 丝滑响应）
    const isHitstop = nowMs < this.hitstopEndMs;
    if (!isHitstop && !this.tutorialPaused && this.sim.phase !== MatchPhase.FINISHED) {
      this.sim.step(rawDtSec * 1000 * this.speedMult);
      this.sim.drainEvents((ev) => this.handleSimEvent(ev));
    }

    // 引导第 1 波烈焰清兵后的平滑切段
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
          this.showSpellBanner(`第 ${ev.extra} 波 · 开战！`);
          this.sound.playCinnabarStamp('NORMAL');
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
        const spawnedCfg = this.sim.getWordConfig(ev.wordId);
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
        const cfg = this.sim.getWordConfig(ev.wordId);
        // 严格采用 BattleSim 回传的真实命中坐标 (ev.col, ev.y)，彻底消除“画在左列、炸在右列”的视逻错位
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
        if (ev.side === 0 || isHeavy) {
          const label = cfg ? `${cfg.id} · ${cfg.name}` : ev.wordId;
          this.showSpellBanner(ev.side === 0 ? label : `敌阵 · ${label}`);
        }
        this.spawnInkDroplets(pos.x, pos.y, isHeavy ? 14 : 8, true);
        this.triggerHitstop(isHeavy ? 60 : 32);
        this.triggerShake(isHeavy ? 7 : 3.5, isHeavy ? 0.18 : 0.1);
        this.sound.playCinnabarStamp(isHeavy ? 'HEAVY' : 'NORMAL');
        // 仅我方施放三阶法术触发我方男声吟诵，杜绝敌方 AI 抢播并掐断我方语音
        if (ev.side === 0) {
          this.sound.playVoiceForWord(ev.wordId);
        }
        break;
      }

      case SimEventType.COMMANDER_DAMAGED: {
        this.triggerShake(ev.side === 0 ? 7 : 4, 0.15);
        const y = ev.side === 0 ? this.canvasH - 22 : 22;
        this.floats.push({
          x: this.canvasW * 0.5,
          y,
          text: `将印 -${Math.round(ev.value)}`,
          kind: 'commander',
          life: 0.85,
          maxLife: 0.85,
          big: true,
        });
        break;
      }

      case SimEventType.RESCUE_PROMPT: {
        this.debugDrawerEl.classList.add('hidden');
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
  // 3. 砚台手牌渲染与丝滑指针 1+1 拖拽高亮合成
  // ==========================================================================

  private renderBench(): void {
    const side0 = this.sim.sides[0];
    this.benchTrayEl.classList.toggle('expanded-7', side0.benchCapacity >= 6);
    this.benchTrayEl.innerHTML = '';

    const heldPreviews =
      this.drag !== null ? this.sim.synth.getHighlightPreviews(this.drag.wordId) : null;

    for (let i = 0; i < side0.benchCapacity; i++) {
      const slotEl = document.createElement('div');
      slotEl.className = 'bench-slot';
      slotEl.dataset.slot = String(i);

      const wordId = side0.bench[i];
      if (wordId) {
        const cfg = this.sim.getWordConfig(wordId);
        const isOmni = wordId === OMNI_WORD_ID;
        const tileEl = document.createElement('div');
        tileEl.className = 'bench-tile';
        if (isOmni) tileEl.classList.add('omni-tile');
        else if (cfg) tileEl.classList.add(`tier-${cfg.tier}`);

        if (this.stampHighlightSlot === i) {
          tileEl.classList.add('stamp-pop');
        }
        if (this.drag && this.drag.slotIndex === i) {
          tileEl.classList.add('dragging-source');
        }

        // 若正在拖拽另一张牌且可与当前牌 1+1 合成 → 高亮金边 + 悬浮结果虚影角标
        if (this.drag && this.drag.slotIndex !== i && heldPreviews) {
          const mergedId = heldPreviews.get(wordId);
          if (mergedId) {
            tileEl.classList.add('highlight-target');
            if (this.drag.hoveredBenchSlot === i) {
              tileEl.classList.add('highlight-focus');
            }
            const resCfg = this.sim.getWordConfig(mergedId);
            const bubble = document.createElement('div');
            bubble.className = 'preview-bubble';
            bubble.textContent = resCfg ? `${mergedId}·${resCfg.tagLabel}` : mergedId;
            tileEl.appendChild(bubble);
          }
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

  private handleTilePointerDown(e: PointerEvent, slotIndex: number, wordId: string): void {
    if (this.sim.phase === MatchPhase.FINISHED || this.sim.phase === MatchPhase.RESCUE_FREEZE) return;
    e.preventDefault();
    this.sound.unlock();
    this.sound.playUiTapOrBounce(false);

    const stageRect = this.stageEl.getBoundingClientRect();
    const x = e.clientX - stageRect.left;
    const y = e.clientY - stageRect.top;

    const cfg = this.sim.getWordConfig(wordId);
    const ghost = document.createElement('div');
    ghost.className = 'drag-ghost-tile';
    if (wordId === OMNI_WORD_ID) ghost.classList.add('omni-tile');
    else if (cfg) ghost.classList.add(`tier-${cfg.tier}`);
    ghost.style.left = `${x}px`;
    ghost.style.top = `${y}px`;
    ghost.innerHTML = `<span class="tile-char">${wordId === OMNI_WORD_ID ? '墨' : wordId}</span><span class="tile-tag">${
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
    this.drag.ghostEl.style.left = `${x}px`;
    this.drag.ghostEl.style.top = `${y}px`;

    // 检测悬停的可合成砚台目标
    const previews = this.sim.synth.getHighlightPreviews(this.drag.wordId);
    let nearestSlot: number | null = null;
    let nearestDist = 56;
    const slotEls = this.benchTrayEl.querySelectorAll<HTMLElement>('.bench-slot');
    slotEls.forEach((el) => {
      const idx = Number(el.dataset.slot);
      if (idx === this.drag!.slotIndex) return;
      const targetWord = this.sim.sides[0].bench[idx];
      if (!targetWord || !previews.has(targetWord)) return;
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const dist = Math.hypot(e.clientX - cx, e.clientY - cy);
      if (dist < nearestDist) {
        nearestDist = dist;
        nearestSlot = idx;
      }
    });

    // 检测是否悬停在中部 3×5 棋盘上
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

    // 分支 1：命中可合成砚台槽 → 1+1 合字
    if (finishedDrag.hoveredBenchSlot !== null) {
      const fromSlot = finishedDrag.slotIndex;
      const toSlot = finishedDrag.hoveredBenchSlot;
      const merged = this.sim.mergeBenchSlots(0, fromSlot, toSlot);
      if (merged) {
        this.mergeCountThisMatch++;
        const adjustedSlot = fromSlot < toSlot ? toSlot - 1 : toSlot;
        this.stampHighlightSlot = adjustedSlot;
        const cfg = this.sim.getWordConfig(merged);
        const tier: 1 | 2 | 3 = cfg?.tier === 3 ? 3 : cfg?.tier === 2 ? 2 : 1;
        this.sound.playComboMerge(this.nextComboPitch(), tier);
        this.triggerHitstop(tier === 3 ? 52 : 24);
        this.triggerShake(tier === 3 ? 6 : 2.5, 0.12);
        this.sim.drainEvents((ev) => this.handleSimEvent(ev));
        this.onTutorialMerged(merged);
        this.renderBench();
        // 在独立浮层精准定位至目标砚台槽中心播放朱砂光爆，不受后续 renderBench() 重绘抹除
        this.spawnBenchMergeBurst(adjustedSlot, tier);
        return;
      }
    }

    // 分支 2：拖入 3×5 棋盘上阵 / 施法
    if (finishedDrag.hoveredBoardCol !== null) {
      if (finishedDrag.wordId === OMNI_WORD_ID) {
        this.sound.playUiTapOrBounce(true);
        this.showSpellBanner('★ 万能墨滴须拖给砚台字块合成！');
        this.renderBench();
        return;
      }

      // 教学引导中在要求合字阶段暂不允许裸拖上阵
      if (
        this.tutorialStep === TutorialStep.MERGE_FIRE_TO_YAN ||
        this.tutorialStep === TutorialStep.MERGE_WOOD_TO_LIN ||
        this.tutorialStep === TutorialStep.MERGE_FIRE_LIN_TO_FEN
      ) {
        this.sound.playUiTapOrBounce(true);
        this.renderBench();
        return;
      }

      const cfg = this.sim.getWordConfig(finishedDrag.wordId);
      const isSpell = (cfg?.spawnCount ?? 0) === 0;
      const customY = isSpell
        ? undefined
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

    // 分支 3：非法区域 → 无惩罚弹性归位 + 木鱼轻叩
    this.sound.playUiTapOrBounce(true);
    this.renderBench();
  };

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
      // 清屏后留出 1.15s 播放“引木成焚！”配音与爆破演出，再砸碎敌方将印弹出“大捷”大印，避免语音第 0ms 被掐断
      this.tutorialStep = TutorialStep.COMPLETED;
      localStorage.setItem(STORAGE_TUT_DONE_KEY, '1');
      localStorage.setItem(STORAGE_STAGE_KEY, '1');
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

    // 召唤第 2 波敌阵并派发【木】【木】【火】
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
  // 5. Canvas 水墨棋盘、单位形变、残墨拓印与特效渲染
  // ==========================================================================

  private initCanvasSize(): void {
    const rect = this.shakeRootEl.getBoundingClientRect();
    this.canvasW = Math.max(240, Math.floor(rect.width));
    this.canvasH = Math.max(260, Math.floor(rect.height));
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.floor(this.canvasW * this.dpr);
    this.canvas.height = Math.floor(this.canvasH * this.dpr);
  }

  private boardToCanvas(col: number, logicY: number): { x: number; y: number } {
    const cellW = this.canvasW / 3;
    const cellH = this.canvasH / 5;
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

    // 1. 双模式阵营半场微光（上敌赤墨 / 下我青玉）、淡墨格线与“楚河 · 汉界”水印
    ctx.fillStyle = isDark ? 'rgba(255, 86, 68, 0.085)' : 'rgba(194, 46, 31, 0.055)';
    ctx.fillRect(0, 0, this.canvasW, this.canvasH * 0.5);
    ctx.fillStyle = isDark ? 'rgba(72, 224, 164, 0.07)' : 'rgba(38, 125, 87, 0.055)';
    ctx.fillRect(0, this.canvasH * 0.5, this.canvasW, this.canvasH * 0.5);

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

    // 楚河汉界中线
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

    // 拖拽悬停落点高亮：区分全屏法术、列/范围法术与半场落子
    if (this.drag && this.drag.hoveredBoardCol !== null && this.drag.wordId !== OMNI_WORD_ID) {
      const cfg = this.sim.getWordConfig(this.drag.wordId);
      const isSpell = (cfg?.spawnCount ?? 0) === 0;
      const isGlobalSpell =
        isSpell &&
        ['METEOR_ALL', 'DISPEL_WEAKEN_ALL', 'TEAM_SHIELD', 'FRENZY_ALL', 'CLEANSE_TEAM_HEAL'].includes(
          cfg?.skill.effectKey ?? ''
        );
      ctx.fillStyle = isSpell
        ? isDark
          ? 'rgba(255, 96, 74, 0.2)'
          : 'rgba(194, 46, 31, 0.14)'
        : isDark
        ? 'rgba(72, 224, 164, 0.2)'
        : 'rgba(38, 125, 87, 0.16)';
      if (isGlobalSpell) {
        ctx.fillRect(0, 0, this.canvasW, this.canvasH);
        ctx.strokeStyle = isDark ? 'rgba(255, 118, 92, 0.65)' : 'rgba(194, 46, 31, 0.45)';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(3, 3, this.canvasW - 6, this.canvasH - 6);
      } else if (isSpell) {
        ctx.fillRect(this.drag.hoveredBoardCol * cellW, 0, cellW, this.canvasH);
      } else {
        ctx.fillRect(this.drag.hoveredBoardCol * cellW, this.canvasH * 0.5, cellW, this.canvasH * 0.5);
      }
    }

    // 2. 阵亡残墨拓印（浅色干墨灰 / 深色磁青描金银拓，确保暗底也雅致可见）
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

    // 4. 活跃汉字单位（Z-Sort 分层 + 同列近距视觉防叠字排斥 + 平滑插值、形变与血/盾条）
    const activeUnits = [...this.sim.getActiveUnits()];
    const sepOffsets = this.computeUnitSeparationOffsets(activeUnits, cellW);

    // Z-Sort：跨三列墙体(森)垫底 -> 建筑 -> 按从上到下(y 降序)绘制前景，避免后排压住前排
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

    // 6. 水墨/朱砂飞溅粒子（深色模式下黑墨粒子升华为鎏金星砂，保证暗底爆发感）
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

    // 6.5 透明序列帧水墨特效（深色模式附加柔和月华金晕轮廓，防止浓墨笔锋隐身于暗底）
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

    // 7. 飘血/回血数字（双模式反向描边 + 语义高对比色）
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

  private resolveFloatColor(kind: FloatKind, isDark: boolean): string {
    if (kind === 'heal') return isDark ? '#54efb2' : '#1f7a50';
    if (kind === 'commander') return isDark ? '#ff6f5c' : '#b82518';
    if (kind === 'enemy_dmg') return isDark ? '#ff7c68' : '#b82518';
    return isDark ? '#f7ecd6' : '#26211c';
  }

  /**
   * 纯视觉层同列防叠字排斥算法：
   * 同列近距单位（如 从/众 方阵、贴脸肉搏）按列内水平错开（±16~28px）与轻微纵向错位，
   * 不影响 BattleSim 逻辑坐标，但显著提升多单位混战时的字形、血条与角标可读性。
   */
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

    // 呼吸缩放 + 攻击蓄力前冲形变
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
        // 后仰蓄力
        offsetY = -anim.strikeDir * 6;
        rot = -0.18 * anim.strikeDir;
        scaleX = 0.92;
      } else if (elapsed < 0.15) {
        // 极速前冲拉伸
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

    // 棋子水墨牌底框 + 明确敌我阵营光晕与外框（我方松烟青玉 / 敌方赤墨朱砂）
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
        // 敌方：玄铁暗赤内底 + 鲜明朱砂边框（双模式下与我方亮宣纸牌形成强烈明暗+色相双重反差）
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

      // 阵营识别外框（我方清雅青玉边 / 敌方凌厉朱砂边 / 策反紫金边）
      this.roundRect(ctx, -halfW - 1, -halfH - 1, baseW + 2, baseH + 2, 9);
      ctx.strokeStyle = factionStroke;
      ctx.lineWidth = u.owner === 1 || u.betrayMs > 0 ? 2.4 : 2.0;
      ctx.stroke();
    } else {
      const fill = anim.hitFlashSec > 0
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

    // 护盾金圈
    if (u.shield > 0) {
      this.roundRect(ctx, -halfW - 3.5, -halfH - 3.5, baseW + 7, baseH + 7, 10);
      ctx.strokeStyle = isDark ? 'rgba(255, 208, 92, 0.96)' : 'rgba(220, 162, 34, 0.92)';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }

    // 狂暴金光 / 灼烧红晕 / 毒沼绿晕
    if (u.burnMs > 0) {
      ctx.fillStyle = u.slowMs > 0 ? 'rgba(46, 168, 96, 0.32)' : 'rgba(236, 82, 34, 0.28)';
      this.roundRect(ctx, -halfW, -halfH, baseW, baseH, 8);
      ctx.fill();
    }
    if (u.frenzyMs > 0) {
      ctx.strokeStyle = 'rgba(250, 192, 54, 0.92)';
      ctx.lineWidth = 2.2;
      this.roundRect(ctx, -halfW - 1.5, -halfH - 1.5, baseW + 3, baseH + 3, 9);
      ctx.stroke();
    }

    // 主书法汉字（我方亮宣纸上深墨/朱红；敌方玄铁赤底上象牙暖白）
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

    // 眩晕/定身/策反角标
    const statusTag =
      u.betrayMs > 0
        ? '叛'
        : u.stunMs > 0
        ? '晕'
        : u.rootMs > 0
        ? '缚'
        : u.weakenMs > 0
        ? '弱'
        : '';
    if (statusTag) {
      ctx.fillStyle = u.betrayMs > 0 ? '#8e32c9' : '#c42b1c';
      ctx.beginPath();
      ctx.arc(halfW - 2, -halfH + 2, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff9ee';
      ctx.font = '700 10px sans-serif';
      ctx.fillText(statusTag, halfW - 2, -halfH + 2.5);
    }

    ctx.restore();

    // 血条 + 护盾条（我方青玉绿 vs 敌方朱砂红，深浅模式均带反差边框确保一眼看清）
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

    const sec = Math.max(0, this.sim.phaseTimerMs / 1000).toFixed(1);
    if (this.tutorialStep !== TutorialStep.INACTIVE && this.tutorialStep !== TutorialStep.COMPLETED) {
      this.waveStatusEl.textContent = '首局演武 · 新手引导';
    } else if (this.sim.phase === MatchPhase.PREP) {
      this.waveStatusEl.textContent = `第 ${this.sim.currentWave}/${this.sim.spec.maxWaves} 波 · 备战 ${sec}s`;
    } else if (this.sim.phase === MatchPhase.COMBAT) {
      this.waveStatusEl.textContent = `第 ${this.sim.currentWave}/${this.sim.spec.maxWaves} 波 · 墨战 ${sec}s`;
    } else if (this.sim.phase === MatchPhase.RESCUE_FREEZE) {
      this.waveStatusEl.textContent = '主帅垂危 · 镇纸护印定格';
    } else {
      this.waveStatusEl.textContent = '战局已定';
    }

    const inTut = this.tutorialStep !== TutorialStep.INACTIVE && this.tutorialStep !== TutorialStep.COMPLETED;
    this.drawBtn.disabled = inTut || s0.ink < 1 || s0.bench.length >= s0.benchCapacity;
    this.skipPrepBtn.disabled = inTut || this.sim.phase !== MatchPhase.PREP;
    this.adOmniBtn.disabled = inTut || this.sim.phase === MatchPhase.FINISHED;
    this.adExpandBtn.disabled = inTut || s0.benchCapacity >= 7 || this.sim.phase === MatchPhase.FINISHED;
  }

  private showSettlement(isWin: boolean, fromTutorial = false): void {
    this.settlementShown = true;
    this.debugDrawerEl.classList.add('hidden');
    this.sound.playCinnabarStamp(isWin ? 'VICTORY' : 'NORMAL');
    this.sound.playVoice(isWin ? 'victory' : 'defeat', 'HIGH');
    this.settleStampEl.textContent = isWin ? '大捷' : '惜败';
    this.settleStampEl.classList.toggle('defeat', !isWin);
    this.settleSubtitleEl.textContent = fromTutorial
      ? '演武大捷 · 已悟 1+1 拆合之道'
      : isWin
      ? `第 ${this.currentStage} 关破阵成功！`
      : `第 ${this.currentStage} 关功亏一篑，调整合字再战`;

    this.settleStatsEl.innerHTML = `
      <div><span class="settle-stat-val">${this.sim.currentWave}</span>波次</div>
      <div><span class="settle-stat-val">${this.mergeCountThisMatch}</span>合字次数</div>
      <div><span class="settle-stat-val">${this.deployCountThisMatch}</span>上阵字数</div>
    `;

    if (isWin && !fromTutorial) {
      localStorage.setItem(STORAGE_STAGE_KEY, String(this.currentStage + 1));
    }

    this.nextLabelEl.textContent = fromTutorial
      ? '进入第 1 关正式博弈'
      : isWin
      ? `挑战第 ${this.currentStage + 1} 关`
      : '再战本关';

    // 战败时隐藏次级“再战本关”按钮，避免出现两个一模一样的按钮
    this.replayBtnEl.classList.toggle('hidden', !isWin && !fromTutorial);

    this.settleModalEl.classList.remove('hidden');
  }

  private bindUiEvents(): void {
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
      this.sim.grantOmniInk(0);
      this.sound.playCinnabarStamp('NORMAL');
      this.showSpellBanner('神来之笔 · 获【★万能墨滴】');
      this.sim.drainEvents((ev) => this.handleSimEvent(ev));
      this.renderBench();
    });

    this.adExpandBtn.addEventListener('click', () => {
      this.sound.unlock();
      this.sim.expandBenchViaAd(0, 7, 2);
      this.sound.playInkDroplet();
      this.showSpellBanner('扩充砚台 · 7 格 + 2 墨');
      this.sim.drainEvents((ev) => this.handleSimEvent(ev));
      this.renderBench();
    });

    this.themeBtn.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playUiTapOrBounce(false);
      const next: ThemeMode = this.themeMode === 'dark' ? 'light' : 'dark';
      localStorage.setItem(STORAGE_THEME_KEY, next);
      this.applyTheme(next);
    });

    this.muteBtn.addEventListener('click', () => {
      const muted = this.sound.toggleMute();
      this.muteBtn.classList.toggle('muted', muted);
      this.muteBtn.textContent = muted ? '静' : '音';
      this.muteBtn.setAttribute('aria-pressed', String(muted));
      this.muteBtn.title = muted ? '已静音（点击开启音效）' : '静音/开启音效';
    });

    this.skipTutBtn.addEventListener('click', () => {
      this.sound.unlock();
      localStorage.setItem(STORAGE_TUT_DONE_KEY, '1');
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
      if (this.tutorialStep === TutorialStep.COMPLETED) {
        this.startStandardMatch(1);
      } else if (this.sim.winner === 0) {
        this.startStandardMatch(this.currentStage + 1);
      } else {
        this.startStandardMatch(this.currentStage);
      }
    });

    document.getElementById('btn-replay-match')?.addEventListener('click', () => {
      this.sound.unlock();
      if (this.tutorialStep === TutorialStep.COMPLETED) {
        this.startTutorialMatch();
      } else {
        this.startStandardMatch(this.currentStage);
      }
    });

    // 调试抽屉开关与按钮
    document.getElementById('btn-debug-toggle')?.addEventListener('click', () => {
      this.debugDrawerEl.classList.toggle('hidden');
    });
    document.getElementById('btn-debug-close')?.addEventListener('click', () => {
      this.debugDrawerEl.classList.add('hidden');
    });

    this.debugDrawerEl.querySelectorAll<HTMLButtonElement>('[data-stage]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.stage;
        if (key === 'tut') {
          this.startTutorialMatch();
        } else {
          localStorage.setItem(STORAGE_TUT_DONE_KEY, '1');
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

    document.getElementById('btn-debug-rescue')?.addEventListener('click', () => {
      if (this.tutorialStep !== TutorialStep.INACTIVE) {
        this.startStandardMatch(3);
      }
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
    if (this.themeBtn) {
      const isDark = mode === 'dark';
      this.themeBtn.textContent = isDark ? '昼' : '夜';
      this.themeBtn.setAttribute('aria-pressed', String(isDark));
      this.themeBtn.title = isDark ? '当前深色模式（点击切至浅色熟宣）' : '当前浅色模式（点击切至深色夜墨）';
    }
  }

  private populateDebugTools(): void {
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
  }
}

new InkWordDuelWebApp();
