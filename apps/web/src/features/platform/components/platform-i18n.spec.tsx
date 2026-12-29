import { renderHook, screen } from '@testing-library/react'
import { createTranslator } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import { renderWithLocale } from '@/test/i18n'
import { withIntl } from '@/test/intl-provider'
import { OverviewStatus } from './overview-status'
import { RuntimeInventoryEmptyState } from './platform-resource-scope-filter'
import { ContainerStateBadge } from './runtime-containers-table-parts'
import { useRemoveResourceCopy } from './runtime-remove-copy'
import { volumeMeasurementProgress } from './runtime-volumes-section-model'
import { UnavailableHostsNotice } from './unavailable-hosts-notice'
import type { PlatformOperationsSnapshot } from '@/shared/contracts/platform-operations'

const snapshot: PlatformOperationsSnapshot = {
  collectedAt: '2026-12-09T10:00:00Z',
  failedCount: 2,
  pendingCount: 0,
  runningCount: 1,
  deviceCount: 3,
  activeRunCount: 0,
  activeRuns: [],
  workflowCatalogAvailable: true
}

describe('platform copy in Polish', () => {
  it('counts devices on the overview status line with Polish plural forms', () => {
    renderWithLocale(
      <OverviewStatus
        administrator
        snapshot={snapshot}
      />,
      'pl'
    )
    expect(screen.getByRole('link', { name: '2 urządzenia wymagają uwagi' })).toBeVisible()
    expect(screen.getByText('Działa 1 z 3 urządzeń wirtualnych')).toBeVisible()
  })

  it('names how many resources a removal confirms', () => {
    const { result } = renderHook(() => useRemoveResourceCopy(), { wrapper: withIntl('pl') })
    expect(result.current('image', ['a', 'b', 'c'])).toEqual({ title: 'Usunąć 3 obrazy?', confirmLabel: 'Usuń obrazy' })
    expect(result.current('volume', ['1', '2', '3', '4', '5']).title).toBe('Usunąć 5 woluminów?')
    expect(result.current('network', ['bridge'])).toEqual({ title: 'Usunąć „bridge”?', confirmLabel: 'Usuń sieć' })
  })

  it('translates known container states and shows unknown ones as Docker reports them', () => {
    renderWithLocale(
      <>
        <ContainerStateBadge state='running' />
        <ContainerStateBadge state='hibernating' />
      </>,
      'pl'
    )
    expect(screen.getByText('Działa')).toBeVisible()
    expect(screen.getByText('hibernating')).toBeVisible()
  })

  it('names the resource in an empty inventory', () => {
    renderWithLocale(
      <RuntimeInventoryEmptyState
        resource='networks'
        ownership='managed'
        grid={{ hosts: [{ id: 'local', name: 'This host' }], unavailableHosts: [] }}
        onShowAll={() => undefined}
        onShowAllHosts={() => undefined}
      />,
      'pl'
    )
    expect(screen.getByText('Brak sieci zarządzanych przez Rebroid')).toBeVisible()
    expect(screen.getByText('Na tym hoście mogą być dostępne inne sieci Dockera.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Pokaż wszystkie zasoby Dockera' })).toBeVisible()
  })

  it('names the hosts that do not answer', () => {
    renderWithLocale(
      <UnavailableHostsNotice
        resource='volumes'
        hosts={[
          { id: 'attic', name: 'Attic', reason: null },
          { id: 'lab', name: 'Lab', reason: null }
        ]}
      />,
      'pl'
    )
    expect(screen.getByRole('status')).toHaveTextContent(
      'Niektórzy agenci nie odpowiadają: Attic, Lab.Ich woluminy nie są pokazane.'
    )
  })

  it('uses the Polish plural form of the container count for each number', () => {
    const t = createTranslator({ locale: 'pl', messages: loadMessages('pl'), namespace: 'platform.images' })
    expect(t('containerCount', { count: 0 })).toBe('Brak kontenerów')
    expect(t('containerCount', { count: 1 })).toBe('Kontener: 1')
    expect(t('containerCount', { count: 3 })).toBe('Kontenery: 3')
    expect(t('containerCount', { count: 5 })).toBe('Kontenerów: 5')
  })

  it('counts the volumes left to measure', () => {
    const t = createTranslator({ locale: 'pl', messages: loadMessages('pl'), namespace: 'platform' })
    expect(volumeMeasurementProgress(t, 5, 0).description).toBe(
      'Pozostało 5 woluminów. Rozmiary pojawiają się po zakończeniu każdej partii i możesz opuścić tę stronę.'
    )
  })
})
