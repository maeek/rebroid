'use client'

import { useState, type ReactNode } from 'react'
import { IconPlus } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useRouteSection } from '@/hooks/use-route-section'
import { useSectionRefresh } from '@/hooks/use-section-refresh'
import { getBff } from '@/lib/http/bff'
import { alertsQueryKey } from '@/shared/model/alerts/query-keys'
import { useLiveQueryOptions } from '@/shared/model/live/use-live-query-options'
import { pagePath } from '@/shared/navigation/path'
import { PageHeaderActionButton } from '@/shared/ui/actions/page-header-action-button'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { ResourceNavigation } from '@/shared/ui/resource-navigation'
import { AlertsGrid } from './alerts-grid'
import { AlertDestinations } from './destinations/alert-destinations'
import { NothingSentNotice } from './nothing-sent-notice'
import { AlertRules } from './rules/alert-rules'
import type { AlertDestination, AlertRule, Alerts } from '@/shared/contracts/alerts'

const sections = ['rules', 'destinations'] as const
type AlertsView = 'overview' | (typeof sections)[number]

const alertsPages = {
  overview: '/admin/system/alerts',
  rules: '/admin/system/alerts/rules',
  destinations: '/admin/system/alerts/destinations'
} as const satisfies Record<AlertsView, string>

const AlertsFrame = ({
  view,
  onAdd,
  children
}: {
  view: AlertsView
  /** Adds a destination. Missing while the page loads. */
  onAdd?: () => void
  children: ReactNode
}) => {
  const t = useTranslations('alerts')
  return (
    <StandardPage
      gridToolbar
      className='gap-2'
    >
      <CompactPageHeader
        page={alertsPages[view]}
        title={t('title')}
        description={t('description')}
        actions={
          view === 'destinations' ? (
            <PageHeaderActionButton
              size='sm'
              icon={IconPlus}
              label={t('destinations.add')}
              disabled={!onAdd}
              onClick={onAdd}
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
            href: pagePath(alertsPages[id]),
            current: view === id
          }))}
        />
        {children}
      </PageContent>
    </StandardPage>
  )
}

/** A list that the page changes itself and that a new read of the page replaces. */
const useServerList = <Item,>(fromServer: Item[]) => {
  const [state, setState] = useState({ fromServer, list: fromServer })
  if (state.fromServer !== fromServer) setState({ fromServer, list: fromServer })
  const setList = (change: (list: Item[]) => Item[]) =>
    setState(current => ({ ...current, list: change(current.list) }))
  return [state.list, setList] as const
}

const useLiveAlerts = (initial: Alerts) =>
  useQuery({
    queryKey: alertsQueryKey,
    queryFn: ({ signal }) => getBff<Alerts>('/api/bff/alerts', signal),
    initialData: initial,
    ...useLiveQueryOptions(['alerts'], 30_000)
  }).data

/** Administration → System → Alerts. The frame stays while its sections change, so each one shows at once. */
export const AlertsPage = ({
  alerts: initialAlerts,
  rules: initialRules,
  destinations: initialDestinations,
  children
}: {
  alerts: Alerts
  rules: AlertRule[]
  destinations: AlertDestination[]
  children?: ReactNode
}) => {
  const view = useRouteSection(sections)
  useSectionRefresh(view)
  const alerts = useLiveAlerts(initialAlerts)
  const [rules, setRules] = useServerList(initialRules)
  const [destinations, setDestinations] = useServerList(initialDestinations)
  const [adding, setAdding] = useState(false)
  return (
    <AlertsFrame
      view={view}
      onAdd={() => setAdding(true)}
    >
      {view === 'overview' ? (
        <>
          {destinations.some(({ enabled }) => enabled) ? null : <NothingSentNotice />}
          <AlertsGrid alerts={alerts} />
        </>
      ) : null}
      {view === 'rules' ? (
        <AlertRules
          rules={rules}
          onSaved={saved => setRules(() => saved)}
        />
      ) : null}
      {view === 'destinations' ? (
        <AlertDestinations
          destinations={destinations}
          onChange={setDestinations}
          adding={adding}
          onAddingChange={setAdding}
        />
      ) : null}
      {children}
    </AlertsFrame>
  )
}

const nothing = () => undefined

export const AlertsPageLoading = () => {
  const view = useRouteSection(sections)
  return (
    <AlertsFrame view={view}>
      {view === 'overview' ? (
        <AlertsGrid
          loading
          alerts={{ open: [], ended: [] }}
        />
      ) : null}
      {view === 'rules' ? (
        <AlertRules
          loading
          rules={[]}
          onSaved={nothing}
        />
      ) : null}
      {view === 'destinations' ? (
        <AlertDestinations
          loading
          destinations={[]}
          onChange={nothing}
          adding={false}
          onAddingChange={nothing}
        />
      ) : null}
    </AlertsFrame>
  )
}
