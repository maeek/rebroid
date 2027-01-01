import { revalidatePath } from 'next/cache'
import { headers } from 'next/headers'
import { after, NextRequest } from 'next/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runSafeAction } from '@/server/actions/safe-action'
import { currentOperationActor, withOperationActor } from '@/server/auth/operation-actor'
import { streamActLines } from './act-stream'
import type { AppRouteRouteHandlerContext } from 'next/dist/server/route-modules/app-route/module'

const actor = { ownerUserId: 'u', isPlatformAdmin: false, permissions: {}, quotas: {} } as never
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/** Runs a handler as Next does in production, so that what the server actions use has the real request behind it. */
const inNext = async (handler: (request: Request) => Response) => {
  const { AppRouteRouteModule } = await import('next/dist/server/route-modules/app-route/module')
  const route = new AppRouteRouteModule({
    definition: {
      kind: 'APP_ROUTE' as never,
      page: '/api/act/route',
      pathname: '/api/act',
      filename: 'route',
      bundlePath: 'app/api/act/route'
    },
    distDir: '.next',
    relativeProjectDir: '',
    resolvedPagePath: 'route.ts',
    nextConfigOutput: undefined,
    userland: () => ({ POST: handler, dynamic: 'force-dynamic', generateStaticParams: undefined })
  })
  const closing: (() => void)[] = []
  const waiting: Promise<unknown>[] = []
  const revalidated: string[] = []
  const context = {
    params: undefined,
    sharedContext: { buildId: 'test', deploymentId: '' },
    previewProps: { previewModeId: '', previewModeEncryptionKey: '', previewModeSigningKey: '' },
    renderOpts: {
      supportsDynamicResponse: true,
      experimental: {},
      cacheComponents: false,
      waitUntil: (promise: Promise<unknown>) => waiting.push(promise),
      onClose: (callback: () => void) => closing.push(callback),
      onAfterTaskError: undefined,
      incrementalCache: {
        revalidateTag: (tags: string | string[]) => {
          revalidated.push(...[tags].flat())
          return Promise.resolve()
        },
        isOnDemandRevalidate: false
      },
      cacheLifeProfiles: {}
    }
  } as unknown as AppRouteRouteHandlerContext
  await route.ensureUserland()
  const response = await route.handle(
    new NextRequest('http://web/api/act', { method: 'POST', headers: { 'x-request-id': 'engine-1' } }),
    context
  )
  return {
    response,
    revalidated,
    close: async () => {
      for (const callback of closing) callback()
      await Promise.all(waiting)
    }
  }
}

describe('the answer to a management step', () => {
  afterEach(() => vi.useRealTimers())

  it('keeps the request of Next while a server action runs behind the first line', async () => {
    const seen: unknown[] = []
    const { response, revalidated, close } = await inNext(() =>
      streamActLines(async say => {
        // The response has been returned by now.
        await pause(20)
        say({ progress: 40 })
        const result = await withOperationActor(actor, () =>
          runSafeAction(async requestId => {
            await pause(5)
            seen.push(requestId, currentOperationActor()?.ownerUserId, (await headers()).get('x-request-id'))
            revalidatePath('/automations/schedules')
            after(() => void seen.push('after'))
            return 'made'
          })
        )
        return { state: 'done', outputs: { result: result.ok && result.data }, text: 'Done.' }
      })
    )
    const lines = (await response.text())
      .trim()
      .split('\n')
      .map(line => JSON.parse(line) as unknown)
    expect(lines).toEqual([
      { state: 'working' },
      { state: 'working', progress: 40 },
      { state: 'done', outputs: { result: 'made' }, text: 'Done.' }
    ])
    expect(seen).toEqual(['engine-1', 'u', 'engine-1'])
    await close()
    expect(seen.at(-1)).toBe('after')
    expect(revalidated.some(tag => tag.includes('/automations/schedules'))).toBe(true)
  })

  it('says every few seconds that it is still at work', async () => {
    vi.useFakeTimers()
    let finish = () => {}
    const response = streamActLines(say => {
      say({ progress: 10 })
      return new Promise(resolve => {
        finish = () => resolve({ state: 'done', outputs: {}, text: '' })
      })
    })
    await vi.advanceTimersByTimeAsync(20_000)
    finish()
    const lines = (await response.text()).trim().split('\n')
    expect(lines).toHaveLength(5)
    expect(lines[3]).toBe('{"state":"working","progress":10}')
  })

  it('finishes the work when the engine leaves, and ends without a last line when the work breaks', async () => {
    let isDone = false
    const left = streamActLines(async () => {
      await pause(5)
      isDone = true
      return { state: 'done', outputs: {}, text: '' }
    })
    await left.body?.cancel()
    await pause(20)
    expect(isDone).toBe(true)
    await expect(streamActLines(() => Promise.reject(new Error('broken'))).text()).rejects.toThrow()
  })
})
