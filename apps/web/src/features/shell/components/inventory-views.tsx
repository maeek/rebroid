import Link from 'next/link'

export const InventoryViews = ({
  current,
  managedHref = '/apps',
  externalHref = '/devices'
}: {
  current: 'managed' | 'external'
  managedHref?: string
  externalHref?: string
}) => (
  <nav
    aria-label='Device inventory'
    className='flex gap-2 px-4 pt-2'
  >
    {[
      { label: 'Managed', href: managedHref, scope: 'managed' },
      { label: 'External', href: externalHref, scope: 'external' }
    ].map(({ label, href, scope }) => (
      <Link
        key={scope}
        href={href}
        aria-current={current === scope ? 'page' : undefined}
        className='inline-flex min-h-11 items-center rounded-control px-3 text-sm hover:bg-control-hover aria-[current]:bg-accent aria-[current]:text-accent-foreground'
      >
        {label}
      </Link>
    ))}
  </nav>
)
