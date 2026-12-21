import { describe, expect, it } from 'vitest';
import { tileFor } from '../../src/player/storyboard';
import { shouldDowngrade } from '../../src/player/quality';
import { isPolite } from '../../src/state/call';

describe('tileFor', () => {
  it('maps the start and end of a movie to the first and last tile', () => {
    expect(tileFor(0, 1000)).toMatchObject({ index: 0, x: 0, y: 0 });
    expect(tileFor(1000, 1000)).toMatchObject({ index: 99, x: 100, y: 100 });
  });
  it('walks across columns before rows', () => {
    expect(tileFor(105, 1000)).toMatchObject({ index: 10, x: 0 });
    expect(tileFor(15, 1000).index).toBe(1);
  });
  it('clamps out-of-range positions', () => {
    expect(tileFor(-50, 1000).index).toBe(0);
    expect(tileFor(5000, 1000).index).toBe(99);
    expect(tileFor(10, 0).index).toBe(0);
  });
});

describe('shouldDowngrade', () => {
  it('needs two stalls within the window', () => {
    expect(shouldDowngrade([1000], 2000)).toBe(false);
    expect(shouldDowngrade([1000, 5000], 6000)).toBe(true);
    expect(shouldDowngrade([1000, 70000], 70500)).toBe(false);
  });
});

describe('isPolite', () => {
  it('gives exactly one side of each pair the polite role', () => {
    expect(isPolite('b', 'a')).toBe(true);
    expect(isPolite('a', 'b')).toBe(false);
  });
});
