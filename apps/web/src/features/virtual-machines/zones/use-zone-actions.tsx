'use client'

import { useState } from 'react'
import { IconToggleLeft, IconToggleRight, IconTrash } from '@tabler/icons-react'
import { defaultZoneId } from '@rebroid/core/contracts/zone-values'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { useAction } from '@/hooks/use-action'
import { toast } from '@/hooks/use-toast'
import { deleteZoneAction, updateZoneAction } from '@/server/orchestrator/zones/actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { zoneLosses } from '@/shared/model/zones/zone-access'
import { machineActionGroups, type MachineActionGroup } from '@/shared/ui/machine-actions/machine-action'
import { zoneDirectoryQueryKey } from '@/shared/ui/zones/use-zone-directory'
import { ZoneLosses } from '@/shared/ui/zones/zone-losses'
import type { Zone, ZoneDirectory } from '@/shared/contracts/zones'

/** Reads the page again, and lets the forms of other pages read the zones again. */
export const useZonesRefresh = () => {
  const queryClient = useQueryClient()
  const router = useRouter()
  return () => {
    router.refresh()
    void queryClient.invalidateQueries({ queryKey: zoneDirectoryQueryKey })
  }
}

/**
 * Enables, disables and deletes a zone. The list and the page of a zone share it. What takes an agent from somebody
 * asks first and says from whom. Render `dialogs` once.
 */
export const useZoneActions = ({
  directory,
  onDeleted
}: {
  directory: ZoneDirectory | undefined
  onDeleted?: () => void
}) => {
  const t = useTranslations('zones')
  const refresh = useZonesRefresh()
  const { run, pending } = useAction()
  const [asked, setAsked] = useState<{ kind: 'disable' | 'delete'; zone: Zone } | null>(null)

  const setEnabled = (zone: Zone, enabled: boolean) =>
    run(
      async () => {
        unwrapActionResult(await updateZoneAction({ id: zone.id, enabled }))
        toast({ title: t(enabled ? 'toasts.enabled' : 'toasts.disabled', { name: zone.name }), variant: 'success' })
        setAsked(null)
        refresh()
      },
      { failed: t('toasts.saveFailed') }
    )
  const remove = (zone: Zone) =>
    run(
      async () => {
        unwrapActionResult(await deleteZoneAction(zone.id))
        toast({ title: t('toasts.deleted', { name: zone.name }), variant: 'success' })
        setAsked(null)
        refresh()
        onDeleted?.()
      },
      { failed: t('toasts.deleteFailed') }
    )

  // Both leave every account without what the zone gave it.
  const without = (zone: Zone) => directory?.zones.filter(({ id }) => id !== zone.id) ?? []
  const losses = directory && asked ? zoneLosses(directory.zones, without(asked.zone), directory.people) : []
  const words = asked?.kind ?? 'delete'

  return {
    pending,
    askDelete: (zone: Zone) => setAsked({ kind: 'delete', zone }),
    groupsFor: (zone: Zone): MachineActionGroup[] =>
      machineActionGroups({
        edit: [
          zone.enabled
            ? {
                id: 'disable',
                label: t('actions.disable'),
                icon: IconToggleLeft,
                disabled: pending,
                onSelect: () => setAsked({ kind: 'disable', zone })
              }
            : {
                id: 'enable',
                label: t('actions.enable'),
                icon: IconToggleRight,
                disabled: pending,
                onSelect: () => void setEnabled(zone, true)
              }
        ],
        danger: [
          zone.id !== defaultZoneId && {
            id: 'delete',
            label: t('actions.delete'),
            icon: IconTrash,
            disabled: pending,
            onSelect: () => setAsked({ kind: 'delete', zone })
          }
        ]
      }),
    dialogs: (
      <ConfirmMutationDialog
        open={asked !== null}
        tone={words === 'disable' ? 'warning' : 'danger'}
        title={t(`confirm.${words}.title`, { name: asked?.zone.name ?? '' })}
        description={losses.length > 0 ? t('losses.before') : t('losses.nobody')}
        confirmLabel={t(`confirm.${words}.action`)}
        pending={pending}
        pendingLabel={t(`confirm.${words}.pending`)}
        onConfirm={() => {
          if (asked) void (asked.kind === 'delete' ? remove(asked.zone) : setEnabled(asked.zone, false))
        }}
        onOpenChange={open => {
          if (!open) setAsked(null)
        }}
      >
        {losses.length > 0 ? (
          <ZoneLosses
            losses={losses}
            hosts={directory?.hosts ?? []}
          />
        ) : null}
      </ConfirmMutationDialog>
    )
  }
}

export type ZoneActions = ReturnType<typeof useZoneActions>
