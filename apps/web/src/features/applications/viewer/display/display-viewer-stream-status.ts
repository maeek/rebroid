import {
  optionalViewerStreamMetricFields,
  viewerStreamMetricsMessageType,
  viewerStreamStatusMessageType,
  type DisplayFrameSize,
  type DisplaySizePresentation,
  type FrameAcknowledgementStatus,
  type ViewerFrameObservation,
  type ViewerStreamStatusCode,
  type ViewerStreamStatusSeverity,
  type ViewerStreamStatusMessage,
  type ViewerStreamMetricsMessage
} from '@rebroid/android-application-core/viewer-stream'

export const frameAcknowledgementLabels = {
  'callback-unavailable': 'Frame callback unavailable',
  'waiting-for-frame': 'Waiting for a frame',
  'timestamp-unavailable': 'Frame timestamp unavailable',
  'waiting-for-quiet': 'Waiting for a quiet frame',
  'window-expired': 'Acknowledgement window expired',
  'channel-unavailable': 'Control channel unavailable',
  'channel-buffered': 'Control channel buffered',
  'send-failed': 'Send failed',
  sent: 'Sent'
} as const satisfies Record<FrameAcknowledgementStatus, string>

const statusCodes = new Set<unknown>([
  'audio-disabled',
  'reconnecting',
  'first-frame-timeout',
  'video-stalled',
  'session-expired',
  'session-ready',
  'stream-error'
] satisfies ViewerStreamStatusCode[])
const statusSeverities = new Set<unknown>(['info', 'warning', 'error'] satisfies ViewerStreamStatusSeverity[])
const renderers = new Set<unknown>(['webrtc-video', 'chromium-webcodecs', 'firefox-mse', 'webcodecs-webgl2-fallback'])
const decoderPreferences = new Set<unknown>(['hardware', 'software', 'native'])

type Check = (value: unknown) => boolean
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object'
const isString = (value: unknown): value is string => typeof value === 'string'
const isBoolean: Check = value => typeof value === 'boolean'
const isFiniteNumber = (value: unknown): value is number => Number.isFinite(value)
const isPositiveInteger = (value: unknown) => Number.isSafeInteger(value) && (value as number) > 0
const isTransport: Check = value => value === 'webrtc' || value === 'websocket'
const optional = (value: unknown, check: Check) => value === undefined || check(value)
const fields = (record: Record<string, unknown>, keys: readonly string[], check: Check) =>
  keys.every(key => check(record[key]))
const optionalFields = (record: Record<string, unknown>, keys: readonly string[], check: Check) =>
  keys.every(key => optional(record[key], check))
const matches =
  (pattern: RegExp): Check =>
  value =>
    isString(value) && pattern.test(value)

export const isDisplayFrameSize = (value: unknown): value is DisplayFrameSize =>
  isRecord(value) && isPositiveInteger(value.width) && isPositiveInteger(value.height)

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
  if (!isRecord(value)) return false
  const { code, sessionId, closeCode } = value
  return (
    value.type === viewerStreamStatusMessageType &&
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
  isRecord(value) &&
  value.type === viewerStreamMetricsMessageType &&
  value.version === 4 &&
  isTransport(value.transport) &&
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
  optional(value.frameAcknowledgement, ack => isString(ack) && Object.hasOwn(frameAcknowledgementLabels, ack)) &&
  isEffectiveProfile(value.effectiveProfile) &&
  isFiniteNumber(value.collectedAt)
