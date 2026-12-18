'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Section } from '@/components/ui/section'
import { StatusDot } from '@/components/ui/status-dot'
import type { VirtualMachineConsoleInfo } from '@/shared/contracts/virtual-machines'

export type CapabilityState = 'on' | 'off' | 'unavailable'

export type ConsoleCapabilityKey = 'vnc' | 'keyboard' | 'pointer' | 'clipboard' | 'automation' | 'viewerInput'

export type ConsoleCapability = {
  key: ConsoleCapabilityKey
  state: CapabilityState
  /** The console state the capability reports, such as `setup-required`; with the reason when there is one. */
  detail: { group: string; value: string } | null
  reason: { group: string; value: string } | null
}

/** What the console can do for the machine, from what the orchestrator reads of it. */
export const consoleCapabilities = (info: VirtualMachineConsoleInfo): ConsoleCapability[] => {
  let vnc: CapabilityState = 'off'
  if (info.vnc.state === 'ready') vnc = 'on'
  else if (info.vnc.state === 'unreachable') vnc = 'unavailable'
  let clipboard: CapabilityState = 'unavailable'
  if (info.clipboard.state === 'agent-connected') clipboard = 'on'
  else if (info.clipboard.state === 'agent-disconnected') clipboard = 'off'
  return [
    {
      key: 'vnc',
      state: vnc,
      detail: { group: 'vncState', value: info.vnc.state },
      reason: info.vnc.reason ? { group: 'vncReason', value: info.vnc.reason } : null
    },
    {
      key: 'keyboard',
      state: 'on',
      detail: null,
      reason: null
    },
    {
      key: 'pointer',
      state: info.pointer === 'tablet' ? 'on' : 'off',
      detail: { group: 'pointerState', value: info.pointer },
      reason: null
    },
    {
      key: 'clipboard',
      state: clipboard,
      detail: { group: 'clipboardState', value: info.clipboard.state },
      reason: info.clipboard.reason ? { group: 'clipboardReason', value: info.clipboard.reason } : null
    },
    {
      key: 'automation',
      state: info.automation.automation === 'active' ? 'on' : 'off',
      detail: { group: 'automationState', value: info.automation.automation },
      reason: null
    },
    {
      key: 'viewerInput',
      state: info.automation.viewerInput === 'allow' ? 'on' : 'off',
      detail: { group: 'viewerInputState', value: info.automation.viewerInput },
      reason: null
    }
  ]
}

const stateTone = { on: 'success', off: 'neutral', unavailable: 'warning' } as const

/** The console's capabilities as a property list: VNC, keyboard, pointer, clipboard, automation and viewer input. */
export const ConsoleCapabilities = ({
  info,
  actions,
  title
}: {
  info: VirtualMachineConsoleInfo
  actions?: ReactNode
  title?: string
}) => {
  const t = useTranslations('virtualMachines.machine.capabilities')
  const tConsole = useTranslations('virtualMachines.admin.machine.console')
  return (
    <Section
      surface='panel'
      title={title ?? t('title')}
      actions={actions}
    >
      <dl className='grid gap-x-8 gap-y-3 sm:grid-cols-2'>
        {consoleCapabilities(info).map(capability => {
          let detail: string | null = null
          if (capability.detail) detail = tConsole(`${capability.detail.group}.${capability.detail.value}` as never)
          else if (capability.key === 'keyboard') detail = info.keyboardLayout.toUpperCase()
          const reason = capability.reason
            ? tConsole(`${capability.reason.group}.${capability.reason.value}` as never)
            : null
          return (
            <div
              key={capability.key}
              className='grid min-w-0 gap-0.5'
            >
              <dt className='text-xs font-medium text-foreground-muted touch:text-sm/5'>
                {t(`names.${capability.key}`)}
              </dt>
              <dd className='min-w-0 text-sm leading-6 touch:text-base/6'>
                <span className='flex flex-wrap items-center gap-x-2 gap-y-1'>
                  <Badge
                    variant={stateTone[capability.state]}
                    icon={
                      <StatusDot
                        tone={stateTone[capability.state]}
                        size='sm'
                        className='mr-1.5'
                      />
                    }
                  >
                    {t(`state.${capability.state}`)}
                  </Badge>
                  {detail ? <span className='text-foreground-muted'>{detail}</span> : null}
                </span>
                {reason ? <span className='block text-xs text-foreground-muted'>{reason}</span> : null}
              </dd>
            </div>
          )
        })}
      </dl>
    </Section>
  )
}
