import { vi } from 'vitest'
import { desktopViewport } from '@/hooks/use-desktop-viewport'
import { sidePanelViewport } from '@/shared/ui/side-panel'

/**
 * Shows a page as on a desktop, on one with room for a panel beside the page, or on a phone. jsdom has no media queries,
 * so without this it is a phone.
 */
export const stubViewport = (size: 'desktop' | 'roomy' | 'phone') =>
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: size !== 'phone' && (query === desktopViewport || (size === 'roomy' && query === sidePanelViewport)),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {}
  }))

/** jsdom does not scroll. */
export const stubScrolling = () => vi.stubGlobal('scrollTo', vi.fn())
