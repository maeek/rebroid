import type { ReactNode } from 'react'
import { IconPlus } from '@tabler/icons-react'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import styles from './device-frame.module.css'

/** `live` lights the screen, `idle` dims it, and `off` leaves it dark. */
export type DeviceFrameState = 'live' | 'idle' | 'off'
export type DeviceFrameTone = 'neutral' | 'success' | 'info' | 'warning' | 'danger'

export type DeviceFrameStatus = {
  /** Short text that fits the screen, such as "Running". */
  label: string
  tone: DeviceFrameTone
  /** The full status when the short label drops detail. */
  title?: string
}

export function DeviceFrame({
  state,
  status,
  backdrop,
  media,
  children,
  className
}: {
  state: DeviceFrameState
  status?: DeviceFrameStatus
  /** Blurred art that tints the screen, such as the app icon. */
  backdrop?: ReactNode
  /** A full-screen image, such as a live screenshot. */
  media?: ReactNode
  /** Centered screen content, such as the app icon. */
  children?: ReactNode
  className?: string
}) {
  return (
    <span
      data-slot='device-frame'
      data-state={state}
      className={cn(styles.frame, 'block', className)}
    >
      <span className={styles.screen}>
        {backdrop ? (
          <span
            aria-hidden='true'
            className={styles.backdrop}
          >
            {backdrop}
          </span>
        ) : null}
        {media ? <span className={styles.media}>{media}</span> : null}
        <span
          aria-hidden='true'
          className={styles.camera}
        />
        {children ? <span className={styles.content}>{children}</span> : null}
        {status ? (
          <span
            data-tone={status.tone}
            title={status.title ?? status.label}
            className={styles.chip}
          >
            <span
              aria-hidden='true'
              className={styles.dot}
            />
            <span className={styles.chipLabel}>{status.label}</span>
          </span>
        ) : null}
      </span>
    </span>
  )
}

export function DeviceFrameSkeleton({ className }: { className?: string }) {
  return (
    <Skeleton
      as='span'
      className={cn(
        'block aspect-(--device-frame-ratio,9/19) w-(--device-frame-width,7.5rem) max-w-full rounded-[1.375rem]',
        className
      )}
    />
  )
}

/** A dashed frame that invites adding another device; place it inside a link. */
export function DeviceFrameAdd({ label }: { label: string }) {
  return (
    <span className={styles.add}>
      <IconPlus
        aria-hidden='true'
        className='size-5'
      />
      <span>{label}</span>
    </span>
  )
}
