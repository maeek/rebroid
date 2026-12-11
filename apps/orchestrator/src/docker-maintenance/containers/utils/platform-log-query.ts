import { BadRequestException } from '@nestjs/common';

const maxPlatformLogWindowSeconds = 30 * 24 * 60 * 60;

/** Parses the `tail` query; an absent or empty value keeps the default. */
export const parsePlatformLogTail = (value?: string) => {
  if (!value) return undefined;
  const tail = Number(value);
  if (!Number.isSafeInteger(tail) || tail < 1) {
    throw new BadRequestException(
      'The log tail must be a positive whole number.',
    );
  }
  return tail;
};

/** Parses the `sinceSeconds` query: a window of up to 30 days. */
export const parsePlatformLogWindow = (value?: string) => {
  if (!value) return undefined;
  const sinceSeconds = Number(value);
  if (
    !Number.isSafeInteger(sinceSeconds) ||
    sinceSeconds < 1 ||
    sinceSeconds > maxPlatformLogWindowSeconds
  ) {
    throw new BadRequestException(
      'The log window must be a whole number of seconds up to 30 days.',
    );
  }
  return sinceSeconds;
};
