'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { getLandingPath } from '@/hooks/use-desktop-viewport'
import { inventoryLabels } from '@/shared/model/applications/inventory-labels'

export default function LandingPageEntry() {
  const router = useRouter()
  useEffect(() => {
    router.replace(getLandingPath())
  }, [router])

  return (
    <main className='grid min-h-dvh place-items-center'>
      <a
        className='lg:hidden'
        href='/apps'
      >
        Open {inventoryLabels.managed.toLowerCase()}
      </a>
      <a
        className='hidden lg:inline'
        href='/platform'
      >
        Open Overview
      </a>
    </main>
  )
}
