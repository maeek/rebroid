import { formatDisplayNumber } from '@/lib/format'
import { formatMemorySize } from '@/lib/format-bytes'
import type { SystemResourceCapacity } from '@/shared/contracts/system-resources'

export const HostResourceTotal = ({
  resource,
  capacity
}: {
  resource: 'ram' | 'cpu'
  capacity?: SystemResourceCapacity | null
}) => {
  const total = resource === 'ram' ? capacity?.hostMemoryBytes : capacity?.hostCpuCores
  if (typeof total !== 'number' || !Number.isFinite(total) || total <= 0) return 'Host total unavailable'

  const value =
    resource === 'ram'
      ? formatMemorySize(total)
      : `${formatDisplayNumber(total)} logical ${total === 1 ? 'CPU' : 'CPUs'}`

  return (
    <>
      Host total <span className='font-medium tabular-nums text-foreground'>{value}</span>
    </>
  )
}
