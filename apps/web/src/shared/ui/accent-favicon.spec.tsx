import { render, waitFor } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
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

  expect(document.title).toBe('Maps')
  expect(icons()).toHaveLength(1)
  expect(icons()[0]).toHaveAttribute('href', '/api/device-icons/app-1?v=1')
  expect(icons()[0]).not.toHaveAttribute('type')

  // A client navigation can put the route's default title back.
  document.title = 'Rebroid'
  await waitFor(() => expect(document.title).toBe('Maps'))

  app.unmount()
  expect(document.title).toBe('Rebroid')
  expect(icons()[0]).toHaveAttribute('href', '/rebroid-icon.svg')
  favicon.unmount()
})
