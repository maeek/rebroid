'use client'

import { useState, type ComponentProps, type ReactElement } from 'react'
import { PreviewCard } from '@base-ui/react/preview-card'
import { useTranslations } from 'next-intl'
import { floatingLayerClassName } from '@/components/ui/surface'
import { useApplicationSnapshot } from '@/shared/model/applications/use-application-snapshot'
import { useMachineScreen, type MachineScreenSource } from './machine-screen'

type PreviewPosition = Pick<ComponentProps<typeof PreviewCard.Positioner>, 'anchor' | 'side' | 'sideOffset'>

/** What a running machine shows, in a card beside the entry that is hovered or focused. */
export const AppSnapshotPreview = ({
  appId,
  appName,
  screen,
  suppressed,
  children,
  ...position
}: {
  appId: string
  appName: string
  /** The screen of a virtual machine or container. An Android device has its own snapshot. */
  screen?: MachineScreenSource | null
  suppressed: boolean
  children: ReactElement
} & PreviewPosition) => {
  const [open, setOpen] = useState(false)
  const [wasSuppressed, setWasSuppressed] = useState(suppressed)
  if (wasSuppressed !== suppressed) {
    setWasSuppressed(suppressed)
    setOpen(false)
  }
  const visible = open && !suppressed

  return (
    <PreviewCard.Root
      open={visible}
      onOpenChange={next => setOpen(next && !suppressed)}
    >
      <PreviewCard.Trigger
        delay={350}
        render={children}
      />
      {visible && screen ? (
        <MachineScreenPopup
          screen={screen}
          {...position}
        />
      ) : null}
      {visible && !screen ? (
        <AppSnapshotPopup
          appId={appId}
          appName={appName}
          {...position}
        />
      ) : null}
    </PreviewCard.Root>
  )
}

const AppSnapshotPopup = ({
  appId,
  appName,
  ...position
}: {
  appId: string
  appName: string
} & PreviewPosition) => {
  const { snapshot, pending } = useApplicationSnapshot(appId)
  return (
    <ScreenPopup
      src={snapshot?.dataUrl}
      name={appName}
      pending={pending}
      {...position}
    />
  )
}

const MachineScreenPopup = ({ screen, ...position }: { screen: MachineScreenSource } & PreviewPosition) => {
  const { src, pending } = useMachineScreen(screen, true)
  return (
    <ScreenPopup
      src={src}
      name={screen.name}
      pending={pending}
      {...position}
    />
  )
}

const ScreenPopup = ({
  src,
  name,
  pending,
  ...position
}: {
  src: string | undefined
  name: string
  pending: boolean
} & PreviewPosition) => {
  const t = useTranslations('sharedUi.appCard')

  return (
    <PreviewCard.Portal>
      <PreviewCard.Positioner
        align='start'
        sideOffset={8}
        className={floatingLayerClassName}
        {...position}
      >
        <PreviewCard.Popup
          data-slot='app-snapshot-preview'
          aria-busy={pending || undefined}
          className='overflow-hidden rounded-overlay shadow-floating'
        >
          {src ? (
            <img
              src={src}
              alt={t('latestScreenshot', { name })}
              className='block h-auto max-h-[min(24rem,var(--available-height,100dvh))] w-auto max-w-[min(18rem,var(--available-width,100dvw))]'
            />
          ) : (
            <div
              className='rounded-control bg-surface-elevated px-3 py-2 text-xs text-foreground-muted'
              role='status'
            >
              {pending ? t('previewLoading') : t('previewUnavailable')}
            </div>
          )}
        </PreviewCard.Popup>
      </PreviewCard.Positioner>
    </PreviewCard.Portal>
  )
}
