import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook } from '@testing-library/react'
import { expect, it } from 'vitest'
import { findSeen, forgetSeen } from '@/shared/model/seen-pages'
import { useStreamed, useStreamedPage } from './use-streamed'
import type { PageRead, Streamed } from '@/shared/model/streamed'

type Source = Streamed<PageRead<string>> | undefined

const ready = (data: string): Source => ({ value: { ok: true, data } })

const openPage = (client: QueryClient, source: Source, address = 'all') =>
  renderHook(
    (props: { source: Source; address: string }) => useStreamedPage(props.source, 'containers', props.address),
    {
      initialProps: { source, address },
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      )
    }
  )

it('takes a value of undefined for an answer', () => {
  // React drops a key whose value is undefined on the way to the browser, so this is what `{ value: undefined }` becomes.
  const { result } = renderHook(() => useStreamed({} as Streamed<string | undefined>))
  expect(result.current).toEqual({ data: undefined, current: true, outdated: false })
})

it('finds what any address of a page showed, until it is forgotten', () => {
  const client = new QueryClient()
  openPage(client, ready('rows'), 'all').unmount()
  openPage(client, ready('fewer rows'), 'managed').unmount()
  const find = () =>
    findSeen<string, string>(client, 'containers', page => (page.startsWith('rows') ? page : undefined))
  expect(find()).toBe('rows')
  forgetSeen(client, 'images')
  expect(find()).toBe('rows')
  forgetSeen(client, 'containers')
  expect(find()).toBeUndefined()
})
