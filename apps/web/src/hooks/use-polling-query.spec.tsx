import { PropsWithChildren } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { usePollingQuery } from './use-polling-query'

describe('usePollingQuery', () => {
  it('keeps array, string, and disabled keys in separate cache entries', async () => {
    const client = new QueryClient()
    const wrapper = ({ children }: PropsWithChildren) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    )
    const { result } = renderHook(
      () => ({
        array: usePollingQuery(['same'], () => Promise.resolve('array')).data,
        text: usePollingQuery('["same"]', () => Promise.resolve('text')).data,
        literal: usePollingQuery('disabled', () => Promise.resolve('literal')).data,
        absent: usePollingQuery(null, () => Promise.resolve('unused')).data
      }),
      { wrapper }
    )
    await waitFor(() =>
      expect(result.current).toEqual({ array: 'array', text: 'text', literal: 'literal', absent: undefined })
    )
    client.clear()
  })
})
