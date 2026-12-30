'use client'

import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useInView } from '@/hooks/use-in-view'
import { getBff } from '@/lib/http/bff'
import { DeviceScreenImage } from './device-screen-image'
import type { ScreenPreview } from '@rebroid/core/contracts/shared-answers'

const refreshIntervalMs = 60_000

export type MachineScreenSource = {
  name: string
  /** Where the browser reads the picture. */
  path: string
  queryKey: readonly string[]
}

/** The picture of a machine's screen, read again every minute while `enabled`. */
export const useMachineScreen = ({ path, queryKey }: Omit<MachineScreenSource, 'name'>, enabled: boolean) => {
  const { data, isError, isPending } = useQuery({
    queryKey,
    queryFn: ({ signal }) => getBff<ScreenPreview>(path, signal),
    enabled,
    // Kept while it is fresh, so a page that opens again shows it without a request.
    gcTime: refreshIntervalMs,
    staleTime: refreshIntervalMs,
    refetchInterval: refreshIntervalMs,
    retry: false
  })
  return { src: data && !isError ? `data:image/webp;base64,${data.webpBase64}` : undefined, pending: isPending }
}

/** A running machine's screen, read while it is near the viewport and again every minute. Nothing until there is one. */
export function MachineScreen({ name, path, queryKey }: MachineScreenSource) {
  const t = useTranslations('sharedUi.appCard')
  const node = useRef<HTMLSpanElement>(null)
  const visible = useInView(node)
  const [failed, setFailed] = useState<string>()
  const { src } = useMachineScreen({ path, queryKey }, visible)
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
