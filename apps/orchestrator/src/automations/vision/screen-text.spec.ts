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

  it('points at the text and not at the middle of a longer line', () => {
    const [found] = findScreenText(
      [line('File Edit View', 0, 0, 1)],
      'File',
      'contains',
    );
    expect(found.x).toBeCloseTo(2 / 14);
    expect(found).toMatchObject({ y: 0.05, line: 'File Edit View' });
  });

  it('takes only a whole line when asked for exact text', () => {
    const lines = [line('Save as', 0, 0), line('Save', 0, 0.5)];
    expect(findScreenText(lines, 'Save', 'exact')).toMatchObject([
      { line: 'Save' },
    ]);
  });

  it('gives the matches from the top left on', () => {
    const lines = [
      line('OK', 0.5, 0.8),
      line('OK', 0.6, 0.1),
      line('OK', 0.1, 0.1),
    ];
    expect(
      findScreenText(lines, 'OK', 'contains').map(({ x, y }) => [
        x.toFixed(2),
        y.toFixed(2),
      ]),
    ).toEqual([
      ['0.20', '0.15'],
      ['0.70', '0.15'],
      ['0.60', '0.85'],
    ]);
  });

  it('finds nothing in detections without text', () => {
    const { text: _text, ...untold } = line('OK', 0, 0);
    expect(
      findScreenText([untold as VisionDetection], 'OK', 'contains'),
    ).toEqual([]);
  });
});
