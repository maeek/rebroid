import errors from '@/i18n/messages/en/errors.json'
import type { MessageKey } from '@/i18n/message-key'
import type { OrchestratorErrorCode } from '@/shared/contracts/orchestrator-error'

/**
 * What the console says for an orchestrator error code. Its own words for a code are in `errors.orchestrator` of each
 * language and nowhere else. A code without words has a rule here:
 *
 * - `passthrough`: the orchestrator message is authored for operators and safe to show.
 * - `fallback`: the code says too little; the caller's fallback describes the outcome.
 *
 * A new orchestrator code fails the type check until it has either words or a rule.
 */
const words = errors.orchestrator
type WordedCode = keyof typeof words
type Rule = 'passthrough' | 'fallback'

const rules: Record<Exclude<OrchestratorErrorCode, WordedCode>, Rule> = {
  application_busy: 'passthrough',
  application_removing: 'passthrough',
  application_not_running: 'passthrough',
  application_state_changed: 'passthrough',
  apk_blocked: 'passthrough',
  apk_package_unavailable: 'passthrough',
  open_app_quota_exceeded: 'passthrough',
  runtime_file_exists: 'passthrough',
  network_egress_forbidden: 'passthrough',
  docker_change_failed: 'passthrough',
  host_disk_low: 'passthrough',
  external_adb_already_registered: 'passthrough',
  external_adb_attempt_conflict: 'passthrough',
  external_adb_endpoint_forbidden: 'passthrough',
  egress_gateway_in_use: 'passthrough',
  egress_gateways_in_use: 'passthrough',
  invalid_recipe: 'passthrough',
  invalid_template: 'passthrough',
  clone_source_in_use: 'passthrough',
  guest_tools_link_unavailable: 'passthrough',
  validation: 'fallback',
  method_not_allowed: 'fallback',
  conflict: 'fallback',
  bad_request: 'fallback',
  internal: 'fallback',
  feature_dependency_conflict: 'fallback',
  unknown_feature: 'fallback',
  definition_invalid: 'fallback'
}

const isWorded = (code: OrchestratorErrorCode): code is WordedCode => Object.hasOwn(words, code)

const knownCodes = new Set<string>([...Object.keys(words), ...Object.keys(rules)])

export const isOrchestratorErrorCode = (value: unknown): value is OrchestratorErrorCode =>
  typeof value === 'string' && knownCodes.has(value)

/**
 * The `errors.orchestrator.<code>` message that words a replaced code in the active language. Null when the
 * orchestrator message passes through as written, or when the caller's fallback describes the outcome.
 */
export const orchestratorErrorMessageKey = (code: unknown): MessageKey | null =>
  isOrchestratorErrorCode(code) && isWorded(code) ? `errors.orchestrator.${code}` : null

/** Codes whose orchestrator message the console shows as written. */
export const passthroughOrchestratorErrorCodes = Object.entries(rules).flatMap(([code, rule]) =>
  rule === 'passthrough' ? [code] : []
)

/**
 * The English message to show for an orchestrator error, or null when the caller's
 * fallback should describe the outcome instead.
 */
export const orchestratorErrorMessage = (code: unknown, orchestratorMessage: string) => {
  if (!isOrchestratorErrorCode(code)) return null
  if (isWorded(code)) return words[code]
  return rules[code] === 'passthrough' ? orchestratorMessage.trim() || null : null
}
