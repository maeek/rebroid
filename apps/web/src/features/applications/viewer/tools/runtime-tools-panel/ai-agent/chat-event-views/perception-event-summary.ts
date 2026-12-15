import type { useTranslations } from 'next-intl'

export type PerceptionTranslator = ReturnType<typeof useTranslations<'viewer.ai.perception'>>

/** A backend status word, shown as received, except that a healthy `available` reads as "ok". */
const shortPerceptionStatus = (status: string, t: PerceptionTranslator) =>
  status === 'available' ? t('summary.ok') : status

export const perceptionSummary = (data: Record<string, unknown>, t: PerceptionTranslator) => {
  const parts: string[] = []
  const uiStatus = typeof data.uiStatus === 'string' ? data.uiStatus : ''
  const ocrStatus = typeof data.ocrStatus === 'string' ? data.ocrStatus : ''
  const screenKind = typeof data.screenKind === 'string' ? data.screenKind : ''

  if (uiStatus && uiStatus !== 'unavailable')
    parts.push(t('summary.ui', { status: shortPerceptionStatus(uiStatus, t) }))
  if (ocrStatus && ocrStatus !== 'unavailable' && ocrStatus !== 'disabled') {
    parts.push(t('summary.ocr', { status: shortPerceptionStatus(ocrStatus, t) }))
  }
  if (screenKind) parts.push(t('summary.vision', { kind: screenKind }))

  return parts.length > 0 ? parts.join(' · ') : ''
}
