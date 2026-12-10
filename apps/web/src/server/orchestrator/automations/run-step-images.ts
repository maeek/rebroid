import type { AutomationRun } from '@/shared/contracts/automation'

const inlineImage = /^data:image\/[a-z0-9.+-]+;base64,/i

const withoutInlineImages = (value: unknown): unknown => {
  if (typeof value === 'string') return inlineImage.test(value) ? null : value
  if (Array.isArray(value)) return value.map(withoutInlineImages)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, withoutInlineImages(item)]))
  }
  return value
}

/**
 * Step outputs can hold full screenshots. No web view shows them, and a live
 * run is read again after every step, so they are dropped before the run
 * reaches a page.
 */
export const withoutStepImages = (run: AutomationRun): AutomationRun => ({
  ...run,
  stepResults: run.stepResults.map(step =>
    step.output ? { ...step, output: withoutInlineImages(step.output) as Record<string, unknown> } : step
  )
})
