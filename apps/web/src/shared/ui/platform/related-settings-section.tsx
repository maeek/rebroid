'use client'

import type { ReactNode } from 'react'
import { IconChevronRight, IconLink } from '@tabler/icons-react'
import Link from 'next/link'
import { SettingsItem, SettingsSection } from '@/shared/ui/settings/settings-layout'
import type { Route } from 'next'

export type RelatedSettingsPage = { href: Route; label: string; description: ReactNode }

/** Link rows to the pages that configure or show what a service page is about. */
export const RelatedSettingsSection = ({
  title,
  description,
  pages
}: {
  title: ReactNode
  description?: ReactNode
  pages: RelatedSettingsPage[]
}) => (
  <SettingsSection
    icon={<IconLink />}
    title={title}
    description={description}
  >
    {pages.map(page => (
      <Link
        key={page.href}
        href={page.href}
        className='block outline-none first:rounded-t-panel last:rounded-b-panel hover:bg-foreground/4 focus-visible:bg-foreground/4 focus-visible:ring-2 focus-visible:ring-ring'
      >
        <SettingsItem
          title={page.label}
          description={page.description}
        >
          <IconChevronRight
            aria-hidden
            className='size-4 text-foreground-muted'
          />
        </SettingsItem>
      </Link>
    ))}
  </SettingsSection>
)
