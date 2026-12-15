import { describe, expect, it } from 'vitest'
import { imageUsage, imageUsageSummary } from './image-usage'

const device = { id: 'app-1', name: 'Signal' }

describe('imageUsage', () => {
  it('counts an image a device is configured to run as in use without a container', () => {
    expect(imageUsage({ containers: 0, applications: [device] })).toBe('in-use')
    expect(imageUsageSummary({ containers: 0, applications: [device] })).toBe('1 device')
  })

  it('reports containers, unknown counts and unused images', () => {
    expect(imageUsageSummary({ containers: 2, applications: [device] })).toBe('1 device · 2 containers')
    expect(imageUsage({ containers: -1, applications: [] })).toBe('unknown')
    expect(imageUsage({ containers: -1, applications: [device] })).toBe('in-use')
    expect(imageUsage({ containers: 0, applications: [] })).toBe('unused')
    expect(imageUsageSummary({ containers: 0, applications: [] })).toBe('Not in use')
  })
})
