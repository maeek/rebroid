'use client'

import { useEffect, useId, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { IconDeviceMobile, IconPlugConnectedX } from '@tabler/icons-react'
import Link from 'next/link'
import { Skeleton } from '@/components/ui/skeleton'
import { focusRingClassName } from '@/components/ui/surface'
import { sendBff } from '@/lib/http/bff'
import { cn } from '@/lib/utils'
import {
  externalDeviceBffPath,
  type ExternalDevice,
  type ExternalDeviceScreenshot
} from '@/shared/contracts/external-device'
import { externalDeviceSearchArtwork } from '@/shared/contracts/workspace-search'
import {
  externalDeviceHref,
  externalDeviceStatusLabel,
  externalDeviceViewerHref
} from '@/shared/model/applications/external-device-links'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import {
  DeviceFrame,
  DeviceFrameSkeleton,
  type DeviceFrameState,
  type DeviceFrameStatus
} from '@/shared/ui/device-frame/device-frame'
import styles from './device-gallery.module.css'

const frameStatus: Record<ExternalDevice['connection']['state'], DeviceFrameStatus> = {
  disconnected: { label: 'Disconnected', tone: 'warning' },
  connecting: { label: 'Connecting…', tone: 'info' },
  awaiting_android_approval: { label: 'Approve on phone', tone: 'info' },
  awaiting_usb_replug: { label: 'Replug USB', tone: 'warning' },
  awaiting_verification: { label: 'Verify', tone: 'info' },
  ready: { label: 'Connected', tone: 'success' },
  offline: { label: 'Offline', tone: 'warning' }
}

const transportLabel: Record<ExternalDevice['transport'], string> = { usb: 'USB', tcp: 'Wi-Fi' }

/** Captures the phone's screen while its tile is on screen, debounced so scrolling past doesn't request it. */
function useScreenPreview(
  node: RefObject<HTMLElement | null>,
  deviceId: string,
  attachmentId: string | null,
  canPreview: boolean
) {
  const [preview, setPreview] = useState<string>()
  useEffect(() => {
    const element = node.current
    if (!element || !canPreview || !attachmentId || typeof IntersectionObserver === 'undefined') return
    let controller: AbortController | undefined
    let timer: ReturnType<typeof setTimeout>
    const observer = new IntersectionObserver(([entry]) => {
      clearTimeout(timer)
      controller?.abort()
      if (!entry.isIntersecting) {
        setPreview(undefined)
        return
      }
      const capture = new AbortController()
      controller = capture
      timer = setTimeout(() => {
        void sendBff<ExternalDeviceScreenshot>(
          `${externalDeviceBffPath}/${encodeURIComponent(deviceId)}`,
          { action: 'screenshot', attachmentId },
          'POST',
          capture.signal
        )
          .then(result => {
            if (!capture.signal.aborted) setPreview(`data:image/png;base64,${result.pngBase64}`)
          })
          .catch(() => undefined)
      }, 250)
    })
    observer.observe(element)
    return () => {
      clearTimeout(timer)
      controller?.abort()
      observer.disconnect()
    }
  }, [node, deviceId, attachmentId, canPreview])
  return [preview, setPreview] as const
}

function ExternalDeviceFrame({
  device,
  preview,
  onPreviewError,
  onPreviewLoad
}: {
  device: ExternalDevice
  preview?: string
  onPreviewError: () => void
  onPreviewLoad?: (ratio: number) => void
}) {
  const state = device.connection.state
  const offline = state === 'disconnected' || state === 'offline'
  let frameState: DeviceFrameState = 'idle'
  if (state === 'ready') frameState = 'live'
  else if (offline) frameState = 'off'
  return (
    <DeviceFrame
      state={frameState}
      status={{ ...frameStatus[state], title: externalDeviceStatusLabel[state] }}
      media={
        preview ? (
          <img
            src={preview}
            alt={`Screen preview of ${device.name}`}
            onLoad={event => {
              const { naturalWidth, naturalHeight } = event.currentTarget
              if (naturalWidth && naturalHeight) onPreviewLoad?.(naturalWidth / naturalHeight)
            }}
            onError={onPreviewError}
          />
        ) : undefined
      }
    >
      {preview ? null : offline ? (
        <IconPlugConnectedX
          aria-hidden
          className='size-6'
          stroke={1.5}
        />
      ) : (
        <IconDeviceMobile
          aria-hidden
          className='size-6'
          stroke={1.5}
        />
      )}
    </DeviceFrame>
  )
}

/** The inventory tile: the same frame, name and detail line as a virtual device. */
export function ExternalDeviceInventoryTile({
  device,
  canUse,
  canPreview,
  primaryAction,
  identifier
}: {
  device: ExternalDevice
  canUse: boolean
  canPreview: boolean
  primaryAction?: { label: string; href: string }
  identifier?: string
}) {
  const statusId = useId()
  const attachmentId = canUse && device.connection.state === 'ready' ? device.connection.attachmentId : null
  const tile = useRef<HTMLAnchorElement>(null)
  const [preview, setPreview] = useScreenPreview(tile, device.id, attachmentId, canPreview)
  const detail = [transportLabel[device.transport], identifier].filter(Boolean).join(' · ')
  const deviceHref = externalDeviceHref(device.id)
  const quickAction = primaryAction && primaryAction.href !== deviceHref ? primaryAction : undefined
  return (
    <li
      data-external-device={device.id}
      className='group/launcher relative min-w-0 rounded-panel'
    >
      <Link
        ref={tile}
        href={deviceHref}
        prefetch={false}
        aria-label={identifier ? `Open ${device.name} (${identifier})` : `Open ${device.name}`}
        aria-describedby={statusId}
        className={cn(focusRingClassName, 'block rounded-panel touch:select-none')}
      >
        <div className='flex w-full min-w-0 flex-col items-center px-1.5 pt-3 pb-2 text-center'>
          <ExternalDeviceFrame
            device={device}
            preview={canPreview && attachmentId ? preview : undefined}
            onPreviewError={() => setPreview(undefined)}
          />
          <span
            className='mt-2.5 line-clamp-2 w-full text-sm leading-5 font-medium [overflow-wrap:anywhere]'
            title={device.name}
          >
            {device.name}
          </span>
          <span
            className='block h-4 w-full truncate text-xs leading-4 text-foreground-muted'
            title={detail}
          >
            {detail}
          </span>
          <span
            id={statusId}
            className='sr-only'
          >
            {externalDeviceStatusLabel[device.connection.state]}
          </span>
        </div>
      </Link>
      {quickAction ? (
        <div className='pointer-events-none absolute inset-x-1.5 top-3 flex justify-center opacity-0 transition-opacity group-hover/launcher:opacity-100 focus-within:opacity-100 motion-reduce:transition-none [@media(hover:none)]:hidden'>
          <div className='flex aspect-[9/19] w-(--device-frame-width,7.5rem) max-w-full items-center justify-center'>
            <Link
              href={quickAction.href}
              prefetch={false}
              aria-label={`${quickAction.label} — ${device.name}`}
              className={cn(
                focusRingClassName,
                'pointer-events-auto inline-flex h-8 items-center rounded-full bg-white px-3 text-sm font-medium text-black shadow-floating hover:bg-white/90'
              )}
            >
              {quickAction.label.replace(/…$/, '')}
            </Link>
          </div>
        </div>
      ) : null}
    </li>
  )
}

export function DeviceTile({
  device,
  canUse,
  canPreview
}: {
  device: ExternalDevice
  canUse: boolean
  canPreview: boolean
}) {
  const statusId = useId()
  const attachmentId = canUse && device.connection.state === 'ready' ? device.connection.attachmentId : null
  const tile = useRef<HTMLAnchorElement>(null)
  const [preview, setPreview] = useScreenPreview(tile, device.id, attachmentId, canPreview)
  const [imageRatio, setImageRatio] = useState<number>()
  const size = device.connection.displaySize
  const ratio = imageRatio ?? (size ? size.width / size.height : undefined)
  const offline = ['disconnected', 'offline'].includes(device.connection.state)
  const connectionHref = externalDeviceHref(device.id, 'connection')
  let action = 'Connection details'
  if (attachmentId) action = 'Open live screen'
  else if (canUse && offline) action = 'Connect…'
  const actionHref = attachmentId ? externalDeviceViewerHref(device.id, attachmentId) : connectionHref
  return (
    <li
      data-external-device={device.id}
      className={styles.item}
      style={{ '--screen-ratio': ratio } as CSSProperties}
    >
      <Link
        ref={tile}
        href={actionHref}
        prefetch={false}
        aria-label={`${action} — ${device.name}`}
        aria-describedby={statusId}
        className={styles.tile}
      >
        <ExternalDeviceFrame
          device={device}
          preview={canPreview && attachmentId ? preview : undefined}
          onPreviewError={() => setPreview(undefined)}
          onPreviewLoad={setImageRatio}
        />
        <span
          className={styles.name}
          title={device.name}
        >
          {device.name}
        </span>
        <span className={styles.status}>{transportLabel[device.transport]}</span>
        <span
          id={statusId}
          className='sr-only'
        >
          {externalDeviceStatusLabel[device.connection.state]}
        </span>
      </Link>
      {attachmentId && (
        <Link
          href={connectionHref}
          prefetch={false}
          aria-label={`Connection details — ${device.name}`}
          className={styles.details}
        >
          Connection details
        </Link>
      )}
    </li>
  )
}

export function DeviceTileSkeleton() {
  return (
    <li className={styles.item}>
      <div className={styles.tile}>
        <DeviceFrameSkeleton />
        <Skeleton
          as='span'
          className={`${styles.name} h-4 w-20 max-w-full`}
        />
      </div>
    </li>
  )
}

export function DeviceGallery({
  devices,
  canUse,
  canPreview,
  loading = false
}: {
  devices: ExternalDevice[]
  canUse: (device: ExternalDevice) => boolean
  canPreview: boolean
  loading?: boolean
}) {
  const [query, setQuery] = useState('')
  const matchingDevices = (text: string) => {
    const term = text.trim().toLocaleLowerCase()
    return devices.filter(device => device.name.toLocaleLowerCase().includes(term))
  }
  const visibleDevices = matchingDevices(query)
  return (
    <DataGridWorkspace
      search={query}
      searchPlaceholder='Search devices by name'
      searchScopeLabel='Registered devices'
      searchItems={text =>
        matchingDevices(text).map(device => ({
          key: device.id,
          title: device.name,
          artwork: externalDeviceSearchArtwork,
          detail: externalDeviceStatusLabel[device.connection.state],
          href: externalDeviceHref(device.id)
        }))
      }
      onSearchChange={setQuery}
      onSearch={setQuery}
      disabled={loading}
      className='contents [&>div:last-child]:contents'
    >
      <section
        aria-label='Registered devices'
        aria-busy={loading || undefined}
        className={styles.gallery}
      >
        <h2 className='font-medium'>Registered devices</h2>
        {!loading && !visibleDevices.length && (
          <p
            role='status'
            className='mt-4 text-sm text-foreground-muted'
          >
            No devices match this search.
          </p>
        )}
        <ul
          className={styles.track}
          aria-hidden={loading || undefined}
        >
          {loading
            ? [0, 1, 2].map(position => <DeviceTileSkeleton key={position} />)
            : visibleDevices.map(device => (
                <DeviceTile
                  key={device.id + ':' + (device.connection.attachmentId ?? '')}
                  device={device}
                  canUse={canUse(device)}
                  canPreview={canPreview}
                />
              ))}
        </ul>
      </section>
    </DataGridWorkspace>
  )
}
