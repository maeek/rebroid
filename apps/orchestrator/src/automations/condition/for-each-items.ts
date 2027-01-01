import { BadRequestException } from '@nestjs/common';
import type { AutomationForEach } from '@rebroid/core/automation/definition';
import { isRecord } from '../../common/object-record';
import { evaluateConditionPredicate } from './automation-condition-predicates';
import { valueAtPath } from './value-refs';

/** The entries that a For each goes through. Too many fail before the first one, so that nothing is half done. */
export const forEachItems = (
  { where = [], skip = 0, limit }: Omit<AutomationForEach, 'items'>,
  items: readonly unknown[],
  maxIterations: number,
) => {
  const matching = items.filter((entry) =>
    where.every(({ key, operator, value }) =>
      evaluateConditionPredicate(
        operator,
        valueAtPath(isRecord(entry) ? entry : { item: entry }, key),
        value,
      ),
    ),
  );
  const chosen = matching.slice(
    skip,
    limit === undefined ? undefined : skip + limit,
  );
  if (chosen.length > maxIterations) {
    throw new BadRequestException(
      `The list has ${chosen.length} entries, more than the ${maxIterations} that this step allows. Nothing was done.`,
    );
  }
  return chosen;
};
