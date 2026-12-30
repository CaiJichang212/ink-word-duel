import { describe, it, expect } from 'vitest';
import { loadWordsDatabase, runMonteCarloSuite } from '../tools/monte_carlo_sim';

describe('Monte Carlo balance & funnel regression', () => {
  it('maintains side symmetry, Stage 1 onboarding win rate, and zero balance alarms across 10,000 games', () => {
    const db = loadWordsDatabase();
    const report = runMonteCarloSuite(db, {
      games: 10000,
      funnelGames: 1000,
      seed: 2027,
      includeExpansion: false,
    });

    const side0Rate = report.side0Wins / report.games;
    expect(side0Rate).toBeGreaterThanOrEqual(0.45);
    expect(side0Rate).toBeLessThanOrEqual(0.55);

    expect(report.stage1WinRate).toBeGreaterThanOrEqual(0.8);
    expect(report.stage3AdIntentRate).toBeGreaterThanOrEqual(0.45);
    expect(report.alarms, `Unexpected alarms:\n${report.alarms.join('\n')}`).toHaveLength(0);
  }, 20000);
});
