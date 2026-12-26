/** How far the clocks of a time zone are ahead of UTC at a moment, in milliseconds. */
const offsetAt = (time: number, timeZone: string) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    })
      .formatToParts(time)
      .map(({ type, value }) => [type, Number(value)]),
  );
  const { year, month, day, hour, minute, second } = parts;
  return (
    Date.UTC(year, month - 1, day, hour, minute, second) -
    Math.floor(time / 1_000) * 1_000
  );
};

/**
 * The moment that a wall clock of the time zone showed as `local`, which is ISO
 * 8601 without a zone. Null when either cannot be read.
 */
export const zonedTime = (local: string, timeZone: string): Date | null => {
  const asUtc = Date.parse(`${local}Z`);
  if (Number.isNaN(asUtc)) return null;
  try {
    // Twice, for a time near a change of the clocks.
    const near = asUtc - offsetAt(asUtc, timeZone);
    return new Date(asUtc - offsetAt(near, timeZone));
  } catch {
    // Not a time zone.
    return null;
  }
};
