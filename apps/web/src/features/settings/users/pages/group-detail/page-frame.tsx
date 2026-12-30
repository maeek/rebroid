'use client'

import type { ComponentProps, ReactNode } from 'react'
import { useParams } from 'next/navigation'
import { useRouteSection } from '@/hooks/use-route-section'
import { useSectionRefresh } from '@/hooks/use-section-refresh'
import { GroupPageClient } from './page-client'

const useGroupView = () => useRouteSection<'permissions'>(['permissions'])

/** Shows the section in the address with what the page already has. */
export const GroupPageFrame = ({
  children,
  ...props
}: Omit<ComponentProps<typeof GroupPageClient>, 'view'> & { children: ReactNode }) => {
  const view = useGroupView()
  useSectionRefresh(view)
  return (
    <>
      <GroupPageClient
        key={props.id}
        {...props}
        view={view}
      />
      {children}
    </>
  )
}

/** The page before its read: the section in the address without its values. */
export const GroupPageLoading = () => {
  const { id } = useParams<{ id?: string }>()
  return (
    <GroupPageClient
      id={id}
      view={useGroupView()}
    />
  )
}
