'use client'

import { useState } from 'react'
import { useStreamed } from '@/hooks/use-streamed'
import { PlatformRuntimeForm } from '../../platform-runtime-form'
import { PlatformRuntimeUnavailable } from '../../platform-runtime-unavailable'
import type { PlatformImage } from '@/shared/contracts/platform'
import type { OrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import type { PageRead, Streamed } from '@/shared/model/streamed'
import type { AndroidRenderingSettings } from '@rebroid/core/android/redroid-runtime'

type RuntimePageData = {
  initialSettings: OrchestratorUiSettings
  /** The container engine answers these. The form is in use without them. */
  images: Streamed<PageRead<PlatformImage[]>>
  appliedRenderingSettings: Streamed<(AndroidRenderingSettings | null)[] | null>
}

const noImages: PlatformImage[] = []

export const PlatformRuntimePageClient = ({ data }: { data: RuntimePageData | null }) => {
  const [lastData, setLastData] = useState(data)
  // Retain the mounted editor and its draft if a later server refresh fails.
  if (data && data !== lastData) setLastData(data)
  const availableData = data ?? lastData
  const { data: images } = useStreamed(availableData?.images)
  const { data: appliedRenderingSettings } = useStreamed(availableData?.appliedRenderingSettings)
  if (!availableData) return <PlatformRuntimeUnavailable />
  return (
    <PlatformRuntimeForm
      initialSettings={availableData.initialSettings}
      images={images?.ok ? images.data : noImages}
      imagesFailed={images?.ok === false}
      appliedRenderingSettings={appliedRenderingSettings}
      unavailable={!data}
    />
  )
}
