'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { IconPlus } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Hint } from '@/components/ui/hint'
import { MutationSwitch } from '@/components/ui/mutation-switch'
import { Skeleton } from '@/components/ui/skeleton'
import { useRouteSection } from '@/hooks/use-route-section'
import { useSectionRefresh } from '@/hooks/use-section-refresh'
import { useShellUser } from '@/shared/model/shell-user-context'
import { pagePath } from '@/shared/navigation/path'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { ResourceLink } from '@/shared/ui/resource-link'
import { ResourceNavigation } from '@/shared/ui/resource-navigation'
import { StateView } from '@/shared/ui/state-view'
import { LimitForAll, LimitForAllLoading } from './access/limit-for-all'
import { AssistantsLoading, EveryAssistant, OwnAssistants } from './list/assistant-list'
import { useMcpServer, type McpServer } from './use-mcp-server'
import type { AssistantSummary, OwnedAssistant } from '@/shared/contracts/assistant'
import type { AccessRules } from '@/shared/model/settings/access-rules'

const sections = ['everyone', 'limits'] as const
type McpView = 'overview' | (typeof sections)[number]

const mcpPages = {
  overview: '/automations/mcp',
  everyone: '/automations/mcp/everyone',
  limits: '/automations/mcp/limits'
} as const satisfies Record<McpView, string>

/** What only administrators see: the assistants of all accounts, and the most that any of them can do. */
export type McpAdministration = { everyone: OwnedAssistant[]; rules: AccessRules }

/** Turns the MCP server on and off. Administrators alone have it. */
const ServerSwitch = ({ server, disabled }: { server: McpServer; disabled: boolean }) => {
  const t = useTranslations('settingsAssistants.server')
  return (
    <span className='inline-flex items-center gap-2.5 text-sm font-medium whitespace-nowrap'>
      <span aria-hidden='true'>{t('title')}</span>
      {server.loading ? (
        <Skeleton className='h-6 w-10 rounded-full' />
      ) : (
        <MutationSwitch
          aria-label={t('title')}
          feedback='before'
          checked={server.enabled}
          disabled={disabled || !server.available}
          pending={server.pending}
          success={server.saved}
          onCheckedChange={enabled => void server.turn(enabled)}
        />
      )}
    </span>
  )
}

/** Why no assistant can connect at the moment. */
const ServerHint = ({ server, offShown }: { server: McpServer; offShown: boolean }) => {
  const t = useTranslations('settingsAssistants.server')
  if (server.loading || server.works) return null
  const off = !server.enabled && server.available
  if (off && offShown) return null
  const reason = server.enabled ? 'notWorking' : 'unavailable'
  return (
    <Hint
      tone='warning'
      live
    >
      {off
        ? t('offNow')
        : t.rich(reason, {
            link: chunks => <ResourceLink href={pagePath('/admin/system/features')}>{chunks}</ResourceLink>
          })}
    </Hint>
  )
}

const ConnectLink = () => {
  const t = useTranslations('settingsAssistants.list')
  return (
    <Button asChild>
      <Link href={pagePath('/automations/mcp/connect')}>
        <IconPlus className='size-4' />
        {t('connect')}
      </Link>
    </Button>
  )
}

const McpFrame = ({
  view,
  server,
  administrator,
  connects = false,
  offShown = false,
  loading = false,
  children
}: {
  view: McpView
  server: McpServer
  administrator: boolean
  /** Whether the header offers to connect an assistant. */
  connects?: boolean
  /** The page itself says that the server is off. */
  offShown?: boolean
  loading?: boolean
  children: ReactNode
}) => {
  const t = useTranslations('settingsAssistants')
  const pageNames = useTranslations('shell.navigation.pages')
  return (
    <StandardPage className='gap-2'>
      <CompactPageHeader
        page={mcpPages[view]}
        title={pageNames('mcp')}
        description={t('description')}
        actions={
          administrator || connects ? (
            <div className='flex flex-wrap items-center gap-x-5 gap-y-2'>
              {administrator ? (
                <ServerSwitch
                  server={server}
                  disabled={loading}
                />
              ) : null}
              {connects ? <ConnectLink /> : null}
            </div>
          ) : undefined
        }
      />
      <PageContent>
        {administrator ? (
          <>
            <ResourceNavigation
              label={t('sections')}
              items={(['overview', ...sections] as const).map(id => ({
                id,
                label: t(`views.${id}`),
                href: pagePath(mcpPages[id]),
                current: view === id
              }))}
            />
            <ServerHint
              server={server}
              offShown={offShown}
            />
          </>
        ) : null}
        {children}
      </PageContent>
    </StandardPage>
  )
}

/** What the page says before the first assistant: to connect one, or for an administrator to turn the server on. */
const NoAssistants = ({ server, off }: { server: McpServer; off: boolean }) => {
  const t = useTranslations('settingsAssistants')
  const container = useRef<HTMLDivElement>(null)
  const [turnedOnHere, setTurnedOnHere] = useState(false)
  // The button that had the focus is gone once the server is on.
  useEffect(() => {
    if (!off && turnedOnHere && document.activeElement === document.body)
      container.current?.querySelector<HTMLElement>('a, button')?.focus()
  }, [off, turnedOnHere])
  const turnOn = {
    label: t('server.turnOn'),
    pending: server.pending,
    onClick: () => {
      setTurnedOnHere(true)
      void server.turn(true)
    }
  }
  const connect = { label: t('list.connect'), href: pagePath('/automations/mcp/connect') }
  return (
    <div
      ref={container}
      className='grid min-w-0'
    >
      <StateView
        kind='empty'
        scope='grid'
        icon={null}
        headingLevel={2}
        title={off ? t('server.off') : t('list.none')}
        description={off ? t('server.offHint') : t('list.noneHint')}
        actions={[off ? turnOn : connect]}
      />
    </div>
  )
}

/** Automations → MCP. The frame stays while the lists of assistants and the limit for all change below it. */
export const McpPage = ({
  on,
  assistants,
  administration,
  children
}: {
  /** Whether the MCP server answers. */
  on: boolean
  /** Those of the person at the browser. */
  assistants: AssistantSummary[]
  administration: McpAdministration | null
  children?: ReactNode
}) => {
  const view = useRouteSection(sections)
  useSectionRefresh(view)
  const server = useMcpServer(on)
  const administrator = administration !== null
  const some = assistants.length > 0
  const works = server.works || !administrator
  // The server is off, and nothing but its switch is missing.
  const off = !works && !server.enabled && server.available
  const empty = view === 'overview' && !some && (works || off)
  return (
    <McpFrame
      view={view}
      server={server}
      administrator={administrator}
      connects={view === 'overview' && some && works}
      offShown={empty}
    >
      {view === 'overview' && some ? <OwnAssistants assistants={assistants} /> : null}
      {empty ? (
        <NoAssistants
          server={server}
          off={off}
        />
      ) : null}
      {administration && view === 'everyone' ? <EveryAssistant assistants={administration.everyone} /> : null}
      {administration && view === 'limits' ? <LimitForAll rules={administration.rules} /> : null}
      {children}
    </McpFrame>
  )
}

export const McpPageLoading = () => {
  const t = useTranslations('settingsAssistants.list')
  const view = useRouteSection(sections)
  const server = useMcpServer(true)
  const administrator = useShellUser()?.isPlatformAdmin ?? false
  return (
    <McpFrame
      view={view}
      server={server}
      administrator={administrator}
      loading
    >
      {view === 'limits' ? (
        <LimitForAllLoading />
      ) : (
        <AssistantsLoading label={view === 'everyone' ? t('everyone') : t('own')} />
      )}
    </McpFrame>
  )
}
