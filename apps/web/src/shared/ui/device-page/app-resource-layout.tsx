import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { PageContent } from '@/shared/ui/page/page-layout'

export const AppResourceHeader = ({ heading, navigation }: { heading: ReactNode; navigation: ReactNode }) => (
  <header className='flex min-w-0 shrink-0 flex-col gap-4'>
    {heading}
    {navigation}
  </header>
)

export const AppResourceLayout = ({
  heading,
  navigation,
  status,
  children,
  workspace = false
}: {
  heading: ReactNode
  navigation: ReactNode
  status: ReactNode
  children: ReactNode
  workspace?: boolean
}) => (
  <PageContent className={cn(workspace && 'min-h-0 flex-1 pb-4 lg:h-full')}>
    <div className='shrink-0'>
      <AppResourceHeader
        heading={heading}
        navigation={navigation}
      />
      {status}
    </div>
    {workspace ? <div className='flex min-h-0 flex-1 flex-col'>{children}</div> : children}
  </PageContent>
)

export const AppResourceOverviewLayout = ({ summary, actions }: { summary: ReactNode; actions?: ReactNode }) => (
  <div className='grid min-w-0 grid-cols-[minmax(0,1fr)] items-start gap-6'>
    {summary}
    {actions}
  </div>
)
