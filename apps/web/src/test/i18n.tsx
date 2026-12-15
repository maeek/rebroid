import type { ReactElement } from 'react'
import { render, type RenderOptions } from '@testing-library/react'
import { withIntl } from './intl-provider'
import type { Locale } from '@/i18n/locales'

/** Renders in another language. Every other render uses English through the shared test setup. */
export const renderWithLocale = (ui: ReactElement, locale: Locale, options: RenderOptions = {}) =>
  render(ui, { ...options, wrapper: withIntl(locale, options.wrapper) })
