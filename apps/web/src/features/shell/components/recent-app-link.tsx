import { useRef, useState } from 'react'
import {
  IconAppWindow,
  IconBrandAndroid,
  IconBrandDocker,
  IconCopy,
  IconDeviceDesktop,
  IconDeviceMobileShare,
  IconDevicesPc,
  IconHistoryOff,
  IconPlayerPlayFilled,
  IconPlayerStopFilled,
  IconSettings
} from '@tabler/icons-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/components/ui/context-menu'
import { RowActions, RowActionButton } from '@/components/ui/row-actions'
import { Visible } from '@/components/ui/visible'
import { useFailureText } from '@/hooks/use-failure-text'
import { useOpenAppAsMe } from '@/hooks/use-open-app-as-me'
import { useStopConfirmation } from '@/hooks/use-stop-confirmation'
import { toast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import {
  requestApplicationStartAction,
  requestApplicationStopAction
} from '@/server/orchestrator/applications/actions/lifecycle/lifecycle-actions'
import { dismissRecentAppAction } from '@/server/recent-apps/actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { canShowLiveSnapshot, isAppStartable } from '@/shared/model/applications/app-gallery-status'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { notifyRecentAppsUpdated } from '@/shared/model/recent-apps/recent-apps'
import { AppIcon } from '@/shared/ui/app-icon/app-icon'
import { AppSnapshotPreview } from '@/shared/ui/app-icon/app-snapshot-preview'
import { AppStatusIndicator } from '@/shared/ui/app-icon/app-status-indicator'
import { ExternalDeviceArtwork } from '@/shared/ui/app-icon/external-device-artwork'
import { useRecentAppStatusLabel } from '@/shared/ui/app-icon/use-app-status-label'
import { MachineIconTile } from '@/shared/ui/machine-icon/machine-icon'
import { WorkspaceIconTile } from '@/shared/ui/workspace-icon/workspace-icon'
import { NavigationHint } from './navigation-hint'
import { variantStyles, type NavigationVariant } from './protected-navigation-config'
import { handleShellLink, type ShellNavigationHandler } from './shell-navigation-handler'
import type { RecentApp } from '@/shared/contracts/recent-app'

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
  onNavigate,
  onClose,
  onStarted
}: {
  app: RecentApp
  variant: NavigationVariant
  isActive: boolean
  onNavigate?: ShellNavigationHandler
  onClose?: () => void
  onStarted: () => void
}) => {
  const t = useTranslations('shell.recentApp')
  const failureText = useFailureText()
  const statusText = useRecentAppStatusLabel()
  const styles = variantStyles[variant]
  const router = useRouter()
  const linkRef = useRef<HTMLAnchorElement>(null)
  const rowRef = useRef<HTMLLIElement>(null)
  const [isStarting, setIsStarting] = useState(false)
  const [stopDialogOpen, setStopDialogOpen] = useState(false)
  const stop = useStopConfirmation(stopDialogOpen ? [app] : [])
  const [isStopping, setIsStopping] = useState(false)
  const [isDismissing, setIsDismissing] = useState(false)
  const { isCloning, openAppAsMe } = useOpenAppAsMe()
  const [contextOpen, setContextOpen] = useState(false)
  const status = isStarting ? 'provisioning' : app.status
  const statusLabel = isStarting ? t('starting') : statusText(app)
  const statusKey = isStarting ? 'provisioning' : app.statusKey
  const showStatus =
    status === 'running' || status === 'provisioning' || status === 'removing' || statusKey === 'stopping'
  const canStart = app.canStart && isAppStartable(app.status)
  const canStop = app.canStop && app.status === 'running'
  const rail = variant === 'rail'
  const canPreviewSnapshot = variant !== 'drawer' && canShowLiveSnapshot(app)
  const highlighted = isActive || contextOpen
  const href = app.href ?? appResourceHref(app.id)
  const detailHref = app.connectionHref ?? appResourceHref(app.id, 'configuration')
  let openLabel = app.ownerDisplayName ? t('viewDevice') : t('openDevice')
  if (app.vm || app.workspace || app.remote) openLabel = t('openMachine')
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
        compact
      />
    )
  else if (app.vm || app.remote)
    artwork = (
      <MachineIconTile
        icon={app.vm?.icon}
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

  const startAndOpen = async () => {
    if (!canStart || isStarting) return

    setIsStarting(true)
    if (onNavigate) onNavigate(href, label)
    else router.push(href)
    try {
      unwrapActionResult(await requestApplicationStartAction(app.id))
      onStarted()
    } catch {
      // The destination page surfaces the runtime error state after navigation.
    } finally {
      setIsStarting(false)
    }
  }

  const removeFromRecent = async () => {
    if (isDismissing) return
    setIsDismissing(true)
    try {
      unwrapActionResult(await dismissRecentAppAction(app.id))
      notifyRecentAppsUpdated()
    } catch (error) {
      toast({
        title: t('removeFailed'),
        ...failureText.toastFields(error),
        variant: 'danger'
      })
    } finally {
      setIsDismissing(false)
    }
  }

  const stopApp = async () => {
    if (!canStop || isStopping) return

    setIsStopping(true)
    try {
      unwrapActionResult(await requestApplicationStopAction(app.id))
      setStopDialogOpen(false)
      notifyRecentAppsUpdated()
    } catch (error) {
      toast({
        title: t('stopFailed'),
        ...failureText.toastFields(error),
        variant: 'danger'
      })
    } finally {
      setIsStopping(false)
    }
  }

  const kindLabel = t(`kind.${machineKind(app)}`)
  const describedKind = rail && showStatus && statusLabel ? `${kindLabel} · ${statusLabel}` : kindLabel
  const trigger = (
    <ContextMenuTrigger asChild>
      <Link
        ref={linkRef}
        href={href}
        aria-label={label}
        aria-description={describedKind}
        aria-current={isActive ? 'page' : undefined}
        title={rail || canPreviewSnapshot ? undefined : label}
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
  if (canPreviewSnapshot) {
    entry = (
      <AppSnapshotPreview
        appId={app.id}
        appName={app.name}
        anchor={rowRef}
        side='right'
        sideOffset={20}
        suppressed={contextOpen || stopDialogOpen || isStopping}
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
        <ContextMenuContent aria-label={t('actionsFor', { label })}>
          <ContextMenuItem asChild>
            <Link
              href={href}
              onNavigate={handleShellLink(onNavigate, href, label)}
            >
              <IconAppWindow /> {openLabel}
            </Link>
          </ContextMenuItem>
          {app.vm || app.workspace || app.remote ? null : (
            <ContextMenuItem asChild>
              <Link
                href={detailHref}
                onNavigate={handleShellLink(
                  onNavigate,
                  detailHref,
                  app.connectionHref ? t('connection') : t('configuration')
                )}
              >
                <IconSettings /> {app.connectionHref ? t('connection') : t('configuration')}
              </Link>
            </ContextMenuItem>
          )}
          {canStart ? (
            <ContextMenuItem
              disabled={isStarting}
              onSelect={() => void startAndOpen()}
            >
              <IconPlayerPlayFilled /> {t('start')}
            </ContextMenuItem>
          ) : null}
          {canStop ? (
            <ContextMenuItem onSelect={() => setStopDialogOpen(true)}>
              <IconPlayerStopFilled /> {t('stop')}
            </ContextMenuItem>
          ) : null}
          {app.canClone ? (
            <ContextMenuItem
              disabled={isCloning}
              onSelect={() => void openAppAsMe(app.id, onClose)}
            >
              <IconCopy /> {t('copyToMine')}
            </ContextMenuItem>
          ) : null}
          <ContextMenuItem
            disabled={isDismissing}
            onSelect={() => void removeFromRecent()}
          >
            <IconHistoryOff /> {t('removeFromRecent')}
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
      <ConfirmMutationDialog
        open={stopDialogOpen}
        title={t('stopTitle', { name: app.name })}
        description={stop.description}
        tone='warning'
        confirmLabel={t('stopConfirm')}
        confirmDisabled={!canStop || stop.checking}
        pendingLabel={t('stopPending')}
        pending={isStopping}
        finalFocus={linkRef}
        onOpenChange={setStopDialogOpen}
        onConfirm={() => void stopApp()}
      />
      {!rail && showStatus && status && statusLabel ? (
        <AppStatusIndicator
          status={status}
          statusKey={statusKey}
          label={statusLabel}
          variant='icon'
          className='mr-2'
        />
      ) : null}
      <Visible when={!rail && canStart && !isStarting}>
        <RowActions className='mr-0.5'>
          <RowActionButton
            label={t('startNamed', { name: app.name })}
            className='size-7 rounded-full text-foreground-muted'
            onClick={() => void startAndOpen()}
          >
            <IconPlayerPlayFilled className='size-4' />
          </RowActionButton>
        </RowActions>
      </Visible>
    </li>
  )
}
