import { render, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { renderWithLocale } from '@/test/i18n'
import { AppStartupTimingsSection } from './app-startup-timings'
import type { StartupPhase } from './startup-timings'

const at = Date.parse('2026-11-13T00:59:27Z')
const step = (id: string, start: number, end: number): StartupPhase => ({
  id,
  start: at + start,
  end: at + end,
  kind: 'step'
})
const phases = [
  step('start', 0, 600),
  step('boot', 600, 23_600),
  step('network', 600, 3_100),
  step('adb', 23_600, 25_000)
]

it('shows the total, the slowest phase and accessible bars on a shared axis', () => {
  render(
    <AppStartupTimingsSection
      timings={{
        phases: [...phases, { id: 'first-frame', start: at + 25_000, end: at + 36_340, kind: 'wait' }],
        readyAt: at + 25_000,
        firstFrameAt: at + 36_340
      }}
    />
  )
  expect(screen.getByRole('heading', { name: 'Startup timings' })).toBeVisible()
  expect(screen.getByText('25.0 s')).toBeVisible()
  expect(screen.getByText('to ready')).toBeVisible()
  expect(screen.getByText('+36.3 s')).toBeVisible()
  expect(screen.getByText(/^Slowest:/)).toHaveTextContent('Slowest: Android boot 23.0 s · 92%')

  const chart = screen.getByRole('group', { name: 'Startup timeline, 36.3 s' })
  const boot = within(chart).getByRole('button', {
    name: 'Android boot: 23.0 s, from +0.6 s to +23.6 s, 92% of startup, slowest step'
  })
  expect(boot).toHaveAttribute('data-emphasis', 'slowest')
  expect(
    within(chart).getByRole('button', {
      name: /^Until first frame: 11.3 s.*Includes any wait before the viewer opened/
    })
  ).toHaveAttribute('data-emphasis', 'wait')

  const list = screen.getByRole('list', { name: 'Startup phases' })
  expect(
    within(list)
      .getAllByRole('listitem')
      .map(item => item.textContent)
  ).toEqual([
    'Start containerstarts at +0.0 s0.6 s',
    'Android boot, slowest stepstarts at +0.6 s23.0 s',
    'Display networkstarts at +0.6 s2.5 s',
    'ADB setupstarts at +23.6 s1.4 s',
    'Until first framestarts at +25.0 s11.3 s'
  ])
})

it('shows progress so far before the app is ready', () => {
  render(<AppStartupTimingsSection timings={{ phases: phases.slice(0, 2), readyAt: null, firstFrameAt: null }} />)
  expect(screen.getByText('recorded so far')).toBeVisible()
  expect(screen.queryByText(/First frame/)).not.toBeInTheDocument()
})

it('explains when no phases were recorded', () => {
  render(<AppStartupTimingsSection timings={{ phases: [], readyAt: null, firstFrameAt: null }} />)
  expect(screen.getByText('No startup events recorded')).toBeVisible()
})

it('names the phases and writes durations in the active language', () => {
  renderWithLocale(<AppStartupTimingsSection timings={{ phases, readyAt: at + 25_000, firstFrameAt: null }} />, 'pl')
  expect(screen.getByRole('heading', { name: 'Czasy uruchamiania' })).toBeVisible()
  expect(screen.getByText(/^Najwolniejszy:/)).toHaveTextContent('Najwolniejszy: Rozruch Androida 23,0 s · 92%')
})
