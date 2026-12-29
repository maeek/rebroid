'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { containerResourceHref } from '@/shared/model/container-resource-href'
import { useReplacedContainer } from '../../hooks/container-jobs'
import { useContainerUpdates } from '../../hooks/use-container-updates'
import type { DockerResourceRef } from '@/shared/contracts/platform'

/**
 * On the page of a container that is gone: goes on following a replacement that this tab started, and leads to the
 * container that took its place.
 */
export const ReplacedContainer = ({ hostId, id }: DockerResourceRef) => {
  const router = useRouter()
  const newId = useReplacedContainer({ hostId, id })
  useContainerUpdates(() => undefined)
  useEffect(() => {
    if (newId) router.replace(containerResourceHref({ hostId, id: newId }))
  }, [router, hostId, newId])
  return null
}
