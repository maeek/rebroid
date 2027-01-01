import { useId, type ComponentType, type ReactNode } from 'react'
import { IconChevronRight, IconLoader2 } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Skeleton } from '@/components/ui/skeleton'
import { focusRingClassName, panelSurfaceClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import { ConnectDeviceLink } from '@/shared/ui/device-frame/connect-device-link'
import { KindArtwork, type KindArtworkId } from '@/shared/ui/kind-artwork'
import { MachineTile } from '@/shared/ui/machine-icon/machine-tile'
import type { Route } from 'next'

/** The size of the tile of a choice, and of the glyph on it. */
export const choiceTileClassName = 'size-7'
export const choiceGlyphClassName = 'size-4.5'

/** How many rows a card has at most, with the one that leads to the rest. */
export const choiceRows = 4

/** The first choices that fit in so many rows, and how many are left. One is never left alone: its row would do. */
export const firstChoices = <Choice,>(choices: readonly Choice[], rows: number) => {
  const shown = choices.length <= rows ? choices : choices.slice(0, rows - 1)
  return { shown, more: choices.length - shown.length }
}

/** The widest row that the cards stand in. Before that they are two in a row, and one on a phone. */
const columns: Record<number, string> = {
  2: 'max-w-[46rem]',
  3: 'max-w-[70rem] @4xl/choices:grid-cols-3',
  4: 'max-w-[108rem] @5xl/choices:grid-cols-4'
}

export const MachineChoiceCards = ({ count, children }: { count: number; children: ReactNode }) => (
  <div className='@container/choices min-w-0'>
    <div className={cn('grid gap-3 @xl/choices:grid-cols-2 @xl/choices:gap-4', columns[count])}>{children}</div>
  </div>
)

/** One kind of machine, with its picture over the rows that each add one. The card itself does nothing. */
export const MachineChoiceCard = ({
  kind,
  title,
  description,
  children
}: {
  /** Picks the picture. */
  kind: KindArtworkId
  title: string
  description: string
  children: ReactNode
}) => {
  const id = useId()
  return (
    <section
      aria-labelledby={id}
      className={cn(panelSurfaceClassName, 'flex min-w-0 flex-col gap-3 px-2 pt-4 pb-2 @xl/choices:pt-5')}
    >
      <div className='grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-4 px-2 @xl/choices:grid-cols-1 @xl/choices:content-start'>
        <span className='mx-auto block w-full min-w-0 max-w-56'>
          <KindArtwork kind={kind} />
        </span>
        <div className='grid gap-0.5 @xl/choices:min-h-17 @xl/choices:content-start'>
          <h2
            id={id}
            className='text-base font-medium'
          >
            {title}
          </h2>
          <p className='text-sm text-foreground-muted'>{description}</p>
        </div>
      </div>
      <ul className='grid'>{children}</ul>
    </section>
  )
}

const rowClassName = cn(
  focusRingClassName,
  'flex min-h-11 w-full min-w-0 items-center gap-3 rounded-control px-2 py-1.5 text-start text-sm touch:text-base/6',
  'hover:bg-surface-band-hover/60 motion-safe:transition-colors disabled:pointer-events-none'
)

type ChoiceTarget =
  | { href: Route; onClick?: undefined }
  /** Adds it at once. */
  | { href?: undefined; onClick: () => void }

/** One thing a card can add. */
export const MachineChoice = ({
  leading,
  title,
  status,
  pending = false,
  disabled = false,
  ...target
}: ChoiceTarget & {
  leading: ReactNode
  title: string
  /** What is known about it already, in place of the arrow. */
  status?: ReactNode
  pending?: boolean
  disabled?: boolean
}) => {
  const arrow = pending ? (
    <IconLoader2
      aria-hidden
      className='size-4 shrink-0 text-foreground-muted motion-safe:animate-spin'
    />
  ) : (
    <IconChevronRight
      aria-hidden
      className='size-4 shrink-0 text-foreground-muted'
    />
  )
  const content = (
    <>
      {leading}
      <span className='min-w-0 flex-1 truncate font-medium'>{title}</span>
      {status ?? arrow}
    </>
  )
  return (
    <li className='min-w-0'>
      {target.href ? (
        <Link
          href={target.href}
          className={rowClassName}
        >
          {content}
        </Link>
      ) : (
        <button
          type='button'
          aria-busy={pending || undefined}
          disabled={disabled || pending}
          className={cn(rowClassName, 'cursor-pointer')}
          onClick={target.onClick}
        >
          {content}
        </button>
      )}
    </li>
  )
}

/** Opens the dialog that connects a phone, over this page. */
export const ConnectDeviceChoice = ({ leading, title }: { leading: ReactNode; title: string }) => (
  <li className='min-w-0'>
    <ConnectDeviceLink className={rowClassName}>
      {leading}
      <span className='min-w-0 flex-1 truncate font-medium'>{title}</span>
      <IconChevronRight
        aria-hidden
        className='size-4 shrink-0 text-foreground-muted'
      />
    </ConnectDeviceLink>
  </li>
)

/** The icon of a choice that has no color of its own. */
export const ChoiceIcon = ({ Icon }: { Icon: ComponentType<{ className?: string }> }) => (
  <MachineTile className={cn(choiceTileClassName, 'text-foreground')}>
    <Icon className={choiceGlyphClassName} />
  </MachineTile>
)

/** Leads to the page with everything that did not fit. */
export const MoreChoices = ({ count, href }: { count: number; href: Route }) => {
  const t = useTranslations('sharedUi.machineChoices')
  if (count === 0) return null
  return (
    <li className='min-w-0'>
      <Link
        href={href}
        className={cn(rowClassName, 'ps-12 text-foreground-muted hover:text-foreground')}
      >
        {t('more', { count })}
      </Link>
    </li>
  )
}

/** Why a card has nothing to choose. */
export const ChoicesNote = ({ children }: { children: ReactNode }) => (
  <li className='px-2 py-3 text-sm text-foreground-muted'>{children}</li>
)

export const ChoicesLoading = ({ count }: { count: number }) =>
  Array.from({ length: count }, (_, index) => (
    <li
      key={index}
      aria-hidden
      className='flex min-h-11 items-center gap-3 px-2'
    >
      <Skeleton className={cn(choiceTileClassName, 'rounded-control')} />
      <Skeleton className='h-4 w-28' />
    </li>
  ))
