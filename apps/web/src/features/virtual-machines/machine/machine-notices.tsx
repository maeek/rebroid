'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DiffuseTransition } from '@/components/ui/diffuse-transition'
import { Notice } from '@/components/ui/notice'
import { isVirtualMachineOn } from '@/shared/model/machines/virtual-machine-power-actions'
import { hostNoticeKind, HostReadStatusNotices } from '@/shared/ui/machine-state/host-read-status-notices'
import { useVirtualMachineActionLabels } from '@/shared/ui/virtual-machine-actions/virtual-machine-actions'
import { useMachineFrame } from './machine-frame-context'

/** What concerns the whole machine: a host that is away, a warning of libvirt, a shutdown that does not end. */
export const MachineNotices = () => {
  const t = useTranslations('virtualMachines.machine')
  const tAdmin = useTranslations('virtualMachines.admin')
  const actionLabel = useVirtualMachineActionLabels()
  const { machine, host, runner, abilities, isAdmin, ask } = useMachineFrame()
  const warning = isAdmin ? machine.warning : null
  const stuck = runner.shutdownExpired(machine) && isVirtualMachineOn(machine.state) && abilities.stop
  const hostNotice = hostNoticeKind(host)
  const shown = [hostNotice && `${hostNotice}-${host.state}`, warning && 'warning', stuck && 'stuck'].filter(Boolean)
  return (
    <DiffuseTransition
      state={shown.join(' ') || null}
      gap='1.5rem'
    >
      <div className='grid gap-6'>
        <HostReadStatusNotices hosts={[host]} />
        {warning ? (
          <Notice
            tone='warning'
            title={tAdmin('machines.grid.warningLabel')}
            description={tAdmin('machines.grid.warningMessage', { message: warning.message })}
          />
        ) : null}
        {stuck ? (
          <Notice
            tone='warning'
            title={t('shutdownStuck.title')}
            description={t('shutdownStuck.description')}
            actions={
              <Button
                size='sm'
                variant='secondary'
                disabled={runner.blocks(machine, 'force-off')}
                onClick={() => ask('force-off')}
              >
                {actionLabel('force-off')}
              </Button>
            }
          />
        ) : null}
      </div>
    </DiffuseTransition>
  )
}
