import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Visible } from '@/components/ui/visible'
import { ApplicationReference } from '@/features/platform/components/application-reference'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { DataGridStatus } from '@/shared/ui/data-grid/data-grid-cells'
import {
  firewallAccessLabel,
  firewallAllowlistDisplay,
  firewallPolicyEnforcement
} from '../model/firewall-settings-model'
import type { FirewallPolicyApplication } from '@/shared/contracts/application'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import styles from '@/shared/ui/data-grid/data-grid-table.module.css'

const AllowlistBadges = ({ cidrs, internet }: { cidrs: string[]; internet: boolean }) => {
  const { empty, hiddenCidrs, visibleCidrs } = firewallAllowlistDisplay(cidrs)

  if (empty) {
    return (
      <span className='text-sm text-foreground-muted'>
        {internet ? 'Internet, no local networks' : 'Rebroid defaults only'}
      </span>
    )
  }

  return (
    <div className='flex max-w-[24rem] flex-wrap items-center gap-1'>
      <Visible when={internet}>
        <span className='mr-1 text-sm text-foreground-muted'>Internet, plus</span>
      </Visible>
      {visibleCidrs.map(cidr => (
        <Badge
          key={cidr}
          variant='neutral'
        >
          {cidr}
        </Badge>
      ))}
      <Visible when={hiddenCidrs.length > 0}>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type='button'
              size='sm'
              variant='ghost'
              aria-label={`${hiddenCidrs.length} more allowed ranges`}
            >
              +{hiddenCidrs.length}
            </Button>
          </TooltipTrigger>
          <TooltipContent className='max-w-sm break-all'>{hiddenCidrs.join(', ')}</TooltipContent>
        </Tooltip>
      </Visible>
    </div>
  )
}

export const firewallPolicyColumns: DataGridColumnDef<FirewallPolicyApplication>[] = [
  {
    id: 'name',
    accessorFn: application => application.name,
    header: 'Application',
    enableHiding: false,
    size: 288,
    meta: { label: 'Application', compactSlot: 'title', skeleton: { kind: 'stacked' } },
    cell: ({ row }) => (
      <ApplicationReference
        id={row.original.id}
        name={row.original.name}
        ownerUsername={row.original.ownerUsername}
        href={appResourceHref(row.original.id, 'network')}
        className={styles.settingsStack}
      />
    )
  },
  {
    id: 'runtime',
    accessorFn: application => application.status.currentStatus,
    header: 'Runtime',
    size: 128,
    meta: { label: 'Runtime', skeleton: { kind: 'text', width: 'w-20' } },
    cell: ({ row }) => (
      <span className='capitalize text-sm text-foreground-muted'>{row.original.status.currentStatus}</span>
    )
  },
  {
    id: 'access',
    accessorFn: firewallAccessLabel,
    header: 'Outbound access',
    size: 228,
    meta: { label: 'Outbound access', compactSlot: 'details', skeleton: { kind: 'text', width: 'w-32' } }
  },
  {
    id: 'destinations',
    header: 'Destinations',
    size: 340,
    enableSorting: false,
    meta: { label: 'Destinations', compactSlot: 'details', showCompactLabel: true, skeleton: { kind: 'badge' } },
    cell: ({ row }) =>
      row.original.network.policy.enabled ? (
        <AllowlistBadges
          cidrs={row.original.network.policy.allowCidrs}
          internet={row.original.network.policy.allowInternet}
        />
      ) : (
        <span className='text-sm text-foreground-muted'>All destinations</span>
      )
  },
  {
    id: 'enforcement',
    accessorFn: application => firewallPolicyEnforcement(application).label,
    header: 'Firewall enforcement',
    size: 190,
    meta: { label: 'Firewall enforcement', compactSlot: 'status', skeleton: { kind: 'badge' } },
    cell: ({ row }) => {
      const state = firewallPolicyEnforcement(row.original)
      return (
        <DataGridStatus
          tone={state.tone}
          title={state.description}
        >
          {state.label}
        </DataGridStatus>
      )
    }
  }
]
