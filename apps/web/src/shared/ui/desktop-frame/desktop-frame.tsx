import type { CSSProperties, ReactNode } from 'react'
import { cn } from '@/lib/utils'
import styles from './desktop-frame.module.css'

/** `live` lights the screen, `idle` dims it, and `off` leaves it dark. */
export type DesktopFrameState = 'live' | 'idle' | 'off'

export type DesktopFrameStatus = {
  /** Short text that fits the screen, such as "Running". */
  label: string
  tone: 'neutral' | 'success' | 'info' | 'warning' | 'danger' | 'muted'
  /** The full status when the short label drops detail. */
  title?: string
}

/** Desktop display aspect ratio, shared by the frame, its overlay and gallery layout. */
export const desktopFrameRatio = 16 / 10

/** Healthy and resting states read from the screen itself; only work, problems and stale data get a visible chip. */
const quietTones = new Set<DesktopFrameStatus['tone']>(['neutral', 'success'])

/**
 * A box the size of the frame whose overlay centres on the monitor's screen, for a quick action. Place it in a
 * `DeviceStage`.
 */
export function DesktopFrameSlot({ children, className }: { children?: ReactNode; className?: string }) {
  return (
    <span className={cn(styles.slot, className)}>
      <span className={styles.slotScreen}>{children}</span>
    </span>
  )
}

/**
 * The monitor illustration on virtual machine tiles, the counterpart of the phone frame. It draws hardware, so it
 * is dark in every theme, and only the picture on its screen takes the machine's colour. Place it in a `DeviceStage`.
 */
export function DesktopFrame({
  state,
  status,
  tint,
  media,
  children,
  className
}: {
  state: DesktopFrameState
  status?: DesktopFrameStatus
  /** The machine's own colour, a pale one, for what the screen shows before its picture. */
  tint?: string
  /** A picture of the whole screen, which covers the content once it loads. */
  media?: ReactNode
  /** Centered screen content, such as the machine's icon. */
  children?: ReactNode
  className?: string
}) {
  return (
    <span
      data-slot='desktop-frame'
      data-state={state}
      className={cn(styles.frame, className)}
      style={tint ? ({ '--frame-tint': tint } as CSSProperties) : undefined}
    >
      <span className={styles.monitor}>
        <span className={styles.screen}>
          {children ? <span className={styles.content}>{children}</span> : null}
          {media ? <span className={styles.media}>{media}</span> : null}
          {status && quietTones.has(status.tone) ? (
            <span className='sr-only'>{status.title ?? status.label}</span>
          ) : null}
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
    </span>
  )
}
