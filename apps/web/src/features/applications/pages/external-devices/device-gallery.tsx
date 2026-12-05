'use client'

import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { IconDeviceMobileOff, IconPhoto } from '@tabler/icons-react'
import Link from 'next/link'
import { Skeleton } from '@/components/ui/skeleton'
import { sendBff } from '@/lib/http/bff'
import {
  externalDeviceBffPath,
  type ExternalDevice,
  type ExternalDeviceScreenshot
} from '@/shared/contracts/external-device'
import { externalDeviceHref, externalDeviceStatusLabel } from '@/shared/model/applications/external-device-links'
import styles from './device-gallery.module.css'

function DeviceTile({ device, attachmentId }: { device: ExternalDevice; attachmentId?: string }) {
  const tile = useRef<HTMLAnchorElement>(null)
  const [preview, setPreview] = useState<string>()
  const [imageRatio, setImageRatio] = useState<number>()
  useEffect(() => {
    const node = tile.current
    if (!node || !attachmentId || typeof IntersectionObserver === 'undefined') return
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
  }, [device.id, attachmentId])
  const size = device.connection.displaySize
  const ratio = imageRatio ?? (size ? size.width / size.height : undefined)
  const offline = ['disconnected', 'offline'].includes(device.connection.state)
  const Placeholder = offline ? IconDeviceMobileOff : IconPhoto
  return (
    <li
      className={styles.item}
      style={{ '--screen-ratio': ratio } as CSSProperties}
    >
      <Link
        ref={tile}
        href={externalDeviceHref(device.id, 'connection')}
        prefetch={false}
        aria-label={device.name}
        className={styles.tile}
      >
        <div className={styles.frame}>
          {preview ? (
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
        <span className={styles.status}>{externalDeviceStatusLabel[device.connection.state]}</span>
      </Link>
    </li>
  )
}

export function DeviceGallery({
  devices,
  canPreview,
  loading = false
}: {
  devices: ExternalDevice[]
  canPreview: (device: ExternalDevice) => boolean
  loading?: boolean
}) {
  return (
    <section
      aria-label='Registered devices'
      aria-busy={loading || undefined}
      className={styles.gallery}
    >
      <h2 className='font-medium'>Registered devices</h2>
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
          : devices.map(device => {
              const attachmentId =
                canPreview(device) && device.connection.state === 'ready'
                  ? (device.connection.attachmentId ?? undefined)
                  : undefined
              return (
                <DeviceTile
                  key={device.id + ':' + (attachmentId ?? '')}
                  device={device}
                  attachmentId={attachmentId}
                />
              )
            })}
      </ul>
    </section>
  )
}
