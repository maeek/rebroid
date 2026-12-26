import { describe, expect, it } from 'vitest'
import { pagePath } from '@/shared/navigation/path'
import { isRecentAppVisible } from './protected-navigation-config'

describe('recent machines', () => {
  const flags =
    (...on: string[]) =>
    (feature: string) =>
      on.includes(feature)
  it('hides recent virtual machines while the flag is off', () => {
    expect(isRecentAppVisible({ vm: {} }, flags())).toBe(false)
    expect(isRecentAppVisible({ vm: {} }, flags('feature.virtual-machines'))).toBe(true)
    expect(isRecentAppVisible({ workspace: {} }, flags('feature.virtual-machines'))).toBe(false)
    expect(isRecentAppVisible({ workspace: {} }, flags('feature.container-workspaces'))).toBe(true)
    expect(isRecentAppVisible({ remote: {} }, flags('feature.virtual-machines'))).toBe(false)
    expect(isRecentAppVisible({ remote: {} }, flags('feature.remote-desktops'))).toBe(true)
  })
  it('keeps the external device rule and plain machines', () => {
    expect(isRecentAppVisible({}, flags())).toBe(true)
    expect(isRecentAppVisible({ connectionHref: pagePath('/machines') }, flags())).toBe(false)
    expect(isRecentAppVisible({ connectionHref: pagePath('/machines') }, flags('feature.external-devices'))).toBe(true)
  })
})
