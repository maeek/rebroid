import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderWithLocale } from '@/test/i18n'
import { AppConfigurationSummary } from './app-resource-home'
import { previewApp } from './app-resource-preview-data'

describe('AppConfigurationSummary limits', () => {
  it('counts CPU cores and groups memory in English', () => {
    render(<AppConfigurationSummary app={{ ...previewApp, cpuLimitCpus: 1, memoryLimitMb: 8192 }} />)
    expect(screen.getByText('1 core')).toBeVisible()
    expect(screen.getByText('8,192 MB')).toBeVisible()
  })

  it.each([
    [2, '2 rdzenie'],
    [5, '5 rdzeni'],
    [1.5, '1,5 rdzenia']
  ])('uses the Polish plural form for %s cores', (cores, label) => {
    renderWithLocale(<AppConfigurationSummary app={{ ...previewApp, cpuLimitCpus: cores }} />, 'pl')
    expect(screen.getByText(label)).toBeVisible()
    expect(screen.getByText('Limit CPU')).toBeVisible()
  })
})
