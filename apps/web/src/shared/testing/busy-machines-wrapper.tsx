import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BusyMachinesProvider, busyMachinesQueryKey } from '@/shared/model/workflows/busy-machines'
import type { BusyMachine } from '@/shared/contracts/busy-machine'

/** Wraps a render in which runs hold these machines. The spec mocks `getBff`, or the first read fails and keeps them. */
export const withBusyMachines = (machines: BusyMachine[]) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(busyMachinesQueryKey, machines)
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <BusyMachinesProvider>{children}</BusyMachinesProvider>
    </QueryClientProvider>
  )
}
