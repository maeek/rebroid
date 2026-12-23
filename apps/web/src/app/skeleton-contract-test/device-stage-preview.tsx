'use client'

import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { previewApp } from '@/features/applications/detail/app-resource-preview-data'
import { ViewerStreamOverlay } from '@/features/applications/viewer/display/display-viewer-shell/surface/viewer-stream-overlay'
import { AppViewer } from '@/features/applications/viewer/player/android-viewer'
import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { ViewerStreamStatus } from '@rebroid/core/android/viewer-stream'

const apps = {
  stopped: { ...previewApp, status: 'stopped', lifecycleStage: 'stopped', failure: null, statusMessage: null },
  provisioning: {
    ...previewApp,
    status: 'provisioning',
    lifecycleStage: 'android_booting',
    failure: null,
    statusMessage: null
  },
  removing: { ...previewApp, status: 'removing', lifecycleStage: 'removing', failure: null, statusMessage: null },
  error: previewApp
} satisfies Record<string, AppDefinition>

const streams: Record<string, ViewerStreamStatus | undefined> = {
  Live: undefined,
  Reconnecting: { code: 'reconnecting', severity: 'warning', blocking: true, message: '' },
  Interrupted: { code: 'stream-error', severity: 'error', blocking: true, message: '' }
}

/** Stands in for the display's own page: a home screen that keeps moving, drawn from here as its scripts are blocked. */
const drawGuest = (frame: HTMLIFrameElement) => {
  const page = frame.contentDocument
  if (!page) return
  const canvas = page.createElement('canvas')
  canvas.width = 540
  canvas.height = 1080
  canvas.style.cssText = 'display:block;width:100%;height:100%'
  page.body.style.margin = '0'
  page.body.replaceChildren(canvas)
  const context = canvas.getContext('2d')
  let tick = 0
  const draw = () => {
    if (!context || !frame.isConnected) return
    tick += 1
    const sky = context.createLinearGradient(0, 0, 540, 1080)
    sky.addColorStop(0, `hsl(${212 + (tick % 20)} 34% 30%)`)
    sky.addColorStop(1, 'hsl(262 24% 46%)')
    context.fillStyle = sky
    context.fillRect(0, 0, 540, 1080)
    for (let icon = 0; icon < 20; icon += 1) {
      context.fillStyle = `hsl(${icon * 47} 38% 66%)`
      context.fillRect(50 + (icon % 4) * 118, 360 + Math.floor(icon / 4) * 130, 86, 86)
    }
    context.fillStyle = 'white'
    context.font = '96px sans-serif'
    context.fillText(`10:${10 + (tick % 50)}`, 150, 220)
    window.setTimeout(draw, 200)
  }
  draw()
}

/** A device's screen in each state it has without a display, and a display whose stream can be cut and brought back. */
export const DeviceStagePreview = ({ view }: { view?: string }) => {
  const [stream, setStream] = useState('Live')
  const frame = useRef<HTMLIFrameElement>(null)
  // The frame of a page rendered on the server has often loaded before React listens to it.
  useEffect(() => {
    if (frame.current?.contentDocument?.URL === 'about:srcdoc') drawGuest(frame.current)
  }, [])
  if (view !== 'stream')
    return (
      <div className='flex justify-center p-6'>
        <AppViewer
          app={apps[view as keyof typeof apps] ?? apps.stopped}
          canStart
          onStart={() => undefined}
        />
      </div>
    )
  return (
    <div className='flex flex-col items-center gap-4 p-6'>
      <div className='flex gap-2'>
        {Object.keys(streams).map(name => (
          <Button
            key={name}
            variant='secondary'
            onClick={() => setStream(name)}
          >
            {name}
          </Button>
        ))}
      </div>
      <div className='relative h-[640px] w-80 overflow-hidden rounded-overlay bg-black'>
        <iframe
          ref={frame}
          title='Display'
          srcDoc='<!doctype html><body></body>'
          onLoad={event => drawGuest(event.currentTarget)}
          className='size-full'
        />
        <ViewerStreamOverlay
          status={streams[stream]}
          retryAction={{ label: 'Retry display', onClick: () => setStream('Live') }}
        />
      </div>
    </div>
  )
}
