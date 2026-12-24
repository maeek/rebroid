import { expect, it } from 'vitest'
import { previewCatalog } from '../preview-data'
import { memoryMbOf, sizeLimits, sizeText, sizeValue } from './workspace-draft'

const [browser, desktop] = previewCatalog.images
const untouched = { memoryGib: null, cpus: null }

it('follows the image until a size is typed', () => {
  const limits = sizeLimits(previewCatalog)
  expect(sizeText(untouched, browser, limits)).toEqual({ memoryGib: '2', cpus: '1' })
  expect(sizeText(untouched, desktop, limits)).toEqual({ memoryGib: '4', cpus: '2' })
  expect(sizeText({ memoryGib: '3', cpus: null }, desktop, limits)).toEqual({ memoryGib: '3', cpus: '2' })
})

it('offers no more than the account may use', () => {
  const limits = sizeLimits({ limits: { maxOpen: 1, maxCpus: 1, maxMemoryMb: 1536 } })
  expect(limits).toEqual({ memoryGib: { min: 0.5, max: 1.5 }, cpus: { min: 0.5, max: 1 } })
  expect(sizeText(untouched, desktop, limits)).toEqual({ memoryGib: '1.5', cpus: '1' })
})

it('reads only numbers inside the range', () => {
  const range = { min: 0.5, max: 8 }
  expect(['0.5', '8', '2.25'].map(text => sizeValue(text, range))).toEqual([0.5, 8, 2.25])
  expect(['', ' ', 'two', '0', '9'].map(text => sizeValue(text, range))).toEqual([null, null, null, null, null])
  expect(memoryMbOf(1.5)).toBe(1536)
})
