import { cn } from '@/lib/utils'
import { rulesOf, type AccessArea } from '@/shared/permissions/access-areas'
import { decisionOf, type PermissionDecision } from '@/shared/permissions/access-levels'
import type { PermissionMap } from '@/shared/permissions/permissions'

const markClassNames: Record<PermissionDecision, string> = {
  allow: 'bg-primary',
  // Hollow and with a strong edge, so a denial differs from the other two without its color.
  deny: 'inset-ring-[1.5px] inset-ring-foreground-muted',
  unset: 'bg-control-edge/30'
}

/**
 * One mark for each permission of the areas, to compare groups at a glance. It says nothing that the words beside it do
 * not say, so screen readers skip it.
 */
export const PermissionStrip = ({
  areas,
  permissions,
  className
}: {
  areas: readonly AccessArea[]
  permissions: PermissionMap
  className?: string
}) => (
  <span
    aria-hidden='true'
    className={cn('inline-flex items-center gap-1.5', className)}
  >
    {areas.map(area => (
      <span
        key={area.id}
        className='inline-flex gap-px'
      >
        {rulesOf(area).map(rule => {
          const decision = decisionOf(permissions, rule.id)
          return (
            <span
              key={rule.id}
              data-decision={decision}
              className={cn('h-3 w-1.25 rounded-[1px]', markClassNames[decision])}
            />
          )
        })}
      </span>
    ))}
  </span>
)
