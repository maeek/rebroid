import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderWithLocale } from '@/test/i18n'
import { AppNetworkPolicyEditorFields } from './app-network-policy-editor-section'

const destinations = (count: number) => Array.from({ length: count }, (_, index) => `10.0.${index}.0/24`).join('\n')

const editor = (count: number) => (
  <AppNetworkPolicyEditorFields
    mode='approved'
    onModeChange={vi.fn()}
    destinations={destinations(count)}
    onDestinationsChange={vi.fn()}
    canUseInternet
  />
)

describe('Network access destination count', () => {
  it('counts destinations in English', () => {
    render(editor(1))
    expect(screen.getByText('1 destination')).toBeInTheDocument()
  })

  it.each([
    [1, '1 miejsce docelowe'],
    [3, '3 miejsca docelowe'],
    [5, '5 miejsc docelowych']
  ])('uses the Polish plural form for %i', (count, text) => {
    renderWithLocale(editor(count), 'pl')
    expect(screen.getByText(text)).toBeInTheDocument()
  })
})
