import { expect, it } from 'vitest';
import { forEachItems } from './for-each-items';

const backups = Array.from({ length: 10 }, (_, index) => ({
  name: `backup-${index}`,
  size: index,
}));

it('chooses by the conditions, then leaves out the first ones, then limits', () => {
  const chosen = forEachItems(
    {
      where: [{ key: 'size', operator: 'greaterThan', value: 2 }],
      skip: 2,
      limit: 3,
    },
    backups,
    5,
  );
  expect(chosen).toEqual(backups.slice(5, 8));
  expect(
    forEachItems(
      { where: [{ key: 'item', operator: 'equals', value: 'b' }] },
      ['a', 'b'],
      1,
    ),
  ).toEqual(['b']);
  // A plain value has no fields, so a condition on one must not test the value itself.
  expect(
    forEachItems(
      { where: [{ key: 'name', operator: 'equals', value: 'b' }] },
      ['b'],
      1,
    ),
  ).toEqual([]);
});

it('does nothing for more entries than allowed', () => {
  expect(() => forEachItems({ skip: 7 }, backups, 2)).toThrow(
    'The list has 3 entries, more than the 2',
  );
});
