import { render, waitFor } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { applyAccentColorPreference } from '@/shared/model/theme/use-accent-color'
import { AccentFavicon } from './accent-favicon'
import { DocumentIdentity } from './document-identity'

afterEach(() => applyAccentColorPreference('green'))

// eslint-disable-next-line testing-library/no-node-access -- Favicon metadata is outside the accessible page.
const icons = () => document.head.querySelectorAll('link[rel="icon"]')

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
