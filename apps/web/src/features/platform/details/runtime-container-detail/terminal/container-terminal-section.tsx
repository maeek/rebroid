'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  IconClearAll,
  IconCopy,
  IconMaximize,
  IconMinimize,
  IconPlugConnected,
  IconRefresh,
  IconTextDecrease,
  IconTextIncrease
} from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { FormLoadingBoundary } from '@/components/ui/form-loading-boundary'
import { Input } from '@/components/ui/input'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { toast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import { PlatformResourceSection } from '@/shared/ui/platform/platform-resource-section'
import { StateView } from '@/shared/ui/state-view'
import { usePhoneViewport } from '@/shared/ui/use-phone-viewport'
import { formatUptime } from '../container-detail-utils'
import { terminalFontSizes, useContainerTerminal, type TerminalStatus } from './use-container-terminal'
import type { PlatformContainerSummary } from '@/shared/contracts/platform'
import '@xterm/xterm/css/xterm.css'

const userPattern = /^[a-zA-Z0-9_][a-zA-Z0-9_.-]*(?::[a-zA-Z0-9_][a-zA-Z0-9_.-]*)?$/

/** Read-only checks for an Android runtime. They are typed at the prompt and run only when the user presses Enter. */
const quickCommands = ['getprop ro.build.version.release', 'ps -A', 'df -h', 'pm list packages -3', 'logcat -d -t 100']

const statusCopy: Record<TerminalStatus, { label: string; dot: string }> = {
  idle: { label: 'Not connected', dot: 'bg-foreground-subtle' },
  connecting: { label: 'Connecting…', dot: 'bg-warning motion-safe:animate-pulse' },
  connected: { label: 'Connected', dot: 'bg-success' },
  disconnected: { label: 'Disconnected', dot: 'bg-foreground-subtle' },
  error: { label: 'Connection failed', dot: 'bg-danger' }
}

export const ContainerTerminalSection = ({ container, startedAt }: PlatformContainerSummary) => {
  let unavailable: string | undefined
  if (!container.managed || container.component !== 'runtime' || container.orphaned) {
    unavailable = 'Terminal access is available for managed Android runtimes.'
  } else if (container.state !== 'running' || !startedAt) {
    unavailable = 'Container must be running to open a terminal.'
  }
  return (
    <ContainerTerminalContent
      key={`${container.id}:${startedAt ?? ''}`}
      containerId={container.id}
      startedAt={startedAt ?? undefined}
      unavailable={unavailable}
      deviceHref={
        container.applicationId && container.state !== 'running'
          ? `/devices/${encodeURIComponent(container.applicationId)}`
          : undefined
      }
    />
  )
}

const ToolButton = ({
  label,
  disabled,
  onClick,
  children
}: {
  label: string
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <Button
        type='button'
        variant='ghost'
        size='icon-md'
        aria-label={label}
        disabled={disabled}
        onClick={onClick}
      >
        {children}
      </Button>
    </TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>
)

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

export const ContainerTerminalContent = ({
  containerId,
  startedAt,
  unavailable,
  deviceHref,
  loading = false
}: {
  containerId?: string
  startedAt?: string
  unavailable?: string
  deviceHref?: string
  loading?: boolean
}) => {
  const [user, setUser] = useState('')
  const [invalid, setInvalid] = useState(false)
  const phone = usePhoneViewport()
  const { host, status, message, connectedAt, fontSize, connect, disconnect, setFontSize, insert, clear, selection } =
    useContainerTerminal(containerId, startedAt)
  const { target: fullscreenTarget, fullscreen, toggle: toggleFullscreen } = useFullscreen()
  const pending = status === 'connecting'
  const connected = status === 'connected'
  const ended = status === 'disconnected' || status === 'error'

  if (unavailable && !loading) {
    return (
      <PlatformResourceSection
        aria-label='Terminal'
        surface='plain'
      >
        <StateView
          kind='not-applicable'
          title='Terminal unavailable'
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

  const controls = (
    <form
      className='flex flex-wrap items-center gap-2'
      onSubmit={event => {
        event.preventDefault()
        if (loading || pending || connected) return
        const selectedUser = user.trim()
        if (selectedUser && !userPattern.test(selectedUser)) {
          setInvalid(true)
          return
        }
        void connect(selectedUser)
      }}
    >
      <span
        role='status'
        className='inline-flex items-center gap-2 pr-2 text-sm font-medium'
      >
        <span
          aria-hidden
          className={cn('size-2 rounded-full', statusCopy[status].dot)}
        />
        {statusCopy[status].label}
        {connectedAt ? (
          <span className='font-normal text-foreground-muted'>
            · <SessionTime since={connectedAt} />
          </span>
        ) : null}
      </span>
      <span className='inline-flex items-center gap-2 text-sm text-foreground-muted'>
        as
        <Input
          aria-label='Container user'
          aria-invalid={invalid || undefined}
          value={user}
          onChange={event => {
            setUser(event.target.value)
            setInvalid(false)
          }}
          placeholder='default user'
          maxLength={128}
          autoComplete='off'
          spellCheck={false}
          className='h-9 w-36 px-3 font-mono'
          disabled={loading || pending || connected}
        />
      </span>
      {connected ? (
        <Button
          type='button'
          variant='outline'
          onClick={disconnect}
        >
          Disconnect
        </Button>
      ) : null}
      {!connected && !ended ? (
        <MutationButton
          type='submit'
          pending={pending}
          pendingLabel='Connecting…'
          disabled={loading}
        >
          <IconPlugConnected
            aria-hidden
            className='size-4'
          />
          Connect
        </MutationButton>
      ) : null}
      {ended ? (
        <Button type='submit'>
          <IconRefresh
            aria-hidden
            className='size-4'
          />
          Reconnect
        </Button>
      ) : null}
      {pending ? (
        <Button
          type='button'
          variant='ghost'
          onClick={disconnect}
        >
          Cancel
        </Button>
      ) : null}
      <span className='ml-auto flex items-center gap-0.5 max-sm:ml-0'>
        <ToolButton
          label='Clear screen'
          disabled={!connected}
          onClick={clear}
        >
          <IconClearAll
            aria-hidden
            className='size-4'
          />
        </ToolButton>
        <ToolButton
          label='Copy selection'
          disabled={status === 'idle'}
          onClick={() => void copySelection()}
        >
          <IconCopy
            aria-hidden
            className='size-4'
          />
        </ToolButton>
        <ToolButton
          label='Smaller text'
          disabled={fontSize <= terminalFontSizes.min}
          onClick={() => setFontSize(fontSize - 1)}
        >
          <IconTextDecrease
            aria-hidden
            className='size-4'
          />
        </ToolButton>
        <ToolButton
          label='Larger text'
          disabled={fontSize >= terminalFontSizes.max}
          onClick={() => setFontSize(fontSize + 1)}
        >
          <IconTextIncrease
            aria-hidden
            className='size-4'
          />
        </ToolButton>
        <ToolButton
          label={fullscreen ? 'Exit full screen' : 'Full screen'}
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
        </ToolButton>
      </span>
    </form>
  )

  return (
    <PlatformResourceSection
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
      {loading ? <FormLoadingBoundary>{controls}</FormLoadingBoundary> : controls}
      {invalid ? (
        <p
          role='alert'
          className='text-sm text-danger'
        >
          Enter a user name or UID, optionally followed by a group.
        </p>
      ) : null}
      {message ? (
        <Notice
          tone={status === 'error' ? 'danger' : 'info'}
          description={message}
        />
      ) : null}
      <div
        ref={fullscreenTarget}
        className='relative min-h-64 overflow-hidden rounded-panel bg-surface-band text-foreground max-lg:h-[40dvh] lg:flex-1 lg:[contain:size]'
      >
        {loading ? (
          <Skeleton className='absolute inset-0' />
        ) : (
          <div
            ref={host}
            className='absolute inset-0 bg-surface-band px-3 py-2'
            aria-label='Container terminal'
          />
        )}
        {!loading && status === 'idle' ? (
          <p className='absolute inset-0 grid place-items-center p-6 text-center text-sm text-foreground-muted'>
            Connect to open a shell. Leave the user blank for the container default.
          </p>
        ) : null}
      </div>
      <div className='flex flex-wrap items-center gap-2'>
        <span className='text-xs font-medium text-foreground-muted'>Quick commands</span>
        {quickCommands.map(command => (
          <Button
            key={command}
            type='button'
            variant='secondary'
            size='sm'
            className='font-mono text-xs'
            disabled={!connected}
            onClick={() => insert(command)}
          >
            {command}
          </Button>
        ))}
      </div>
    </PlatformResourceSection>
  )
}
