import type { CSSProperties, ReactNode } from 'react'
import { IconPlus } from '@tabler/icons-react'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import styles from './device-frame.module.css'

/** `live` lights the screen, `idle` dims it, and `off` leaves it dark. */
export type DeviceFrameState = 'live' | 'idle' | 'off'
type DeviceFrameTone = 'neutral' | 'success' | 'info' | 'warning' | 'danger'

export type DeviceFrameStatus = {
  /** Short text that fits the screen, such as "Running". */
  label: string
  tone: DeviceFrameTone
  /** The full status when the short label drops detail. */
  title?: string
}

type DeviceOrientation = 'portrait' | 'landscape'

/** Healthy and resting states read from the screen itself (lit or dimmed); only work and problems get a visible chip. */
const quietTones = new Set<DeviceFrameTone>(['neutral', 'success'])

/**
 * Props for the element that holds a device tile. They share the screen shape with every frame and overlay inside it,
 * and mark landscape tiles so a gallery grid can give them two columns.
 */
export function deviceScreenProps(ratio: number | undefined) {
  const orientation: DeviceOrientation = ratio && ratio > 1 ? 'landscape' : 'portrait'
  return {
    'data-device-orientation': orientation,
    style: (ratio ? { '--device-frame-ratio': ratio } : undefined) as CSSProperties | undefined
  }
}

/**
 * The fixed-height area a frame stands in. Every tile in a row shares its height, and frames sit on its bottom edge,
 * so phones, tablets and landscape screens line up on one baseline with their names below.
 */
export function DeviceStage({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      data-slot='device-stage'
      className={cn(styles.stage, className)}
    >
      {children}
    </span>
  )
}

/** A box the size of the frame that centres its content on the screen, for overlays such as a quick action. Place it in a `DeviceStage`. */
export function DeviceFrameSlot({ children, className }: { children?: ReactNode; className?: string }) {
  return (
    <span className={cn(styles.slot, className)}>
      <span className='absolute inset-0 grid place-items-center'>{children}</span>
    </span>
  )
}

/** A frosted pill for the main action shown over a device screen, readable on any screenshot. */
export const deviceQuickActionClassName =
  'inline-flex h-8 items-center gap-1.5 rounded-full border border-white/15 bg-black/60 px-3.5 text-sm font-medium text-white shadow-floating backdrop-blur-md transition-colors hover:bg-black/75 [&_svg]:size-3.5'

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
  /** A full-screen image, such as a live screenshot, that covers the backdrop and content once it loads. */
  media?: ReactNode
  /** Centered screen content, such as the app icon. */
  children?: ReactNode
  className?: string
}) {
  return (
    <span
      data-slot='device-frame'
      data-state={state}
      className={cn(styles.frame, className)}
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
        {children ? <span className={styles.content}>{children}</span> : null}
        {media ? <span className={styles.media}>{media}</span> : null}
        <span
          aria-hidden='true'
          className={styles.camera}
        />
        {status && quietTones.has(status.tone) ? <span className='sr-only'>{status.title ?? status.label}</span> : null}
        {status && !quietTones.has(status.tone) ? (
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
    <DeviceStage className={className}>
      <Skeleton
        as='span'
        className={cn(styles.slot, 'rounded-[1.375rem]')}
      />
    </DeviceStage>
  )
}

/** A compact dashed target that invites adding another device, with its label where device names sit. Place it
 *  inside a link or button. */
export function DeviceFrameAdd({ label }: { label: string }) {
  return (
    <>
      <DeviceStage className={styles.addStage}>
        <span className={styles.add}>
          <IconPlus
            aria-hidden='true'
            className='size-5'
          />
        </span>
      </DeviceStage>
      <span className='mt-2.5 line-clamp-2 w-full text-center text-sm leading-5 text-foreground-muted'>{label}</span>
    </>
  )
}
