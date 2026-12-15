'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Visible } from '@/components/ui/visible'
import { ApplicationReference } from '@/features/platform/components/application-reference'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { outboundAccessMode } from '@/shared/model/network/outbound-policy'
import { DataGridStatus } from '@/shared/ui/data-grid/data-grid-cells'
import { firewallAllowlistDisplay, firewallPolicyEnforcement } from '../model/firewall-settings-model'
import type { FirewallPolicyApplication } from '@/shared/contracts/application'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import styles from '@/shared/ui/data-grid/data-grid-table.module.css'

const AllowlistBadges = ({ cidrs, internet }: { cidrs: string[]; internet: boolean }) => {
  const t = useTranslations('platformFirewall.destinations')
  const { empty, hiddenCidrs, visibleCidrs } = firewallAllowlistDisplay(cidrs)

  if (empty) {
    return <span className='text-sm text-foreground-muted'>{internet ? t('internetOnly') : t('defaultsOnly')}</span>
  }

  return (
    <div className='flex max-w-[24rem] flex-wrap items-center gap-1'>
      <Visible when={internet}>
        <span className='mr-1 text-sm text-foreground-muted'>{t('internetPlus')}</span>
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
              aria-label={t('moreRanges', { count: hiddenCidrs.length })}
            >
              {`+${hiddenCidrs.length}`}
            </Button>
          </TooltipTrigger>
          <TooltipContent className='max-w-sm break-all'>{hiddenCidrs.join(', ')}</TooltipContent>
        </Tooltip>
      </Visible>
    </div>
  )
}

const AllDestinations = () => {
  const t = useTranslations('platformFirewall.destinations')
  return <span className='text-sm text-foreground-muted'>{t('all')}</span>
}

export const useFirewallPolicyColumns = (): DataGridColumnDef<FirewallPolicyApplication>[] => {
  const t = useTranslations('platformFirewall')
  return useMemo(
    () => [
      {
        id: 'name',
        accessorFn: application => application.name,
        header: t('columns.application'),
        enableHiding: false,
        size: 288,
        meta: { label: t('columns.application'), compactSlot: 'title', skeleton: { kind: 'stacked' } },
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
        header: t('columns.runtime'),
        size: 128,
        meta: { label: t('columns.runtime'), skeleton: { kind: 'text', width: 'w-20' } },
        cell: ({ row }) => (
          <span className='capitalize text-sm text-foreground-muted'>{row.original.status.currentStatus}</span>
        )
      },
      {
        id: 'access',
        accessorFn: application => t(`access.${outboundAccessMode(application.network.policy)}`),
        header: t('columns.access'),
        size: 228,
        meta: { label: t('columns.access'), compactSlot: 'details', skeleton: { kind: 'text', width: 'w-32' } }
      },
      {
        id: 'destinations',
        header: t('columns.destinations'),
        size: 340,
        enableSorting: false,
        meta: {
          label: t('columns.destinations'),
          compactSlot: 'details',
          showCompactLabel: true,
          skeleton: { kind: 'badge' }
        },
        cell: ({ row }) =>
          row.original.network.policy.enabled ? (
            <AllowlistBadges
              cidrs={row.original.network.policy.allowCidrs}
              internet={row.original.network.policy.allowInternet}
            />
          ) : (
            <AllDestinations />
          )
      },
      {
        id: 'enforcement',
        accessorFn: application => firewallPolicyEnforcement(application).label,
        header: t('columns.enforcement'),
        size: 190,
        meta: { label: t('columns.enforcement'), compactSlot: 'status', skeleton: { kind: 'badge' } },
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
    ],
    [t]
  )
}
