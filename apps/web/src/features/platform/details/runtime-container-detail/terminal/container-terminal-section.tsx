'use client'

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import {
  IconTerminal2,
  IconChevronDown,
  IconMaximize,
  IconMinimize,
  IconPlugConnected,
  IconPlugConnectedX,
  IconRefresh
} from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Hint } from '@/components/ui/hint'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { StatusDot } from '@/components/ui/status-dot'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useCopyAction } from '@/hooks/use-copy-action'
import { usePhoneViewport } from '@/hooks/use-phone-viewport'
import { toast } from '@/hooks/use-toast'
import { useFormatters } from '@/lib/use-formatters'
import { cn } from '@/lib/utils'
import { isContainerRunning } from '@/shared/model/platform/container-state'
import { isLocalDockerHost } from '@/shared/model/platform/docker-host'
import { isWorkspaceResource, resourceMachineHref } from '@/shared/model/platform/resource-machine'
import { PageBarAction, useInPageBar } from '@/shared/ui/page/page-action-bar'
import { PlatformResourceSection } from '@/shared/ui/platform/platform-resource-section'
import { StateView } from '@/shared/ui/state-view'
import { terminalFontSizes } from '@/shared/ui/terminal/terminal-font-size'
import { isOrdinaryContainer } from '../container-detail-utils'
import { useContainerTerminal } from './use-container-terminal'
import type { DockerResourceRef, PlatformContainerDetails } from '@/shared/contracts/platform'
import type { TerminalStatus } from '@/shared/ui/terminal/use-terminal'
import type { Route } from 'next'

/** Android has no passwd file, so users are sent as numeric IDs the engine needs no lookup for. */
const terminalUsers = [
  { value: '0', label: 'root' },
  { value: '2000', label: 'shell' },
  { value: '1000', label: 'system' }
] as const

/** The user that the image or its container names, which the engine knows. */
const imageUser = 'default'

/** ReDroid runs mksh, the only shell Android ships. */
const terminalShell = '/system/bin/sh'

/** Read-only checks for an Android runtime. They are typed at the prompt and run only when the user presses Enter. */
const quickCommands = [
  'getprop ro.build.version.release',
  'pm list packages -3',
  'logcat -d -t 200',
  'dumpsys battery',
  'wm size'
]

const statusDot: Record<TerminalStatus, string> = {
  idle: 'bg-terminal-subtle',
  connecting: 'bg-warning motion-safe:animate-pulse',
  connected: 'bg-terminal-prompt',
  disconnected: 'bg-terminal-subtle',
  error: 'bg-danger'
}

/** What a container's shell offers: Android runs mksh and has no names for its users. */
type TerminalProfile = {
  users: readonly { value: string; label: string; description: string }[]
  shell: string
  quickCommands: readonly string[]
}

const useTerminalProfile = (android: boolean): TerminalProfile => {
  const t = useTranslations('platformDetails.terminal')
  if (android)
    return {
      users: terminalUsers.map(user => ({ ...user, description: t(`users.${user.label}`) })),
      shell: terminalShell,
      quickCommands
    }
  return {
    users: [
      { value: imageUser, label: t('defaultUser'), description: t('users.default') },
      { value: '0', label: 'root', description: t('users.root') }
    ],
    shell: 'bash / sh',
    quickCommands: []
  }
}

/** Why a container has no terminal, or null when it has one. The orchestrator decides again when it opens. */
const terminalRefusal = ({ hostId, container, access, startedAt }: TerminalSubject) => {
  const settled = isContainerRunning(container) && startedAt ? null : ('notRunning' as const)
  // Only its agent knows what runs there, and it opens none in its own container.
  if (!isLocalDockerHost(hostId)) return container.managed ? ('managedThere' as const) : settled
  if (isWorkspaceResource(container.labels)) return 'workspace' as const
  const android = container.managed && container.component === 'runtime' && !container.orphaned
  if (!android && !isOrdinaryContainer(container)) return 'notRuntime' as const
  if (!android && !access) return 'unknownIdentity' as const
  if (access?.ownService) return 'ownService' as const
  return settled
}

type TerminalSubject = {
  hostId: string
  container: PlatformContainerDetails['container']
  access: PlatformContainerDetails['access']
  startedAt: string | null
}

export const ContainerTerminalSection = (subject: TerminalSubject) => {
  const { hostId, container, access, startedAt } = subject
  const t = useTranslations('platformDetails.terminal')
  const refusal = terminalRefusal(subject)
  const android = !isOrdinaryContainer(container)
  return (
    <>
      {!refusal && !android && access?.hostAccess ? (
        <Notice
          tone='warning'
          title={t('hostAccess.title')}
          description={t(`hostAccess.${access.hostAccess}`)}
        />
      ) : null}
      <ContainerTerminalContent
        key={`${container.id}:${startedAt ?? ''}`}
        android={android}
        source={{ hostId, id: container.id }}
        containerName={container.names[0]}
        startedAt={startedAt ?? undefined}
        unavailable={refusal ? t(`unavailable.${refusal}`) : undefined}
        deviceHref={
          container.applicationId && !isContainerRunning(container)
            ? resourceMachineHref(container.labels, container.applicationId)
            : undefined
        }
      />
    </>
  )
}

/** A quiet text button for the dark terminal bar. */
const BarButton = ({
  label,
  disabled,
  onClick,
  className,
  children
}: {
  label?: string
  disabled?: boolean
  onClick: () => void
  className?: string
  children: ReactNode
}) => {
  const button = (
    <Button
      type='button'
      variant='bare'
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'h-8 rounded-control px-2.5 text-sm font-medium text-terminal-muted hover:bg-terminal-control hover:text-terminal-foreground disabled:opacity-40',
        className
      )}
    >
      {children}
    </Button>
  )
  if (!label) return button
  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

const SessionTime = ({ since }: { since: number }) => {
  const formatters = useFormatters()
  const [now, setNow] = useState(since)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  return <span className='tabular-nums'>{formatters.uptime(now - since)}</span>
}

const useFullscreen = () => {
  const target = useRef<HTMLDivElement>(null)
  const [fullscreen, setFullscreen] = useState(false)
  useEffect(() => {
    const update = () => setFullscreen(document.fullscreenElement === target.current && target.current !== null)
    document.addEventListener('fullscreenchange', update)
    return () => document.removeEventListener('fullscreenchange', update)
  }, [])
  const toggle = () => {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void target.current?.requestFullscreen?.()
  }
  return { target, fullscreen, toggle }
}

const subscribeNever = () => () => undefined
const useApplePlatform = () =>
  useSyncExternalStore(
    subscribeNever,
    () => /Mac|iPhone|iPad/.test(navigator.platform),
    () => false
  )

export const ContainerTerminalContent = ({
  android = false,
  source,
  containerName,
  startedAt,
  unavailable,
  deviceHref,
  loading = false
}: {
  /** Whether the container runs Android, which has its own shell and users. */
  android?: boolean
  source?: DockerResourceRef
  containerName?: string
  startedAt?: string
  unavailable?: string
  deviceHref?: Route
  loading?: boolean
}) => {
  const t = useTranslations('platformDetails.terminal')
  const tCommon = useTranslations('common.actions')
  const profile = useTerminalProfile(android)
  const [user, setUser] = useState(profile.users[0].value)
  const phone = usePhoneViewport()
  const apple = useApplePlatform()
  const {
    host,
    status,
    message,
    connectedAt,
    hasScreen,
    fontSize,
    connect,
    disconnect,
    setFontSize,
    insert,
    clear,
    selection
  } = useContainerTerminal(source, startedAt)
  const { target: fullscreenTarget, fullscreen, toggle: toggleFullscreen } = useFullscreen()
  // In full screen only the terminal itself is on the screen.
  const inBar = useInPageBar('section') && !fullscreen
  const copy = useCopyAction({ success: t('copied'), failure: t('copyFailed') })
  const sentUser = user === imageUser ? '' : user
  const pending = status === 'connecting'
  const connected = status === 'connected'
  const ended = status === 'disconnected' || status === 'error'
  const userLabel = profile.users.find(option => option.value === user)?.label ?? user

  if (unavailable && !loading) {
    return (
      <PlatformResourceSection
        aria-label={t('label')}
        surface='plain'
      >
        <StateView
          kind='not-applicable'
          title={t('unavailable.title')}
          icon={<IconTerminal2 />}
          description={unavailable}
          actions={deviceHref ? [{ label: t('startFromDevice'), href: deviceHref, variant: 'primary' }] : undefined}
        />
      </PlatformResourceSection>
    )
  }

  const copySelection = async () => {
    const text = selection()
    if (!text) {
      toast({ title: t('selectFirst') })
      return
    }
    await copy(text)
  }

  const open = () => {
    if (loading || pending || connected) return
    void connect(sentUser)
  }

  let connectLabel = ended ? t('reconnect') : t('connect')
  if (pending) connectLabel = t('status.connecting')

  return (
    <Section
      aria-label={t('label')}
      surface='plain'
      className='lg:flex-1'
      contentClassName='gap-3 lg:min-h-0 lg:flex-1'
    >
      {inBar && connected ? (
        <PageBarAction
          place='section'
          icon={IconPlugConnectedX}
          label={t('disconnect')}
          onClick={disconnect}
        />
      ) : null}
      {inBar && !connected ? (
        <PageBarAction
          place='section'
          icon={ended ? IconRefresh : IconPlugConnected}
          label={connectLabel}
          accent
          pending={pending}
          disabled={loading}
          onClick={open}
        />
      ) : null}
      <div
        ref={fullscreenTarget}
        className='flex min-h-0 flex-col overflow-hidden rounded-panel bg-terminal text-terminal-foreground max-lg:h-[60dvh] max-lg:min-h-96 lg:flex-1'
      >
        <div
          role='toolbar'
          aria-label={t('session')}
          className='flex flex-wrap items-center gap-1.5 border-b border-terminal-border bg-terminal-bar py-2 pr-2.5 pl-3.5'
        >
          <span className='flex min-w-0 flex-wrap items-center gap-2 text-sm'>
            <span
              role='status'
              className='inline-flex items-center gap-2 font-medium'
            >
              <StatusDot className={statusDot[status]} />
              {t(`status.${status}`)}
            </span>
            <span className='text-terminal-muted'>{t('as')}</span>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type='button'
                  variant='bare'
                  disabled={loading || pending || connected}
                  aria-label={t('changeUser', { user: userLabel })}
                  className='h-7 gap-1 rounded-control px-1.5 text-sm font-medium text-terminal-foreground hover:bg-terminal-control hover:text-terminal-foreground disabled:opacity-100'
                >
                  {userLabel}
                  {connected ? null : (
                    <IconChevronDown
                      aria-hidden
                      className='size-3.5 text-terminal-muted'
                    />
                  )}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align='start'
                className='min-w-56'
              >
                <DropdownMenuRadioGroup
                  aria-label={t('runAs')}
                  value={user}
                  onValueChange={value => {
                    const picked = profile.users.find(option => option.value === value)
                    if (picked) setUser(picked.value)
                  }}
                >
                  <DropdownMenuLabel>{t('runAs')}</DropdownMenuLabel>
                  {profile.users.map(option => (
                    <DropdownMenuRadioItem
                      key={option.value}
                      value={option.value}
                      className='min-h-8'
                    >
                      <span className='flex flex-col'>
                        <span className='font-mono'>{option.label}</span>
                        <span className='text-xs text-foreground-muted'>{option.description}</span>
                      </span>
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            <span className='font-mono text-xs text-terminal-muted'>
              {profile.shell}
              {connectedAt ? (
                <>
                  {' · '}
                  <SessionTime since={connectedAt} />
                </>
              ) : null}
            </span>
          </span>
          <span
            aria-hidden
            className='flex-1'
          />
          <BarButton
            disabled={!connected}
            onClick={clear}
          >
            {t('clear')}
          </BarButton>
          <BarButton
            disabled={status === 'idle'}
            onClick={() => void copySelection()}
          >
            {t('copySelection')}
          </BarButton>
          <span
            role='group'
            aria-label={t('fontSize')}
            className='flex'
          >
            <BarButton
              label={t('smallerText')}
              disabled={fontSize <= terminalFontSizes.min}
              className='w-8 px-0'
              onClick={() => setFontSize(fontSize - 1)}
            >
              {'A−'}
            </BarButton>
            <BarButton
              label={t('largerText')}
              disabled={fontSize >= terminalFontSizes.max}
              className='w-8 px-0'
              onClick={() => setFontSize(fontSize + 1)}
            >
              {'A+'}
            </BarButton>
          </span>
          <BarButton
            label={fullscreen ? t('exitFullScreen') : t('fullScreen')}
            className='w-8 px-0'
            onClick={toggleFullscreen}
          >
            {fullscreen ? (
              <IconMinimize
                aria-hidden
                className='size-4'
              />
            ) : (
              <IconMaximize
                aria-hidden
                className='size-4'
              />
            )}
          </BarButton>
          {connected || (ended && !inBar) ? (
            <Button
              type='button'
              size='sm'
              variant='bare'
              disabled={loading}
              onClick={() => void connect(sentUser)}
              className='h-8 rounded-control border border-terminal-border bg-terminal-control px-3 text-sm font-medium text-terminal-foreground hover:border-terminal-subtle hover:text-terminal-foreground'
            >
              <IconRefresh
                aria-hidden
                className='size-4'
              />
              {t('reconnect')}
            </Button>
          ) : null}
          {pending || (connected && !inBar) ? (
            <Button
              type='button'
              size='sm'
              variant='bare'
              onClick={disconnect}
              className='h-8 rounded-control border border-danger/40 px-3 text-sm font-medium text-terminal-danger hover:bg-danger/10 hover:text-terminal-danger'
            >
              {pending ? tCommon('cancel') : t('disconnect')}
            </Button>
          ) : null}
        </div>
        {message ? (
          <p
            role={status === 'error' ? 'alert' : 'status'}
            className={cn(
              'border-b border-terminal-border px-4 py-2 text-sm',
              status === 'error' ? 'bg-terminal-danger-row text-terminal-danger' : 'text-terminal-muted'
            )}
          >
            {message}
          </p>
        ) : null}
        <div className='relative min-h-64 flex-1 lg:[contain:size]'>
          {loading ? (
            <Skeleton className='absolute inset-3 bg-terminal-control' />
          ) : (
            <div
              ref={host}
              className='absolute inset-0 bg-terminal px-4.5 py-3.5 font-mono text-terminal-foreground'
              aria-label={containerName ? t('terminalFor', { name: containerName }) : t('containerTerminal')}
            />
          )}
          {!loading && !hasScreen && !pending ? (
            <div className='absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center'>
              <p className='max-w-sm text-sm text-terminal-muted'>
                {t.rich('connectPrompt', {
                  user: () => <span className='font-mono text-terminal-foreground'>{userLabel}</span>
                })}
              </p>
              {inBar ? null : (
                <Button
                  type='button'
                  onClick={open}
                >
                  <IconPlugConnected
                    aria-hidden
                    className='size-4'
                  />
                  {t('connect')}
                </Button>
              )}
            </div>
          ) : null}
        </div>
        <div className='flex flex-wrap items-center gap-1.5 border-t border-terminal-border bg-terminal-bar px-3.5 py-2'>
          {profile.quickCommands.length ? (
            <span className='mr-1 text-xs text-terminal-muted'>{t('quickCommands')}</span>
          ) : null}
          {profile.quickCommands.map(command => (
            <button
              key={command}
              type='button'
              disabled={!connected}
              onClick={() => insert(command)}
              className='h-6.5 rounded-[7px] border border-terminal-border bg-terminal px-2 font-mono text-xs text-terminal-foreground transition-colors hover:border-terminal-subtle disabled:cursor-not-allowed disabled:opacity-40'
            >
              {command}
            </button>
          ))}
          <span
            aria-hidden
            className='flex-1'
          />
          <span className='text-xs text-terminal-muted max-md:hidden'>
            {apple ? t('shortcutsApple') : t('shortcuts')}
          </span>
        </div>
      </div>
      {phone ? <Hint>{android ? t('phoneHint') : t('phoneHintPlain')}</Hint> : null}
    </Section>
  )
}
