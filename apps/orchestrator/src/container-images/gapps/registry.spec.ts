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

it.each(['queued', 'complete', 'has spaces', 'patch', ''])(
  'rejects invalid or duplicate phase %j',
  (id) => {
    const plan = androidGeneric.plan('16');
    const step = { ...plan.steps[0]!, id: 'patch' };
    expect(() =>
      registerBuilders([
        mindTheGapps,
        {
          ...androidGeneric,
          plan: () => ({ ...plan, steps: [step, { ...step, id }] }),
        },
      ]),
    ).toThrow('Invalid or duplicate build step');
  },
);

it('exposes precisely the registered operations between the lifecycle steps', () => {
  const { steps, preset } = gappsBuilderFor('16');
  expect(preset.workflow.steps.map((step) => step.id)).toEqual([
    'queued',
    ...steps.map((step) => step.id),
    'complete',
  ]);
  expect(preset.workflow.steps.every((step) => !('run' in step))).toBe(true);
  expect(
    preset.workflow.steps
      .filter((step) => step.cacheable)
      .map((step) => step.id),
  ).toEqual(['assembling_package']);
});
