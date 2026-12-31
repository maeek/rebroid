import type { ReactElement } from 'react'
import '@testing-library/jest-dom/vitest'
import { cleanup, configure, type RenderHookOptions, type RenderOptions } from '@testing-library/react'
import { afterEach, vi } from 'vitest'
import 'whatwg-fetch'
import { resetNavigationExpansionForTests } from '@/features/shell/components/navigation-expansion'
import { resetToastsForTests } from '@/hooks/use-toast'
import { resetNotificationInbox } from '@/shared/model/notifications/notification-inbox'

// A find has to survive a busy machine, and still ends before the test itself does.
configure({ asyncUtilTimeout: 3_000 })

// Every render gets the i18n provider with English messages. `renderWithLocale` in `@/test/i18n` switches language.
vi.mock('@testing-library/react', async importOriginal => {
  const library = await importOriginal<typeof import('@testing-library/react')>()
  const { withIntl } = await import('@/test/intl-provider')
  return {
    ...library,
    render: ((ui: ReactElement, options: RenderOptions = {}) =>
      library.render(ui, { ...options, wrapper: withIntl('en', options.wrapper) })) as typeof library.render,
    renderHook: (<Result, Props>(hook: (props: Props) => Result, options: RenderHookOptions<Props> = {}) =>
      library.renderHook(hook, { ...options, wrapper: withIntl('en', options.wrapper) })) as typeof library.renderHook
  }
})

afterEach(cleanup)
// The page session keeps these, which would otherwise carry from one test to the next.
afterEach(resetNavigationExpansionForTests)
afterEach(resetToastsForTests)
afterEach(resetNotificationInbox)
// Lists keep their filters in the address.
afterEach(() => {
  if (window.location.search) window.history.replaceState(null, '', window.location.pathname)
})

if (!globalThis.PointerEvent) {
  class PointerEventPolyfill extends MouseEvent {
    pointerId: number
    pointerType: string

    constructor(type: string, eventInitDict: PointerEventInit = {}) {
      super(type, eventInitDict)
      this.pointerId = eventInitDict.pointerId ?? 1
      this.pointerType = eventInitDict.pointerType ?? 'mouse'
    }
  }

  globalThis.PointerEvent = PointerEventPolyfill as typeof PointerEvent
}

global.Element.prototype.getAnimations = function () {
  return []
}
