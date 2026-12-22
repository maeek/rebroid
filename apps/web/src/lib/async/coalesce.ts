/**
 * Merges bursts of work: the first call runs `task` at once, and calls that arrive while it runs or within `gapMs` of
 * its start run it once more afterwards. One run at a time, and the last call always has a run that started after it.
 */
export const coalesce = (task: () => Promise<void> | void, gapMs: number) => {
  let busy = false
  let again = false
  let canceled = false
  let timer: ReturnType<typeof setTimeout> | undefined

  const run = async () => {
    busy = true
    again = false
    const gap = new Promise<void>(resolve => {
      timer = setTimeout(resolve, gapMs)
    })
    // A failed run counts like any other; whoever needs its outcome handles it in the task.
    await Promise.allSettled([new Promise<void>(resolve => resolve(task())), gap])
    busy = false
    if (again && !canceled) void run()
  }

  return {
    trigger: () => {
      if (canceled) return
      if (busy) again = true
      else void run()
    },
    /** Ends it for good. A run that has started still finishes. */
    cancel: () => {
      canceled = true
      clearTimeout(timer)
    }
  }
}
