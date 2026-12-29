'use client'

import { createContext, useContext } from 'react'
import type { ReactNode } from 'react'
import { useContainerDetailController } from '@/features/platform/details/runtime-container-detail/use-container-detail-controller'
import type { PlatformContainerDetails } from '@/shared/contracts/platform'

type ContainerDetailContextValue = {
  hostId: string
  /** Named only when there is more than one Docker host. */
  hostName: string | null
  controller: ReturnType<typeof useContainerDetailController>
  container: PlatformContainerDetails['container']
  access: PlatformContainerDetails['access']
  startedAt: string | null
}

const ContainerDetailContext = createContext<ContainerDetailContextValue | null>(null)

export const ContainerDetailProvider = ({
  children,
  hostId,
  hostName,
  container,
  access,
  startedAt
}: {
  children: ReactNode
  hostId: string
  hostName: string | null
  container: PlatformContainerDetails['container']
  access: PlatformContainerDetails['access']
  startedAt: string | null
}) => {
  const controller = useContainerDetailController(hostId, container)

  return (
    <ContainerDetailContext.Provider value={{ controller, hostId, hostName, container, access, startedAt }}>
      {children}
    </ContainerDetailContext.Provider>
  )
}

export const useContainerDetailContext = () => {
  const context = useContext(ContainerDetailContext)

  if (!context) {
    throw new Error('useContainerDetailContext must be used within ContainerDetailProvider')
  }

  return context
}

export const useContainerDetailControllerContext = () => useContainerDetailContext().controller
