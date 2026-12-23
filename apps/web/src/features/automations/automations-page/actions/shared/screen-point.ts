import { numberInputValue } from './input-values'
import type { RelativePoint } from './gesture-preview'

/** The point a step acts on, as fractions of the screen. Its middle when the step names none. */
export const screenPoint = (input: Record<string, unknown>): RelativePoint => ({
  x: numberInputValue(input, 'x', 0.5),
  y: numberInputValue(input, 'y', 0.5)
})

/** The point in percent, without the noise of binary fractions. */
export const pointPercent = ({ x, y }: RelativePoint) => ({
  x: Number((x * 100).toPrecision(12)),
  y: Number((y * 100).toPrecision(12))
})
