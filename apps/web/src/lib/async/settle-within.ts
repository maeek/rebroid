/** Waiting longer than this for first-paint data costs more than the layout shift it avoids. */
export const firstPaintBudgetMs = 1500

/** For what the page reads again by itself. A page change that takes longer than this shows a placeholder. */
export const polledBudgetMs = 300

/**
 * Resolves with the promise's value if it settles within `ms`, otherwise with `undefined`. The promise keeps running,
 * so a caller can still hand it on. A rejection counts as no value.
 */
export const settleWithin = async <T>(promise: Promise<T>, ms: number): Promise<{ value: T } | undefined> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<undefined>(resolve => {
    timer = setTimeout(() => resolve(undefined), ms)
  })
  try {
    return await Promise.race([promise.then(value => ({ value })), late])
  } catch {
    return undefined
  } finally {
    clearTimeout(timer)
  }
}
