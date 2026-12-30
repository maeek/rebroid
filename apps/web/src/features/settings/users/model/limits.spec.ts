import { describe, expect, it } from 'vitest'
import { defaultUserQuota } from '@/shared/permissions/permissions'
import { limitProblems, startingLimit, toLimitDraft, toQuotas } from './limits'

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

  it('starts from the saved limit, or from that of the default group', () => {
    expect(startingLimit('maxOpenApps', saved)).toBe('3')
    expect(startingLimit('maxCpuCpus', saved)).toBe(String(defaultUserQuota.maxCpuCpus))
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

  it('takes no more than the host has, and leaves a saved limit alone', () => {
    const bounds = { maxMemoryMb: 2048, maxCpuCpus: 4, hostMemoryBytes: 2 * 1024 ** 3, hostCpuCores: 4 }
    const draft = toLimitDraft(saved)
    expect(limitProblems(draft, saved, bounds)).toEqual([])
    expect(limitProblems({ ...draft, maxMemoryMb: '3' }, saved, bounds)).toEqual(['maxMemoryMb'])
    expect(limitProblems({ ...draft, maxMemoryMb: '2' }, saved, bounds)).toEqual([])
  })
})
