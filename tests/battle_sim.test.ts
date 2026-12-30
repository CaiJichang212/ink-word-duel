import { describe, it, expect } from 'vitest';
import {
  BattleSim,
  MatchPhase,
  OMNI_WORD_ID,
  SimEvent,
  SimEventType,
  WordsDatabase,
} from '../assets/scripts/core/BattleSim';
import rawDb from '../assets/main_bundle/configs/words.json';

const db = rawDb as unknown as WordsDatabase;

function createManualSim(seed = 1001, enableRescueFreeze = true): BattleSim {
  const sim = new BattleSim(db, {
    seed,
    side0Mode: 'MANUAL_PLAYER',
    side1Mode: 'MANUAL_PLAYER',
    enableRescueFreeze,
  });
  sim.drainEvents(() => {});
  return sim;
}

function deployWord(sim: BattleSim, side: 0 | 1, wordId: string, col = 1, customY?: number): SimEvent[] {
  const s = sim.sides[side];
  s.bench.push(wordId);
  const ok = sim.deployFromBench(side, s.bench.length - 1, col, customY);
  expect(ok, `deploy ${wordId} failed`).toBe(true);
  const evs: SimEvent[] = [];
  sim.drainEvents((ev) => evs.push({ ...ev }));
  return evs;
}

describe('BattleSim determinism, bench lifecycle & slot pool reuse', () => {
  it('produces identical replays for the same seed', () => {
    const runReplay = (seed: number) => {
      const sim = new BattleSim(db, {
        seed,
        side0Mode: 'NORMAL_AI',
        side1Mode: 'NORMAL_AI',
        enableRescueFreeze: false,
      });
      const log: string[] = [];
      const drain = () =>
        sim.drainEvents((ev) => {
          log.push(`${ev.type}:${ev.side}:${ev.wordId}:${ev.col}:${ev.y.toFixed(2)}:${Math.round(ev.value)}`);
        });
      drain();
      for (let i = 0; i < 1200 && sim.phase !== MatchPhase.FINISHED; i++) {
        if (sim.phase === MatchPhase.PREP) sim.skipPrepAndStartCombat();
        else sim.step(100);
        drain();
      }
      return {
        winner: sim.winner,
        hp0: sim.sides[0].commanderHp,
        hp1: sim.sides[1].commanderHp,
        log,
      };
    };

    const a = runReplay(98765);
    const b = runReplay(98765);
    expect(a.winner).toBe(b.winner);
    expect(a.hp0).toBe(b.hp0);
    expect(a.hp1).toBe(b.hp1);
    expect(a.log).toEqual(b.log);
  });

  it('handles draw, merge, capacity limits, and rejects deploying ★ directly', () => {
    const sim = createManualSim(12);
    expect(sim.sides[0].ink).toBe(db.boardSpec.startingInk);

    const drawn = sim.drawRootToBench(0);
    expect(drawn).not.toBeNull();
    expect(sim.sides[0].ink).toBe(db.boardSpec.startingInk - 1);

    sim.sides[0].bench = ['火', '火', OMNI_WORD_ID];
    expect(sim.deployFromBench(0, 2, 1)).toBe(false);
    expect(sim.mergeBenchSlots(0, 0, 1)).toBe('炎');
    expect(sim.sides[0].bench).toEqual(['炎', OMNI_WORD_ID]);
    expect(sim.mergeBenchSlots(0, 1, 0)).toBe('焱');
    expect(sim.sides[0].bench).toEqual(['焱']);
  });

  it('recycles unit slots cleanly across >64 spawns and deaths', () => {
    const sim = createManualSim(99);
    for (let round = 0; round < 18; round++) {
      deployWord(sim, 1, '众', 1, 2.5); // 5 units
      expect(sim.getActiveUnits().length).toBe(5);
      deployWord(sim, 0, '焚', 1); // instant true damage wipe
      expect(sim.getActiveUnits().length).toBe(0);
    }
    // 18 * 5 = 90 spawns > MAX_UNITS(64) -> still allocates cleanly
    const spawned = sim.spawnUnitDirect('从', 0, 1, 1.5);
    expect(spawned).not.toBeNull();
  });
});

describe('BattleSim IAA monetization & rescue mechanics', () => {
  it('grantOmniInk adds ★ and expands bench when already full', () => {
    const sim = createManualSim(21);
    sim.sides[0].bench = ['人', '木', '火', '水', '土'];
    expect(sim.sides[0].benchCapacity).toBe(5);

    const slot = sim.grantOmniInk(0);
    expect(slot).toBe(5);
    expect(sim.sides[0].benchCapacity).toBe(6);
    expect(sim.sides[0].bench[5]).toBe(OMNI_WORD_ID);
  });

  it('expandBenchViaAd unlocks 7 bench slots and grants +2 ink', () => {
    const sim = createManualSim(22);
    const prevInk = sim.sides[0].ink;
    sim.expandBenchViaAd(0);
    expect(sim.sides[0].benchCapacity).toBe(7);
    expect(sim.sides[0].ink).toBe(prevInk + 2);
  });

  it('triggers RESCUE_FREEZE on first fatal blow, rescues with heal/stun/divine T3, and finishes on second fatal blow', () => {
    const sim = createManualSim(33, true);
    sim.skipPrepAndStartCombat();
    sim.drainEvents(() => {});

    sim.sides[0].commanderHp = 50;
    sim.spawnUnitDirect('垚', 1, 1, 1.0);
    sim.drainEvents(() => {});

    // Lethal spell from side 1 triggers 1 HP rescue freeze
    const evs = deployWord(sim, 1, '焱', 1);
    expect(sim.phase).toBe(MatchPhase.RESCUE_FREEZE);
    expect(sim.pendingRescueSide).toBe(0);
    expect(sim.sides[0].commanderHp).toBe(1);
    expect(evs.some((e) => e.type === SimEventType.RESCUE_PROMPT)).toBe(true);

    // Rescue!
    const divine = sim.triggerPaperweightRescue(0);
    expect(sim.getWordConfig(divine)?.tier).toBe(3);
    expect(sim.phase).toBe(MatchPhase.COMBAT);
    expect(sim.sides[0].commanderHp).toBe(Math.round(sim.sides[0].maxCommanderHp * 0.5));
    expect(sim.sides[0].rescueUsed).toBe(true);
    expect(sim.sides[0].bench).toContain(divine);

    const enemyColossus = sim.getActiveUnits().find((u) => u.owner === 1);
    expect(enemyColossus).toBeDefined();
    expect(enemyColossus!.stunMs).toBeGreaterThanOrEqual(2000);
    expect(enemyColossus!.y).toBeGreaterThan(1.0);

    // Second fatal blow must end match without another rescue freeze
    sim.sides[0].commanderHp = 40;
    deployWord(sim, 1, '焱', 1);
    expect(sim.phase).toBe(MatchPhase.FINISHED);
    expect(sim.winner).toBe(1);
  });

  it('declineRescue immediately ends match with opponent winning', () => {
    const sim = createManualSim(34, true);
    sim.skipPrepAndStartCombat();
    sim.sides[0].commanderHp = 20;
    deployWord(sim, 1, '焱', 1);
    expect(sim.phase).toBe(MatchPhase.RESCUE_FREEZE);

    sim.declineRescue(0);
    expect(sim.phase).toBe(MatchPhase.FINISHED);
    expect(sim.winner).toBe(1);
    expect(sim.sides[0].commanderHp).toBe(0);
  });
});

describe('BattleSim full 30 synthesized word skills verification', () => {
  it('兵锋系: 从 / 众(方阵减伤) / 坐(入场砸晕且不晕霸体垚)', () => {
    const sim = createManualSim(101);
    deployWord(sim, 0, '从', 1);
    expect(sim.getActiveUnits().filter((u) => u.wordId === '从')).toHaveLength(2);

    const sim2 = createManualSim(102);
    deployWord(sim2, 0, '众', 1);
    const phalanx = sim2.getActiveUnits().filter((u) => u.wordId === '众');
    expect(phalanx).toHaveLength(5);
    const hpBefore = phalanx[0].hp;
    // 5 allies alive (>= 3) -> PHALANX_AURA reduces non-true spell dmg (淡 steam 190 * (1 - 0.15) = 161.5 -> wait hp=88 so test smaller dmg with 坐 65)
    deployWord(sim2, 1, '坐', 1, phalanx[0].y + 0.5);
    const expectedDmg = 65 * (1 - db.synthesized.find((w) => w.id === '众')!.skill.value);
    expect(phalanx[0].hp).toBeCloseTo(hpBefore - expectedDmg, 1);
    expect(phalanx[0].stunMs).toBeGreaterThan(0);

    // 垚 is stun-immune against 坐
    const sim3 = createManualSim(103);
    const yao = sim3.spawnUnitDirect('垚', 1, 1, 2.5)!;
    deployWord(sim3, 0, '坐', 1, 2.0);
    expect(yao.stunMs).toBe(0);
    expect(yao.hp).toBeLessThan(yao.maxHp);
  });

  it('守御系: 林 / 森(跨三列反伤) / 圭(嘲讽) / 垚(周期震击) / 全(群体护盾)', () => {
    const sim = createManualSim(104);
    const lin = sim.spawnUnitDirect('林', 0, 1, 2.0)!;
    expect(lin.isWood).toBe(true);

    const sen = sim.spawnUnitDirect('森', 0, 0, 2.2)!;
    expect(sen.spansAllCols).toBe(true);
    expect(sen.col).toBe(1);

    const attacker = sim.spawnUnitDirect('刀', 1, 0, 2.6)!;
    sim.skipPrepAndStartCombat();
    for (let t = 0; t < 15; t++) sim.step(100);
    // Melee attacker on col 0 hits 森 across cols and takes thorn reflection damage
    expect(sen.hp).toBeLessThan(sen.maxHp);
    expect(attacker.hp).toBeLessThan(attacker.maxHp);

    // 全 grants shield to all allies
    const simShield = createManualSim(105);
    const gui = simShield.spawnUnitDirect('圭', 0, 1, 2.0)!;
    deployWord(simShield, 0, '全', 1);
    expect(gui.shield).toBe(220);

    // 垚 periodic COLOSSUS_QUAKE damages & knocks back enemy
    const simYao = createManualSim(106);
    simYao.spawnUnitDirect('垚', 0, 1, 2.0);
    const target = simYao.spawnUnitDirect('人', 1, 1, 2.8)!;
    const startY = target.y;
    simYao.skipPrepAndStartCombat();
    for (let t = 0; t < 45; t++) simYao.step(100);
    expect(target.y).toBeGreaterThanOrEqual(startY);
    expect(target.hp).toBeLessThan(target.maxHp);
  });

  it('奇术系: 炎(灼烧DoT+扣血事件) / 焱(全屏+主帅) / 焚(木阵联动真伤破盾) / 淡(驱散减攻+蒸汽伤)', () => {
    const sim = createManualSim(107);
    const enemy = sim.spawnUnitDirect('垚', 1, 2, 3.0)!;
    deployWord(sim, 0, '炎', 1);
    expect(enemy.burnMs).toBeGreaterThan(0);
    sim.skipPrepAndStartCombat();
    sim.drainEvents(() => {});
    sim.step(100);
    const dotEvents: SimEvent[] = [];
    sim.drainEvents((ev) => dotEvents.push({ ...ev }));
    expect(dotEvents.some((e) => e.type === SimEventType.UNIT_DAMAGED && e.uid === enemy.uid)).toBe(true);
    expect(enemy.hp).toBeLessThan(enemy.maxHp);

    // 焚 detonates around wood anchor with 1.2x multiplier & true damage ignoring shield
    const simFen = createManualSim(108);
    simFen.spawnUnitDirect('林', 0, 1, 2.2);
    const shieldedEnemy = simFen.spawnUnitDirect('垚', 1, 1, 2.6)!;
    shieldedEnemy.shield = 500;
    const yaoHpBefore = shieldedEnemy.hp;
    deployWord(simFen, 0, '焚', 1);
    expect(shieldedEnemy.shield).toBe(500); // true damage bypasses shield!
    expect(shieldedEnemy.hp).toBeCloseTo(yaoHpBefore - 590 * 1.2, 1);

    // 淡 dispels shield & frenzy, weakens ATK, and deals steam damage
    const simDan = createManualSim(109);
    const buffed = simDan.spawnUnitDirect('垚', 1, 1, 3.0)!;
    buffed.shield = 200;
    buffed.frenzyMs = 4000;
    const hpPre = buffed.hp;
    deployWord(simDan, 0, '淡', 1);
    expect(buffed.shield).toBe(0);
    expect(buffed.frenzyMs).toBe(0);
    expect(buffed.weakenMs).toBeGreaterThan(0);
    expect(buffed.hp).toBeLessThan(hpPre);
  });

  it('远程与建筑系: 吕(击退) / 品(三连切后排) / 昌(产墨) / 晶(穿透破盾激光) / 吐(优先建筑+溅射) / 灶(单疗)', () => {
    // 昌 generates ink
    const simChang = createManualSim(110);
    const inkBefore = simChang.sides[0].ink;
    simChang.spawnUnitDirect('昌', 0, 0, 0.7);
    simChang.skipPrepAndStartCombat();
    for (let t = 0; t < 40; t++) simChang.step(100);
    expect(simChang.sides[0].ink).toBeGreaterThan(inkBefore);

    // 晶 pierces column and deals bonus damage to shielded/heavy units
    const simJing = createManualSim(111);
    simJing.spawnUnitDirect('晶', 0, 1, 0.7);
    const front = simJing.spawnUnitDirect('人', 1, 1, 2.2)!;
    const back = simJing.spawnUnitDirect('垚', 1, 1, 3.5)!;
    simJing.skipPrepAndStartCombat();
    for (let t = 0; t < 18; t++) simJing.step(100);
    expect(front.hp).toBeLessThan(front.maxHp);
    expect(back.hp).toBeLessThan(back.maxHp);

    // 品 prioritizes enemy backline with 3-shot volley
    const simPin = createManualSim(112);
    simPin.spawnUnitDirect('品', 0, 1, 0.7);
    const frontTank = simPin.spawnUnitDirect('垚', 1, 1, 2.0)!;
    const backTower = simPin.spawnUnitDirect('昌', 1, 1, 4.2)!;
    simPin.skipPrepAndStartCombat();
    for (let t = 0; t < 10; t++) simPin.step(100);
    expect(backTower.hp).toBeLessThan(backTower.maxHp);
    expect(frontTank.hp).toBe(frontTank.maxHp);

    // 吕 knockback + 灶 periodic heal + 吐 siege
    const simMisc = createManualSim(113);
    simMisc.spawnUnitDirect('吕', 0, 1, 1.0);
    const runner = simMisc.spawnUnitDirect('圭', 1, 1, 2.5)!;
    const woundedAlly = simMisc.spawnUnitDirect('垚', 0, 0, 1.5)!;
    woundedAlly.hp = 400;
    simMisc.spawnUnitDirect('灶', 0, 0, 0.7);
    simMisc.skipPrepAndStartCombat();
    for (let t = 0; t < 25; t++) simMisc.step(100);
    expect(runner.hp).toBeLessThan(runner.maxHp);
    expect(woundedAlly.hp).toBeGreaterThan(400);

    const simTu = createManualSim(114);
    simTu.spawnUnitDirect('吐', 0, 1, 0.7);
    const enemyTower = simTu.spawnUnitDirect('明', 1, 1, 4.0)!;
    const nearEnemy = simTu.spawnUnitDirect('昌', 1, 0, 4.0)!;
    simTu.skipPrepAndStartCombat();
    for (let t = 0; t < 15; t++) simTu.step(100);
    expect(enemyTower.hp).toBeLessThan(enemyTower.maxHp);
    expect(nearEnemy.hp).toBeLessThan(nearEnemy.maxHp);
  });

  it('诡道与辅助系(含新晋 困/沼): 枉 / 朋 / 沓 / 旺 / 明 / 休 / 沐 / 囚 / 召 / 昭 / 困 / 沼', () => {
    // 枉 betrays highest-ATK enemy
    const simWang = createManualSim(120);
    const low = simWang.spawnUnitDirect('圭', 1, 1, 2.5)!;
    const high = simWang.spawnUnitDirect('坐', 1, 1, 3.0)!;
    deployWord(simWang, 0, '枉', 1);
    expect(high.betrayMs).toBeGreaterThan(0);
    expect(low.betrayMs).toBe(0);

    // 朋 clones strongest ally at 70% HP/ATK
    const simPeng = createManualSim(121);
    const orig = simPeng.spawnUnitDirect('坐', 0, 1, 1.5)!;
    deployWord(simPeng, 0, '朋', 1);
    const clones = simPeng.getActiveUnits().filter((u) => u.wordId === '坐' && u.uid !== orig.uid);
    expect(clones).toHaveLength(1);
    expect(clones[0].maxHp).toBe(Math.round(orig.maxHp * 0.7));
    expect(clones[0].atk).toBe(Math.round(orig.atk * 0.7));

    // 沓 doubles next deploy
    const simTa = createManualSim(122);
    deployWord(simTa, 0, '沓', 1);
    expect(simTa.sides[0].doubleNextDeploy).toBe(true);
    deployWord(simTa, 0, '圭', 1);
    expect(simTa.sides[0].doubleNextDeploy).toBe(false);
    expect(simTa.getActiveUnits().filter((u) => u.wordId === '圭')).toHaveLength(2);

    // 旺 frenzy + 沐 cleanse & heal + 休 camp regen + 明 crit totem
    const simBuff = createManualSim(123);
    const ally = simBuff.spawnUnitDirect('垚', 0, 1, 1.5)!;
    ally.hp = 300;
    ally.stunMs = 2000;
    ally.burnMs = 3000;
    ally.slowMs = 3000;
    deployWord(simBuff, 0, '旺', 1);
    expect(ally.frenzyMs).toBeGreaterThan(0);
    deployWord(simBuff, 0, '沐', 1);
    expect(ally.stunMs).toBe(0);
    expect(ally.burnMs).toBe(0);
    expect(ally.slowMs).toBe(0);
    expect(ally.hp).toBe(560);

    simBuff.spawnUnitDirect('休', 0, 1, 1.2);
    simBuff.spawnUnitDirect('明', 0, 0, 0.7);
    simBuff.skipPrepAndStartCombat();
    for (let t = 0; t < 12; t++) simBuff.step(100);
    expect(ally.hp).toBeGreaterThan(560);

    // 囚 seals & damages highest threat
    const simQiu = createManualSim(124);
    const threat = simQiu.spawnUnitDirect('坐', 1, 1, 3.0)!;
    deployWord(simQiu, 0, '囚', 1);
    expect(threat.stunMs).toBeGreaterThanOrEqual(5000);
    expect(threat.hp).toBeLessThan(threat.maxHp);

    // 召 resurrects dead ally (or falls back to 刀)
    const simZhao1 = createManualSim(125);
    const victim = simZhao1.spawnUnitDirect('圭', 0, 1, 2.0)!;
    victim.hp = 10;
    deployWord(simZhao1, 1, '焱', 1); // kills 圭 into graveyard
    expect(simZhao1.sides[0].graveyardCount).toBe(1);
    deployWord(simZhao1, 0, '召', 1);
    expect(simZhao1.getActiveUnits().some((u) => u.owner === 0 && u.wordId === '圭')).toBe(true);
    expect(simZhao1.getActiveUnits().some((u) => u.owner === 0 && u.wordId === '刀')).toBe(true);

    // 昭 executes low-HP target through shield
    const simZhao2 = createManualSim(126);
    const boss = simZhao2.spawnUnitDirect('垚', 1, 1, 2.5)!;
    boss.hp = 450; // after 380 dmg -> 70/800 = 8.75% <= 30% -> executed!
    boss.shield = 0;
    deployWord(simZhao2, 0, '昭', 1);
    expect(boss.active).toBe(false);
    expect(boss.hp).toBe(0);

    // 困 roots enemies in AoE & prevents movement
    const simKun = createManualSim(127);
    const mover = simKun.spawnUnitDirect('坐', 1, 1, 3.0)!;
    const startY = mover.y;
    deployWord(simKun, 0, '困', 1);
    expect(mover.rootMs).toBeGreaterThan(0);
    expect(mover.hp).toBeLessThan(mover.maxHp);
    simKun.skipPrepAndStartCombat();
    for (let t = 0; t < 10; t++) simKun.step(100);
    expect(mover.y).toBe(startY); // rooted: cannot advance!

    // 沼 applies independent poison DoT + slow (stacking with fire burnDps), and chips commander when board empty
    const simZhao3 = createManualSim(128);
    const poisoned = simZhao3.spawnUnitDirect('垚', 1, 1, 3.0)!;
    deployWord(simZhao3, 0, '沼', 1);
    expect(poisoned.poisonDps).toBe(75);
    expect(poisoned.slowRatio).toBeCloseTo(0.45, 2);
    expect(poisoned.slowMs).toBe(5000);

    const simEmptyZhao = createManualSim(129);
    const cmdHpBefore = simEmptyZhao.sides[1].commanderHp;
    deployWord(simEmptyZhao, 0, '沼', 1);
    expect(simEmptyZhao.sides[1].commanderHp).toBeLessThan(cmdHpBefore);
  });
});

describe('Gate 0 P0 fixes: side-isolated upgrades & staged arena defense', () => {
  it('applies side0Db upgrades only to side 0 without buffing side 1', () => {
    const upgradedDb: WordsDatabase = {
      ...db,
      roots: db.roots.map((w) => (w.id === '人' ? { ...w, hp: w.hp * 2, atk: w.atk * 2 } : w)),
      synthesized: db.synthesized,
    };
    const sim = new BattleSim(db, {
      seed: 505,
      side0Mode: 'MANUAL_PLAYER',
      side1Mode: 'MANUAL_PLAYER',
      side0Db: upgradedDb,
      side1Db: db,
    });
    const baseRen = db.roots.find((w) => w.id === '人')!;
    const allyRen = sim.spawnUnitDirect('人', 0, 1, 1.5)!;
    const enemyRen = sim.spawnUnitDirect('人', 1, 1, 3.5)!;

    expect(allyRen.maxHp).toBe(baseRen.hp * 2);
    expect(allyRen.atk).toBe(baseRen.atk * 2);
    expect(enemyRen.maxHp).toBe(baseRen.hp);
    expect(enemyRen.atk).toBe(baseRen.atk);
  });

  it('stages 30-ink friend arena defense across waves 1..3 and grants challenger bonus ink', () => {
    const sim = new BattleSim(db, {
      seed: 606,
      side0Mode: 'MANUAL_PLAYER',
      side1Mode: 'MANUAL_PLAYER',
      arenaDefenseUnits: [
        { w: '森', c: 1, y: 3.35 },
        { w: '晶', c: 0, y: 4.15 },
        { w: '品', c: 2, y: 4.15 },
      ],
      side0BonusStartingInk: 2,
      enableRescueFreeze: false,
    });
    expect(sim.sides[0].ink).toBe(db.boardSpec.startingInk + 2);
    // Wave 1 should stage up to 20 ink (2 T3 units), holding remaining T3 for Wave 2 (not all 30 ink at once)
    const w1Enemies = sim.getActiveUnits().filter((u) => u.owner === 1);
    expect(w1Enemies).toHaveLength(2);

    // Advance into Wave 2 prep -> remaining T3 joins
    sim.skipPrepAndStartCombat();
    for (let i = 0; i < 125 && sim.currentWave === 1; i++) sim.step(100);
    expect(sim.currentWave).toBe(2);
    expect(sim.getActiveUnits().filter((u) => u.owner === 1).length).toBeGreaterThanOrEqual(3);
  });

  it('expands full 7-slot bench on 1-HP rescue so divine T3 is never lost, and emits actual spell hit col', () => {
    const sim = createManualSim(707, true);
    sim.expandBenchViaAd(0, 7, 0);
    sim.sides[0].bench = ['人', '木', '火', '水', '土', '刀', '口'];
    sim.skipPrepAndStartCombat();
    sim.sides[0].commanderHp = 20;
    deployWord(sim, 1, '焱', 1);
    expect(sim.phase).toBe(MatchPhase.RESCUE_FREEZE);

    const divine = sim.triggerPaperweightRescue(0);
    expect(sim.sides[0].benchCapacity).toBe(8);
    expect(sim.sides[0].bench).toContain(divine);

    // Manual player casting 炎 on col 0 where an enemy stands should burn col 0 and emit col 0
    const simBurn = createManualSim(708, false);
    const leftEnemy = simBurn.spawnUnitDirect('垚', 1, 0, 3.0)!;
    const rightEnemy1 = simBurn.spawnUnitDirect('人', 1, 2, 3.0)!;
    const rightEnemy2 = simBurn.spawnUnitDirect('人', 1, 2, 3.3)!;
    const evs = deployWord(simBurn, 0, '炎', 0);
    const spellEv = evs.find((e) => e.type === SimEventType.SPELL_CAST && e.wordId === '炎');
    expect(spellEv?.col).toBe(0);
    expect(leftEnemy.burnMs).toBeGreaterThan(0);
    expect(rightEnemy1.burnMs).toBe(0);
    expect(rightEnemy2.burnMs).toBe(0);
  });

  it('Audit fixes: 焚 avoids empty-wood whiff, DoT/frenzy clear on expiry, siege hits base, AI holds spells in prep, and Overtime triggers 1-HP rescue', () => {
    // 1. 焚 with distant ally wood on col 0 must NOT whiff when player aims at enemy on col 2
    const simFenFix = createManualSim(801, false);
    const farWood = simFenFix.spawnUnitDirect('木', 0, 0, 1.85)!;
    const targetEnemy = simFenFix.spawnUnitDirect('垚', 1, 2, 3.75)!;
    deployWord(simFenFix, 0, '焚', 2, 3.75);
    expect(targetEnemy.hp).toBe(targetEnemy.maxHp - 590);
    expect(farWood.active).toBe(true);

    // 2. Poison & Fire stack independently and reset magnitude to 0 upon expiry/dispel
    const simStatus = createManualSim(802, false);
    const dummy = simStatus.spawnUnitDirect('垚', 1, 1, 3.0)!;
    deployWord(simStatus, 0, '沼', 1, 3.0);
    deployWord(simStatus, 0, '炎', 1);
    expect(dummy.poisonDps).toBe(75);
    expect(dummy.burnDps).toBe(60);
    simStatus.skipPrepAndStartCombat();
    for (let i = 0; i < 55; i++) simStatus.step(100);
    expect(dummy.poisonMs).toBe(0);
    expect(dummy.poisonDps).toBe(0);
    expect(dummy.burnMs).toBe(0);
    expect(dummy.burnDps).toBe(0);
    // Subsequent Tier-1 火 must only apply 18 DPS, not inherit 75 DPS
    deployWord(simStatus, 0, '火', 1);
    expect(dummy.burnDps).toBe(18);

    // 3. Siege catapult 吐 hits enemy commander when within range and unobstructed
    const simSiege = createManualSim(803, false);
    simSiege.spawnUnitDirect('吐', 0, 1, 2.35);
    simSiege.skipPrepAndStartCombat();
    for (let i = 0; i < 40; i++) simSiege.step(100);
    expect(simSiege.sides[1].commanderHp).toBeLessThan(simSiege.sides[1].maxCommanderHp);

    // 4. AI does not waste spells at t=0ms of Wave 1 PREP
    const simAiPrep = new BattleSim(db, {
      seed: 804,
      side0Mode: 'MANUAL_PLAYER',
      side1Mode: 'NORMAL_AI',
      enableRescueFreeze: false,
    });
    let prepSpellCount = 0;
    simAiPrep.drainEvents((ev) => {
      if (ev.type === SimEventType.SPELL_CAST && ev.side === 1) prepSpellCount++;
    });
    expect(prepSpellCount).toBe(0);

    // 5. Wave 5 end enters Overtime Sudden Death and triggers 1-HP RESCUE_FREEZE instead of bypassing rescue
    const simOt = createManualSim(805, true);
    simOt.sides[0].commanderHp = 600;
    simOt.sides[1].commanderHp = 900;
    let sawRescueInOvertime = false;
    for (let step = 0; step < 1500 && simOt.phase !== MatchPhase.FINISHED; step++) {
      if (simOt.phase === MatchPhase.PREP) {
        simOt.skipPrepAndStartCombat();
      } else if (simOt.phase === MatchPhase.RESCUE_FREEZE) {
        sawRescueInOvertime = true;
        expect(simOt.isOvertime).toBe(true);
        expect(simOt.sides[0].commanderHp).toBe(1);
        simOt.declineRescue(0);
        break;
      } else {
        simOt.step(100);
      }
      simOt.drainEvents(() => {});
    }
    expect(sawRescueInOvertime).toBe(true);
  });

  it('Omni Ink ★ supports full branching selection and enforces per-match limit', () => {
    const sim = createManualSim(806, false);
    expect(sim.grantOmniInk(0)).toBeGreaterThanOrEqual(0);
    expect(sim.grantOmniInk(0)).toBeGreaterThanOrEqual(0);
    expect(sim.grantOmniInk(0)).toBe(-1); // capped at MAX_OMNI_PER_MATCH = 2

    sim.sides[0].bench = ['林', OMNI_WORD_ID];
    expect(sim.synth.getOmniMergeCandidates('林')).toEqual(expect.arrayContaining(['焚', '森']));
    expect(sim.mergeBenchSlots(0, 1, 0, '森')).toBe('森');
    expect(sim.sides[0].bench).toEqual(['森']);
  });
});
