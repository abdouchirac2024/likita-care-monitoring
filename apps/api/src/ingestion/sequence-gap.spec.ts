import { describe, expect, it } from 'vitest';
import { detectGap } from './sequence-gap.js';

describe('detectGap', () => {
  it('reports nothing for the first message of a monitor', () => {
    expect(detectGap(null, 1)).toBeNull();
    expect(detectGap(null, 9_999)).toBeNull();
  });

  it('reports nothing when messages follow each other', () => {
    expect(detectGap(41, 42)).toBeNull();
  });

  it('reports the exact range of what was never delivered', () => {
    expect(detectGap(1_089, 1_100)).toEqual({
      fromSequence: 1_090,
      toSequence: 1_099,
      missingCount: 10,
    });
  });

  it('reports a single missing message', () => {
    expect(detectGap(7, 9)).toEqual({ fromSequence: 8, toSequence: 8, missingCount: 1 });
  });

  it('reports nothing for a redelivery', () => {
    // At-least-once delivery repeats messages; that is not a gap.
    expect(detectGap(500, 500)).toBeNull();
    expect(detectGap(500, 499)).toBeNull();
  });

  it('reports nothing when the simulator restarts and sequence goes back to 1', () => {
    // Documented simulator behaviour: treating it as a gap would invent 5 000 lost messages.
    expect(detectGap(5_000, 1)).toBeNull();
  });
});
