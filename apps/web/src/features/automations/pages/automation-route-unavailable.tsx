import type { ComponentProps } from 'react'
import { useTranslations } from 'next-intl'
import { AutomationPageUnavailable } from '../automations-page/shared/automation-page-unavailable'

type AutomationRoute = 'workflows' | 'newWorkflow' | 'workflow' | 'schedules' | 'webhooks' | 'webhook'

/** The unavailable state of an automation route, titled in the active language. */
export const AutomationRouteUnavailable = ({
  route,
  ...props
}: Omit<ComponentProps<typeof AutomationPageUnavailable>, 'title'> & { route: AutomationRoute }) => {
  const t = useTranslations('automationPages.routes')
  return (
    <AutomationPageUnavailable
      title={t(route)}
      {...props}
    />
  )
}
