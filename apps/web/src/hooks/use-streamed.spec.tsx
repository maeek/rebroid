import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import { expect, it } from 'vitest'
import { findSeen, forgetSeen } from '@/shared/model/seen-pages'
import { useStreamed, useStreamedPage } from './use-streamed'
import type { PageRead, Streamed } from '@/shared/model/streamed'

type Source = Streamed<PageRead<string>> | undefined

const deferred = <T,>() => {
  const { promise, resolve } = Promise.withResolvers<T>()
  return { source: { pending: promise }, answer: (value: T) => act(async () => resolve(value)) }
}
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

it('has a value at once, and keeps it while the next read is on its way', async () => {
  const { result, rerender } = renderHook((source: Streamed<string>) => useStreamed(source), {
    initialProps: { value: 'first' } as Streamed<string>
  })
  expect(result.current).toEqual({ data: 'first', current: true, outdated: false })

  const next = deferred<string>()
  rerender(next.source)
  expect(result.current).toEqual({ data: 'first', current: false, outdated: false })
  await next.answer('second')
  expect(result.current).toEqual({ data: 'second', current: true, outdated: false })
})

it('takes a value of undefined for an answer', () => {
  // React drops a key whose value is undefined on the way to the browser, so this is what `{ value: undefined }` becomes.
  const { result } = renderHook(() => useStreamed({} as Streamed<string | undefined>))
  expect(result.current).toEqual({ data: undefined, current: true, outdated: false })
})

it('ignores a read that another one replaced', async () => {
  const slow = deferred<string>()
  const { result, rerender } = renderHook((source: Streamed<string>) => useStreamed(source), {
    initialProps: slow.source as Streamed<string>
  })
  rerender({ value: 'newer' })
  await slow.answer('older')
  expect(result.current).toEqual({ data: 'newer', current: true, outdated: false })
})

it('opens a page with what it showed before, and says that this is not confirmed yet', async () => {
  const client = new QueryClient()
  openPage(client, ready('rows')).unmount()

  const next = deferred<PageRead<string>>()
  const { result, rerender } = openPage(client, undefined)
  expect(result.current).toMatchObject({ data: 'rows', current: false, outdated: true })
  rerender({ source: next.source, address: 'all' })
  expect(result.current).toMatchObject({ data: 'rows', outdated: true })
  await next.answer({ ok: true, data: 'new rows' })
  expect(result.current).toMatchObject({ data: 'new rows', current: true, outdated: false })
})

it('keeps the rows in use while an open page reads itself again', () => {
  const { result, rerender } = openPage(new QueryClient(), ready('rows'))
  rerender({ source: deferred<PageRead<string>>().source, address: 'all' })
  expect(result.current).toMatchObject({ data: 'rows', current: false, outdated: false })
})

it('never shows what another address showed as its own', () => {
  const client = new QueryClient()
  openPage(client, ready('rows'), 'all').unmount()
  const { result } = openPage(client, undefined, 'managed')
  expect(result.current).toMatchObject({ data: undefined, outdated: false })
})

it('drops what it remembers when the read fails', async () => {
  const client = new QueryClient()
  openPage(client, ready('rows')).unmount()
  const next = deferred<PageRead<string>>()
  const { result, unmount } = openPage(client, next.source)
  await next.answer({ ok: false, failure: { kind: 'unavailable', requestId: 'ref' } })
  expect(result.current).toMatchObject({ data: undefined, failure: { requestId: 'ref' } })
  unmount()
  expect(openPage(client, undefined).result.current.data).toBeUndefined()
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
