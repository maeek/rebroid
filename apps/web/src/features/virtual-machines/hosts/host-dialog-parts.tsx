'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DialogFooter } from '@/components/ui/dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { enrolledAgentConnected, HostEnrolment, type useHostEnrolment } from './host-enrolment'
import type { AgentCommandFormat } from './agent-command'
import type { AgentServices } from './agent-services'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

/** Where the agent reaches this instance. */
export const AgentAddressField = ({
  value,
  error,
  onChange
}: {
  value: string
  error?: string
  onChange: (value: string) => void
}) => {
  const t = useTranslations('virtualMachines.hosts.addDialog')
  return (
    <FormField
      layout='vertical'
      label={t('address')}
      description={t('addressDescription')}
      required
      error={error}
    >
      <Input
        name='address'
        required
        maxLength={255}
        autoComplete='off'
        autoCapitalize='none'
        spellCheck={false}
        value={value}
        onChange={event => onChange(event.target.value)}
      />
    </FormField>
  )
}

/** A dialog's last step: the command to run on the host, until its agent is connected. */
export const HostEnrolmentStep = ({
  host,
  enrol,
  address,
  services,
  format,
  onClose,
  onDone
}: {
  host: VirtualMachineHost
  enrol: ReturnType<typeof useHostEnrolment>
  address: string
  services: Omit<AgentServices, 'virtualMachines'>
  /** The format chosen before this step. */
  format?: AgentCommandFormat
  onClose: () => void
  onDone: () => void
}) => {
  const t = useTranslations('virtualMachines.hosts.addDialog')
  if (!enrol.enrolment) return null
  return (
    <>
      <HostEnrolment
        host={host}
        enrolment={enrol.enrolment}
        renewing={enrol.pending}
        initialFormat={format}
        onRenew={() => void enrol.renew(host, address, services)}
      />
      <DialogFooter>
        {enrolledAgentConnected(host) ? (
          <Button
            type='button'
            onClick={onDone}
          >
            {t('done')}
          </Button>
        ) : (
          <Button
            type='button'
            variant='secondary'
            onClick={onClose}
          >
            {t('finishLater')}
          </Button>
        )}
      </DialogFooter>
    </>
  )
}
