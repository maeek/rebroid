import { viewerTransports } from '@rebroid/core/android/viewer-control'
import {
  isDisplayFrameSize,
  isViewerMessage,
  viewerMessageType,
  type ViewerStreamMetricsMessage,
  type ViewerStreamStatusMessage
} from '@rebroid/core/android/viewer-messages'
import {
  optionalViewerStreamMetricFields,
  viewerDecoderPreferences,
  viewerRendererBackends,
  viewerStreamStatusCodes,
  viewerStreamStatusSeverities,
  viewerTransportFallbacks,
  type DisplaySizePresentation,
  type FrameAcknowledgementStatus,
  type ViewerFrameObservation
} from '@rebroid/core/android/viewer-stream'

/** Every frame acknowledgement status; the metrics panel names them as `viewer.streaming.frameAcknowledgement.<status>`. */
const frameAcknowledgementStatuses = {
  'callback-unavailable': true,
  'waiting-for-frame': true,
  'timestamp-unavailable': true,
  'waiting-for-quiet': true,
  'window-expired': true,
  'channel-unavailable': true,
  'channel-buffered': true,
  'send-failed': true,
  sent: true
} as const satisfies Record<FrameAcknowledgementStatus, true>

const statusCodes = new Set<unknown>(viewerStreamStatusCodes)
const statusSeverities = new Set<unknown>(viewerStreamStatusSeverities)
const renderers = new Set<unknown>(viewerRendererBackends)
const decoderPreferences = new Set<unknown>(viewerDecoderPreferences)
const transports = new Set<unknown>(viewerTransports)
const transportFallbacks = new Set<unknown>(viewerTransportFallbacks)

type Check = (value: unknown) => boolean
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object'
const isString = (value: unknown): value is string => typeof value === 'string'
const isBoolean: Check = value => typeof value === 'boolean'
const isFiniteNumber = (value: unknown): value is number => Number.isFinite(value)
const isTransport: Check = value => transports.has(value)
const optional = (value: unknown, check: Check) => value === undefined || check(value)
const fields = (record: Record<string, unknown>, keys: readonly string[], check: Check) =>
  keys.every(key => check(record[key]))
const optionalFields = (record: Record<string, unknown>, keys: readonly string[], check: Check) =>
  keys.every(key => optional(record[key], check))
const matches =
  (pattern: RegExp): Check =>
  value =>
    isString(value) && pattern.test(value)

const isDisplaySizePresentation = (value: unknown): value is DisplaySizePresentation => {
  if (!isRecord(value)) return false
  const { previous, current } = value
  return (
    isDisplayFrameSize(previous) &&
    isDisplayFrameSize(current) &&
    (previous.width !== current.width || previous.height !== current.height) &&
    optional(value.elapsedMs, elapsedMs => isFiniteNumber(elapsedMs) && elapsedMs >= 0)
  )
}

const isViewerFrameObservation = (value: unknown): value is ViewerFrameObservation => {
  if (!isRecord(value)) return false
  const { connectAt, presentedAt } = value
  return (
    isFiniteNumber(connectAt) &&
    connectAt > 0 &&
    isFiniteNumber(presentedAt) &&
    presentedAt <= 8.64e15 &&
    presentedAt >= connectAt
  )
}

export const isDisplayViewerStreamStatus = (value: unknown): value is ViewerStreamStatusMessage => {
  if (!isViewerMessage(value, viewerMessageType.streamStatus)) return false
  const { code, sessionId, closeCode } = value
  return (
    statusCodes.has(code) &&
    statusSeverities.has(value.severity) &&
    isBoolean(value.blocking) &&
    isString(value.message) &&
    ((code !== 'session-expired' && code !== 'session-ready') || (isString(sessionId) && sessionId.length > 0)) &&
    optional(value.consumerAttemptId, matches(/^[a-z0-9-]{1,64}$/i)) &&
    optional(value.failureStage, matches(/^[a-z0-9-]{1,48}$/i)) &&
    (closeCode === undefined ||
      (Number.isInteger(closeCode) && Number(closeCode) >= 1000 && Number(closeCode) <= 4999)) &&
    optional(value.startup, isViewerFrameObservation) &&
    optional(value.transport, isTransport)
  )
}

const isEffectiveProfile = (value: unknown) =>
  isRecord(value) &&
  isTransport(value.transport) &&
  isString(value.codec) &&
  fields(value, ['maxSize', 'maxFps', 'bitrate', 'iFrameInterval'], isFiniteNumber) &&
  isBoolean(value.audio) &&
  optional(value.control, isBoolean) &&
  optionalFields(value, ['width', 'height', 'pixelRate'], isFiniteNumber) &&
  optionalFields(
    value,
    ['tunnel', 'actualEncoder', 'h264ProfileLevelId', 'negotiatedH264ProfileLevelId', 'sourceAttemptId'],
    isString
  )

export const isDisplayViewerStreamMetrics = (value: unknown): value is ViewerStreamMetricsMessage =>
  isViewerMessage(value, viewerMessageType.streamMetrics) &&
  value.version === 4 &&
  isTransport(value.transport) &&
  optional(value.transportFallback, reason => transportFallbacks.has(reason)) &&
  optional(value.sharedProfile, isBoolean) &&
  value.fps === undefined &&
  value.latencyMs === undefined &&
  optionalFields(value, optionalViewerStreamMetricFields, isFiniteNumber) &&
  optional(value.displaySizePresentation, isDisplaySizePresentation) &&
  renderers.has(value.renderer) &&
  optional(value.decoderPreference, preference => decoderPreferences.has(preference)) &&
  optionalFields(
    value,
    ['h264ProfileLevelId', 'negotiatedH264ProfileLevelId', 'sourceAttemptId', 'consumerAttemptId'],
    isString
  ) &&
  optional(value.frameAcknowledgement, ack => isString(ack) && Object.hasOwn(frameAcknowledgementStatuses, ack)) &&
  isEffectiveProfile(value.effectiveProfile) &&
  isFiniteNumber(value.collectedAt)
