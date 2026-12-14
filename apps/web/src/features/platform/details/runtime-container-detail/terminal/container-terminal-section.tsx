'use client'

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import {
  IconTerminal2,
  IconChevronDown,
  IconMaximize,
  IconMinimize,
  IconPlugConnected,
  IconRefresh
} from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { StatusDot } from '@/components/ui/status-dot'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { toast } from '@/hooks/use-toast'
import { formatUptime } from '@/lib/format-duration'
import { cn } from '@/lib/utils'
import { isContainerRunning } from '@/shared/model/platform/container-state'
import { PlatformResourceSection } from '@/shared/ui/platform/platform-resource-section'
import { StateView } from '@/shared/ui/state-view'
import { usePhoneViewport } from '@/shared/ui/use-phone-viewport'
import { terminalFontSizes, useContainerTerminal, type TerminalStatus } from './use-container-terminal'
import type { PlatformContainerSummary } from '@/shared/contracts/platform'
import '@xterm/xterm/css/xterm.css'

/** Android has no passwd file, so users are sent as numeric IDs the engine needs no lookup for. */
const terminalUsers = [
  { value: '0', label: 'root', description: 'Full access' },
  { value: '2000', label: 'shell', description: 'Same as adb shell' },
  { value: '1000', label: 'system', description: 'Android system services' }
] as const

type TerminalUser = (typeof terminalUsers)[number]['value']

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

const statusCopy: Record<TerminalStatus, { label: string; dot: string }> = {
  idle: { label: 'Not connected', dot: 'bg-terminal-subtle' },
  connecting: { label: 'Connecting…', dot: 'bg-warning motion-safe:animate-pulse' },
  connected: { label: 'Connected', dot: 'bg-terminal-prompt' },
  disconnected: { label: 'Disconnected', dot: 'bg-terminal-subtle' },
  error: { label: 'Connection failed', dot: 'bg-danger' }
}

export const ContainerTerminalSection = ({ container, startedAt }: PlatformContainerSummary) => {
  let unavailable: string | undefined
  if (!container.managed || container.component !== 'runtime' || container.orphaned) {
    unavailable = 'Terminal access is available for managed Android runtimes.'
  } else if (!isContainerRunning(container) || !startedAt) {
    unavailable = 'Container must be running to open a terminal.'
  }
  return (
    <ContainerTerminalContent
      key={`${container.id}:${startedAt ?? ''}`}
      containerId={container.id}
      containerName={container.names[0]}
      startedAt={startedAt ?? undefined}
      unavailable={unavailable}
      deviceHref={
        container.applicationId && !isContainerRunning(container)
          ? `/devices/${encodeURIComponent(container.applicationId)}`
          : undefined
      }
    />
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
  const [now, setNow] = useState(since)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  return <span className='tabular-nums'>{formatUptime(now - since)}</span>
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
  containerId,
  containerName,
  startedAt,
  unavailable,
  deviceHref,
  loading = false
}: {
  containerId?: string
  containerName?: string
  startedAt?: string
  unavailable?: string
  deviceHref?: string
  loading?: boolean
}) => {
  const [user, setUser] = useState<TerminalUser>('0')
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
  } = useContainerTerminal(containerId, startedAt)
  const { target: fullscreenTarget, fullscreen, toggle: toggleFullscreen } = useFullscreen()
  const pending = status === 'connecting'
  const connected = status === 'connected'
  const ended = status === 'disconnected' || status === 'error'
  const userLabel = terminalUsers.find(option => option.value === user)?.label ?? user

  if (unavailable && !loading) {
    return (
      <PlatformResourceSection
        aria-label='Terminal'
        surface='plain'
      >
        <StateView
          kind='not-applicable'
          title='Terminal unavailable'
          icon={<IconTerminal2 />}
          description={unavailable}
          actions={deviceHref ? [{ label: 'Start from device', href: deviceHref, variant: 'primary' }] : undefined}
        />
      </PlatformResourceSection>
    )
  }

  const copySelection = async () => {
    const text = selection()
    if (!text) {
      toast({ title: 'Select text in the terminal first' })
      return
    }
    try {
      await navigator.clipboard.writeText(text)
      toast({ title: 'Copied selection' })
    } catch {
      toast({ title: 'Could not copy the selection', variant: 'danger' })
    }
  }

  const open = () => {
    if (loading || pending || connected) return
    void connect(user)
  }

  return (
    <Section
      aria-label='Terminal'
      surface='plain'
      className='lg:flex-1'
      contentClassName='gap-3 lg:min-h-0 lg:flex-1'
    >
      {phone ? (
        <Notice
          tone='info'
          description='The terminal works best with a hardware keyboard. Quick commands below type common checks for you.'
        />
      ) : null}
      <div
        ref={fullscreenTarget}
        className='flex min-h-0 flex-col overflow-hidden rounded-panel bg-terminal text-terminal-foreground max-lg:h-[60dvh] max-lg:min-h-96 lg:flex-1'
      >
        <div
          role='toolbar'
          aria-label='Terminal session'
          className='flex flex-wrap items-center gap-1.5 border-b border-terminal-border bg-terminal-bar py-2 pr-2.5 pl-3.5'
        >
          <span className='flex min-w-0 flex-wrap items-center gap-2 text-sm'>
            <span
              role='status'
              className='inline-flex items-center gap-2 font-medium'
            >
              <StatusDot className={statusCopy[status].dot} />
              {statusCopy[status].label}
            </span>
            <span className='text-terminal-muted'>as</span>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type='button'
                  variant='bare'
                  disabled={loading || pending || connected}
                  aria-label={`Run as ${userLabel}. Change user`}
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
                  aria-label='Run as'
                  value={user}
                  onValueChange={value => {
                    const picked = terminalUsers.find(option => option.value === value)
                    if (picked) setUser(picked.value)
                  }}
                >
                  <DropdownMenuLabel>Run as</DropdownMenuLabel>
                  {terminalUsers.map(option => (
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
              {terminalShell}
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
            Clear
          </BarButton>
          <BarButton
            disabled={status === 'idle'}
            onClick={() => void copySelection()}
          >
            Copy selection
          </BarButton>
          <span
            role='group'
            aria-label='Font size'
            className='flex'
          >
            <BarButton
              label='Smaller text'
              disabled={fontSize <= terminalFontSizes.min}
              className='w-8 px-0'
              onClick={() => setFontSize(fontSize - 1)}
            >
              A−
            </BarButton>
            <BarButton
              label='Larger text'
              disabled={fontSize >= terminalFontSizes.max}
              className='w-8 px-0'
              onClick={() => setFontSize(fontSize + 1)}
            >
              A+
            </BarButton>
          </span>
          <BarButton
            label={fullscreen ? 'Exit full screen' : 'Full screen'}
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
          {connected || ended ? (
            <Button
              type='button'
              size='sm'
              variant='bare'
              disabled={loading}
              onClick={() => void connect(user)}
              className='h-8 rounded-control border border-terminal-border bg-terminal-control px-3 text-sm font-medium text-terminal-foreground hover:border-terminal-subtle hover:text-terminal-foreground'
            >
              <IconRefresh
                aria-hidden
                className='size-4'
              />
              Reconnect
            </Button>
          ) : null}
          {connected || pending ? (
            <Button
              type='button'
              size='sm'
              variant='bare'
              onClick={disconnect}
              className='h-8 rounded-control border border-danger/40 px-3 text-sm font-medium text-terminal-danger hover:bg-danger/10 hover:text-terminal-danger'
            >
              {pending ? 'Cancel' : 'Disconnect'}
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
              aria-label={containerName ? `Terminal for ${containerName}` : 'Container terminal'}
            />
          )}
          {!loading && !hasScreen && !pending ? (
            <div className='absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center'>
              <p className='max-w-sm text-sm text-terminal-muted'>
                Open a shell in this device as <span className='font-mono text-terminal-foreground'>{userLabel}</span>.
                The session ends when the container stops.
              </p>
              <Button
                type='button'
                onClick={open}
              >
                <IconPlugConnected
                  aria-hidden
                  className='size-4'
                />
                Connect
              </Button>
            </div>
          ) : null}
        </div>
        <div className='flex flex-wrap items-center gap-1.5 border-t border-terminal-border bg-terminal-bar px-3.5 py-2'>
          <span className='mr-1 text-xs text-terminal-muted'>Quick commands</span>
          {quickCommands.map(command => (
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
            {apple ? '⌘C copy · ⌘V paste' : 'Ctrl+Shift+C copy · Ctrl+Shift+V paste'}
          </span>
        </div>
      </div>
    </Section>
  )
}
