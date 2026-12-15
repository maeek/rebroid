import { render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { renderWithLocale } from '@/test/i18n'
import { ZodErrorMap } from './zod-error-map'

const firstIssue = () => z.string().min(3).safeParse('a').error?.issues[0]?.message

describe('form validation messages', () => {
  afterEach(() => {
    render(<ZodErrorMap />).unmount()
  })

  it('come out in Polish when the UI is in Polish', () => {
    renderWithLocale(<ZodErrorMap />, 'pl')
    expect(firstIssue()).toBe('Za mała wartość: oczekiwano, że string będzie mieć >=3 znaków')
  })

  it('come out in English by default and after switching back', () => {
    const { unmount } = renderWithLocale(<ZodErrorMap />, 'pl')
    unmount()
    render(<ZodErrorMap />)
    expect(firstIssue()).toBe('Too small: expected string to have >=3 characters')
  })
})
