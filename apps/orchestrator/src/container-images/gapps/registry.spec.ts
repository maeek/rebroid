import { it, expect } from 'vitest';
import { androidGeneric } from './android-generic';
import { mindTheGapps } from './mind-the-gapps';
import { gappsBuilderFor, registerBuilders } from './registry';

it('requires exactly one builder for each supported version', () => {
  expect(() => registerBuilders([mindTheGapps])).toThrow(
    'Missing builder for Android 16',
  );
  expect(() =>
    registerBuilders([
      androidGeneric,
      mindTheGapps,
      { ...androidGeneric, id: 'other' },
    ]),
  ).toThrow('Duplicate builder for Android 16');
  expect(() =>
    registerBuilders([mindTheGapps, androidGeneric, androidGeneric]),
  ).toThrow('Duplicate builder:');
  expect(
    ['13', '14', '15'].map((v) => gappsBuilderFor(v).preset.workflow.builderId),
  ).toEqual(Array(3).fill(mindTheGapps.id));
});
