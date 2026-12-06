'use client'

import { useEffect, useId, useRef, useState, type CSSProperties } from 'react'
import { IconDeviceMobileOff, IconPhoto } from '@tabler/icons-react'
import Link from 'next/link'
import { Skeleton } from '@/components/ui/skeleton'
import { sendBff } from '@/lib/http/bff'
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
import styles from './device-gallery.module.css'

export function DeviceTile({
  device,
  canUse,
  canPreview,
  inventoryAction,
  identifier
}: {
  device: ExternalDevice
  canUse: boolean
  canPreview: boolean
  inventoryAction?: { label: string; href: string }
  identifier?: string
}) {
  const statusId = useId()
  const attachmentId = canUse && device.connection.state === 'ready' ? device.connection.attachmentId : null
  const tile = useRef<HTMLAnchorElement>(null)
  const [preview, setPreview] = useState<string>()
  const [imageRatio, setImageRatio] = useState<number>()
  useEffect(() => {
    const node = tile.current
    if (!node || !canPreview || !attachmentId || typeof IntersectionObserver === 'undefined') return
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
      // Debounce the capture so scrolling past a phone doesn't request its screen.
      timer = setTimeout(() => {
        void sendBff<ExternalDeviceScreenshot>(
          `${externalDeviceBffPath}/${encodeURIComponent(device.id)}`,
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
    observer.observe(node)
    return () => {
      clearTimeout(timer)
      controller?.abort()
      observer.disconnect()
    }
  }, [device.id, attachmentId, canPreview])
  const size = device.connection.displaySize
  const ratio = imageRatio ?? (size ? size.width / size.height : undefined)
  const offline = ['disconnected', 'offline'].includes(device.connection.state)
  const Placeholder = offline ? IconDeviceMobileOff : IconPhoto
  const connectionHref = externalDeviceHref(device.id, 'connection')
  let action = 'Connection details'
  if (attachmentId) action = 'Open live screen'
  else if (canUse && offline) action = 'Connect…'
  const actionHref =
    inventoryAction?.href ?? (attachmentId ? externalDeviceViewerHref(device.id, attachmentId) : connectionHref)
  const actionLabel = inventoryAction?.label ?? action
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
        aria-label={`${actionLabel} — ${device.name}`}
        aria-describedby={statusId}
        className={styles.tile}
      >
        <div className={styles.frame}>
          {preview && canPreview && attachmentId ? (
            <img
              src={preview}
              alt={`Screen preview of ${device.name}`}
              onLoad={event => {
                const { naturalWidth, naturalHeight } = event.currentTarget
                if (naturalWidth && naturalHeight) setImageRatio(naturalWidth / naturalHeight)
              }}
              onError={() => setPreview(undefined)}
            />
          ) : (
            <Placeholder
              aria-hidden
              size={24}
              stroke={1.5}
            />
          )}
        </div>
        {inventoryAction ? null : (
          <span
            className={styles.name}
            title={device.name}
          >
            {device.name}
          </span>
        )}
        {inventoryAction ? null : (
          <>
            <span
              id={statusId}
              className={styles.status}
            >
              {externalDeviceStatusLabel[device.connection.state]}
            </span>
            <span className={styles.action}>{action}</span>
          </>
        )}
      </Link>
      {inventoryAction && (
        <div className={styles.caption}>
          <Link
            className={styles.name}
            title={device.name}
            href={externalDeviceHref(device.id)}
          >
            {device.name}
          </Link>
          <span
            id={statusId}
            className={styles.status}
          >
            {externalDeviceStatusLabel[device.connection.state]}
          </span>
          {identifier && <span className={styles.status}>{identifier}</span>}
          <Link
            className={styles.action}
            href={actionHref}
            prefetch={false}
          >
            {actionLabel}
          </Link>
        </div>
      )}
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
        <Skeleton className={styles.screenPlaceholder} />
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
