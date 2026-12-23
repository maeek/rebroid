'use client'

import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useInView } from '@/hooks/use-in-view'
import { getBff } from '@/lib/http/bff'
import { DeviceScreenImage } from './device-screen-image'
import type { VirtualMachineScreenshot } from '@/shared/contracts/virtual-machines'

const refreshIntervalMs = 60_000

export type VirtualMachineScreenSource = { hostId: string; uuid: string; name: string }

/** A running machine's screen, read while it is near the viewport and again every minute. Nothing until there is one. */
export function VirtualMachineScreen({ hostId, uuid, name }: VirtualMachineScreenSource) {
  const t = useTranslations('sharedUi.appCard')
  const node = useRef<HTMLSpanElement>(null)
  const visible = useInView(node)
  const [failed, setFailed] = useState<string>()
  const { data, isError } = useQuery({
    queryKey: ['virtual-machines', 'screenshot', hostId, uuid],
    queryFn: ({ signal }) =>
      getBff<VirtualMachineScreenshot>(
        `/api/bff/virtual-machines/machines/${encodeURIComponent(hostId)}/${encodeURIComponent(uuid)}/console/screenshot`,
        signal
      ),
    enabled: visible,
    gcTime: 0,
    staleTime: refreshIntervalMs,
    refetchInterval: refreshIntervalMs,
    retry: false
  })
  const src = data && !isError ? `data:image/png;base64,${data.pngBase64}` : undefined
  return (
    <span
      ref={node}
      className='block size-full'
    >
      {src && failed !== src ? (
        <DeviceScreenImage preview={{ src, alt: t('screenOf', { name }), onError: () => setFailed(src) }} />
      ) : null}
    </span>
  )
}
