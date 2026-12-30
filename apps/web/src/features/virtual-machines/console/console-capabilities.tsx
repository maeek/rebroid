'use client'

import type { ReactNode } from 'react'
import {
  IconClipboard,
  IconDeviceDesktop,
  IconHandClick,
  IconKeyboard,
  IconPointer,
  IconRobot,
  type Icon
} from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { StatusDot } from '@/components/ui/status-dot'
import { cn } from '@/lib/utils'
import { SettingsSection } from '@/shared/ui/settings/settings-layout'
import type { VirtualMachineConsoleInfo } from '@/shared/contracts/virtual-machines'

/** `attention` is a capability that works once someone acts, such as VNC that needs setup. */
type CapabilityState = 'on' | 'off' | 'attention'

type ConsoleCapabilityKey = 'vnc' | 'keyboard' | 'pointer' | 'clipboard' | 'automation' | 'viewerInput'

type ConsoleCapability = {
  key: ConsoleCapabilityKey
  state: CapabilityState
  /** The console state the capability reports, such as `setup-required`. */
  status: { group: string; value: string } | null
  /** Why the capability is not on, when the orchestrator says. */
  reason: { group: string; value: string } | null
}

const icons: Record<ConsoleCapabilityKey, Icon> = {
  vnc: IconDeviceDesktop,
  keyboard: IconKeyboard,
  pointer: IconPointer,
  clipboard: IconClipboard,
  automation: IconRobot,
  viewerInput: IconHandClick
}

/** What the console can do for the machine, from what the orchestrator reads of it. */
const consoleCapabilities = (info: VirtualMachineConsoleInfo): ConsoleCapability[] => {
  const vnc: CapabilityState = info.vnc.state === 'ready' ? 'on' : 'attention'
  let clipboard: CapabilityState = 'attention'
  if (info.clipboard.state === 'agent-connected') clipboard = 'on'
  else if (info.clipboard.state === 'agent-disconnected') clipboard = 'off'
  return [
    {
      key: 'vnc',
      state: vnc,
      status: { group: 'vncState', value: info.vnc.state },
      reason: info.vnc.reason ? { group: 'vncReason', value: info.vnc.reason } : null
    },
    { key: 'keyboard', state: 'on', status: null, reason: null },
    {
      key: 'pointer',
      state: info.pointer === 'tablet' ? 'on' : 'off',
      status: { group: 'pointerState', value: info.pointer },
      reason: null
    },
    {
      key: 'clipboard',
      state: clipboard,
      status: { group: 'clipboardState', value: info.clipboard.state },
      reason: info.clipboard.reason ? { group: 'clipboardReason', value: info.clipboard.reason } : null
    },
    {
      key: 'automation',
      state: info.automation.automation === 'active' ? 'on' : 'off',
      status: { group: 'automationState', value: info.automation.automation },
      reason: null
    },
    {
      key: 'viewerInput',
      state: info.automation.viewerInput === 'allow' ? 'on' : 'off',
      status: { group: 'viewerInputState', value: info.automation.viewerInput },
      reason: null
    }
  ]
}

const stateTone = { on: 'success', off: 'neutral', attention: 'warning' } as const

const statusClassName = {
  on: 'text-foreground',
  off: 'text-foreground-muted',
  attention: 'text-warning'
} as const

/**
 * The console's capabilities, one row each: what the capability does, and where it stands now in one coloured
 * status. A reason replaces the description when the capability is held back.
 */
export const ConsoleCapabilities = ({
  info,
  actions,
  clipboardAction
}: {
  info: VirtualMachineConsoleInfo
  actions?: ReactNode
  /** What makes the clipboard work, in the row that says why it does not. */
  clipboardAction?: ReactNode
}) => {
  const t = useTranslations('virtualMachines.machine.capabilities')
  const tConsole = useTranslations('virtualMachines.admin.machine.console')
  const tLayouts = useTranslations('virtualMachines.machine.console.layouts')
  return (
    <SettingsSection
      title={t('title')}
      description={t('description')}
      actions={actions ? <div className='flex flex-wrap justify-end gap-2'>{actions}</div> : undefined}
    >
      <ul className='grid gap-px overflow-hidden rounded-panel bg-surface-border/45 @min-[48rem]/settings-panel:grid-cols-2'>
        {consoleCapabilities(info).map(capability => {
          const Glyph = icons[capability.key]
          const status = capability.status
            ? tConsole(`${capability.status.group}.${capability.status.value}` as never)
            : tLayouts(info.keyboardLayout as never)
          const reason = capability.reason
            ? tConsole(`${capability.reason.group}.${capability.reason.value}` as never)
            : null
          return (
            <li
              key={capability.key}
              className='flex min-w-0 items-start gap-3.5 bg-surface-editor px-6 py-4 max-sm:px-4'
            >
              <span
                aria-hidden
                className={cn(
                  'grid size-9 shrink-0 place-items-center rounded-control',
                  capability.state === 'attention'
                    ? 'bg-warning/12 text-warning'
                    : 'bg-surface-band text-foreground-muted'
                )}
              >
                <Glyph className='size-[1.125rem]' />
              </span>
              <div className='grid min-w-0 flex-1 gap-1'>
                <div className='flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1'>
                  <span className='text-sm font-medium touch:text-base/6'>{t(`names.${capability.key}`)}</span>
                  <span
                    className={cn(
                      'flex min-w-0 items-center gap-2 text-sm touch:text-base/6',
                      statusClassName[capability.state]
                    )}
                  >
                    <StatusDot
                      tone={stateTone[capability.state]}
                      neutral='muted'
                    />
                    <span className='[overflow-wrap:anywhere]'>{status}</span>
                  </span>
                </div>
                <p className='text-xs leading-5 text-foreground-muted touch:text-sm/5'>
                  {reason ?? t(`about.${capability.key}`)}
                </p>
                {capability.key === 'clipboard' && clipboardAction ? (
                  <div className='mt-1.5 justify-self-start'>{clipboardAction}</div>
                ) : null}
              </div>
            </li>
          )
        })}
      </ul>
    </SettingsSection>
  )
}
