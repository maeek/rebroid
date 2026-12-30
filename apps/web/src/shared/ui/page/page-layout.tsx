import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { ListPageProvider } from './list-page-context'
import styles from './page-toolbar.module.css'

export const StandardPage = ({
  children,
  className,
  gridToolbar = false
}: {
  children: ReactNode
  className?: string
  /** The page is about one list, whose row of controls takes the search of the header. */
  gridToolbar?: boolean
}) => (
  <div
    data-slot='standard-page'
    className={cn('flex w-full flex-col', gridToolbar && styles.page, className)}
  >
    {gridToolbar ? <ListPageProvider>{children}</ListPageProvider> : children}
  </div>
)

export const PageContent = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div
    data-slot='page-content'
    className={cn('flex w-full flex-col items-stretch gap-6 px-(--page-inline-gutter) pb-16', className)}
  >
    {children}
  </div>
)
