// @vitest-environment jsdom
import { onlineManager, useMutation, useQuery } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Providers from './providers'

vi.mock('next/navigation', () => ({ usePathname: () => '/', useSearchParams: () => new URLSearchParams() }))
vi.mock('@/features/shell/pwa-install/pwa-install-prompt', () => ({ listenForPwaInstallPrompt: vi.fn() }))
vi.mock('@/lib/navigation/back-layers', () => ({ refreshBackLayersForRoute: vi.fn() }))

const Reader = ({ read, save }: { read: () => Promise<string>; save: () => Promise<string> }) => {
  const query = useQuery({ queryKey: ['reader'], queryFn: read })
  const mutation = useMutation({ mutationFn: save })
  return (
    <>
      <p>{query.data ?? 'loading'}</p>
      <button
        type='button'
        onClick={() => mutation.mutate()}
      >
        {mutation.data ?? 'save'}
      </button>
    </>
  )
}

afterEach(() => onlineManager.setOnline(true))

describe('Providers', () => {
  it('keeps reading and acting after the browser reports that it is offline', async () => {
    // A link change or a VPN reconnect can fire `offline` with no `online` after it.
    onlineManager.setOnline(false)
    const read = vi.fn(async () => 'loaded')
    const save = vi.fn(async () => 'saved')

    render(
      <Providers>
        <Reader
          read={read}
          save={save}
        />
      </Providers>
    )
    expect(await screen.findByText('loaded')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'save' }))
    expect(await screen.findByRole('button', { name: 'saved' })).toBeTruthy()
    expect(save).toHaveBeenCalledTimes(1)
  })
})
