'use client'

import { useTranslations } from 'next-intl'
import { useAction } from '@/hooks/use-action'
import { updateHostAction } from '@/server/orchestrator/virtual-machines/actions/host-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { StateView } from '@/shared/ui/state-view'
import { useHostCache } from './use-host-cache'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

/** The whole overview of a host that is turned off: nothing is read from it, so all there is to do is enable it. */
export const HostOffState = ({ host }: { host: VirtualMachineHost }) => {
  const t = useTranslations('virtualMachines.hosts')
  const cache = useHostCache()
  const { run, pending } = useAction()

  const enable = () =>
    run(
      async () => {
        cache.replace(unwrapActionResult(await updateHostAction({ hostId: host.id, enabled: true })))
        void cache.refresh()
      },
      { failed: t('off.enableFailed') }
    )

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
