import type { ReactNode } from 'react'
import { IconChevronRight } from '@tabler/icons-react'
import Image from 'next/image'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Skeleton } from '@/components/ui/skeleton'
import { focusRingClassName, panelSurfaceClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import { newVirtualMachineHref, type MachineKindId } from '@/shared/model/machines/machine-kinds'
import { ConnectDeviceLink } from '@/shared/ui/device-frame/connect-device-link'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { StateIllustration } from '@/shared/ui/state-illustration'
import artwork from './virtual-device-artwork.module.css'

const paths = [
  { id: 'android', kind: 'managed' },
  { id: 'virtual-machine', kind: 'virtualMachine' },
  { id: 'external', kind: 'external' }
] as const satisfies readonly { id: MachineKindId; kind: string }[]
const defaultKinds: readonly MachineKindId[] = ['android', 'external']

const cardClass = cn(
  panelSurfaceClassName,
  'grid min-w-0 grid-cols-[4.5rem_minmax(0,1fr)_1rem] items-center gap-x-3 p-4 sm:grid-cols-[minmax(0,1fr)_1rem] sm:gap-x-5 sm:gap-y-4 sm:p-6'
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

const hrefOf = { managed: '/machines/new/android', virtualMachine: newVirtualMachineHref } as const

/** Each card opens its setup; connecting a phone opens the dialog over this page. */
const AddDeviceChooserLink = ({ kind, children }: { kind: (typeof paths)[number]['kind']; children: ReactNode }) => {
  const props = {
    'aria-labelledby': `add-device-${kind}`,
    'aria-describedby': `add-device-${kind}-description`,
    className: cn(
      cardClass,
      focusRingClassName,
      'group hover:border-control-border-strong/50 hover:bg-surface-band motion-safe:transition-colors'
    ),
    children
  }
  return kind === 'external' ? (
    <ConnectDeviceLink {...props} />
  ) : (
    <Link
      href={hrefOf[kind]}
      {...props}
    />
  )
}

/** The New chooser: one card per machine kind the account can start now. */
export const AddDeviceChooser = ({
  loading = false,
  kinds = defaultKinds
}: {
  loading?: boolean
  kinds?: readonly MachineKindId[]
}) => {
  const t = useTranslations('machines')
  return (
    <StandardPage>
      <PageHeader
        section={{ label: t('title'), href: '/machines' }}
        title={t('chooser.title')}
      />
      <PageContent>
        <div
          aria-busy={loading || undefined}
          aria-label={t('chooser.options')}
          role='group'
          className={cn(
            'grid w-full gap-3 sm:grid-cols-2 sm:gap-5',
            kinds.length > 2 ? 'max-w-[96rem] xl:grid-cols-3' : 'max-w-[68rem]'
          )}
        >
          {paths
            .filter(path => kinds.includes(path.id))
            .map(path =>
              loading ? (
                <div
                  key={path.kind}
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
                <AddDeviceChooserLink
                  key={path.kind}
                  kind={path.kind}
                >
                  <span className={artworkClass}>
                    <span className='block w-full min-w-0 max-w-72'>
                      {path.kind === 'managed' ? <VirtualDeviceArtwork /> : null}
                      {path.kind === 'virtualMachine' ? <VirtualMachineArtwork /> : null}
                      {path.kind === 'external' ? (
                        <StateIllustration
                          kind='external-devices'
                          size='page'
                        />
                      ) : null}
                    </span>
                  </span>
                  <span className='grid min-w-0 gap-1'>
                    <strong
                      id={`add-device-${path.kind}`}
                      className='font-medium sm:text-lg'
                    >
                      {t(`chooser.${path.kind}.title`)}
                    </strong>
                    <span
                      id={`add-device-${path.kind}-description`}
                      className='text-sm leading-5 text-foreground-muted'
                    >
                      {t(`chooser.${path.kind}.description`)}
                    </span>
                  </span>
                  <IconChevronRight
                    aria-hidden
                    className='size-4 text-foreground-muted group-hover:text-foreground'
                  />
                </AddDeviceChooserLink>
              )
            )}
        </div>
      </PageContent>
    </StandardPage>
  )
}
export const AddDeviceChooserLoading = () => <AddDeviceChooser loading />
