import { notFound, redirect } from 'next/navigation'
import { z } from 'zod'
import { externalDeviceViewerHref } from '@/shared/model/applications/external-device-links'

export async function ExternalViewerPageEntry({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ attachment?: string | string[] }>
}) {
  const [{ id }, { attachment }] = await Promise.all([params, searchParams])
  if (!z.uuid().safeParse(id).success) notFound()
  const target = z.uuid().safeParse(attachment)
  if (!target.success) notFound()
  redirect(externalDeviceViewerHref(id, target.data))
}
