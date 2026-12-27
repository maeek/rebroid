import { vi } from 'vitest'
import { desktopViewport } from '@/hooks/use-desktop-viewport'

/** Shows a page as on a desktop, or as on a phone. jsdom has no media queries, so without this it is a phone. */
export const stubViewport = (size: 'desktop' | 'phone') =>
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: size === 'desktop' && query === desktopViewport,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {}
  }))

/** jsdom does not scroll. */
export const stubScrolling = () => vi.stubGlobal('scrollTo', vi.fn())
