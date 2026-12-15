'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { viewerControlCommandEventType } from '@/features/applications/viewer/player/viewer-keyboard-relay'
import { toast } from '@/hooks/use-toast'
import { sendApplicationViewerControlAction } from '@/server/orchestrator/applications/actions/runtime/viewer-actions'
import type { ViewerControlCommandEventDetail } from '@/features/applications/viewer/player/viewer-keyboard-relay'
import type { ViewerTranslator } from '@/features/applications/viewer/viewer-translator'
import type { ApplicationViewerControlCommand } from '@/shared/contracts/application'

const maxPendingCommands = 8
const isRepeatable = (command: ApplicationViewerControlCommand) => command === 'volume-up' || command === 'volume-down'

const controlErrorDescription = (t: ViewerTranslator<'viewer.controls'>, error: unknown) => {
  const message = error instanceof Error ? error.message.trim() : ''
  const lowerMessage = message.toLowerCase()
  const genericErrorTerms = ['sidecar', 'adb', 'nestjs', 'nextjs', 'next.js', 'fetch failed']

  if (!message || genericErrorTerms.some(term => lowerMessage.includes(term))) {
    return t('sendFailedDescription')
  }

  return message
}

const dispatchLocalViewerCommand = (command: ApplicationViewerControlCommand, surfaceId?: string) => {
  let onResult: (error?: string) => void = () => undefined
  const result = new Promise<void>((resolve, reject) => {
    onResult = error => {
      if (error) reject(new Error(error))
      else resolve()
    }
  })
  const event = new CustomEvent<ViewerControlCommandEventDetail>(viewerControlCommandEventType, {
    cancelable: true,
    detail: { command, surfaceId, onResult }
  })
  return window.dispatchEvent(event) ? undefined : result
}

interface ControlQueue {
  key: string
  appId: string
  surfaceId?: string
  baseControlsDisabled: boolean
  active: boolean
  commands: ApplicationViewerControlCommand[]
}

export const useViewerControlSender = ({
  appId,
  baseControlsDisabled,
  surfaceId,
  frameKey
}: {
  appId: string
  baseControlsDisabled: boolean
  surfaceId?: string
  frameKey?: string
}) => {
  const t = useTranslations('viewer.controls')
  // A new target or control state starts a new queue; commands pending for the old one are dropped.
  const queueKey = JSON.stringify([appId, surfaceId ?? null, frameKey ?? null, baseControlsDisabled])
  const queueRef = useRef<ControlQueue | null>(null)
  const [feedback, setFeedback] = useState<{ queue: ControlQueue; commands: ApplicationViewerControlCommand[] }>()
  const pending = feedback && feedback.queue.key === queueKey && feedback.queue.active ? feedback.commands : []
  useLayoutEffect(() => {
    const queue: ControlQueue = { key: queueKey, appId, surfaceId, baseControlsDisabled, active: true, commands: [] }
    queueRef.current = queue
    return () => {
      queue.active = false
      queue.commands.length = 0
      if (queueRef.current === queue) queueRef.current = null
    }
  }, [appId, baseControlsDisabled, queueKey, surfaceId])

  const publishPending = (queue: ControlQueue) => {
    if (queue.active) setFeedback({ queue, commands: [...queue.commands] })
  }

  const drain = async (queue: ControlQueue) => {
    let usingDisplay = false
    while (queue.active && queue.commands.length > 0) {
      const command = queue.commands[0]
      try {
        const local = dispatchLocalViewerCommand(command, queue.surfaceId)
        if (local) {
          usingDisplay = true
          await local
        } else if (!usingDisplay && (!queue.surfaceId || queue.surfaceId === 'main'))
          await sendApplicationViewerControlAction(queue.appId, command)
        else throw new Error(t('notConnected'))
      } catch (error) {
        if (!queue.active) return
        const description = controlErrorDescription(t, error)
        toast({
          title: t('sendFailed'),
          description: queue.commands.length > 1 ? t('pendingCleared', { description }) : description,
          variant: 'danger'
        })
        queue.commands.length = 0
        publishPending(queue)
        return
      }
      queue.commands.shift()
      publishPending(queue)
    }
  }

  const isDisabled = (
    command: ApplicationViewerControlCommand,
    commands: ApplicationViewerControlCommand[],
    controlsDisabled: boolean
  ) =>
    controlsDisabled || commands.length >= maxPendingCommands || (!isRepeatable(command) && commands.includes(command))

  const commandDisabled = (command: ApplicationViewerControlCommand) =>
    isDisabled(command, pending, baseControlsDisabled)

  const sendControl = (command: ApplicationViewerControlCommand) => {
    const queue = queueRef.current
    if (!queue?.active || isDisabled(command, queue.commands, queue.baseControlsDisabled)) return
    queue.commands.push(command)
    publishPending(queue)
    if (queue.commands.length === 1) void drain(queue)
  }

  return {
    commandDisabled,
    isCommandPending: (command: ApplicationViewerControlCommand) => pending.includes(command),
    sendControl
  }
}
