import { DataGridStatus } from '@/shared/ui/data-grid/data-grid-cells'
import { useEgressGatewayText } from '@/shared/ui/network/use-egress-gateway-text'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { AndroidEgressRoute } from '@/shared/contracts/application'
import type { Route } from 'next'

/** How a device reaches the internet, as one line: Direct, or the gateway's name and state. */
export const EgressRouteValue = ({ route, href }: { route: AndroidEgressRoute | null; href?: Route }) => {
  const text = useEgressGatewayText()
  const name = route?.gatewayName ?? text.direct
  const label = href ? (
    <ResourceLink
      href={href}
      className='truncate'
    >
      {name}
    </ResourceLink>
  ) : (
    <span className='truncate'>{name}</span>
  )
  if (!route) return label
  const state = text.state(route.state)
  return (
    <span className='inline-flex min-w-0 max-w-full items-center gap-2'>
      {label}
      <DataGridStatus
        tone={state.tone}
        title={state.description}
        className='shrink-0 text-xs'
      >
        {state.label}
      </DataGridStatus>
    </span>
  )
}
