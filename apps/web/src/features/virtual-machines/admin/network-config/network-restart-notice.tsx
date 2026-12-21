'use client'

import { useState } from 'react'
import { IconRefresh } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { Notice } from '@/components/ui/notice'
import { useNetworkActions } from '../use-network-actions'
import type { VirtualMachineNetwork } from '@/shared/contracts/virtual-machines'

/**
 * Tells that the running network still uses its previous configuration, and restarts it on request. A restart drops
 * the connection of every attached machine for a moment, so it asks first.
 */
export const NetworkRestartNotice = ({
  network,
  attachedCount
}: {
  network: VirtualMachineNetwork
  attachedCount: number | null
}) => {
  const t = useTranslations('virtualMachines.admin.networks.config.restart')
  const actions = useNetworkActions()
  const [confirming, setConfirming] = useState(false)
  const working = actions.busy.size > 0
  return (
    <>
      <Notice
        tone='warning'
        title={t('title')}
        description={t('description')}
        actions={
          <Button
            type='button'
            size='sm'
            variant='secondary'
            disabled={working}
            onClick={() => setConfirming(true)}
          >
            <IconRefresh className='size-4' />
            {t('action')}
          </Button>
        }
      />
      <ConfirmMutationDialog
        open={confirming}
        tone='warning'
        title={t('confirmTitle', { name: network.name })}
        description={attachedCount === null ? t('confirmUnknown') : t('confirmDescription', { count: attachedCount })}
        confirmLabel={t('action')}
        pendingLabel={t('restarting')}
        pending={working}
        onConfirm={() => void actions.run([network], 'restart').then(() => setConfirming(false))}
        onOpenChange={setConfirming}
      />
    </>
  )
}
