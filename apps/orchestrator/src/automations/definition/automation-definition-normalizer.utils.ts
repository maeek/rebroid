import { BadRequestException } from '@nestjs/common';
import { stableStepId } from '@rebroid/core/automation/definition-upgrade';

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

const maxDepth = 500;

/** Refuses what would exhaust the stack, such as YAML with an anchor inside itself. */
export const assertReadableDepth = (value: unknown, depth = 0) => {
  if (typeof value !== 'object' || value === null) return;
  if (depth > maxDepth)
    throw new BadRequestException(
      `The workflow has values more than ${maxDepth} levels deep.`,
    );
  for (const entry of Object.values(value))
    assertReadableDepth(entry, depth + 1);
};

export const normalizePositiveInteger = (value: unknown, label: string) => {
  if (!Number.isInteger(value) || typeof value !== 'number' || value < 1) {
    throw new BadRequestException(`${label} must be a positive integer.`);
  }
  return value;
};

export const normalizeWholeNumber = (value: unknown, label: string) =>
  value === 0 ? 0 : normalizePositiveInteger(value, label);

/** A label for people. It was ignored before steps had names, so no old one is refused. */
export const normalizeStepName = (value: unknown) =>
  typeof value === 'string' ? value.trim().slice(0, 120).trim() : '';
