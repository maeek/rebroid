'use client'

import type { ComponentProps, ReactNode } from 'react'
import { useParams } from 'next/navigation'
import { useRouteSection } from '@/hooks/use-route-section'
import { useSectionRefresh } from '@/hooks/use-section-refresh'
import { UserPageClient } from './page-client'

const useUserView = () => useRouteSection<'access' | 'sessions'>(['access', 'sessions'])

/** Shows the section in the address with what the page already has. */
export const UserPageFrame = ({
  children,
  ...props
}: Omit<ComponentProps<typeof UserPageClient>, 'view'> & { children: ReactNode }) => {
  const view = useUserView()
  useSectionRefresh(view)
  return (
    <>
      <UserPageClient
        key={props.id}
        {...props}
        view={view}
      />
      {children}
    </>
  )
}

/** The page before its read: the section in the address without its values. */
export const UserPageLoading = () => {
  const { id } = useParams<{ id?: string }>()
  return (
    <UserPageClient
      id={id}
      view={useUserView()}
    />
  )
}
