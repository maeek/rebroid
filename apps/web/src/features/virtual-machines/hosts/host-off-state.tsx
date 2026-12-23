'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { updateHostAction } from '@/server/orchestrator/virtual-machines/actions/host-actions'
import { ActionResultError } from '@/shared/actions/action-result'
import { StateView } from '@/shared/ui/state-view'
import { useHostCache } from './use-host-cache'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

/** The whole overview of a host that is turned off: nothing is read from it, so all there is to do is enable it. */
export const HostOffState = ({ host }: { host: VirtualMachineHost }) => {
  const t = useTranslations('virtualMachines.hosts')
  const failureText = useFailureText()
  const cache = useHostCache()
  const [pending, setPending] = useState(false)

  const enable = async () => {
    if (pending) return
    setPending(true)
    try {
      const result = await updateHostAction(host.id, { enabled: true })
      if (!result.ok) {
        toast({
          title: t('off.enableFailed'),
          ...failureText.toastFields(new ActionResultError(result.error)),
          variant: 'danger'
        })
        return
      }
      cache.replace(result.data)
      void cache.refresh()
    } finally {
      setPending(false)
    }
  }

  return (
    <StateView
      kind='empty'
      artwork='unavailable'
      scope='page'
      headingLevel={2}
      title={t('problem.disabled', { name: host.name })}
      description={t('off.description')}
      actions={[
        {
          label: t('actions.enable'),
          pending,
          pendingLabel: t('off.enabling'),
          onClick: () => void enable()
        }
      ]}
    />
  )
}
