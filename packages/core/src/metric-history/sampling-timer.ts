/**
 * Runs `task` at every multiple of `everyMs` on the clock, plus `offsetMs`, until
 * the returned function is called. A run that takes longer skips the next one.
 */
export const startSampling = (
  everyMs: number,
  offsetMs: number,
  task: () => Promise<void>,
): (() => void) => {
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;
  const schedule = () => {
    if (stopped) return;
    const passed = (Date.now() - offsetMs) % everyMs;
    timer = setTimeout(() => void task().finally(schedule), everyMs - passed);
    timer.unref();
  };
  schedule();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
};
