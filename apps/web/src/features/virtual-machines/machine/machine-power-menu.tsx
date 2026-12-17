'use client'

import { IconArrowsMaximize, IconDots } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { MutationButton } from '@/components/ui/mutation-button'
import { isVirtualMachineHostCurrent } from '@/shared/model/machines/machine-list-item'
import { virtualMachineFullPageHref } from '@/shared/model/machines/virtual-machine-links'
import { virtualMachinePowerActions } from '@/shared/model/machines/virtual-machine-power-actions'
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
import type { ConfirmedVirtualMachineAction } from '@/shared/ui/virtual-machine-actions/confirm-virtual-machine-action-dialog'

/**
 * The header's power button and menu. The button is the one quick action (Start, Resume or Shut down); the menu holds
 * the rest, with Force off and Reset behind a confirmation, and Open full page for those who may open the console.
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
    ? virtualMachinePowerActions(machine.state, abilities).filter(action => !(inFlight && action === 'shutdown'))
    : []
  const quick = actions.find(action => action === 'start' || action === 'resume' || action === 'shutdown')
  const rest = actions.filter(action => action !== quick)
  const QuickIcon = quick ? virtualMachineActionIcons[quick] : null

  const run = (action: VirtualMachineLifecycleAction) => {
    if (action === 'force-off' || action === 'reset') onConfirm(action)
    else void runner.run(machine, action)
  }

  return (
    <>
      {quick ? (
        <MutationButton
          size='sm'
          pending={pending === quick}
          pendingLabel={label(quick)}
          disabled={pending !== undefined}
          onClick={() => run(quick)}
        >
          {QuickIcon ? <QuickIcon className='size-4' /> : null}
          {label(quick)}
        </MutationButton>
      ) : null}
      {rest.length > 0 || abilities.openConsole ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size='icon-md'
              variant='secondary'
              data-icon-only
              aria-label={t('menu')}
              disabled={pending !== undefined}
            >
              <IconDots className='size-4' />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align='end'>
            {rest.map(action => {
              const Icon = virtualMachineActionIcons[action]
              return (
                <DropdownMenuItem
                  key={action}
                  onClick={() => run(action)}
                >
                  <Icon className='size-4' />
                  {label(action)}
                </DropdownMenuItem>
              )
            })}
            {rest.length > 0 && abilities.openConsole ? <DropdownMenuSeparator /> : null}
            {abilities.openConsole ? (
              <DropdownMenuItem asChild>
                <Link href={virtualMachineFullPageHref(machine.hostId, machine.uuid)}>
                  <IconArrowsMaximize className='size-4' />
                  {t('openFullPage')}
                </Link>
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </>
  )
}
