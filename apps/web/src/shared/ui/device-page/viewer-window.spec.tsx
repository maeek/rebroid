// @vitest-environment jsdom

import { useContext } from 'react'
import { render, screen, within } from '@testing-library/react'
import { createPortal } from 'react-dom'
import { describe, expect, it, vi } from 'vitest'
import { pagePath } from '@/shared/navigation/path'
import { DisplayViewerVisibility } from './display-viewer-visibility'
import { ScreenOnceShown } from './screen-once-shown'
import { ViewerTopBar } from './viewer-top-bar'
import { ViewerWindow } from './viewer-window'

vi.mock('next/navigation', () => ({
  usePathname: () => '/viewer/containers/x',
  useRouter: () => ({ push: vi.fn(), back: vi.fn(), prefetch: vi.fn() })
}))

const Screen = () => {
  const bar = useContext(ViewerTopBar)
  return (
    <>
      {bar?.title ? createPortal(<span>Console</span>, bar.title) : null}
      {bar?.tools ? createPortal(<button type='button'>Clipboard</button>, bar.tools) : null}
      <p>picture</p>
    </>
  )
}

describe('the window of a screen', () => {
  it('has the way back, the name and the controls of the screen in one bar', () => {
    render(
      <ViewerWindow
        name='Office PC'
        backHref={pagePath('/machines')}
      >
        <Screen />
      </ViewerWindow>
    )
    const bar = screen.getByRole('banner')
    expect(within(bar).getByRole('link', { name: 'Back to the machine' })).toHaveAttribute('href', '/machines')
    expect(within(bar).getByRole('heading', { name: 'Office PC' })).toBeInTheDocument()
    expect(within(bar).getByRole('button', { name: 'Clipboard' })).toBeInTheDocument()
    expect(within(bar).getByText('Console')).toBeInTheDocument()
    expect(bar).not.toContainElement(screen.getByText('picture'))
  })
})

describe('a screen that opens once it shows', () => {
  const page = (visible: boolean) => (
    <DisplayViewerVisibility value={visible}>
      <ScreenOnceShown>
        <p>picture</p>
      </ScreenOnceShown>
    </DisplayViewerVisibility>
  )

  it('waits for its place to show, then stays', () => {
    const { rerender } = render(page(false))
    expect(screen.queryByText('picture')).toBeNull()
    rerender(page(true))
    expect(screen.getByText('picture')).toBeInTheDocument()
    rerender(page(false))
    expect(screen.getByText('picture')).toBeInTheDocument()
  })
})
