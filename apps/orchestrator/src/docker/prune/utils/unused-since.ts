const dayMs = 86_400_000;

/** Time of an engine, or null for the year 1 that Go writes for none. */
export const engineTime = (value: string | number | null | undefined) => {
  if (!value) return null;
  const time = new Date(typeof value === 'number' ? value * 1_000 : value);
  return time.getTime() > 0 ? time : null;
};

export const latestOf = (...times: (Date | null)[]) =>
  times.reduce(
    (latest, time) => (time && (!latest || time > latest) ? time : latest),
    null,
  );

/** What has no known time is only old enough when no age is asked for. */
export const isOlderThan = (since: Date | null, days: number, now: number) =>
  days === 0 || (since !== null && now - since.getTime() >= days * dayMs);
