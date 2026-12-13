'use client'

import { toast } from '@/hooks/use-toast'
import { failureToastFields } from '@/lib/error-utils'
import { isActionResult, unwrapActionResult } from '@/shared/actions/action-result'

const revokeDelayMs = 60_000

const fileNameFrom = (disposition: string | null, fallback: string) => {
  const encoded = disposition?.match(/filename\*=UTF-8''([^;]+)/i)?.[1]
  if (encoded) {
    try {
      return decodeURIComponent(encoded)
    } catch {
      // Fall through to the plain name.
    }
  }
  return disposition?.match(/filename="([^"]+)"/i)?.[1] ?? fallback
}

const fetchDefinition = async (deviceId: string) => {
  const response = await fetch(`/api/bff/devices/${encodeURIComponent(deviceId)}/definition`, { cache: 'no-store' })
  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => null)
    if (isActionResult(payload)) unwrapActionResult(payload)
    throw new Error('The device definition could not be exported.')
  }
  return {
    blob: await response.blob(),
    fileName: fileNameFrom(response.headers.get('content-disposition'), 'device.rebroid.yaml')
  }
}

/** Downloads a device's definition file, or explains in a toast why it could not. */
export const exportDeviceDefinition = async (deviceId: string) => {
  try {
    const { blob, fileName } = await fetchDefinition(deviceId)
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = fileName
    anchor.hidden = true
    // Firefox starts downloads only from links in the document, and revoking the URL right away can cancel one.
    document.body.append(anchor)
    anchor.click()
    anchor.remove()
    setTimeout(() => URL.revokeObjectURL(url), revokeDelayMs)
    toast({ title: 'Definition exported', description: `Your browser saves it as ${fileName}.`, variant: 'success' })
  } catch (error) {
    toast({ title: 'Could not export the device', ...failureToastFields(error), variant: 'danger' })
  }
}
