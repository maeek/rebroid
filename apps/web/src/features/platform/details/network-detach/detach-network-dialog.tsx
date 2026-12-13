'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { Notice } from '@/components/ui/notice'
import { toast } from '@/hooks/use-toast'
import { failureToastFields } from '@/lib/error-utils'
import { detachPlatformNetworkContainerAction } from '@/server/orchestrator/platform/network-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { planNetworkDetach, type NetworkDetachContainer, type NetworkDetachNetwork } from './network-detach-plan'

export type NetworkDetachTarget = {
  network: NetworkDetachNetwork
  container: NetworkDetachContainer
  /** Containers left on the network after this one is detached. */
  remainingOnNetwork: number
}

export const DetachNetworkDialog = ({
  target,
  onOpenChange
}: {
  target: NetworkDetachTarget | null
  onOpenChange: (open: boolean) => void
}) => {
  const router = useRouter()
  const [pending, setPending] = useState(false)
  const containerName = target ? (target.container.names[0] ?? target.container.shortId) : ''
  const plan = target ? planNetworkDetach(target.network, target.container, target.remainingOnNetwork) : null
  const blocked = plan?.kind === 'blocked'

  const detach = async () => {
    if (!target || blocked) return
    setPending(true)
    try {
      unwrapActionResult(await detachPlatformNetworkContainerAction(target.network.id, target.container.id))
      toast({ title: `Detached ${containerName} from ${target.network.name}` })
      onOpenChange(false)
      router.refresh()
    } catch (error) {
      toast({ title: 'Could not detach the container', ...failureToastFields(error), variant: 'danger' })
    } finally {
      setPending(false)
    }
  }

  return (
    <ConfirmMutationDialog
      open={Boolean(target)}
      tone='warning'
      title={target ? `Detach “${containerName}” from “${target.network.name}”?` : 'Detach container'}
      description={
        blocked
          ? 'Rebroid manages this connection, so it cannot be detached here.'
          : 'Docker removes the container from this network. It keeps its other networks and keeps running.'
      }
      cancelLabel={blocked ? 'Close' : 'Cancel'}
      confirmLabel='Detach'
      confirmDisabled={blocked}
      pending={pending}
      pendingLabel='Detaching…'
      onConfirm={() => void detach()}
      onOpenChange={onOpenChange}
    >
      {plan?.kind === 'blocked' ? (
        <Notice
          tone='warning'
          description={plan.reason}
          actions={
            plan.link ? (
              <Button
                asChild
                variant='secondary'
                size='sm'
              >
                <Link href={plan.link.href}>{plan.link.label}</Link>
              </Button>
            ) : undefined
          }
        />
      ) : null}
      {plan?.kind === 'allowed' ? (
        <ul className='grid list-disc gap-1.5 pl-5 text-sm leading-relaxed text-foreground-muted'>
          {plan.warnings.map(warning => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      ) : null}
    </ConfirmMutationDialog>
  )
}
