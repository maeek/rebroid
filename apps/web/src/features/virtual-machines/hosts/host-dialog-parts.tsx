'use client'

import { type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { DialogFooter } from '@/components/ui/dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { useResponsiveDialogMode } from '@/components/ui/responsive-dialog'
import { cn } from '@/lib/utils'
import { enrolledAgentConnected, HostEnrolment, type useHostEnrolment } from './host-enrolment'
import type { AgentCommandFormat } from './agent-command'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

export const HostDialogBody = ({ children }: { children: ReactNode }) => {
  const mode = useResponsiveDialogMode()
  return <div className={cn('grid gap-4', mode === 'drawer' && 'min-h-0 overflow-y-auto px-5 pb-5')}>{children}</div>
}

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

/** Whether the agent serves the Docker engine of the host too. Shown only while Docker is on. */
export const AgentDockerField = ({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) => {
  const t = useTranslations('virtualMachines.hosts.addDialog')
  return (
    <FormField
      layout='horizontal'
      label={t('docker')}
      description={t('dockerDescription')}
    >
      <Checkbox
        checked={checked}
        onCheckedChange={next => onChange(next === true)}
      />
    </FormField>
  )
}

/** A dialog's last step: the command to run on the host, until its agent is connected. */
export const HostEnrolmentStep = ({
  host,
  enrol,
  address,
  docker,
  format,
  onClose,
  onDone
}: {
  host: VirtualMachineHost
  enrol: ReturnType<typeof useHostEnrolment>
  address: string
  docker: boolean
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
        onRenew={() => void enrol.renew(host, address, docker)}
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
