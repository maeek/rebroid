'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { orchestratorRefusal, type ConsoleClosure } from '@/shared/ui/console-player/console-session'
import { WorkflowDialog } from './remote-desktop-dialogs'
import type { ConsolePlayerProps, ConsolePrompt } from '@/shared/ui/console-player/console-player'
import type { RemoteDesktopProtocol } from '@rebroid/core/contracts/remote-desktop-values'

/** An attempt ends once its question takes the screen's place, so it never answers. */
export const untilAnswered = () => new Promise<never>(() => undefined)

/** Asks whether to connect to a machine beside a workflow that uses it. */
export const useWorkflowQuestion = ({
  protocol,
  automation,
  asksAtOnce
}: {
  protocol: RemoteDesktopProtocol
  automation: ConsolePlayerProps['automation']
  /** The question opens its dialog by itself. */
  asksAtOnce: boolean
}) => {
  const t = useTranslations('virtualMachines.console.remote.workflow')
  /** The person agreed. It counts for that workflow only. */
  const agreed = useRef(false)
  const [waiting, setWaiting] = useState(false)
  const [asking, setAsking] = useState(false)
  const automationActive = automation?.active === true
  useEffect(() => {
    if (!automationActive) agreed.current = false
  }, [automationActive])

  const prompt: ConsolePrompt | null = waiting
    ? { name: 'workflow', title: t('waiting'), actions: [{ label: t('open'), onClick: () => setAsking(true) }] }
    : null
  return {
    prompt,
    /** Mints a session, and asks first when a workflow is in the way. */
    mint: async <T,>(signal: AbortSignal, send: (duringAutomation: boolean) => Promise<T>): Promise<T> => {
      try {
        return await send(agreed.current)
      } catch (error) {
        signal.throwIfAborted()
        if (orchestratorRefusal(error) !== 'rdp_workflow_active') throw error
        setWaiting(true)
        setAsking(asksAtOnce)
        return untilAnswered()
      }
    },
    onClosure: (closure: ConsoleClosure | null) => {
      if (closure === 'workflow') agreed.current = false
    },
    dialog: (
      <WorkflowDialog
        open={waiting && asking}
        onOpenChange={setAsking}
        protocol={protocol}
        onConnect={() => {
          agreed.current = true
          setAsking(false)
          setWaiting(false)
        }}
      />
    )
  }
}
