import { expect, it } from 'vitest'
import { wholeNumberBetween } from './whole-number'

it.each([
  ['1', 1],
  ['90', 90],
  [' 7 ', 7],
  ['0', null],
  ['91', null],
  ['1.5', null],
  ['', null],
  [' ', null],
  ['seven', null]
])('reads %j as %j', (typed, value) => expect(wholeNumberBetween(typed, 1, 90)).toBe(value))
