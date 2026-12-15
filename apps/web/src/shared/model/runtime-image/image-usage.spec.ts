import { renderHook } from '@testing-library/react'
import { useTranslations } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { withIntl } from '@/test/intl-provider'
import { imageUsage, imageUsageSummary } from './image-usage'

const device = { id: 'app-1', name: 'Signal' }

const useUsageTranslations = () => useTranslations('platform.images')

const useUsageText = (locale: 'en' | 'pl') =>
  renderHook(useUsageTranslations, { wrapper: withIntl(locale) }).result.current

describe('imageUsage', () => {
  it('counts an image a device is configured to run as in use without a container', () => {
    expect(imageUsage({ containers: 0, applications: [device] })).toBe('in-use')
    expect(imageUsageSummary({ containers: 0, applications: [device] }, useUsageText('en'))).toBe('1 device')
  })

  it('reports containers, unknown counts and unused images', () => {
    const t = useUsageText('en')
    expect(imageUsageSummary({ containers: 2, applications: [device] }, t)).toBe('1 device · 2 containers')
    expect(imageUsageSummary({ containers: -1, applications: [] }, t)).toBe('Containers unknown')
    expect(imageUsage({ containers: -1, applications: [] })).toBe('unknown')
    expect(imageUsage({ containers: -1, applications: [device] })).toBe('in-use')
    expect(imageUsage({ containers: 0, applications: [] })).toBe('unused')
    expect(imageUsageSummary({ containers: 0, applications: [] }, t)).toBe('Not in use')
  })

  it('uses the Polish plural forms', () => {
    const t = useUsageText('pl')
    const devices = [device, device, device, device, device]
    expect(imageUsageSummary({ containers: 2, applications: [device, device] }, t)).toBe('2 urządzenia · 2 kontenery')
    expect(imageUsageSummary({ containers: 5, applications: devices }, t)).toBe('5 urządzeń · 5 kontenerów')
    expect(imageUsageSummary({ containers: 0, applications: [] }, t)).toBe('Nieużywany')
  })
})
