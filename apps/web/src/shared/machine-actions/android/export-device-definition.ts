'use client'

import { useTranslations } from 'next-intl'
import { useFailureText, type FailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { readBffFailure } from '@/lib/http/bff'

type DefinitionTranslator = ReturnType<typeof useTranslations<'applications.definition'>>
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

const fetchDefinition = async (t: DefinitionTranslator, deviceId: string) => {
  const response = await fetch(`/api/bff/devices/${encodeURIComponent(deviceId)}/definition`, { cache: 'no-store' })
  if (!response.ok) throw await readBffFailure(response, t('exportFailedFallback'))
  return {
    blob: await response.blob(),
    fileName: fileNameFrom(response.headers.get('content-disposition'), 'device.rebroid.yaml')
  }
}

/** Downloads a device's definition file, or explains in a toast why it could not. */
const exportDeviceDefinition = async (
  { t, failureText }: { t: DefinitionTranslator; failureText: FailureText },
  deviceId: string
) => {
  try {
    const { blob, fileName } = await fetchDefinition(t, deviceId)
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
    toast({ title: t('exported'), description: t('exportedDescription', { file: fileName }), variant: 'success' })
  } catch (error) {
    toast({ title: t('exportFailed'), ...failureText.toastFields(error), variant: 'danger' })
  }
}

/** `exportDeviceDefinition` in the active language: call the result with a device id. */
export const useExportDeviceDefinition = () => {
  const t = useTranslations('applications.definition')
  const failureText = useFailureText()
  return (deviceId: string) => exportDeviceDefinition({ t, failureText }, deviceId)
}
