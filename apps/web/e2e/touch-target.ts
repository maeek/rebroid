import type { Locator } from '@playwright/test'

/** The pointer hit area: the box plus any `::after` that extends it on touch screens. */
export const hitArea = (control: Locator) =>
  control.evaluate(element => {
    const box = element.getBoundingClientRect()
    const after = getComputedStyle(element, '::after')
    if (after.content === 'none' || after.position !== 'absolute') return { width: box.width, height: box.height }
    const inset = (value: string) => Math.min(0, Number.parseFloat(value) || 0)
    return {
      width: box.width - inset(after.left) - inset(after.right),
      height: box.height - inset(after.top) - inset(after.bottom)
    }
  })
