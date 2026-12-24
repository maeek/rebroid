import { IconAppWindow, IconDeviceDesktop } from '@tabler/icons-react'
import { cn } from '@/lib/utils'

/** The glyph of an image: a window for the browser, a monitor for a desktop and for images this console does not know. */
export const WorkspaceGlyph = ({
  imageId,
  className,
  stroke
}: {
  imageId: string
  className?: string
  stroke?: number
}) => {
  const Glyph = imageId === 'browser' ? IconAppWindow : IconDeviceDesktop
  return (
    <Glyph
      aria-hidden
      className={className}
      stroke={stroke}
    />
  )
}

/** The glyph on an accent-tinted tile, as machines are drawn in lists and headings. */
export const WorkspaceIconTile = ({ imageId, compact }: { imageId: string; compact?: boolean }) => (
  <span
    aria-hidden
    className={cn(
      'inline-flex shrink-0 items-center justify-center rounded-control',
      compact ? 'size-6 bg-accent text-accent-foreground' : 'size-10 bg-primary/12 text-primary'
    )}
  >
    <WorkspaceGlyph
      imageId={imageId}
      className={compact ? 'size-4' : 'size-5.5'}
    />
  </span>
)
