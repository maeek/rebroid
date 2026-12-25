import { useId, type ReactNode } from 'react'
import { IconChevronRight } from '@tabler/icons-react'
import Image from 'next/image'
import Link from 'next/link'
import { Skeleton } from '@/components/ui/skeleton'
import { focusRingClassName, panelSurfaceClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import { ConnectDeviceLink } from '@/shared/ui/device-frame/connect-device-link'
import { StateIllustration } from '@/shared/ui/state-illustration'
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

const cardClass = cn(
  panelSurfaceClassName,
  'grid min-w-0 grid-cols-[4.5rem_minmax(0,1fr)_1rem] items-center gap-x-3 p-4 sm:grid-cols-[minmax(0,1fr)_1rem] sm:content-start sm:gap-x-5 sm:gap-y-4 sm:p-6'
)
const artworkClass = 'flex w-full min-w-0 items-center justify-center sm:col-span-2 sm:h-40 md:h-44'

const VirtualDeviceArtwork = () => (
  <span
    aria-hidden='true'
    className={artwork.artwork}
  >
    <span className={artwork.window}>
      <span className={artwork.bar}>
        <span className={artwork.indicator} />
      </span>
      <span className={artwork.phone}>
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
    </span>
  </span>
)

/** A desktop in a window: the guest screen of a virtual machine, with its taskbar and one open window. */
const VirtualMachineArtwork = () => (
  <span
    aria-hidden='true'
    className={artwork.artwork}
  >
    <span className={artwork.window}>
      <span className={artwork.bar}>
        <span className={artwork.indicator} />
      </span>
      <span className={artwork.desktop}>
        <span className={artwork.desktopWindow}>
          <span className={artwork.desktopLine} />
          <span className={artwork.desktopLine} />
          <span className={artwork.desktopLineShort} />
        </span>
        <span className={artwork.taskbar} />
      </span>
    </span>
  </span>
)

/** A browser in a window: its tab, its address and the page it shows. */
const ContainerWorkspaceArtwork = () => (
  <span
    aria-hidden='true'
    className={artwork.artwork}
  >
    <span className={artwork.window}>
      <span className={artwork.bar}>
        <span className={artwork.indicator} />
      </span>
      <span className={artwork.browser}>
        <span className={artwork.tab} />
        <span className={artwork.address} />
        <span className={artwork.webPage}>
          <span className={artwork.webPicture} />
          <span className={artwork.desktopLine} />
          <span className={artwork.desktopLineShort} />
        </span>
      </span>
    </span>
  </span>
)

/** Two computers with a line between them: the one in use, and the one it shows. */
const RemoteDesktopArtwork = () => (
  <span
    aria-hidden='true'
    className={artwork.artwork}
  >
    <span className={artwork.window}>
      <span className={artwork.bar}>
        <span className={artwork.indicator} />
      </span>
      <span className={artwork.remote}>
        <span className={artwork.computer} />
        <span className={artwork.line} />
        <span className={artwork.computerActive} />
      </span>
    </span>
  </span>
)

/** Stacked freight containers, one of them in use. */
const ContainerArtwork = () => (
  <span
    aria-hidden='true'
    className={artwork.artwork}
  >
    <span className={artwork.window}>
      <span className={artwork.bar}>
        <span className={artwork.indicator} />
      </span>
      <span className={artwork.yard}>
        <span className={artwork.freight} />
        <span className={artwork.freightActive} />
        <span className={artwork.freight} />
        <span className={artwork.freight} />
        <span className={artwork.freight} />
      </span>
    </span>
  </span>
)

const kindArtwork: Record<PictureId, ReactNode> = {
  android: <VirtualDeviceArtwork />,
  'virtual-machine': <VirtualMachineArtwork />,
  'container-workspace': <ContainerWorkspaceArtwork />,
  'remote-desktop': <RemoteDesktopArtwork />,
  docker: <ContainerArtwork />,
  external: (
    <StateIllustration
      kind='external-devices'
      size='page'
    />
  )
}

const CardLink = ({ card, children }: { card: MachineKindCard; children: ReactNode }) => {
  const id = useId()
  const props = {
    'aria-labelledby': `${id}-title`,
    'aria-describedby': `${id}-description`,
    className: cn(
      cardClass,
      focusRingClassName,
      'group hover:border-control-border-strong/50 hover:bg-surface-band motion-safe:transition-colors'
    ),
    children: (
      <>
        {children}
        <span className='grid min-w-0 gap-1'>
          <strong
            id={`${id}-title`}
            className='font-medium sm:text-lg'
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
          className='size-4 text-foreground-muted group-hover:text-foreground'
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
}) => (
  <div
    aria-busy={loading || undefined}
    aria-label={label}
    role='group'
    className={cn(
      'grid w-full gap-3 sm:grid-cols-2 sm:gap-5',
      cards.length > 2 ? 'max-w-[96rem] xl:grid-cols-3' : 'max-w-[68rem]'
    )}
  >
    {cards.map(card =>
      loading ? (
        <div
          key={card.kind}
          className={cardClass}
          aria-hidden='true'
        >
          <div className={artworkClass}>
            <Skeleton className='aspect-[7/4] w-full max-w-48 rounded-control' />
          </div>
          <div className='grid gap-2'>
            <Skeleton className='h-5 w-36 max-w-full' />
            <Skeleton className='h-4 w-full' />
            <Skeleton className='h-4 w-2/3' />
          </div>
          <Skeleton className='size-4' />
        </div>
      ) : (
        <CardLink
          key={card.kind}
          card={card}
        >
          <span className={artworkClass}>
            <span className='block w-full min-w-0 max-w-72'>{kindArtwork[card.kind]}</span>
          </span>
        </CardLink>
      )
    )}
  </div>
)
