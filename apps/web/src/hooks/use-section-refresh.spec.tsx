import { renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { useSectionRefresh } from './use-section-refresh'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))

it('reads the page again once for each change of the section, and not when it opens', () => {
  const { rerender } = renderHook(section => useSectionRefresh(section), { initialProps: 'overview' })
  expect(refresh).not.toHaveBeenCalled()
  rerender('logs')
  rerender('logs')
  expect(refresh).toHaveBeenCalledOnce()
  rerender('overview')
  expect(refresh).toHaveBeenCalledTimes(2)
})
