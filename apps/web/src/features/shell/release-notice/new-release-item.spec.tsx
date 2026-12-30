import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useReleaseStatus } from '@/shared/model/platform/release-status'
import { NewReleaseItem } from './new-release-item'
import { ReleaseNoticeProvider } from './release-notice-context'

vi.mock('@/shared/model/platform/release-status', () => ({ useReleaseStatus: vi.fn() }))

const found = (version: string, { updateAvailable = true, enabled = true } = {}) =>
  vi.mocked(useReleaseStatus).mockReturnValue({
    data: { updateAvailable, latest: { version }, automatic: { enabled } }
  } as ReturnType<typeof useReleaseStatus>)

const show = (variant: 'sidebar' | 'rail' = 'sidebar') =>
  render(
    <TooltipProvider>
      <ReleaseNoticeProvider polling>
        <NewReleaseItem variant={variant} />
      </ReleaseNoticeProvider>
    </TooltipProvider>
  )
const link = (version: string) => screen.queryByRole('link', { name: `Rebroid ${version} is available` })

beforeEach(() => window.localStorage.clear())

it('leads to the Updates page, also from the collapsed rail', () => {
  found('v1.1.0')
  const { unmount } = show()
  expect(link('v1.1.0')).toHaveAttribute('href', '/admin/system/updates')
  unmount()
  show('rail')
  expect(link('v1.1.0')).toHaveAttribute('href', '/admin/system/updates')
})

it('stays away once dismissed, until the next release', () => {
  found('v1.1.0')
  const { unmount } = show()
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss until the next release' }))
  expect(link('v1.1.0')).toBeNull()
  unmount()
  found('v1.2.0')
  show()
  expect(link('v1.2.0')).toBeVisible()
})

it('says nothing without a newer release or while automatic checks are off', () => {
  found('v1.0.0', { updateAvailable: false })
  const { container, unmount } = show()
  expect(container).toBeEmptyDOMElement()
  unmount()
  found('v1.1.0', { enabled: false })
  expect(show().container).toBeEmptyDOMElement()
})

it('is not there for an account without the provider', () => {
  render(<NewReleaseItem variant='sidebar' />)
  expect(link('v1.1.0')).toBeNull()
})
