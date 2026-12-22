import { useQueryClient } from '@tanstack/react-query'
import { virtualMachineHostsQueryKey } from './host-model'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

/** Replaces one host in the cached list, so every view of it agrees before the next read. */
export const useHostCache = () => {
  const queryClient = useQueryClient()
  return {
    replace: (host: VirtualMachineHost) =>
      queryClient.setQueryData<VirtualMachineHost[]>(virtualMachineHostsQueryKey, current =>
        current?.map(candidate => (candidate.id === host.id ? host : candidate))
      ),
    refresh: () => queryClient.invalidateQueries({ queryKey: virtualMachineHostsQueryKey })
  }
}
