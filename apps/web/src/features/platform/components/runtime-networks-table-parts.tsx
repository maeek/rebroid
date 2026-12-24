import { useTranslations } from 'next-intl'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Visible } from '@/components/ui/visible'
import { networkHref } from '@/shared/model/container-resource-href'
import { DataGridId } from '@/shared/ui/data-grid/data-grid-cells'
import { ResourceLink } from '@/shared/ui/resource-link'
import { createDockerHostColumn } from './docker-host-column'
import { ResourceFlagPill } from './resource-flag-pill'
import type { PlatformTranslator } from './platform-translator'
import type { OnDockerHost, PlatformNetwork } from '@/shared/contracts/platform'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

const NetworkNameCell = ({
  network,
  showManaged
}: {
  network: OnDockerHost<PlatformNetwork>
  showManaged: boolean
}) => {
  const t = useTranslations('platform')
  return (
    <div className='flex min-w-0 flex-col gap-1.5'>
      <div className='flex min-w-0 items-center gap-2'>
        <Tooltip>
          <TooltipTrigger asChild>
            <ResourceLink
              href={networkHref(network)}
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
          label={t('networks.copyId')}
        />
        <Visible when={showManaged && network.managed}>
          <ResourceFlagPill tone='primary'>{t('inventory.flags.managed')}</ResourceFlagPill>
        </Visible>
        <Visible when={network.internal}>
          <ResourceFlagPill tone='neutral'>{t('inventory.flags.internal')}</ResourceFlagPill>
        </Visible>
      </div>
    </div>
  )
}

/**
 * `showManaged` is off while the list is already scoped to Rebroid-managed networks, and `showHost` on while it covers
 * more than one host.
 */
export const createNetworkColumns = (
  t: PlatformTranslator,
  { showManaged = true, showHost = false }: { showManaged?: boolean; showHost?: boolean } = {}
): DataGridColumnDef<OnDockerHost<PlatformNetwork>>[] => [
  {
    id: 'name',
    accessorFn: network => network.name,
    header: t('networks.columns.network'),
    size: 352,
    meta: { label: t('networks.columns.network'), mobile: 'title', skeleton: { kind: 'stacked' } },
    cell: ({ row }) => (
      <NetworkNameCell
        network={row.original}
        showManaged={showManaged}
      />
    )
  },
  ...(showHost ? [createDockerHostColumn<PlatformNetwork>(t)] : []),
  {
    id: 'driver',
    accessorFn: network => network.driver,
    header: t('networks.columns.driver'),
    size: 128,
    meta: { label: t('networks.columns.driver'), mobile: 'trailing', skeleton: { kind: 'text', width: 'w-20' } },
    cell: ({ row }) => <span className='text-sm text-foreground-muted'>{row.original.driver}</span>
  },
  {
    id: 'scope',
    accessorFn: network => network.scope,
    header: t('networks.columns.scope'),
    size: 112,
    meta: { label: t('networks.columns.scope'), mobile: 'hidden', skeleton: { kind: 'text', width: 'w-14' } },
    cell: ({ row }) => <span className='text-sm text-foreground-muted'>{row.original.scope}</span>
  },
  {
    id: 'subnets',
    header: t('networks.columns.subnet'),
    size: 320,
    enableSorting: false,
    meta: { label: t('networks.columns.subnet'), mobile: 'subtitle', skeleton: { kind: 'text', width: 'w-[76%]' } },
    cell: ({ row }) => (
      <div className='truncate text-sm text-foreground-muted'>
        {row.original.subnets.length > 0 ? row.original.subnets.join(', ') : t('inventory.none')}
      </div>
    )
  },
  {
    id: 'gateways',
    header: t('networks.columns.gateway'),
    size: 192,
    enableSorting: false,
    meta: { label: t('networks.columns.gateway'), mobile: 'hidden', skeleton: { kind: 'text', width: 'w-[72%]' } },
    cell: ({ row }) => (
      <div className='truncate text-sm text-foreground-muted'>
        {row.original.gateways.length > 0 ? row.original.gateways.join(', ') : t('inventory.none')}
      </div>
    )
  },
  {
    id: 'containers',
    accessorFn: network => network.containers.length,
    header: t('networks.columns.containers'),
    size: 128,
    meta: {
      label: t('networks.columns.containers'),
      mobile: 'subtitle',
      showCompactLabel: true,
      kind: 'number',
      skeleton: { kind: 'text', width: 'w-12' }
    },
    cell: ({ row }) => <span className='text-sm text-foreground-muted'>{row.original.containers.length}</span>
  }
]
