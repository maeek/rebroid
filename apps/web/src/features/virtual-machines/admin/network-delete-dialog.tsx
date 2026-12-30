'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { Notice } from '@/components/ui/notice'
import { readNetworksAttachedMachinesAction } from '@/server/orchestrator/virtual-machines/actions/network-actions'
import { hostResourceKey } from '@/shared/model/virtual-machines/host-resource-key'
import { runBulkItems } from '@/shared/ui/data-grid/run-bulk-action'
import type { VirtualMachineNetwork } from '@/shared/contracts/virtual-machines'

/** Machine names per network key; `null` for a network whose attached machines could not be read. */
type Attached = ReadonlyMap<string, readonly string[] | null>

/** Reads the machines attached to each network while the dialog is open, unless the caller already knows them. */
const useAttachedMachines = (networks: readonly VirtualMachineNetwork[] | null, known?: readonly string[] | null) => {
  const [read, setRead] = useState<{ for: readonly VirtualMachineNetwork[]; attached: Attached } | null>(null)
  const skip = known !== undefined
  useEffect(() => {
    if (!networks || skip) return
    let current = true
    void runBulkItems(
      networks.map(network => ({ hostId: network.hostId, networkName: network.name })),
      readNetworksAttachedMachinesAction
    ).then(
      results => {
        if (!current) return
        const names = results.map(result => ('ok' in result && result.ok ? result.data : null))
        setRead({
          for: networks,
          attached: new Map(networks.map((network, index) => [hostResourceKey(network), names[index]]))
        })
      },
      // Only a redirect rejects, and it is already leaving the page.
      () => undefined
    )
    return () => {
      current = false
    }
  }, [networks, skip])
  const attached: Attached = read && read.for === networks ? read.attached : new Map()
  return { attached, loaded: !networks || skip || read?.for === networks }
}

/**
 * Confirms deleting stopped networks. Machines attached to a deleted network lose it, so the dialog names them first.
 * One network can ask for its name to be typed; several ask for a plain confirmation.
 */
export const DeleteNetworksDialog = ({
  networks,
  pending,
  typedConfirmation = false,
  knownAttached,
  onConfirm,
  onOpenChange
}: {
  /** The networks to delete; null while the dialog is closed. */
  networks: readonly VirtualMachineNetwork[] | null
  pending: boolean
  /** Asks for the network's name before the confirm button works. Only for a single network. */
  typedConfirmation?: boolean
  /** The attached machines when the page already read them; `null` when that read failed. */
  knownAttached?: readonly string[] | null
  onConfirm: () => void
  onOpenChange: (open: boolean) => void
}) => {
  const t = useTranslations('virtualMachines.admin.networks.delete')
  const { attached, loaded } = useAttachedMachines(networks, knownAttached)
  const count = networks?.length ?? 0
  const single = networks?.length === 1 ? networks[0] : null
  const names =
    knownAttached !== undefined
      ? (knownAttached ?? [])
      : (networks?.flatMap(network => attached.get(hostResourceKey(network)) ?? []) ?? [])
  const unreadable =
    knownAttached !== undefined
      ? knownAttached === null
      : loaded && (networks?.some(network => attached.get(hostResourceKey(network)) === null) ?? false)

  return (
    <ConfirmMutationDialog
      open={networks !== null}
      title={single ? t('title', { name: single.name }) : t('bulkTitle', { count })}
      description={t('description')}
      confirmLabel={single ? t('confirm') : t('bulkConfirm', { count })}
      pendingLabel={t('deleting')}
      confirmationText={typedConfirmation && single ? single.name : undefined}
      confirmDisabled={!loaded}
      pending={pending}
      onConfirm={onConfirm}
      onOpenChange={onOpenChange}
    >
      {names.length > 0 ? (
        <Notice
          tone='warning'
          title={t('attachedTitle', { count: names.length })}
          description={t('attachedDescription', {
            names: names.slice(0, 5).join(', '),
            more: Math.max(0, names.length - 5)
          })}
        />
      ) : null}
      {unreadable ? (
        <Notice
          tone='info'
          title={t('attachedUnknown')}
        />
      ) : null}
    </ConfirmMutationDialog>
  )
}
