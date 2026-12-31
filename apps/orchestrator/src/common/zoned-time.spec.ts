import { it, expect } from 'vitest';
import { zonedTime } from './zoned-time';

it.each([
  ['2026-01-10T12:00:00', 'Europe/Warsaw', '2026-01-10T11:00:00.000Z'],
  ['2026-07-10T12:00:00.250000', 'Europe/Warsaw', '2026-07-10T10:00:00.250Z'],
  ['2026-03-29T03:30:00', 'Europe/Warsaw', '2026-03-29T01:30:00.000Z'],
  ['2026-01-10T00:30:00', 'Asia/Kolkata', '2026-01-09T19:00:00.000Z'],
  ['2026-01-10T12:00:00', 'Etc/UTC', '2026-01-10T12:00:00.000Z'],
])('reads %s in %s', (local, timeZone, expected) => {
  expect(zonedTime(local, timeZone)?.toISOString()).toBe(expected);
});

it.each([
  ['yesterday', 'Etc/UTC'],
  ['2026-01-10T12:00:00', 'Nowhere/Land'],
])('is nothing for %s in %s', (local, timeZone) => {
  expect(zonedTime(local, timeZone)).toBeNull();
});
