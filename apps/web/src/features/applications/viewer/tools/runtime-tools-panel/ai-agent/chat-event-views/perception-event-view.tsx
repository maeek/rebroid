import type { ReactNode } from 'react'
import { IconEye } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Disclosure, DisclosureSummary, DisclosureChevron } from '@/components/ui/disclosure'
import {
  AiAssistantText,
  AiToolDetails
} from '@/features/applications/viewer/tools/runtime-tools-panel/ai-agent/ai-message'
import { ObservationEventDetails } from './observation-event-details'
import { observationValues } from './observation-values'
import { perceptionSummary } from './perception-event-summary'
import { ToolEventRow } from './tool-event-view'
import type { PerceptionTimelineItem } from '../ai-agent-chat-event-utils'

const VisionConfidenceNote = ({ data }: { data: Record<string, unknown> }) => {
  const t = useTranslations('viewer.ai.perception')
  const correction = typeof data.screenKindCorrectionReason === 'string' ? data.screenKindCorrectionReason : ''
  const confidence = typeof data.visionConfidence === 'number' ? data.visionConfidence : null
  if (!correction && (confidence === null || confidence >= 0.5)) return null
  const confidenceText = confidence === null ? '' : t('visionConfidence', { percent: Math.round(confidence * 100) })
  return <AiAssistantText muted>{[correction, confidenceText].filter(Boolean).join(' ')}</AiAssistantText>
}

const VisualAffordanceNote = ({ data }: { data: Record<string, unknown> }) => {
  const affordances = typeof data.visualAffordances === 'string' ? data.visualAffordances.trim() : ''
  if (!affordances) return null
  return <AiAssistantText muted>{affordances}</AiAssistantText>
}

const UiXmlNote = ({ data }: { data: Record<string, unknown> }) => {
  const status = typeof data.uiStatus === 'string' ? data.uiStatus : ''
  if (!status || status === 'unavailable') return null
  const nodes = typeof data.uiNodes === 'number' ? data.uiNodes : null
  const detections = typeof data.uiDetectionCount === 'number' ? data.uiDetectionCount : null
  const rawNodes = typeof data.uiRawNodeCount === 'number' ? data.uiRawNodeCount : null
  const error = typeof data.uiError === 'string' ? data.uiError : ''
  const details =
    status === 'available'
      ? `UI XML available: ${nodes ?? 0} node(s), ${detections ?? 0} labeled detection(s).`
      : `UI XML ${status}${rawNodes !== null ? `, raw nodes ${rawNodes}` : ''}${error ? `: ${error}` : ''}`
  return <AiAssistantText muted>{details}</AiAssistantText>
}

const OcrNote = ({ data }: { data: Record<string, unknown> }) => {
  const status = typeof data.ocrStatus === 'string' ? data.ocrStatus : ''
  if (!status || status === 'unavailable' || status === 'disabled') return null
  const count = typeof data.ocrTextCount === 'number' ? data.ocrTextCount : 0
  const elapsed = typeof data.ocrElapsedMs === 'number' ? `, ${data.ocrElapsedMs}ms` : ''
  const mode = typeof data.ocrPreprocessingMode === 'string' ? `, mode=${data.ocrPreprocessingMode}` : ''
  const error = typeof data.ocrError === 'string' ? `: ${data.ocrError}` : ''
  const attempts = Array.isArray(data.ocrPreprocessingAttempts)
    ? data.ocrPreprocessingAttempts
        .map(attempt => {
          if (!attempt || typeof attempt !== 'object' || Array.isArray(attempt)) return ''
          const raw = attempt as Record<string, unknown>
          const attemptMode = typeof raw.mode === 'string' ? raw.mode : ''
          const attemptStatus = typeof raw.status === 'string' ? raw.status : ''
          const attemptCount = typeof raw.textBoxCount === 'number' ? ` ${raw.textBoxCount} box(es)` : ''
          return attemptMode && attemptStatus ? `${attemptMode}:${attemptStatus}${attemptCount}` : ''
        })
        .filter(Boolean)
    : []
  return (
    <AiAssistantText muted>
      {`OCR ${status}: ${count} text box(es)${elapsed}${mode}${error}${
        attempts.length > 0 ? `\nOCR attempts: ${attempts.join(', ')}` : ''
      }`}
    </AiAssistantText>
  )
}

const VisibleTextNote = ({ data }: { data: Record<string, unknown> }) => {
  const t = useTranslations('viewer.ai.perception')
  const values = Array.isArray(data.visibleText)
    ? data.visibleText.filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
    : []
  if (values.length === 0) return null
  return <AiAssistantText muted>{t('visibleText', { values: values.slice(0, 12).join(', ') })}</AiAssistantText>
}

export const PerceptionDisclosure = ({
  label,
  data,
  includeObservationValues
}: {
  label: string
  data: Record<string, unknown>
  includeObservationValues?: boolean
}) => {
  const t = useTranslations('viewer.ai.perception')
  const summary = perceptionSummary(data, t)
  return (
    <Disclosure
      className='group overflow-hidden rounded-control bg-surface-editor text-xs text-foreground-muted'
      data-testid='perception-disclosure'
    >
      <DisclosureSummary className='flex cursor-pointer list-none items-center gap-2.5 px-3 py-2.5 transition-colors hover:bg-foreground/3'>
        <span className='flex size-7 shrink-0 items-center justify-center rounded-panel border border-primary/20 bg-primary/8 text-primary'>
          <IconEye className='size-4' />
        </span>
        <span className='grid min-w-0 flex-1 text-left'>
          <span className='font-medium text-foreground'>{t('inspected')}</span>
          {summary ? <span className='truncate text-xs'>{summary}</span> : null}
        </span>
        <DisclosureChevron
          direction='down'
          className='size-3.5'
        />
      </DisclosureSummary>
      <div className='px-3 pb-3'>
        <AiToolDetails>
          <ObservationEventDetails
            label={label}
            values={includeObservationValues ? observationValues(data) : []}
          />
          <UiXmlNote data={data} />
          <OcrNote data={data} />
          <VisionConfidenceNote data={data} />
          <VisibleTextNote data={data} />
          <VisualAffordanceNote data={data} />
        </AiToolDetails>
      </div>
    </Disclosure>
  )
}

export const PerceptionEventView = ({ item, id }: { item: PerceptionTimelineItem; id?: string }) => {
  const t = useTranslations('viewer.ai.perception')
  const data = {
    ...item.observed.data,
    ...item.summary?.data
  }
  const summary = perceptionSummary(data, t)
  return (
    <div className='text-xs text-foreground-muted'>
      <Disclosure
        id={id}
        className='group scroll-m-4 overflow-hidden rounded-panel border border-surface-border/55 bg-surface-band/24'
      >
        <DisclosureSummary className='flex cursor-pointer list-none items-center gap-2.5 px-3 py-2.5 transition-colors hover:bg-foreground/3'>
          <span className='flex size-7 shrink-0 items-center justify-center rounded-panel border border-primary/20 bg-primary/8 text-primary'>
            <IconEye className='size-4' />
          </span>
          <span className='grid min-w-0 flex-1 text-left'>
            <span className='font-medium text-foreground'>{t('inspected')}</span>
            {summary ? <span className='truncate text-xs'>{summary}</span> : null}
          </span>
          <DisclosureChevron
            direction='down'
            className='size-3.5'
          />
        </DisclosureSummary>
        <div className='px-3 pb-3'>
          <AiToolDetails>
            <ToolEventRow
              item={{
                key: 'event',
                value: item.summary?.message || item.observed.message,
                format: 'inline'
              }}
            />
            {observationValues(item.observed.data).map(value => (
              <ToolEventRow
                key={value}
                item={{ key: 'capture', value, format: 'inline' }}
              />
            ))}
            <PerceptionRows data={data} />
          </AiToolDetails>
        </div>
      </Disclosure>
    </div>
  )
}

const textRow = (key: string, value: string, format: 'inline' | 'pre' = 'inline') => (
  <ToolEventRow
    key={key}
    item={{ key, value, format }}
  />
)

const PerceptionRows = ({ data }: { data: Record<string, unknown> }) => {
  const t = useTranslations('viewer.ai.perception')
  const rows: ReactNode[] = []
  const uiStatus = typeof data.uiStatus === 'string' ? data.uiStatus : ''
  const uiError = typeof data.uiError === 'string' ? data.uiError : ''
  const uiNodes = typeof data.uiNodes === 'number' ? data.uiNodes : null
  const uiDetections = typeof data.uiDetectionCount === 'number' ? data.uiDetectionCount : null
  if (uiStatus && uiStatus !== 'unavailable') {
    const details = [
      uiStatus,
      uiNodes !== null ? t('rows.nodes', { count: uiNodes }) : '',
      uiDetections !== null ? t('rows.detections', { count: uiDetections }) : ''
    ].filter(Boolean)
    rows.push(
      textRow(
        t('rows.uiXml'),
        `${details.join(', ')}${uiError ? `: ${uiError}` : ''}`,
        uiError.length > 120 ? 'pre' : 'inline'
      )
    )
  }

  const ocrStatus = typeof data.ocrStatus === 'string' ? data.ocrStatus : ''
  if (ocrStatus && ocrStatus !== 'unavailable') {
    const count = typeof data.ocrTextCount === 'number' ? data.ocrTextCount : 0
    const mode =
      typeof data.ocrPreprocessingMode === 'string' ? t('rows.mode', { mode: data.ocrPreprocessingMode }) : ''
    const error = typeof data.ocrError === 'string' ? `: ${data.ocrError}` : ''
    const details = [ocrStatus, t('rows.textBoxes', { count }), mode].filter(Boolean)
    rows.push(textRow(t('rows.ocr'), `${details.join(', ')}${error}`, error.length > 120 ? 'pre' : 'inline'))
  }

  if (Array.isArray(data.ocrPreprocessingAttempts) && data.ocrPreprocessingAttempts.length > 0) {
    rows.push(textRow(t('rows.ocrAttempts'), JSON.stringify(data.ocrPreprocessingAttempts), 'pre'))
  }

  const screenKind = typeof data.screenKind === 'string' ? data.screenKind : ''
  const confidence = typeof data.visionConfidence === 'number' ? `${Math.round(data.visionConfidence * 100)}%` : ''
  if (screenKind || confidence) {
    rows.push(textRow(t('rows.vision'), [screenKind, confidence].filter(Boolean).join(', ')))
  }

  const correction = typeof data.screenKindCorrectionReason === 'string' ? data.screenKindCorrectionReason : ''
  if (correction) {
    rows.push(textRow(t('rows.correction'), correction))
  }

  const visibleText = Array.isArray(data.visibleText)
    ? data.visibleText.filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
    : []
  if (visibleText.length > 0) {
    rows.push(textRow(t('rows.visibleText'), visibleText.slice(0, 20).join(', '), 'pre'))
  }

  const affordances = typeof data.visualAffordances === 'string' ? data.visualAffordances.trim() : ''
  if (affordances) {
    rows.push(textRow(t('rows.affordances'), affordances, 'pre'))
  }

  return <>{rows}</>
}
