import { act } from 'react'
import { render } from '@testing-library/react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { useStartAtTop } from './use-start-at-top'

const Loading = () => {
  useStartAtTop()
  return <p>Loading</p>
}

const scrollTo = vi.fn()

beforeEach(() => {
  scrollTo.mockReset()
  vi.stubGlobal('scrollTo', scrollTo)
})

it('shows a loading page from its top once', () => {
  const { rerender } = render(<Loading />)
  rerender(<Loading />)
  expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 0, behavior: 'instant' })
})

it('keeps the position that the browser restores for a page it loads whole', async () => {
  const container = document.createElement('div')
  container.innerHTML = renderToString(<Loading />)
  const root = await act(async () => hydrateRoot(container, <Loading />))
  expect(scrollTo).not.toHaveBeenCalled()
  await act(async () => root.unmount())
})
