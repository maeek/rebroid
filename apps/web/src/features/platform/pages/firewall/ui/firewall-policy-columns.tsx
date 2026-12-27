'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { ApplicationReference } from '@/features/platform/components/application-reference'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { outboundAccessMode, type OutboundAccessMode } from '@/shared/model/network/outbound-policy'
import { DataGridStatus, DataGridTags } from '@/shared/ui/data-grid/data-grid-cells'
import { firewallPolicyEnforcement } from '../model/firewall-settings-model'
import type { FirewallPolicyApplication } from '@/shared/contracts/application'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import styles from '@/shared/ui/data-grid/data-grid-table.module.css'

/** From the least access to the most, in every language. */
const accessRank: Record<OutboundAccessMode, number> = { approved: 0, internet: 1, unrestricted: 2 }
const accessRankOf = ({ network }: FirewallPolicyApplication) => accessRank[outboundAccessMode(network.policy)]

const AllowlistBadges = ({ cidrs, internet }: { cidrs: string[]; internet: boolean }) => {
  const t = useTranslations('platformFirewall.destinations')
  if (cidrs.length === 0) {
    return <span className='text-sm text-foreground-muted'>{internet ? t('internetOnly') : t('defaultsOnly')}</span>
  }
  return (
    <div className='flex items-center gap-2'>
      {internet ? <span className='shrink-0 text-sm text-foreground-muted'>{t('internetPlus')}</span> : null}
      <DataGridTags items={cidrs.map(cidr => ({ key: cidr, label: cidr }))} />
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
        sortFn: (left, right) => accessRankOf(left.original) - accessRankOf(right.original),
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
