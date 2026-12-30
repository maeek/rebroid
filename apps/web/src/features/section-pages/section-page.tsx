'use client'

import type { ReactNode } from 'react'
import { IconChevronRight } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { panelSurfaceClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { useShellUser } from '@/shared/model/shell-user-context'
import { sectionNavigation } from '@/shared/navigation/navigation'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { ResourceTile } from '@/shared/ui/resource-tile/resource-tile'
import type { PageDescriptionKey } from '@/shared/navigation/area'
import type { AppPath } from '@/shared/navigation/pages'

/** Lists the pages of one part of the console, each with what it is for and the most important thing about it now. */
export const SectionPage = ({
  page,
  glances = {}
}: {
  page: AppPath
  /** By the address they are about. Each arrives on its own; a page without one has nothing worth a glance. */
  glances?: Record<string, ReactNode>
}) => {
  const name = useTranslations('shell.navigation.pages')
  const description = useTranslations('shell.navigation.descriptions')
  const user = useShellUser()
  const { isFeatureEnabled } = useFeatureFlags()
  const sections = user ? sectionNavigation(page, user, isFeatureEnabled) : []
  return (
    <StandardPage className='gap-2'>
      <CompactPageHeader page={page} />
      <PageContent>
        <ul className={cn(panelSurfaceClassName, 'divide-y divide-surface-border/45 overflow-hidden')}>
          {sections.map(({ title, href, Icon }) => (
            <li key={href}>
              <Link
                href={href}
                className='flex items-center gap-4 px-6 py-4 outline-none hover:bg-foreground/4 focus-visible:bg-foreground/4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset max-sm:px-4'
              >
                <ResourceTile icon={Icon} />
                <span className='flex min-w-0 flex-1 items-center justify-between gap-x-6 gap-y-2 max-sm:flex-col max-sm:items-start'>
                  <span className='grid min-w-0 gap-0.5'>
                    <span className='font-medium'>{name(title)}</span>
                    <span className='text-sm text-pretty text-foreground-muted'>
                      {description(title as PageDescriptionKey)}
                    </span>
                  </span>
                  {glances[href] ? (
                    <span className='flex max-w-full min-w-0 empty:hidden sm:max-w-1/2 sm:shrink-0'>
                      {glances[href]}
                    </span>
                  ) : null}
                </span>
                <IconChevronRight
                  aria-hidden
                  className='size-4 shrink-0 text-foreground-muted'
                />
              </Link>
            </li>
          ))}
        </ul>
      </PageContent>
    </StandardPage>
  )
}
