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
 * The tile that says of what type a resource is: square in a grid row, large beside a page title. It is neutral, because
 * the color of a tile says which machine or agent something is; only the tile of an agent itself has its `color`.
 * Decorative: the name sits beside it.
 */
export const ResourceTile = ({
  size = 'row',
  color,
  ...glyph
}: ResourceGlyph & { size?: 'row' | 'page'; color?: string | null }) => {
  const Glyph = glyph.type ? resourceIcons[glyph.type] : glyph.icon
  return (
    <MachineTile
      icon={glyph.type}
      color={color}
      className={cn(!color && 'text-foreground', size === 'page' ? 'size-14 rounded-[24%]' : styles.rowIcon)}
    >
      <Glyph className={size === 'page' ? 'size-8' : undefined} />
    </MachineTile>
  )
}

/** What tells a resource apart below its name: an ID, a path, an address or a short description. */
export const ResourceDetail = ({ code = false, children }: { code?: boolean; children: ReactNode }) => (
  <span className={cn('truncate text-xs text-foreground-muted', code && 'font-mono')}>{children}</span>
)

const ResourceName = ({ name, href, detail }: { name: string; href?: Route; detail?: ReactNode }) => {
  const title = href ? (
    <ResourceLink
      href={href}
      className={cn('justify-self-start truncate font-medium', !detail && styles.settingsTouchTarget)}
    >
      {name}
    </ResourceLink>
  ) : (
    <span className='truncate font-medium'>{name}</span>
  )
  if (!detail) return title
  return (
    <div className='grid min-w-0 flex-1 gap-0.5'>
      {title}
      {detail}
    </div>
  )
}

/**
 * The first cell of a row: the tile of its type, then its name, linked where the resource has a page, and below it a
 * `ResourceDetail` that tells it apart. A cell with more than that passes it as children. Its column sets `tile` in its
 * `skeleton`, with the kind `stacked` when there is a detail.
 */
export const ResourceNameCell = ({
  name = '',
  href,
  detail,
  children,
  color,
  ...glyph
}: ResourceGlyph & { color?: string | null } & (
    | { name: string; href?: Route; detail?: ReactNode; children?: undefined }
    | { name?: undefined; href?: undefined; detail?: undefined; children: ReactNode }
  )) => (
  <div className='flex min-w-0 items-center gap-3'>
    <ResourceTile
      {...glyph}
      color={color}
    />
    {children === undefined ? (
      <ResourceName
        name={name}
        href={href}
        detail={detail}
      />
    ) : (
      <div className='min-w-0 flex-1'>{children}</div>
    )}
  </div>
)
