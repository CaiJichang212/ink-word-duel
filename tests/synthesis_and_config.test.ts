import { describe, it, expect } from 'vitest';
import {
  SynthesisEngine,
  OMNI_WORD_ID,
  WordConfig,
  WordsDatabase,
} from '../assets/scripts/core/BattleSim';
import rawDb from '../assets/main_bundle/configs/words.json';

const db = rawDb as unknown as WordsDatabase;

function buildWordMap(): Map<string, WordConfig> {
  const map = new Map<string, WordConfig>();
  for (const w of db.roots) map.set(w.id, w);
  for (const w of db.synthesized) map.set(w.id, w);
  return map;
}

describe('words.json schema & 30-word catalog integrity', () => {
  it('contains 10 mother roots, 30 synthesized words, and 30 1:1 recipes including 困 and 沼', () => {
    expect(db.roots).toHaveLength(10);
    expect(db.synthesized).toHaveLength(30);
    expect(db.recipes).toHaveLength(30);

    const synthIds = new Set(db.synthesized.map((w) => w.id));
    expect(synthIds.has('困')).toBe(true);
    expect(synthIds.has('沼')).toBe(true);

    const wordMap = buildWordMap();
    expect(wordMap.size).toBe(40);

    const recipeResults = new Set<string>();
    for (const r of db.recipes) {
      expect(wordMap.has(r.partA), `missing partA ${r.partA}`).toBe(true);
      expect(wordMap.has(r.partB), `missing partB ${r.partB}`).toBe(true);
      expect(synthIds.has(r.resultId), `missing resultId ${r.resultId}`).toBe(true);
      recipeResults.add(r.resultId);
    }
    expect(recipeResults.size).toBe(30);

    for (const w of db.synthesized) {
      expect(w.decomposeInto).not.toBeNull();
      const [a, b] = w.decomposeInto!;
      expect(wordMap.has(a)).toBe(true);
      expect(wordMap.has(b)).toBe(true);
    }
  });
});

describe('SynthesisEngine 1+1 merge & ★ Omni Ink wildcard', () => {
  const wordMap = buildWordMap();
  const synth = new SynthesisEngine(db.recipes, wordMap);

  it('resolves all 30 recipes symmetrically in both orders', () => {
    for (const r of db.recipes) {
      expect(synth.tryMerge(r.partA, r.partB)).toBe(r.resultId);
      expect(synth.tryMerge(r.partB, r.partA)).toBe(r.resultId);
    }
  });

  it('returns null for invalid pairs and ★ + ★', () => {
    expect(synth.tryMerge('火', '月')).toBeNull();
    expect(synth.tryMerge('焱', '焚')).toBeNull();
    expect(synth.tryMerge(OMNI_WORD_ID, OMNI_WORD_ID)).toBeNull();
  });

  it('provides accurate highlight previews for held words', () => {
    const firePreviews = synth.getHighlightPreviews('火');
    expect(firePreviews.get('火')).toBe('炎');
    expect(firePreviews.get('炎')).toBe('焱');
    expect(firePreviews.get('林')).toBe('焚');
    expect(firePreviews.get('土')).toBe('灶');

    const woodPreviews = synth.getHighlightPreviews('木');
    expect(woodPreviews.get('口')).toBe('困');
    expect(woodPreviews.get('木')).toBe('林');
    expect(woodPreviews.get('林')).toBe('森');

    const zhaoPreviews = synth.getHighlightPreviews('召');
    expect(zhaoPreviews.get('日')).toBe('昭');
    expect(zhaoPreviews.get('水')).toBe('沼');
  });

  it('restricts ★ Omni Ink to substituting a Tier-1 mother root (no Tier 1 -> Tier 3 skipping)', () => {
    for (const root of db.roots) {
      const merged = synth.tryMerge(root.id, OMNI_WORD_ID);
      expect(merged, `root ${root.id} + ★ should merge`).not.toBeNull();
      expect(synth.tryMerge(OMNI_WORD_ID, root.id)).toBe(merged);
      const resCfg = wordMap.get(merged!);
      expect(resCfg?.tier, `root ${root.id} + ★ must produce Tier 2, got ${merged}`).toBe(2);
    }

    // Tier 2 words with Tier 3 evolutions should upgrade cleanly with ★
    expect(synth.tryMerge('林', OMNI_WORD_ID)).toBe('焚');
    expect(synth.tryMerge('炎', OMNI_WORD_ID)).toBe('焱');
    expect(synth.tryMerge('昌', OMNI_WORD_ID)).toBe('晶');
    expect(synth.tryMerge('圭', OMNI_WORD_ID)).toBe('垚');
    expect(synth.tryMerge('吕', OMNI_WORD_ID)).toBe('品');
    expect(['众', '坐']).toContain(synth.tryMerge('从', OMNI_WORD_ID));
    expect(['昭', '沼']).toContain(synth.tryMerge('召', OMNI_WORD_ID));

    // Full branch reachability: all 30 synthesized words can be produced via ★ candidate selection
    const allReachable = new Set<string>();
    for (const w of [...db.roots, ...db.synthesized]) {
      for (const cand of synth.getOmniMergeCandidates(w.id)) {
        allReachable.add(cand);
      }
    }
    expect(allReachable.size).toBe(db.synthesized.length);
  });
});
