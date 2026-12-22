import { renamedSteps } from '@rebroid/core/automation/definition-upgrade'
import { renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { withIntl } from '@/test/intl-provider'
import { useCatalogLabel, useWorkflowStepLabel } from './catalog'

describe('useCatalogLabel', () => {
  it('translates a known workflow action into the active language', () => {
    const { result } = renderHook(() => useCatalogLabel(), { wrapper: withIntl('pl') })
    expect(result.current('action', 'android.launchPackage', 'Launch package')).toBe('Uruchom aplikację')
  })

  it('shows the English catalog label by default', () => {
    const { result } = renderHook(() => useCatalogLabel())
    expect(result.current('action', 'android.launchPackage', 'Launch package')).toBe('Launch app')
  })

  it('falls back to the backend label for an id without a message', () => {
    const { result } = renderHook(() => useCatalogLabel(), { wrapper: withIntl('pl') })
    expect(result.current('action', 'android.newCommand', 'New command')).toBe('New command')
    expect(result.current('action', 'android', 'Android')).toBe('Android')
    expect(result.current('operator', '', 'blank')).toBe('blank')
  })
})

describe('useWorkflowStepLabel', () => {
  it('names flow steps, catalog actions and unknown steps in the active language', () => {
    const { result } = renderHook(() => useWorkflowStepLabel(), { wrapper: withIntl('pl') })
    expect(result.current('flow.ref')).toBe('Wróć')
    expect(result.current('android.tapText')).toBe('Dotknij tekstu')
    expect(result.current('vendor.unknown')).toBe('Krok przepływu')
  })

  it('names every step that a finished run recorded under its old name', () => {
    const english = renderHook(() => useWorkflowStepLabel()).result.current
    const polish = renderHook(() => useWorkflowStepLabel(), { wrapper: withIntl('pl') }).result.current
    expect(english('artifact.saveScreenshot')).toBe('Capture screenshot')
    expect(polish('android.wait')).toBe('Czekaj określony czas')
    for (const [old, current] of renamedSteps) {
      expect(english(old)).not.toBe('Workflow step')
      expect(english(old)).toBe(english(current))
      expect(polish(old)).toBe(polish(current))
      expect(polish(old)).not.toBe(english(old))
    }
  })
})
