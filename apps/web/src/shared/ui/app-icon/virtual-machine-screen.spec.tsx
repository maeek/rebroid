import type { ComponentProps } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { withIntl } from '@/test/intl-provider'
import { VirtualMachineMonitor } from './virtual-machine-monitor'

const view = vi.hoisted(() => ({ visible: true }))
vi.mock('@/hooks/use-in-view', () => ({ useInView: () => view.visible }))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))

const Intl = withIntl('en')
const machine = { hostId: 'lab', uuid: 'u-1', name: 'Build server' }
const show = (props: Partial<ComponentProps<typeof VirtualMachineMonitor>> = {}, client = new QueryClient()) =>
  render(
    <QueryClientProvider client={client}>
      <Intl>
        <VirtualMachineMonitor
          state='running'
          icon={null}
          statusText='Running'
          tone='success'
          screen={machine}
          {...props}
        />
      </Intl>
    </QueryClientProvider>
  )
const picture = () => screen.queryByRole('img', { name: 'Screen of Build server' })

beforeEach(() => {
  view.visible = true
  vi.mocked(getBff).mockReset().mockResolvedValue({ webpBase64: 'UklGRg==', width: 640, height: 400 })
})

it("shows the running machine's screen", async () => {
  show()
  await waitFor(() => expect(picture()).toHaveAttribute('src', 'data:image/webp;base64,UklGRg=='))
  expect(getBff).toHaveBeenCalledWith(
    '/api/bff/virtual-machines/machines/lab/u-1/console/screenshot',
    expect.any(AbortSignal)
  )
})

it('shows a picture that is still fresh again without another request', async () => {
  const client = new QueryClient()
  const page = show({}, client)
  await waitFor(() => expect(picture()).not.toBeNull())
  page.unmount()
  await new Promise(resolve => setTimeout(resolve))
  show({}, client)
  expect(picture()).not.toBeNull()
  expect(getBff).toHaveBeenCalledTimes(1)
})

it('reads nothing for a machine that is off, out of view or not the viewer’s to see', () => {
  show({ state: 'shutoff' })
  show({ screen: null })
  view.visible = false
  show()
  expect(getBff).not.toHaveBeenCalled()
})

it('keeps the icon when the picture cannot be drawn', async () => {
  show()
  await waitFor(() => expect(picture()).not.toBeNull())
  fireEvent.error(picture() as HTMLElement)
  expect(picture()).toBeNull()
})

it('keeps the icon when the screen cannot be read', async () => {
  vi.mocked(getBff).mockRejectedValue(new Error('busy'))
  show()
  await waitFor(() => expect(getBff).toHaveBeenCalledTimes(1))
  expect(picture()).toBeNull()
})
