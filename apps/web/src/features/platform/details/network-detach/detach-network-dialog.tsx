'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { detachPlatformNetworkContainerAction } from '@/server/orchestrator/platform/network-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import {
  planNetworkDetach,
  type NetworkDetachContainer,
  type NetworkDetachNetwork,
  type NetworkDetachTranslator
} from './network-detach-plan'

export type NetworkDetachTarget = {
  network: NetworkDetachNetwork
  container: NetworkDetachContainer
  /** Containers left on the network after this one is detached. */
  remainingOnNetwork: number
}

const dialogTitle = (
  t: NetworkDetachTranslator,
  target: NetworkDetachTarget | null,
  containerName: string,
  blocked: boolean
) => {
  if (!target) return t('title.empty')
  const values = { container: containerName, network: target.network.name }
  return blocked ? t('title.blocked', values) : t('title.confirm', values)
}

export const DetachNetworkDialog = ({
  target,
  onOpenChange
}: {
  target: NetworkDetachTarget | null
  onOpenChange: (open: boolean) => void
}) => {
  const t = useTranslations('platformDetails.networkDetach')
  const tCommon = useTranslations('common.actions')
  const failureText = useFailureText()
  const router = useRouter()
  const [pending, setPending] = useState(false)
  const containerName = target ? (target.container.names[0] ?? target.container.shortId) : ''
  const plan = target ? planNetworkDetach(t, target.network, target.container, target.remainingOnNetwork) : null
  const blocked = plan?.kind === 'blocked'

  const detach = async () => {
    if (!target || blocked) return
    setPending(true)
    try {
      unwrapActionResult(await detachPlatformNetworkContainerAction(target.network.id, target.container.id))
      toast({ title: t('done', { container: containerName, network: target.network.name }) })
      onOpenChange(false)
      router.refresh()
    } catch (error) {
      toast({ title: t('errorTitle'), ...failureText.toastFields(error), variant: 'danger' })
    } finally {
      setPending(false)
    }
  }

  return (
    <ConfirmMutationDialog
      open={Boolean(target)}
      tone='warning'
      title={dialogTitle(t, target, containerName, blocked)}
      description={plan?.kind === 'blocked' ? plan.reason : t('description')}
      cancelLabel={blocked ? tCommon('close') : tCommon('cancel')}
      confirmLabel={t('confirm')}
      confirmDisabled={blocked}
      pending={pending}
      pendingLabel={t('pending')}
      onConfirm={() => void detach()}
      onOpenChange={onOpenChange}
    >
      {plan?.kind === 'blocked' && plan.link ? (
        <Button
          asChild
          variant='secondary'
          className='justify-self-start'
        >
          <Link href={plan.link.href}>{plan.link.label}</Link>
        </Button>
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
