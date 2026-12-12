import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Visible } from '@/components/ui/visible'
import { DataGridId } from '@/shared/ui/data-grid/data-grid-cells'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { PlatformNetwork } from '@/shared/contracts/platform'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

const NetworkNameCell = ({ network, showManaged }: { network: PlatformNetwork; showManaged: boolean }) => (
  <div className='flex min-w-0 flex-col gap-1.5'>
    <div className='flex min-w-0 items-center gap-2'>
      <Tooltip>
        <TooltipTrigger asChild>
          <ResourceLink
            href={`/runtime/networks/${network.id}`}
            className='block min-w-0 whitespace-normal break-words font-medium'
          >
            {network.name}
          </ResourceLink>
        </TooltipTrigger>
        <TooltipContent className='max-w-sm break-all'>{network.name}</TooltipContent>
      </Tooltip>
    </div>
    <div className='flex flex-wrap items-center gap-2'>
      <DataGridId
        value={network.id}
        display={network.shortId}
        label='Copy network ID'
      />
      <Visible when={showManaged && network.managed}>
        <span className='shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary'>managed</span>
      </Visible>
      <Visible when={network.internal}>
        <span className='shrink-0 rounded-full bg-surface-band px-2 py-0.5 text-xs text-foreground'>internal</span>
      </Visible>
    </div>
  </div>
)

/** `showManaged` is off while the list is already scoped to Rebroid-managed networks. */
export const createNetworkColumns = ({
  showManaged = true
}: { showManaged?: boolean } = {}): DataGridColumnDef<PlatformNetwork>[] => [
  {
    id: 'name',
    accessorFn: network => network.name,
    header: 'Network',
    size: 352,
    meta: { label: 'Network', mobile: 'title', skeleton: { kind: 'stacked' } },
    cell: ({ row }) => (
      <NetworkNameCell
        network={row.original}
        showManaged={showManaged}
      />
    )
  },
  {
    id: 'driver',
    accessorFn: network => network.driver,
    header: 'Driver',
    size: 128,
    meta: { label: 'Driver', mobile: 'trailing', skeleton: { kind: 'text', width: 'w-20' } },
    cell: ({ row }) => <span className='text-sm text-foreground-muted'>{row.original.driver}</span>
  },
  {
    id: 'scope',
    accessorFn: network => network.scope,
    header: 'Scope',
    size: 112,
    meta: { label: 'Scope', mobile: 'hidden', skeleton: { kind: 'text', width: 'w-14' } },
    cell: ({ row }) => <span className='text-sm text-foreground-muted'>{row.original.scope}</span>
  },
  {
    id: 'subnets',
    header: 'Subnet',
    size: 320,
    enableSorting: false,
    meta: { label: 'Subnet', mobile: 'subtitle', skeleton: { kind: 'text', width: 'w-[76%]' } },
    cell: ({ row }) => (
      <div className='truncate text-sm text-foreground-muted'>
        {row.original.subnets.length > 0 ? row.original.subnets.join(', ') : 'none'}
      </div>
    )
  },
  {
    id: 'gateways',
    header: 'Gateway',
    size: 192,
    enableSorting: false,
    meta: { label: 'Gateway', mobile: 'hidden', skeleton: { kind: 'text', width: 'w-[72%]' } },
    cell: ({ row }) => (
      <div className='truncate text-sm text-foreground-muted'>
        {row.original.gateways.length > 0 ? row.original.gateways.join(', ') : 'none'}
      </div>
    )
  },
  {
    id: 'containers',
    accessorFn: network => network.containers.length,
    header: 'Containers',
    size: 128,
    meta: {
      label: 'Containers',
      mobile: 'subtitle',
      showCompactLabel: true,
      kind: 'number',
      skeleton: { kind: 'text', width: 'w-12' }
    },
    cell: ({ row }) => <span className='text-sm text-foreground-muted'>{row.original.containers.length}</span>
  }
]
