'use client'

import { useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Hint } from '@/components/ui/hint'
import { MutationSwitch } from '@/components/ui/mutation-switch'
import { Skeleton } from '@/components/ui/skeleton'
import { useRouteSection } from '@/hooks/use-route-section'
import { useSectionRefresh } from '@/hooks/use-section-refresh'
import { defaultAccessRules } from '@/shared/model/settings/access-rules'
import { useShellUser } from '@/shared/model/shell-user-context'
import { pagePath } from '@/shared/navigation/path'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { ResourceLink } from '@/shared/ui/resource-link'
import { ResourceNavigation } from '@/shared/ui/resource-navigation'
import { StateView } from '@/shared/ui/state-view'
import { ToolAccess, type ToolAccessData } from './access/tool-access'
import { ConnectAssistant, type TokenOffer } from './connect/connect-assistant'
import { useMcpServer, type McpServer } from './use-mcp-server'

const sections = ['access'] as const
type McpView = 'overview' | (typeof sections)[number]

const mcpPages = {
  overview: '/automations/mcp',
  access: '/automations/mcp/access'
} as const satisfies Record<McpView, string>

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

/** Why the switch does not do what it seems to. */
const ServerHint = ({ server }: { server: McpServer }) => {
  const t = useTranslations('settingsAssistants.server')
  if (server.loading || server.works || (!server.enabled && server.available)) return null
  return (
    <Hint
      tone='warning'
      live
    >
      {t.rich(server.enabled ? 'notWorking' : 'unavailable', {
        link: chunks => <ResourceLink href={pagePath('/admin/system/features')}>{chunks}</ResourceLink>
      })}
    </Hint>
  )
}

const McpFrame = ({
  view,
  server,
  administrator,
  loading = false,
  children
}: {
  view: McpView
  server: McpServer
  administrator: boolean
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
          administrator ? (
            <ServerSwitch
              server={server}
              disabled={loading}
            />
          ) : undefined
        }
      />
      <PageContent>
        <ResourceNavigation
          label={t('sections')}
          items={(['overview', ...sections] as const).map(id => ({
            id,
            label: t(`views.${id}`),
            href: pagePath(mcpPages[id]),
            current: view === id
          }))}
        />
        {administrator ? <ServerHint server={server} /> : null}
        {children}
      </PageContent>
    </StandardPage>
  )
}

/** Only administrators open the page while the server is off. */
const ServerOff = ({ server, onTurnOn }: { server: McpServer; onTurnOn: () => void }) => {
  const t = useTranslations('settingsAssistants.server')
  return (
    <StateView
      kind='empty'
      scope='grid'
      icon={null}
      headingLevel={2}
      title={t('off')}
      description={t('offHint')}
      actions={
        server.available
          ? [
              {
                label: t('turnOn'),
                pending: server.pending,
                onClick: onTurnOn
              }
            ]
          : undefined
      }
    />
  )
}

/** Automations → MCP: how to connect an assistant, and what assistants can do. The frame stays while the two change. */
export const McpPage = ({
  on,
  tokenOffer,
  access,
  children
}: {
  /** Whether the MCP server answers. */
  on: boolean
  tokenOffer: TokenOffer
  access: ToolAccessData
  children?: ReactNode
}) => {
  const view = useRouteSection(sections)
  useSectionRefresh(view)
  const server = useMcpServer(on)
  const administrator = access.tokens !== null
  // Kept in this page only, for what a person copies. Leaving the page forgets it.
  const [token, setToken] = useState('')
  const [turnedOnHere, setTurnedOnHere] = useState(false)
  const connects = server.works || !administrator
  return (
    <McpFrame
      view={view}
      server={server}
      administrator={administrator}
    >
      {view === 'overview' && connects ? (
        <ConnectAssistant
          tokenOffer={tokenOffer}
          token={token}
          onToken={setToken}
          loading={false}
          takesFocus={turnedOnHere}
        />
      ) : null}
      {view === 'overview' && !connects && !server.enabled ? (
        <ServerOff
          server={server}
          onTurnOn={() => {
            setTurnedOnHere(true)
            void server.turn(true)
          }}
        />
      ) : null}
      {view === 'access' ? <ToolAccess {...access} /> : null}
      {children}
    </McpFrame>
  )
}

const { assistantRules, shell } = defaultAccessRules

export const McpPageLoading = () => {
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
      {view === 'overview' && (server.works || !administrator) ? (
        <ConnectAssistant
          tokenOffer={{ scopes: [], maxExpiryDays: 30 }}
          token=''
          onToken={() => undefined}
          loading
        />
      ) : null}
      {view === 'access' ? (
        <ToolAccess
          loading
          rules={{ assistantRules, shell }}
          own={null}
          ownTokens={[]}
          tokens={administrator ? [] : null}
        />
      ) : null}
    </McpFrame>
  )
}
