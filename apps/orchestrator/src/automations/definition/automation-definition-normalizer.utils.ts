import { BadRequestException } from '@nestjs/common';
import { stableStepId } from '@rebroid/core/automation/definition-upgrade';

const controlTypes = new Set(['condition', 'switch', 'repeat', 'ref']);

export const isControlStepType = (
  value: unknown,
): value is 'condition' | 'switch' | 'repeat' | 'ref' =>
  typeof value === 'string' && controlTypes.has(value);

export const normalizeStepId = (
  rawId: unknown,
  rawBase: unknown,
  index: number,
) => {
  const id =
    typeof rawId === 'string' && rawId.trim()
      ? rawId.trim()
      : stableStepId(typeof rawBase === 'string' ? rawBase : 'step', index);
  if (id.length > 120) {
    throw new BadRequestException(`Step id "${id}" is too long.`);
  }
  return id;
};

export const normalizePositiveInteger = (value: unknown, label: string) => {
  if (!Number.isInteger(value) || typeof value !== 'number' || value < 1) {
    throw new BadRequestException(`${label} must be a positive integer.`);
  }
  return value;
};
