import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { resourceIcons, type ResourceType } from '@/shared/navigation/resource-icons'
import { MachineTile } from '@/shared/ui/machine-icon/machine-tile'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { NavigationIcon } from '@/shared/navigation/area'
import type { Route } from 'next'
import styles from '@/shared/ui/data-grid/data-grid-table.module.css'

/** A type of resource, or for the few things that have no type of their own, such as a service, an icon. */
type ResourceGlyph = { type: ResourceType; icon?: undefined } | { type?: undefined; icon: NavigationIcon }

/**
 * The tile that says of what type a resource is: square in a grid row, large beside a page title. It is always neutral,
 * because the color of a tile says which machine something is. Decorative: the name sits beside it.
 */
export const ResourceTile = ({ size = 'row', ...glyph }: ResourceGlyph & { size?: 'row' | 'page' }) => {
  const Glyph = glyph.type ? resourceIcons[glyph.type] : glyph.icon
  return (
    <MachineTile
      icon={glyph.type}
      className={cn('text-foreground', size === 'page' ? 'size-14 rounded-[24%]' : styles.rowIcon)}
    >
      <Glyph className={size === 'page' ? 'size-8' : undefined} />
    </MachineTile>
  )
}

const ResourceName = ({ name, href }: { name: string; href?: Route }) =>
  href ? (
    <ResourceLink
      href={href}
      className={`truncate font-medium ${styles.settingsTouchTarget}`}
    >
      {name}
    </ResourceLink>
  ) : (
    <span className='truncate font-medium'>{name}</span>
  )

/**
 * The first cell of a row: the tile of its type, then its name, linked where the resource has a page. A cell with more
 * than a name passes it as children. Its column sets `tile` in its `skeleton`.
 */
export const ResourceNameCell = ({
  name = '',
  href,
  children,
  ...glyph
}: ResourceGlyph &
  (
    { name: string; href?: Route; children?: undefined } | { name?: undefined; href?: undefined; children: ReactNode }
  )) => (
  <div className='flex min-w-0 items-center gap-3'>
    <ResourceTile {...glyph} />
    {children === undefined ? (
      <ResourceName
        name={name}
        href={href}
      />
    ) : (
      <div className='min-w-0 flex-1'>{children}</div>
    )}
  </div>
)
