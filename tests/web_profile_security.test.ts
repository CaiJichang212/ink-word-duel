import { describe, it, expect, beforeEach } from 'vitest';
import { WordsDatabase } from '../assets/scripts/core/BattleSim';
import rawDb from '../assets/main_bundle/configs/words.json';
import { WebProfileService } from '../web/src/profile';

const db = rawDb as unknown as WordsDatabase;

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(k: string): string | null {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.map.set(k, String(v));
  }
  removeItem(k: string): void {
    this.map.delete(k);
  }
  clear(): void {
    this.map.clear();
  }
}

describe('WebProfileService progression, milestone accuracy & Arena security validation', () => {
  beforeEach(() => {
    (globalThis as unknown as { localStorage: MemoryStorage }).localStorage = new MemoryStorage();
    (WebProfileService as unknown as { cached: null }).cached = null;
  });

  it('prevents ARENA_SELF_TEST and ARENA_CHALLENGE from skipping campaign stages while granting +75 jade on Arena win', () => {
    WebProfileService.markTutorialDone();
    expect(WebProfileService.getCurrentStage()).toBe(1);

    // Self-test arena must NOT advance stage or grant jade
    const selfRes = WebProfileService.recordMatchSettlement('ARENA_SELF_TEST', true, 1);
    expect(selfRes.earnedJade).toBe(0);
    expect(WebProfileService.getCurrentStage()).toBe(1);

    // Friend arena win grants 30 + 45 = 75 jade without advancing main campaign stage
    const friendRes = WebProfileService.recordMatchSettlement('ARENA_CHALLENGE', true, 10);
    expect(friendRes.earnedJade).toBe(75);
    expect(WebProfileService.getCurrentStage()).toBe(1);

    // Beginner 3-match rescue ad protection
    expect(WebProfileService.shouldEnableRescuePopup()).toBe(false);
    WebProfileService.recordMatchSettlement('CAMPAIGN', true, 1);
    expect(WebProfileService.getCurrentStage()).toBe(2);
    WebProfileService.recordMatchSettlement('CAMPAIGN', false, 2);
    expect(WebProfileService.shouldEnableRescuePopup()).toBe(true); // 3 formal matches completed
  });

  it('computes exact milestone unlock stages consistent with syncAndGetUnlockedSynthesized', () => {
    // First non-(炎/林) word in synthesized is 从 -> unlocks upon clearing Stage 3 (reaching Stage 4)
    expect(WebProfileService.getMilestoneUnlockStage(db, '从')).toBe(3);
    WebProfileService.setCurrentStage(3); // cleared 2 stages -> not yet
    expect(WebProfileService.syncAndGetUnlockedSynthesized(db).has('从')).toBe(false);
    WebProfileService.setCurrentStage(4); // cleared 3 stages -> unlocked!
    expect(WebProfileService.syncAndGetUnlockedSynthesized(db).has('从')).toBe(true);

    // 森 is index 4 in synthesized, after skipping 林 (index 3), it is the 4th milestone -> Stage 12
    expect(WebProfileService.getMilestoneUnlockStage(db, '森')).toBe(12);
    WebProfileService.setCurrentStage(13); // cleared 12 stages
    expect(WebProfileService.syncAndGetUnlockedSynthesized(db).has('森')).toBe(true);
  });

  it('validates incoming ?arena= payloads against >30 ink, >5 units, invalid spell units, and forged base-spawn Y', () => {
    // Legal 30-ink payload with forged y=0.2 gets safely clamped to enemy half >= 3.2
    const forgedY = JSON.stringify({
      v: 1,
      n: '黑客擂主超长名字截断测试',
      s: 9,
      u: [
        { w: '森', c: 1, y: 0.2 },
        { w: '晶', c: 0, y: 4.15 },
        { w: '品', c: 2, y: 4.15 },
      ],
    });
    const clean = WebProfileService.parseAndValidateArenaQuery(encodeURIComponent(forgedY), db);
    expect(clean).not.toBeNull();
    expect(clean!.n.length).toBeLessThanOrEqual(8);
    expect(clean!.u[0].y).toBeGreaterThanOrEqual(3.2);

    // Illegal 40-ink payload (4 Tier-3 units = 40 > 30) must be rejected
    const overInk = JSON.stringify({
      v: 1,
      n: '超费死阵',
      s: 5,
      u: [
        { w: '森', c: 1, y: 3.35 },
        { w: '晶', c: 0, y: 4.15 },
        { w: '品', c: 2, y: 4.15 },
        { w: '垚', c: 0, y: 3.35 },
      ],
    });
    expect(WebProfileService.parseAndValidateArenaQuery(overInk, db)).toBeNull();

    // Illegal spell unit (焱 spawnCount=0) must be rejected
    const spellPayload = JSON.stringify({
      v: 1,
      n: '法术非法阵',
      s: 3,
      u: [{ w: '焱', c: 1, y: 3.5 }],
    });
    expect(WebProfileService.parseAndValidateArenaQuery(spellPayload, db)).toBeNull();
  });
});
