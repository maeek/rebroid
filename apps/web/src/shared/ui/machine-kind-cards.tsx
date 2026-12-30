import { useId, type ReactNode } from 'react'
import { IconChevronRight, IconPointerFilled } from '@tabler/icons-react'
import Image from 'next/image'
import Link from 'next/link'
import { Skeleton } from '@/components/ui/skeleton'
import { focusRingClassName, panelSurfaceClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import { ConnectDeviceLink } from '@/shared/ui/device-frame/connect-device-link'
import { StateIllustration } from '@/shared/ui/state-illustration'
import { WorkspaceGlyph } from '@/shared/ui/workspace-icon/workspace-icon'
import artwork from './machine-kind-cards.module.css'
import type { MachineKindId } from '@/shared/model/machines/machine-kinds'
import type { Route } from 'next'

/** Docker containers are not listed as machines, but workflows run on them. */
type PictureId = MachineKindId | 'docker'

export type MachineKindCard = {
  /** Picks the picture. */
  kind: PictureId
  title: string
  description: string
  /** Left out for a card that connects a phone, which opens a dialog over this page. */
  href?: Route
}

/**
 * The cards stand side by side once each has room for its picture and text, and are rows of one list before that, so
 * that no row is ever half empty. More cards need a wider page.
 */
const layouts = {
  two: {
    grid: 'max-w-[68rem] @xl/kinds:grid-cols-2 @xl/kinds:gap-5',
    card: '@xl/kinds:grid-cols-1 @xl/kinds:content-start @xl/kinds:gap-y-5 @xl/kinds:p-6',
    chevron: '@xl/kinds:hidden'
  },
  three: {
    grid: 'max-w-[96rem] @3xl/kinds:grid-cols-3 @3xl/kinds:gap-5',
    card: '@3xl/kinds:grid-cols-1 @3xl/kinds:content-start @3xl/kinds:gap-y-5 @3xl/kinds:p-6',
    chevron: '@3xl/kinds:hidden'
  },
  more: {
    grid: 'max-w-[108rem] @5xl/kinds:auto-cols-fr @5xl/kinds:grid-flow-col @5xl/kinds:gap-4',
    card: '@5xl/kinds:grid-cols-1 @5xl/kinds:content-start @5xl/kinds:gap-y-5 @5xl/kinds:p-5',
    chevron: '@5xl/kinds:hidden'
  }
}
type Layout = (typeof layouts)[keyof typeof layouts]
const layoutFor = (count: number): Layout => {
  if (count <= 2) return layouts.two
  return count === 3 ? layouts.three : layouts.more
}

const cardClass = cn(
  panelSurfaceClassName,
  'grid min-w-0 grid-cols-[4.5rem_minmax(0,1fr)_1rem] items-center gap-x-4 p-4 @md/kinds:grid-cols-[9rem_minmax(0,1fr)_1rem] @md/kinds:gap-x-6'
)
const artworkClass = 'mx-auto block w-full min-w-0 max-w-72'

/** Three handsets, the front one in use. */
const VirtualDeviceArtwork = () => (
  <span
    aria-hidden='true'
    className={artwork.artwork}
  >
    <span className={artwork.handsets}>
      <span className={artwork.handsetBehind} />
      <span className={artwork.handset}>
        <Image
          src='/illustrations/device-frame.webp'
          alt=''
          width={384}
          height={812}
          unoptimized
          loading='eager'
          className={artwork.frame}
        />
        <span className={artwork.mark} />
      </span>
      <span className={artwork.handsetBehind} />
    </span>
  </span>
)

/** A monitor on its stand with the desktop of the guest: one open window and a taskbar. */
const VirtualMachineArtwork = () => (
  <span
    aria-hidden='true'
    className={artwork.artwork}
  >
    <span className={artwork.monitor}>
      <span className={artwork.desktop}>
        <span className={artwork.desktopWindow}>
          <span className={artwork.desktopLine} />
          <span className={artwork.desktopLineShort} />
        </span>
        <span className={artwork.taskbar} />
      </span>
    </span>
  </span>
)

/** Apps on top of the freight container they come in. */
const ContainerWorkspaceArtwork = () => (
  <span
    aria-hidden='true'
    className={artwork.artwork}
  >
    <span className={artwork.shipment}>
      {(['firefox', 'desktop', 'vscode'] as const).map(app => (
        <span
          key={app}
          className={artwork.app}
        >
          <WorkspaceGlyph
            imageId={app}
            className={artwork.appGlyph}
            stroke={1.5}
          />
        </span>
      ))}
      <span className={artwork.hold} />
    </span>
  </span>
)

/** The laptop in use, and the computer it shows. */
const RemoteDesktopArtwork = () => (
  <span
    aria-hidden='true'
    className={artwork.artwork}
  >
    <span className={artwork.remote}>
      <span className={artwork.laptop}>
        <IconPointerFilled className={artwork.pointer} />
      </span>
      <span className={artwork.line} />
      <span className={artwork.tower} />
    </span>
  </span>
)

/** The containers on the whale's back, by the corner of each. The last one is in use. */
const cargo = [
  [5, 10],
  [8, 10],
  [11, 10],
  [8, 7],
  [11, 7],
  [11, 4]
] as const

/** Docker's whale under its containers, in the outline of the icon that stands for Docker everywhere else. */
const DockerArtwork = () => (
  <span
    aria-hidden='true'
    className={artwork.artwork}
  >
    <svg
      viewBox='1.5 3 22 18'
      className={artwork.whale}
    >
      {cargo.map(([x, y], index) => (
        <g
          key={`${x}-${y}`}
          className={index === cargo.length - 1 ? artwork.cargoActive : artwork.cargo}
        >
          <rect
            x={x + 0.12}
            y={y + 0.12}
            width={2.76}
            height={2.76}
            rx={0.3}
          />
          <path d={`M${x + 0.9} ${y + 0.75}v1.5M${x + 1.5} ${y + 0.75}v1.5M${x + 2.1} ${y + 0.75}v1.5`} />
        </g>
      ))}
      <path
        className={artwork.whaleBody}
        d='M22 12.54c-1.804-.345-2.701-1.08-3.523-2.94-.487.696-1.102 1.568-.92 2.4.028.238-.32 1.12-.557 1.12H3C3 18.208 6.164 20 9.196 20c4.124.022 7.828-1.376 9.854-5 1.146-.101 2.296-1.505 2.95-2.46Z'
      />
      <circle
        className={artwork.whaleEye}
        cx={8.6}
        cy={15.9}
        r={0.5}
      />
    </svg>
  </span>
)

const kindArtwork: Record<PictureId, ReactNode> = {
  android: <VirtualDeviceArtwork />,
  'virtual-machine': <VirtualMachineArtwork />,
  'container-workspace': <ContainerWorkspaceArtwork />,
  'remote-desktop': <RemoteDesktopArtwork />,
  docker: <DockerArtwork />,
  external: (
    <StateIllustration
      kind='external-devices'
      size='page'
    />
  )
}

const CardLink = ({ card, layout }: { card: MachineKindCard; layout: Layout }) => {
  const id = useId()
  const props = {
    'aria-labelledby': `${id}-title`,
    'aria-describedby': `${id}-description`,
    className: cn(
      cardClass,
      layout.card,
      focusRingClassName,
      'group hover:border-control-border-strong/50 hover:bg-surface-band motion-safe:transition-colors'
    ),
    children: (
      <>
        <span className={artworkClass}>{kindArtwork[card.kind]}</span>
        <span className='grid min-w-0 gap-1'>
          <strong
            id={`${id}-title`}
            className='font-medium @md/kinds:text-lg'
          >
            {card.title}
          </strong>
          <span
            id={`${id}-description`}
            className='text-sm leading-5 text-foreground-muted'
          >
            {card.description}
          </span>
        </span>
        <IconChevronRight
          aria-hidden
          className={cn('size-4 text-foreground-muted group-hover:text-foreground', layout.chevron)}
        />
      </>
    )
  }
  return card.href ? (
    <Link
      href={card.href}
      {...props}
    />
  ) : (
    <ConnectDeviceLink {...props} />
  )
}

/** One large card with a picture per kind of machine, each leading to its next page. */
export const MachineKindCards = ({
  label,
  cards,
  loading = false
}: {
  label: string
  cards: readonly MachineKindCard[]
  loading?: boolean
}) => {
  const layout = layoutFor(cards.length)
  return (
    <div className='@container/kinds min-w-0'>
      <div
        aria-busy={loading || undefined}
        aria-label={label}
        role='group'
        className={cn('grid w-full gap-3', layout.grid)}
      >
        {cards.map(card =>
          loading ? (
            <div
              key={card.kind}
              className={cn(cardClass, layout.card)}
              aria-hidden='true'
            >
              <Skeleton className={cn(artworkClass, 'aspect-[7/4] rounded-control')} />
              <div className='grid gap-2'>
                <Skeleton className='h-5 w-36 max-w-full' />
                <Skeleton className='h-4 w-full' />
                <Skeleton className='h-4 w-2/3' />
              </div>
              <Skeleton className={cn('size-4', layout.chevron)} />
            </div>
          ) : (
            <CardLink
              key={card.kind}
              card={card}
              layout={layout}
            />
          )
        )}
      </div>
    </div>
  )
}
