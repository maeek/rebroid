import { useRef, useState } from 'react'
import {
  IconBrandAndroid,
  IconBrandDocker,
  IconDeviceDesktop,
  IconDeviceMobileShare,
  IconDevicesPc,
  IconPlayerPlayFilled
} from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu'
import { RowActions, RowActionButton } from '@/components/ui/row-actions'
import { cn } from '@/lib/utils'
import { canShowLiveSnapshot } from '@/shared/model/applications/app-gallery-status'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { useBusyMachine } from '@/shared/model/workflows/busy-machines'
import { recentMachineRef } from '@/shared/model/workflows/machine-refs'
import { AppIcon } from '@/shared/ui/app-icon/app-icon'
import { AppSnapshotPreview } from '@/shared/ui/app-icon/app-snapshot-preview'
import { AppStatusIndicator } from '@/shared/ui/app-icon/app-status-indicator'
import { ExternalDeviceArtwork } from '@/shared/ui/app-icon/external-device-artwork'
import { recentMachineScreen } from '@/shared/ui/app-icon/machine-screen-sources'
import { useRecentAppStatusLabel } from '@/shared/ui/app-icon/use-app-status-label'
import { MachineContextMenu } from '@/shared/ui/machine-actions/machine-action-menus'
import { MachineIconTile } from '@/shared/ui/machine-icon/machine-icon'
import { MachineRunMark, useMachineRunText } from '@/shared/ui/machine-state/machine-run-mark'
import { WorkspaceIconTile } from '@/shared/ui/workspace-icon/workspace-icon'
import { NavigationHint } from './navigation-hint'
import { variantStyles, type NavigationVariant } from './protected-navigation-config'
import { handleShellLink, type ShellNavigationHandler } from './shell-navigation-handler'
import type { RecentApp } from '@/shared/contracts/recent-app'
import type { RecentMachineActions } from '@/shared/machine-actions/recent/use-recent-machine-actions'

const machineKind = (app: RecentApp) => {
  if (app.vm) return 'vm'
  if (app.workspace) return 'workspace'
  if (app.remote) return 'remote'
  return app.connectionHref ? 'external' : 'android'
}

const kindGlyphs = {
  vm: IconDeviceDesktop,
  workspace: IconBrandDocker,
  remote: IconDevicesPc,
  external: IconDeviceMobileShare,
  android: IconBrandAndroid
}

export const RecentAppLink = ({
  app,
  variant,
  isActive,
  actions,
  onNavigate
}: {
  app: RecentApp
  variant: NavigationVariant
  isActive: boolean
  /** One for the whole list, whose owner renders the dialogs. */
  actions: RecentMachineActions
  onNavigate?: ShellNavigationHandler
}) => {
  const t = useTranslations('shell.recentApp')
  const statusText = useRecentAppStatusLabel()
  const textOf = useMachineRunText()
  const styles = variantStyles[variant]
  const rowRef = useRef<HTMLLIElement>(null)
  const [contextOpen, setContextOpen] = useState(false)
  const isStarting = actions.isStarting(app.id)
  const start = isStarting ? undefined : actions.startOf(app)
  const status = isStarting ? 'provisioning' : app.status
  const statusLabel = isStarting ? t('starting') : statusText(app)
  const statusKey = isStarting ? 'provisioning' : app.statusKey
  const showStatus =
    status === 'running' || status === 'provisioning' || status === 'removing' || statusKey === 'stopping'
  const rail = variant === 'rail'
  const screen = recentMachineScreen(app)
  // The drawer of a phone has no room beside it, nor a pointer that hovers.
  const canPreviewScreen = variant !== 'drawer' && (screen !== null || canShowLiveSnapshot(app))
  const highlighted = isActive || contextOpen
  const href = app.href ?? appResourceHref(app.id)
  const label = app.ownerDisplayName ? `${app.name} · ${app.ownerDisplayName}` : app.name
  const KindGlyph = kindGlyphs[machineKind(app)]
  let artwork = (
    <AppIcon
      appName={app.name}
      icon={app.icon}
      className='size-6 text-3xs'
    />
  )
  if (app.workspace)
    artwork = (
      <WorkspaceIconTile
        imageId={app.workspace.imageId}
        name={app.name}
        color={app.workspace.color}
        compact
      />
    )
  else if (app.vm || app.remote)
    artwork = (
      <MachineIconTile
        icon={app.vm?.icon}
        name={app.name}
        color={(app.vm ?? app.remote)?.color}
        compact
      />
    )
  else if (app.connectionHref) artwork = <ExternalDeviceArtwork />
  // A 12 px glyph on the icon's corner says which kind of machine the entry opens.
  const icon = (
    <span className='relative inline-flex'>
      {artwork}
      <span
        aria-hidden
        data-testid={`machine-kind-${machineKind(app)}`}
        className='absolute -right-1 -bottom-1 flex size-3 items-center justify-center rounded-full bg-background text-foreground-muted'
      >
        <KindGlyph className='size-2.5' />
      </span>
    </span>
  )

  const kindLabel = t(`kind.${machineKind(app)}`)
  const machine = recentMachineRef(app)
  const busy = useBusyMachine(machine)
  const describedKind = [kindLabel, rail && showStatus && statusLabel, busy && textOf(busy).full]
    .filter(Boolean)
    .join(' · ')
  const trigger = (
    <ContextMenuTrigger asChild>
      <Link
        href={href}
        aria-label={label}
        aria-description={describedKind}
        aria-current={isActive ? 'page' : undefined}
        title={rail || canPreviewScreen ? undefined : label}
        onClick={event => {
          if (contextOpen) event.preventDefault()
        }}
        onNavigate={handleShellLink(onNavigate, href, label)}
        className={cn(
          'touch:select-none touch:[-webkit-touch-callout:none]',
          rail
            ? cn(styles.item, 'relative', highlighted && styles.activeItem)
            : 'flex min-h-7 min-w-0 flex-1 items-center gap-2 touch:min-h-(--touch-target-size)',
          variant === 'drawer' && 'self-stretch'
        )}
      >
        {rail ? icon : <span className={styles.iconWrap}>{icon}</span>}
        {rail && showStatus && status && statusLabel ? (
          <AppStatusIndicator
            status={status}
            statusKey={statusKey}
            label={statusLabel}
            variant='dot'
            className='absolute top-0.5 right-0.5'
          />
        ) : null}
        {!rail ? (
          <span className='flex min-w-0 items-baseline gap-2'>
            <span className={cn(styles.label, 'truncate')}>{app.name}</span>
            {app.ownerDisplayName ? (
              <span className='max-w-[50%] shrink-0 truncate text-xs text-foreground-muted'>
                {app.ownerDisplayName}
              </span>
            ) : null}
          </span>
        ) : null}
      </Link>
    </ContextMenuTrigger>
  )

  let entry = trigger
  if (canPreviewScreen) {
    entry = (
      <AppSnapshotPreview
        appId={app.id}
        appName={app.name}
        screen={screen}
        anchor={rowRef}
        side='right'
        sideOffset={20}
        suppressed={contextOpen}
      >
        {trigger}
      </AppSnapshotPreview>
    )
  } else if (rail) {
    entry = (
      <NavigationHint label={showStatus && statusLabel ? t('withStatus', { label, status: statusLabel }) : label}>
        {trigger}
      </NavigationHint>
    )
  }

  return (
    <li
      ref={rowRef}
      data-row-actions-scope
      className={cn(!rail && styles.item, 'group', !rail && highlighted && styles.activeItem)}
    >
      <ContextMenu onOpenChange={setContextOpen}>
        {entry}
        <MachineContextMenu
          name={label}
          groups={actions.groupsFor(app)}
          onNavigate={
            onNavigate &&
            ((action, event) => {
              if (action.href)
                handleShellLink(onNavigate, action.href, action.id === 'open' ? label : action.label)(event)
            })
          }
        />
      </ContextMenu>
      {rail ? null : (
        <MachineRunMark
          machine={machine}
          variant='icon'
          className='mr-1.5'
        />
      )}
      {!rail && showStatus && status && statusLabel ? (
        <AppStatusIndicator
          status={status}
          statusKey={statusKey}
          label={statusLabel}
          variant='icon'
          className='mr-2'
        />
      ) : null}
      {!rail && start ? (
        <RowActions className='mr-0.5'>
          <RowActionButton
            label={t('startNamed', { name: app.name })}
            className='size-7 rounded-full text-foreground-muted'
            onClick={start}
          >
            <IconPlayerPlayFilled className='size-4' />
          </RowActionButton>
        </RowActions>
      ) : null}
    </li>
  )
}
