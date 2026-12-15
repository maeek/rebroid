'use client'

import { IconKey } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { egressGatewayStatePresentation } from '@/shared/model/network/egress-gateway-state'
import type { AndroidEgressRoute } from '@/shared/contracts/application'
import { useEgressRouteLabels } from './use-egress-route-labels'

/**
 * Marks a device that reaches the internet through an egress gateway, without repeating gateway names in a list.
 * It sits inside the device's link, so it is not focusable itself: its name carries the gateway and state.
 */
export const EgressRouteKey = ({ route, className }: { route: AndroidEgressRoute; className?: string }) => {
  const t = useTranslations('sharedUi.network')
  const labels = useEgressRouteLabels()
  const down = !egressGatewayStatePresentation(route.state).routesTraffic
  const label = t('internetThrough', {
    gateway: labels.option({ name: route.gatewayName, state: route.state })
  })
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          role='img'
          aria-label={label}
          data-egress-state={route.state}
          className={cn(
            'inline-flex shrink-0 items-center align-[-0.125em]',
            down ? 'text-warning' : 'text-foreground-muted',
            className
          )}
        >
          <IconKey
            aria-hidden
            className='size-3.5'
          />
        </span>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}
