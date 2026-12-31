import { describe, expect, it } from 'vitest'
import { limitProblems, toLimitDraft, toQuotas } from './limits'

const saved = { maxOpenApps: 3, maxSessionSeconds: 5400, maxMemoryMb: 4099, maxCpuCpus: null }

describe('limits', () => {
  it('shows limits in minutes and GiB', () => {
    expect(toLimitDraft(saved)).toEqual({
      maxOpenApps: '3',
      maxSessionSeconds: '90',
      maxMemoryMb: '4',
      maxCpuCpus: null
    })
  })

  it('keeps the exact value of a limit that nobody edited', () => {
    const draft = toLimitDraft(saved)
    expect(toQuotas(draft, saved)).toEqual(saved)
    expect(toQuotas({ ...draft, maxMemoryMb: '4.5', maxCpuCpus: '1.5' }, saved)).toEqual({
      ...saved,
      maxMemoryMb: 4608,
      maxCpuCpus: 1.5
    })
    expect(toQuotas({ ...draft, maxMemoryMb: null }, saved).maxMemoryMb).toBeNull()
  })

  it.each([
    ['', true],
    ['0', true],
    ['2.5', true],
    ['21', true],
    ['20', false]
  ])('reads %j open machines as a problem: %s', (maxOpenApps, problem) => {
    expect(limitProblems({ ...toLimitDraft(saved), maxOpenApps }, saved)).toEqual(problem ? ['maxOpenApps'] : [])
  })
})
