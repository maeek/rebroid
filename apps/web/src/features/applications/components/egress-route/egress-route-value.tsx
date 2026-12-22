import { useTranslations } from 'next-intl'
import { DataGridStatus } from '@/shared/ui/data-grid/data-grid-cells'
import { ResourceLink } from '@/shared/ui/resource-link'
import { useEgressGatewayText } from './use-egress-gateway-text'
import type { AndroidEgressRoute } from '@/shared/contracts/application'
import type { Route } from 'next'

/** How a device reaches the internet, as one line: Direct, or the gateway's name and state. */
export const EgressRouteValue = ({ route, href }: { route: AndroidEgressRoute | null; href?: Route }) => {
  const t = useTranslations('applications.components.egressRoute')
  const text = useEgressGatewayText()
  const name = route?.gatewayName ?? t('direct')
  const label = href ? <ResourceLink href={href}>{name}</ResourceLink> : name
  if (!route) return label
  const state = text.state(route.state)
  return (
    <span className='inline-flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5'>
      {label}
      <DataGridStatus
        tone={state.tone}
        title={state.description}
        className='text-xs'
      >
        {state.label}
      </DataGridStatus>
    </span>
  )
}
