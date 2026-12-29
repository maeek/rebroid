import { useTranslations } from 'next-intl'
import { Visible } from '@/components/ui/visible'
import { cn } from '@/lib/utils'
import { networkHref } from '@/shared/model/container-resource-href'
import { DataGridEmpty, DataGridId } from '@/shared/ui/data-grid/data-grid-cells'
import { ResourceLink } from '@/shared/ui/resource-link'
import { ResourceNameCell } from '@/shared/ui/resource-tile/resource-tile'
import { createDockerHostColumn } from './docker-host-column'
import { ResourceFlagPill } from './resource-flag-pill'
import type { PlatformTranslator } from './platform-translator'
import type { OnDockerHost, PlatformNetwork } from '@/shared/contracts/platform'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import styles from '@/shared/ui/data-grid/data-grid-table.module.css'

const NetworkNameCell = ({
  network,
  showManaged
}: {
  network: OnDockerHost<PlatformNetwork>
  showManaged: boolean
}) => {
  const t = useTranslations('platform')
  // The narrow list leaves the ID to the page of the resource.
  const flagged = (showManaged && network.managed) || network.internal
  return (
    <ResourceNameCell type='network'>
      <div className='flex min-w-0 flex-col gap-1.5'>
        <ResourceLink
          href={networkHref(network)}
          className='self-start truncate font-medium'
        >
          {network.name}
        </ResourceLink>
        <div className={cn('flex min-w-0 items-center gap-2', !flagged && styles.settingsWideOnly)}>
          <span className={styles.settingsWideOnly}>
            <DataGridId
              value={network.id}
              display={network.shortId}
              label={t('networks.copyId')}
            />
          </span>
          <Visible when={showManaged && network.managed}>
            <ResourceFlagPill tone='primary'>{t('inventory.flags.managed')}</ResourceFlagPill>
          </Visible>
          <Visible when={network.internal}>
            <ResourceFlagPill tone='neutral'>{t('inventory.flags.internal')}</ResourceFlagPill>
          </Visible>
        </div>
      </div>
    </ResourceNameCell>
  )
}

const AddressesCell = ({ addresses }: { addresses: string[] }) =>
  addresses.length ? (
    <div className='truncate text-sm text-foreground-muted'>{addresses.join(', ')}</div>
  ) : (
    <DataGridEmpty />
  )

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
    meta: { label: t('networks.columns.network'), mobile: 'title', skeleton: { kind: 'stacked', tile: true } },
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
    cell: ({ row }) => <AddressesCell addresses={row.original.subnets} />
  },
  {
    id: 'gateways',
    header: t('networks.columns.gateway'),
    size: 192,
    enableSorting: false,
    meta: { label: t('networks.columns.gateway'), mobile: 'hidden', skeleton: { kind: 'text', width: 'w-[72%]' } },
    cell: ({ row }) => <AddressesCell addresses={row.original.gateways} />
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
