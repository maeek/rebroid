import { Fragment, startTransition } from 'react'
import { render, waitFor } from '@testing-library/react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { applyAccentColorPreference } from '@/shared/model/theme/use-accent-color'
import { AccentFavicon } from './accent-favicon'
import { DocumentIdentity } from './document-identity'

afterEach(() => applyAccentColorPreference('green'))

// eslint-disable-next-line testing-library/no-node-access -- Favicon metadata is outside the accessible page.
const icons = () => document.head.querySelectorAll('link[rel="icon"]')

it('uses the original icon while signed out even when the document has an accent', () => {
  applyAccentColorPreference('purple')
  const { rerender } = render(<AccentFavicon initialAccentColor={null} />)

  expect(icons()).toHaveLength(1)
  expect(icons()[0]).toHaveAttribute('href', '/rebroid-icon.svg')

  rerender(<AccentFavicon initialAccentColor='purple' />)
  expect(icons()[0]).toHaveAttribute('href', '/favicon/purple')

  rerender(<AccentFavicon initialAccentColor={null} />)
  expect(icons()).toHaveLength(1)
  expect(icons()[0]).toHaveAttribute('href', '/rebroid-icon.svg')
})

it('keeps a single tab icon in sync with the document accent', async () => {
  applyAccentColorPreference('purple')
  render(<AccentFavicon initialAccentColor='purple' />)

  expect(icons()).toHaveLength(1)
  expect(icons()[0]).toHaveAttribute('href', '/favicon/purple')

  applyAccentColorPreference('green')
  await waitFor(() => expect(icons()[0]).toHaveAttribute('href', '/favicon/green'))
  expect(icons()).toHaveLength(1)

  applyAccentColorPreference('blue')
  await waitFor(() => expect(icons()[0]).toHaveAttribute('href', '/favicon/blue'))
})

it('shows an open app in the tab until it closes', async () => {
  document.title = 'Rebroid'
  const favicon = render(<AccentFavicon initialAccentColor={null} />)
  const app = render(
    <DocumentIdentity
      title='Maps'
      icon='api/device-icons/app-1?v=1'
    />
  )

  expect(document.title).toBe('Maps - Rebroid')
  expect(icons()).toHaveLength(1)
  expect(icons()[0]).toHaveAttribute('href', '/api/device-icons/app-1?v=1')
  expect(icons()[0]).not.toHaveAttribute('type')

  // A client navigation puts the page's own name back.
  document.title = 'Android device - Rebroid'
  await waitFor(() => expect(document.title).toBe('Maps - Rebroid'))

  app.unmount()
  // The next page names the tab itself.
  document.title = 'Machines - Rebroid'
  await new Promise(resolve => setTimeout(resolve))
  expect(document.title).toBe('Machines - Rebroid')
  expect(icons()[0]).toHaveAttribute('href', '/rebroid-icon.svg')
  favicon.unmount()
})

it('leaves the tab to the next page when that page and its title arrive in one transition', async () => {
  const page = (name: string, app = false) => (
    <Fragment key={name}>
      <title>{`${name} - Rebroid`}</title>
      {app ? (
        <DocumentIdentity
          title='Pixel'
          icon={null}
        />
      ) : null}
    </Fragment>
  )
  // Outside act, which would run every effect before the observer gets its turn.
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false)
  document.title = ''
  const root = createRoot(document.createElement('div'))
  root.render(page('Android device', true))
  await vi.waitFor(() => expect(document.title).toBe('Pixel - Rebroid'))
  startTransition(() => root.render(page('Machines')))
  await vi.waitFor(() => expect(document.head).toHaveTextContent('Machines'))
  await new Promise(resolve => setTimeout(resolve, 20))
  expect(document.title).toBe('Machines - Rebroid')
  root.unmount()
  vi.unstubAllGlobals()
})
