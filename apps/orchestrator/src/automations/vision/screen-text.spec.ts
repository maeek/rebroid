import { describe, it, expect } from 'vitest';
import { findScreenText } from './screen-text';
import type { VisionDetection } from './vision-observation';

const line = (text: string, left: number, top: number, width = 0.2) =>
  ({
    text,
    confidence: 0.9,
    bounds: { left, top, width, height: 0.1 },
    center: { x: left + width / 2, y: top + 0.05 },
  }) as VisionDetection;

describe('findScreenText', () => {
  it('ignores case and doubled spaces', () => {
    expect(
      findScreenText([line('Sign  IN', 0, 0)], 'sign in', 'exact'),
    ).toHaveLength(1);
  });

  it('finds nothing in detections without text', () => {
    const { text: _text, ...untold } = line('OK', 0, 0);
    expect(
      findScreenText([untold as VisionDetection], 'OK', 'contains'),
    ).toEqual([]);
  });
});
