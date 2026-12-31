import { useState } from 'react'
import { render, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff, sendBff } from '@/lib/http/bff'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { RemoteFiles } from './remote-files'
import { FakeSignInSocket } from './sign-in.test-support'
import type { RemoteScreenProps } from './types'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn(), toastFailure: vi.fn() }))

class FakeSocket extends FakeSignInSocket {
  static readonly OPEN = 1
  static instances: FakeSocket[] = []
  constructor(readonly url: string) {
    super()
    FakeSocket.instances.push(this)
  }
}

let minted = 0
const createSession = vi.fn<RemoteScreenProps['createSession']>(async () => {
  minted += 1
  return { url: `wss://rebroid.test/console/vm/sessions/session-${minted}`, signIn: null }
})

type Props = Partial<React.ComponentProps<typeof RemoteFiles>>

/** The files with a place to show in, as a page has it, and a button that leaves that section. */
const Page = (props: Props) => {
  const [place, setPlace] = useState<HTMLElement | null>(null)
  const [shown, setShown] = useState(true)
  return (
    <>
      <button onClick={() => setShown(!shown)}>Other section</button>
      {shown ? <div ref={setPlace} /> : null}
      <RemoteFiles
        place={shown ? place : null}
        name='build'
        createSession={createSession}
        sessionsUrl='/api/bff/sessions'
        readIdentity={async () => ({ pinned: null, offered: null })}
        onTrust={async () => undefined}
        connectAtOnce
        signInId='saved'
        stopped={{ title: 'It is off.' }}
        {...props}
      />
    </>
  )
}
const show = (props: Props = {}) => render(<Page {...props} />, { wrapper: QueryClientWrapper })
const socket = async (number = 1) => {
  await waitFor(() => expect(FakeSocket.instances).toHaveLength(number))
  return FakeSocket.instances[number - 1]
}

beforeEach(() => {
  minted = 0
  FakeSocket.instances = []
  vi.clearAllMocks()
  vi.mocked(getBff).mockResolvedValue({
    entries: [{ name: 'notes.txt', kind: 'file', bytes: 4, modifiedAt: null }],
    truncated: false,
    root: ''
  })
  vi.stubGlobal('WebSocket', FakeSocket)
})

describe('RemoteFiles', () => {
  it('leaves no session behind', async () => {
    const { unmount } = show()
    const opened = await socket()
    unmount()
    expect(opened.readyState).toBe(3)
    expect(sendBff).not.toHaveBeenCalled()
  })
})
