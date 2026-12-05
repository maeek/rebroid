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
import {
  externalDeviceHref,
  externalDeviceStatusLabel,
  externalDeviceViewerHref
} from '@/shared/model/applications/external-device-links'
import { SearchField } from '@/shared/ui/search-field'
import styles from './device-gallery.module.css'

function DeviceTile({ device, canUse, canPreview }: { device: ExternalDevice; canUse: boolean; canPreview: boolean }) {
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
  return (
    <li
      className={styles.item}
      style={{ '--screen-ratio': ratio } as CSSProperties}
    >
      <Link
        ref={tile}
        href={attachmentId ? externalDeviceViewerHref(device.id, attachmentId) : connectionHref}
        prefetch={false}
        aria-label={`${action} — ${device.name}`}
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
        <span className={styles.name}>{device.name}</span>
        <span
          id={statusId}
          className={styles.status}
        >
          {externalDeviceStatusLabel[device.connection.state]}
        </span>
        <span className={styles.action}>{action}</span>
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
  const search = query.trim().toLocaleLowerCase()
  const visibleDevices = devices.filter(device => device.name.toLocaleLowerCase().includes(search))
  return (
    <section
      aria-label='Registered devices'
      aria-busy={loading || undefined}
      className={styles.gallery}
    >
      <div className='flex flex-wrap items-center justify-between gap-3'>
        <h2 className='font-medium'>Registered devices</h2>
        {(devices.length > 1 || query || loading) && (
          <SearchField
            placeholder='Search devices by name'
            value={query}
            onValueChange={setQuery}
            disabled={loading}
            className='sm:max-w-64'
          />
        )}
      </div>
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
          ? [0, 1, 2].map(position => (
              <li
                key={position}
                className={styles.item}
              >
                <div className={styles.tile}>
                  <Skeleton className={styles.screenPlaceholder} />
                  <Skeleton
                    as='span'
                    className={`${styles.name} h-4 w-20 max-w-full`}
                  />
                </div>
              </li>
            ))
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
  )
}
