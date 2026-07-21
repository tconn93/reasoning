import { describe, expect, it } from 'vitest';
import { stem } from '../src/text/stem.js';
import { tokenize } from '../src/text/tokenize.js';

describe('stem', () => {
  it('conflates inflected variants', () => {
    expect(stem('networks')).toBe(stem('network'));
    expect(stem('running')).toBe(stem('runs'));
    expect(stem('relational')).toBe(stem('relate'));
    expect(stem('argued')).toBe(stem('arguing'));
  });

  it('keeps short words intact', () => {
    expect(stem('ai')).toBe('ai');
  });
});

describe('tokenize', () => {
  it('removes stopwords and stems concepts', () => {
    const result = tokenize('The networks are connecting the concepts.');
    const ids = result.sentences[0]!.concepts.map((c) => c.id);
    expect(ids).toEqual([stem('networks'), stem('connecting'), stem('concepts')]);
  });

  it('keeps the most frequent surface form as label', () => {
    const result = tokenize(
      'Networks matter. Networks grow. The network expands.',
    );
    expect(result.labels.get(stem('network'))).toBe('networks');
  });

  it('splits statements on blank lines and sentences on punctuation', () => {
    const result = tokenize('Alpha concept here.\n\nBeta concept there.');
    expect(result.sentences).toHaveLength(2);
    expect(result.sentences[0]!.statement).toBe(0);
    expect(result.sentences[1]!.statement).toBe(1);
  });

  it('merges frequent collocations into compound concepts', () => {
    const text = Array(5)
      .fill('Machine learning transforms industry.')
      .join(' ');
    const result = tokenize(text);
    const allIds = result.sentences.flatMap((s) => s.concepts.map((c) => c.id));
    const compound = stem('machine') + '_' + stem('learning');
    expect(allIds).toContain(compound);
    expect(result.labels.get(compound)).toBe('machine learning');
  });

  it('handles empty and punctuation-only input', () => {
    expect(tokenize('').sentences).toHaveLength(0);
    expect(tokenize('!!! ... ???').sentences).toHaveLength(0);
  });
});
