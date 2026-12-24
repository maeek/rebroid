'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { DialogHeader } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle
} from '@/components/ui/responsive-dialog'
import { defaultAgentAddress } from '@/shared/model/virtual-machines/agent-address'
import { AgentAddressField, AgentDockerField, HostDialogBody, HostEnrolmentStep } from './host-dialog-parts'
import { useHostEnrolment } from './host-enrolment'
import type { VirtualMachineHost, VirtualMachineHostEnrolment } from '@/shared/contracts/virtual-machines'

/** Makes an enrolment command for an SSH host and follows it until the agent took the host over. */
export const SwitchToAgentDialog = ({
  host,
  dockerEnabled,
  open,
  onOpenChange,
  initial
}: {
  host: VirtualMachineHost
  dockerEnabled: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Opens with a command already made, for previews. */
  initial?: VirtualMachineHostEnrolment
}) => {
  const t = useTranslations('virtualMachines.hosts')
  const enrol = useHostEnrolment(initial)
  const [edited, setEdited] = useState<string | null>(null)
  const [chosenDocker, setChosenDocker] = useState(false)
  const docker = dockerEnabled && chosenDocker
  const address = (edited ?? defaultAgentAddress()).trim()
  const close = () => onOpenChange(false)
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={next => {
        if (!enrol.pending) onOpenChange(next)
      }}
      onOpenChangeComplete={next => {
        if (next) return
        setEdited(null)
        setChosenDocker(false)
        enrol.clear()
      }}
    >
      <ResponsiveDialogContent
        dialogClassName='sm:max-w-2xl'
        drawerClassName='max-h-[92dvh]'
      >
        <HostDialogBody>
          <DialogHeader>
            <ResponsiveDialogTitle className='min-w-0 pe-8 [overflow-wrap:anywhere]'>
              {t('ssh.dialogTitle', { name: host.name })}
            </ResponsiveDialogTitle>
            <ResponsiveDialogDescription>{t('ssh.dialogDescription')}</ResponsiveDialogDescription>
          </DialogHeader>
          {enrol.enrolment ? (
            <HostEnrolmentStep
              host={host}
              enrol={enrol}
              address={address}
              docker={docker}
              onClose={close}
              onDone={close}
            />
          ) : (
            <form
              className='grid min-w-0 gap-4'
              onSubmit={event => {
                event.preventDefault()
                if (address !== '' && !enrol.pending) void enrol.renew(host, address, docker)
              }}
            >
              <AgentAddressField
                value={edited ?? defaultAgentAddress()}
                error={enrol.error?.fieldErrors?.address?.[0]}
                onChange={setEdited}
              />
              {dockerEnabled ? (
                <AgentDockerField
                  checked={docker}
                  onChange={setChosenDocker}
                />
              ) : null}
              <DialogActions
                onCancel={close}
                cancelDisabled={enrol.pending}
                disabled={address === ''}
                pending={enrol.pending}
                pendingLabel={t('agent.renewPending')}
                submitLabel={t('ssh.create')}
              />
            </form>
          )}
        </HostDialogBody>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
