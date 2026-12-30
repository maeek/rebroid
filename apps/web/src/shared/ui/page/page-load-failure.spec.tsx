import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { PageLoadFailure } from './page-load-failure'
import type { PageReadFailure } from '@/shared/model/streamed'

vi.mock('./use-home-action', () => ({ useHomeAction: () => undefined }))
vi.mock('@/hooks/use-router-refresh', () => ({ useRouterRefresh: () => ({ isRefreshing: false, refresh: vi.fn() }) }))

const show = (failure: PageReadFailure, description?: string) =>
  render(
    <PageLoadFailure
      title='Could not load the images'
      description={description}
      failure={failure}
    />
  )

it('says that the orchestrator did not answer when the page adds nothing', () => {
  show({ kind: 'unavailable' })
  expect(screen.getByText('The orchestrator did not answer. Try again.')).toBeInTheDocument()
})

it('keeps the text of the page', () => {
  show({ kind: 'unavailable' }, 'The images are kept by Docker.')
  expect(screen.getByText('The images are kept by Docker.')).toBeInTheDocument()
})

it.each<[PageReadFailure, RegExp]>([
  [{ kind: 'unavailable', engineUnavailable: true }, /no answer from Docker or Podman/],
  [{ kind: 'turned-off' }, /turned off/]
])('names a known reason instead of the text of the page', (failure, reason) => {
  show(failure, 'The images are kept by Docker.')
  expect(screen.getByText(reason)).toBeInTheDocument()
  expect(screen.queryByText('The images are kept by Docker.')).not.toBeInTheDocument()
})
