'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { defaultAgentAddress } from '@/shared/model/virtual-machines/agent-address'
import { AgentServicesField } from './agent-services-field'
import { AgentAddressField, HostEnrolmentStep } from './host-dialog-parts'
import { useHostEnrolment } from './host-enrolment'
import type { AgentServices } from './agent-services'
import type { VirtualMachineHost, VirtualMachineHostEnrolment } from '@/shared/contracts/virtual-machines'

/** What SSH reaches, which an agent keeps. */
const sshServices: AgentServices = { virtualMachines: true, docker: false, containerWorkspaces: false }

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
  const [chosen, setChosen] = useState(sshServices)
  const services = dockerEnabled ? chosen : sshServices
  const address = (edited ?? defaultAgentAddress()).trim()
  const close = () => onOpenChange(false)
  return (
    <FormDialog
      open={open}
      onOpenChange={next => {
        // The step after the form can ask for a new command too.
        if (!enrol.pending) onOpenChange(next)
      }}
      onClosed={() => {
        setEdited(null)
        setChosen(sshServices)
        enrol.clear()
      }}
      title={t('ssh.dialogTitle', { name: host.name })}
      description={t('ssh.dialogDescription')}
      size='2xl'
    >
      {enrol.enrolment ? (
        <HostEnrolmentStep
          host={host}
          enrol={enrol}
          address={address}
          services={services}
          onClose={close}
          onDone={close}
        />
      ) : (
        <DialogForm
          browserValidation
          submitLabel={t('ssh.create')}
          pendingLabel={t('agent.renewPending')}
          submitDisabled={address === ''}
          pending={enrol.pending}
          failed={enrol.error !== null}
          onSubmit={() => {
            if (address !== '') void enrol.renew(host, address, services)
          }}
        >
          {dockerEnabled ? (
            <AgentServicesField
              value={services}
              fixed='virtualMachines'
              onChange={setChosen}
            />
          ) : null}
          <AgentAddressField
            value={edited ?? defaultAgentAddress()}
            error={enrol.error?.fieldErrors?.address?.[0]}
            onChange={setEdited}
          />
        </DialogForm>
      )}
    </FormDialog>
  )
}
