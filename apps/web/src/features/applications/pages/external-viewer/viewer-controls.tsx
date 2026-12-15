'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from '@/hooks/use-toast'
import { useValueChange } from '@/hooks/use-value-change'
import { sendBff } from '@/lib/http/bff'
import {
  externalDeviceBffPath,
  type ExternalDeviceScreenshot,
  type ExternalViewerGrant
} from '@/shared/contracts/external-device'
import { useDisplayViewerControls } from '../../viewer/display/display-viewer-shell/display-viewer-context'
import { renderControlIcon } from '../../viewer/display/viewer-control-bar/commands/command-groups'
import { ViewerControlContext } from '../../viewer/display/viewer-control-bar/viewer-control-context'

export function ExternalViewerControls({
  grant,
  deviceId,
  attachmentId,
  children
}: {
  grant: ExternalViewerGrant
  deviceId: string
  attachmentId: string
  children: ReactNode
}) {
  const t = useTranslations('applications.externalViewer.actionFailed')
  const controls = useDisplayViewerControls()
  const [pending, setPending] = useState('')
  const lifetime = useRef<AbortController | null>(null)
  useValueChange([grant.session.id, attachmentId], () => setPending(''))
  useEffect(() => {
    const controller = new AbortController()
    lifetime.current = controller
    return () => controller.abort()
  }, [grant.session.id, attachmentId])
  const run = async (command: string) => {
    const signal = lifetime.current?.signal
    if (pending || !signal || signal.aborted) return
    setPending(command)
    try {
      if (command === 'screenshot') {
        const { pngBase64 } = await sendBff<ExternalDeviceScreenshot>(
          `${externalDeviceBffPath}/${encodeURIComponent(deviceId)}`,
          { action: command, attachmentId },
          'POST',
          signal
        )
        if (signal.aborted) return
        const download = document.createElement('a')
        download.href = 'data:image/png;base64,' + pngBase64
        download.download = 'android-screenshot.png'
        download.click()
      } else {
        const response = await fetch(
          `/external-display/rebroid/display/public/sessions/${encodeURIComponent(grant.session.id)}/actions`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ command }),
            signal: AbortSignal.any([signal, AbortSignal.timeout(6000)])
          }
        )
        if (!response.ok) throw new Error()
      }
    } catch {
      if (signal.aborted) return
      toast({
        title: t('title'),
        description: t('description'),
        variant: 'danger'
      })
    } finally {
      if (!signal.aborted) setPending('')
    }
  }
  const controlsDisabled = !grant.canControl || controls.streamBlocked
  return (
    <ViewerControlContext.Provider
      value={{
        canCaptureScreenshot: grant.canScreenshot,
        canControl: grant.canControl,
        controlsDisabled,
        commandDisabled: () => controlsDisabled || Boolean(pending),
        isCommandPending: command => command === pending,
        controlIcon: (command, icon) => renderControlIcon(command === pending, icon),
        fullscreen: controls.fullscreen,
        isCapturing: pending === 'screenshot',
        keyboardCaptureEnabled: controls.keyboardCaptureEnabled,
        runtimeAvailable: true,
        sendControl: command => void run(command),
        onCaptureScreenshot: () => void run('screenshot'),
        onOpenPopout: controls.onOpenPopout,
        onToggleFullscreen: controls.onToggleFullscreen,
        onToggleKeyboardCapture: controls.onToggleKeyboardCapture
      }}
    >
      {children}
    </ViewerControlContext.Provider>
  )
}
