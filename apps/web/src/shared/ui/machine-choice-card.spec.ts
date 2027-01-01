import { expect, it } from 'vitest'
import { firstChoices } from './machine-choice-card'

it('leaves no single choice behind a row of its own', () => {
  expect(firstChoices([1, 2, 3, 4], 4)).toEqual({ shown: [1, 2, 3, 4], more: 0 })
  expect(firstChoices([1, 2, 3, 4, 5], 4)).toEqual({ shown: [1, 2, 3], more: 2 })
})
