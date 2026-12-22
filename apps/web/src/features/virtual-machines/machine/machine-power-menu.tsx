'use client'

import { IconChevronDown, IconLoader2, IconPower } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { MutationButton } from '@/components/ui/mutation-button'
import { isVirtualMachineHostCurrent } from '@/shared/model/machines/machine-list-item'
import { virtualMachinePowerActions } from '@/shared/model/machines/virtual-machine-power-actions'
import {
  needsVirtualMachineConfirmation,
  type ConfirmedVirtualMachineAction
} from '@/shared/ui/virtual-machine-actions/confirm-virtual-machine-action-dialog'
import {
  useVirtualMachineActionLabels,
  virtualMachineActionIcons
} from '@/shared/ui/virtual-machine-actions/virtual-machine-actions'
import type { VirtualMachineActionRunner } from '@/hooks/use-virtual-machine-action-runner'
import type {
  HostReadStatus,
  VirtualMachineLifecycleAction,
  VirtualMachineSummary
} from '@/shared/contracts/virtual-machines'
import type { VirtualMachineAbilities } from '@/shared/permissions/virtual-machines'

/**
 * A compact menu for the available lifecycle actions. Confirmation remains with the owning page.
 */
export const MachinePowerMenu = ({
  runner,
  machine,
  host,
  abilities,
  onConfirm
}: {
  runner: VirtualMachineActionRunner
  machine: VirtualMachineSummary
  host: HostReadStatus
  abilities: VirtualMachineAbilities
  /** Asks the page to confirm Force off or Reset; the page owns the dialog so a Notice can open it too. */
  onConfirm: (action: ConfirmedVirtualMachineAction) => void
}) => {
  const t = useTranslations('virtualMachines.machine.header')
  const label = useVirtualMachineActionLabels()
  const inFlight = runner.shutdownInFlight(machine)
  const pending = runner.pending(machine)
  // Actions wait for a host that answers: its reads are what the buttons would act on.
  const actions = isVirtualMachineHostCurrent(host)
    ? virtualMachinePowerActions(machine.state, abilities, { inFlightShutdown: inFlight })
    : []

  const run = (action: VirtualMachineLifecycleAction) => {
    if (needsVirtualMachineConfirmation(action)) onConfirm(action)
    else void runner.run(machine, action)
  }

  if (actions.length === 0) return null
  if (actions.length === 1) {
    const action = actions[0]
    const Icon = virtualMachineActionIcons[action]
    return (
      <MutationButton
        size='md'
        variant={action === 'start' || action === 'resume' ? 'primary' : 'secondary'}
        pending={pending === action}
        pendingLabel={label(action)}
        disabled={runner.blocks(machine, action)}
        onClick={() => run(action)}
      >
        <Icon className='size-4' />
        {label(action)}
      </MutationButton>
    )
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size='md'
          variant='secondary'
          aria-label={t('powerActions')}
          title={t('powerActions')}
          aria-busy={pending !== undefined || undefined}
          disabled={actions.every(action => runner.blocks(machine, action))}
        >
          {pending !== undefined ? (
            <IconLoader2
              aria-hidden
              className='size-4 motion-safe:animate-spin'
            />
          ) : (
            <IconPower
              aria-hidden
              className='size-4'
            />
          )}
          <IconChevronDown
            aria-hidden
            className='size-3.5 text-foreground-muted'
          />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align='end'>
        {actions.map(action => {
          const Icon = virtualMachineActionIcons[action]
          return (
            <DropdownMenuItem
              key={action}
              disabled={runner.blocks(machine, action)}
              onClick={() => run(action)}
            >
              <Icon className='size-4' />
              {label(action)}
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
