'use client'

import { useTranslations } from 'next-intl'
import { toast } from '@/hooks/use-toast'
import type { VirtualMachineCreateResponse } from '@/shared/contracts/virtual-machines'

/** Reports a created machine, with a warning when a step after creating it failed. */
export const useMachineCreatedToast = () => {
  const t = useTranslations('virtualMachines.provisioning')
  return ({ machine, incomplete }: VirtualMachineCreateResponse, starting: boolean) => {
    const name = machine.displayName ?? machine.name
    const failed = incomplete.length > 0
    toast({
      title: starting ? t('createdStarting', { name }) : t('created', { name }),
      description: failed ? t('autostartFailed') : undefined,
      variant: failed ? 'warning' : 'success'
    })
  }
}
