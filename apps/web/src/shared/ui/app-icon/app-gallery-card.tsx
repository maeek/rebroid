'use client'

import { useRef, useState, type ReactElement, type ReactNode } from 'react'
import { IconCheck, IconCopy, IconDotsVertical, IconListCheck, IconSettings } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { RowActions } from '@/components/ui/row-actions'
import { focusRingClassName, panelSurfaceClassName } from '@/components/ui/surface'
import { useOpenAppAsMe } from '@/hooks/use-open-app-as-me'
import { cn } from '@/lib/utils'
import { canShowLiveSnapshot } from '@/shared/model/applications/app-gallery-status'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { useDeviceScreenRatio } from '@/shared/model/devices/device-screen-ratio'
import { desktopFrameRatio } from '@/shared/ui/desktop-frame/desktop-frame'
import { DeviceFrameSlot, DeviceStage, deviceScreenProps } from '@/shared/ui/device-frame/device-frame'
import { AppGalleryTile, VirtualDeviceTile, type AppGalleryCardData } from './app-gallery-tile'
import { AppSnapshotPreview } from './app-snapshot-preview'

const actionPosition = 'absolute right-2 top-[2.375rem] -translate-y-1/2'

type CardSelection = {
  selected: boolean
  onToggle: () => void
}

const AppGallerySelection = ({
  children,
  launcher,
  label,
  disabled,
  selection,
  bindButton
}: {
  children: ReactNode
  launcher: boolean
  label: string
  disabled: boolean
  selection: CardSelection
  bindButton: (button: HTMLButtonElement | null) => void
}) => {
  const t = useTranslations('sharedUi.appCard')
  return (
    <button
      type='button'
      aria-label={t('select', { name: label })}
      aria-pressed={selection.selected}
      ref={bindButton}
      disabled={disabled}
      onClick={selection.onToggle}
      className={cn(focusRingClassName, 'block w-full rounded-panel hover:bg-foreground/5')}
    >
      <span
        className={
          launcher
            ? 'pointer-events-none absolute end-1 top-1 z-10'
            : cn(actionPosition, 'touch-control flex size-8 items-center justify-center')
        }
        aria-hidden='true'
      >
        <span
          className={cn(
            'flex size-5 items-center justify-center rounded-full border border-control-border-strong bg-control text-foreground-muted',
            launcher && 'size-4',
            selection.selected && 'border-primary bg-primary text-primary-foreground'
          )}
        >
          {selection.selected ? <IconCheck className='size-3' /> : null}
        </span>
      </span>
      {children}
    </button>
  )
}

const AppGalleryLink = ({
  app,
  label,
  children,
  launcher,
  menuTrigger,
  onSelect,
  disabled,
  actions
}: {
  app: AppGalleryCardData
  label: string
  children: ReactNode
  launcher: boolean
  menuTrigger: ReactElement | null
  onSelect?: () => void
  disabled: boolean
  actions?: ReactNode
}) => {
  const t = useTranslations('sharedUi.appCard')
  const [contextOpen, setContextOpen] = useState(false)
  const [actionsOpen, setActionsOpen] = useState(false)
  const { isCloning, openAppAsMe } = useOpenAppAsMe()
  const menuLabel = t('actions', { name: label })
  const items = (
    <>
      {onSelect ? (
        <>
          <DropdownMenuItem
            className='gap-2'
            onClick={onSelect}
          >
            <IconListCheck className='size-4' /> {launcher ? t('selectDevice') : t('selectApp')}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
        </>
      ) : null}
      {app.canClone ? (
        <DropdownMenuItem
          className='gap-2'
          disabled={isCloning}
          onSelect={() => void openAppAsMe(app.id)}
        >
          <IconCopy className='size-4' /> {launcher ? t('copyToMyDevices') : t('copyToMyApps')}
        </DropdownMenuItem>
      ) : null}
      {app.vm || app.remote ? null : (
        <DropdownMenuItem
          asChild
          className='gap-2'
        >
          <Link href={app.connectionHref ?? appResourceHref(app.id, 'configuration')}>
            <IconSettings className='size-4' /> {app.connectionHref ? t('connection') : t('configuration')}
          </Link>
        </DropdownMenuItem>
      )}
      {actions}
    </>
  )
  const link = (
    <ContextMenuTrigger asChild>
      <Link
        href={app.href ?? appResourceHref(app.id)}
        aria-label={app.ownerDisplayName ? t('view', { name: label }) : t('open', { name: label })}
        onClick={event => {
          if (contextOpen) event.preventDefault()
        }}
        className={cn(
          focusRingClassName,
          'block rounded-panel transition-colors touch:select-none',
          !launcher && 'hover:bg-surface-band'
        )}
      >
        {children}
      </Link>
    </ContextMenuTrigger>
  )

  return (
    <>
      <ContextMenu
        disabled={disabled}
        onOpenChange={setContextOpen}
      >
        {!launcher && canShowLiveSnapshot(app) && !disabled ? (
          <AppSnapshotPreview
            appId={app.id}
            appName={app.name}
            suppressed={contextOpen || actionsOpen}
          >
            {link}
          </AppSnapshotPreview>
        ) : (
          link
        )}
        <ContextMenuContent aria-label={menuLabel}>{items}</ContextMenuContent>
      </ContextMenu>
      {menuTrigger && (
        <RowActions className={actionPosition}>
          <DropdownMenu onOpenChange={setActionsOpen}>
            <DropdownMenuTrigger asChild>{menuTrigger}</DropdownMenuTrigger>
            <DropdownMenuContent
              align='end'
              aria-label={menuLabel}
            >
              {items}
            </DropdownMenuContent>
          </DropdownMenu>
        </RowActions>
      )}
    </>
  )
}

export const AppGalleryCard = ({
  as: Container = 'li',
  launcher = false,
  app,
  disabled = false,
  selection,
  onSelect,
  actions,
  quickAction
}: {
  as?: 'li' | 'div'
  launcher?: boolean
  app?: AppGalleryCardData
  disabled?: boolean
  selection?: CardSelection
  onSelect?: () => void
  actions?: ReactNode
  /** A launcher's main action, such as Start, shown over the device screen on hover or focus. */
  quickAction?: ReactNode
}) => {
  const t = useTranslations('sharedUi.appCard')
  const focusSelection = useRef(false)
  const screenRatio = useDeviceScreenRatio(launcher ? app?.id : undefined, launcher ? app?.displaySize : undefined)
  const screen = deviceScreenProps(app?.vm || app?.remote ? desktopFrameRatio : screenRatio)
  const label = app?.ownerDisplayName ? `${app.name} · ${app.ownerDisplayName}` : (app?.name ?? '')
  const menuTrigger = launcher ? null : (
    <Button
      type='button'
      variant='ghost'
      size='icon-sm'
      className={!app ? actionPosition : undefined}
      aria-label={app ? t('actions', { name: label }) : t('loadingActions')}
      disabled={disabled || !app}
    >
      <IconDotsVertical className='size-4' />
    </Button>
  )

  const tile = launcher ? <VirtualDeviceTile app={app} /> : <AppGalleryTile app={app} />
  let content = (
    <>
      {tile}
      {menuTrigger}
    </>
  )
  if (app && selection) {
    content = (
      <AppGallerySelection
        launcher={launcher}
        label={label}
        disabled={disabled}
        selection={selection}
        bindButton={button => {
          if (button && focusSelection.current) {
            focusSelection.current = false
            button.focus({ preventScroll: true })
          }
        }}
      >
        {tile}
      </AppGallerySelection>
    )
  } else if (app) {
    content = (
      <AppGalleryLink
        launcher={launcher}
        app={app}
        label={label}
        menuTrigger={menuTrigger}
        disabled={disabled}
        onSelect={
          onSelect &&
          (() => {
            focusSelection.current = true
            onSelect()
          })
        }
        actions={actions}
      >
        {tile}
      </AppGalleryLink>
    )
  }

  return (
    <Container
      {...(launcher ? screen : {})}
      className={cn(
        launcher ? 'group/launcher rounded-panel' : panelSurfaceClassName,
        'relative min-w-0',
        selection?.selected && 'bg-accent'
      )}
      data-app-tile={app?.id}
      data-row-actions-scope
    >
      {content}
      {launcher && app && !selection && quickAction ? (
        // Sits over the frame's screen; a sibling of the tile link so the two controls never nest.
        <div className='pointer-events-none absolute inset-x-1.5 top-3 opacity-0 transition-opacity group-hover/launcher:opacity-100 focus-within:opacity-100 motion-reduce:transition-none touch:hidden'>
          <DeviceStage>
            <DeviceFrameSlot>
              <span className='pointer-events-auto translate-y-[150%]'>{quickAction}</span>
            </DeviceFrameSlot>
          </DeviceStage>
        </div>
      ) : null}
    </Container>
  )
}
