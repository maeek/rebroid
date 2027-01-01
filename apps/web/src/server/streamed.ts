import 'server-only'
import type { Streamed } from '@/shared/model/streamed'

/** Costs a navigation nothing, because React shows a page no sooner than 300ms after its loading state. */
const defaultBudgetMs = 100

/**
 * Waits a moment for a read, so that a quick one is in the first HTML, and hands a slow one on to the browser. A read
 * that fails in that time fails the page. Reads that move each other on the page may take a little longer. Check the rights and whether the resource exists before this: once a page
 * has started, it can no longer answer with a redirect or a 404.
 */
export const streamed = async <T>(read: Promise<T>, budgetMs = defaultBudgetMs): Promise<Streamed<T>> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<Streamed<T>>(resolve => {
    timer = setTimeout(() => resolve({ pending: read }), budgetMs)
  })
  try {
    return await Promise.race([read.then(value => ({ value })), late])
  } finally {
    clearTimeout(timer)
  }
}
