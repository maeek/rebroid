'use client'

import { type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { CopyBlock } from '@/shared/ui/copy-block'
import { YamlTokens } from '@/shared/ui/yaml-tokens'
import type { VirtualMachineAgentCommand } from '@/shared/contracts/virtual-machines'

/** The field of the API that holds the format: a `docker run` command or a Compose file. */
export type AgentCommandFormat = keyof VirtualMachineAgentCommand

/** How to start an agent that serves libvirt alone, and one that serves Docker too. */
export type AgentCommands = { libvirt: VirtualMachineAgentCommand; docker: VirtualMachineAgentCommand }

/** How to start an agent on the host, in the format the admin picks. */
export const AgentCommandBlock = ({
  commands,
  format,
  onFormatChange,
  note
}: {
  commands: VirtualMachineAgentCommand
  format: AgentCommandFormat
  onFormatChange: (format: AgentCommandFormat) => void
  /** What to know about the token. */
  note: ReactNode
}) => {
  const t = useTranslations('virtualMachines.hosts.agent')
  return (
    <CopyBlock
      label={t('command')}
      description={
        <>
          {format === 'compose' ? <>{t('composeDescription')} </> : null}
          {note}
        </>
      }
      value={commands[format]}
      actions={
        <SegmentedControl<AgentCommandFormat>
          aria-label={t('format')}
          size='sm'
          value={format}
          onValueChange={onFormatChange}
          options={[
            { value: 'command', label: 'docker run' },
            { value: 'compose', label: 'Compose' }
          ]}
        />
      }
    >
      {format === 'compose' ? <YamlTokens value={commands.compose} /> : null}
    </CopyBlock>
  )
}
