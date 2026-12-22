import { act } from 'react'
import { within } from '@testing-library/react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { withIntl } from '@/test/intl-provider'
import { MachinePulse } from './machine-pulse'
import { emptyPulseHistory } from './machine-pulse-history'
import { machinePulseStore } from './machine-pulse-store'

const IntlProvider = withIntl('en')

it('hydrates with points saved in the tab, then draws them', async () => {
  const tree = (
    <IntlProvider>
      <MachinePulse
        hostId='lab-1'
        uuid='74e4157d-eeb8-4cd8-b67a-d5cae0179a0b'
        running
        metric='cpu'
      />
    </IntlProvider>
  )
  const container = document.createElement('div')
  const errors = vi.fn()
  const saved = vi.spyOn(machinePulseStore, 'get').mockReturnValue(emptyPulseHistory)
  container.innerHTML = renderToString(tree)
  saved.mockReturnValue({ ...emptyPulseHistory, points: [{ at: Date.now(), cpu: 0.5, memory: null }] })
  document.body.append(container)
  const root = hydrateRoot(container, tree, { onRecoverableError: errors })
  try {
    expect(await within(container).findByText('50%')).toBeVisible()
    expect(errors).not.toHaveBeenCalled()
  } finally {
    act(() => root.unmount())
    container.remove()
    saved.mockRestore()
  }
})
