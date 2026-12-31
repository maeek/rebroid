import { useTranslations } from 'next-intl'
import { Stepper } from '@/components/ui/stepper'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

export type AddHostStep = 'details' | 'agent' | 'authorize' | 'connect'
export type AddedHostKind = Exclude<VirtualMachineHost['kind'], 'local'>

const stepsOf: Record<AddedHostKind, readonly AddHostStep[]> = {
  agent: ['details', 'agent'],
  ssh: ['details', 'authorize', 'connect']
}

/** The steps of adding one kind of host. */
export const AddHostStepper = ({ kind, current }: { kind: AddedHostKind; current: AddHostStep }) => {
  const t = useTranslations('virtualMachines.hosts.addDialog')
  const steps = stepsOf[kind]
  return (
    <Stepper
      label={t('stepsLabel')}
      position={t('stepOf', {
        current: String(steps.indexOf(current) + 1),
        total: String(steps.length),
        name: t(`steps.${current}`)
      })}
      steps={steps.map(id => ({ id, label: t(`steps.${id}`) }))}
      current={current}
    />
  )
}
