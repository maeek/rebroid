import type { ComponentProps } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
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

it('keeps the icon when the screen cannot be read', async () => {
  vi.mocked(getBff).mockRejectedValue(new Error('busy'))
  show()
  await waitFor(() => expect(getBff).toHaveBeenCalledTimes(1))
  expect(picture()).toBeNull()
})
