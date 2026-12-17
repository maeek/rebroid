import { describe, expect, it } from 'vitest'
import {
  isOrchestratorErrorCode,
  orchestratorErrorMessage,
  orchestratorErrorMessageKey,
  passthroughOrchestratorErrorCodes
} from './orchestrator-error'

describe('orchestrator error catalog', () => {
  it('shows orchestrator messages only for codes whose copy is authored for operators', () => {
    expect(passthroughOrchestratorErrorCodes.toSorted()).toEqual([
      'apk_blocked',
      'apk_package_unavailable',
      'application_busy',
      'application_not_running',
      'application_removing',
      'application_state_changed',
      'connection_lost',
      'denied',
      'egress_gateway_in_use',
      'egress_gateways_in_use',
      'external_adb_already_registered',
      'external_adb_attempt_conflict',
      'external_adb_endpoint_forbidden',
      'failed',
      'host_key_unavailable',
      'invalid_state',
      'network_egress_forbidden',
      'open_app_quota_exceeded',
      'runtime_file_exists',
      'scope_forbidden',
      'timeout'
    ])
  })

  it('replaces, passes through or defers to the caller by code', () => {
    expect(orchestratorErrorMessage('application_busy', 'Wait for the current start to finish.')).toBe(
      'Wait for the current start to finish.'
    )
    expect(orchestratorErrorMessage('feature_disabled', 'feature.firewall is disabled.')).toBe(
      'This feature is turned off. Ask a platform administrator to turn it on.'
    )
    expect(orchestratorErrorMessage('restore_in_progress', 'Restore preflight-1 is quiescing.')).toBe(
      'A restore is in progress. Try again after Rebroid restarts.'
    )
    expect(orchestratorErrorMessage('conflict', 'UNIQUE constraint failed')).toBeNull()
    expect(orchestratorErrorMessage('something_new', 'private')).toBeNull()
    expect(orchestratorErrorMessage(undefined, 'private')).toBeNull()
  })

  it('words machine, console and host failures in its own copy', () => {
    expect(orchestratorErrorMessage('console_restart_required', 'Restart the machine.')).toBe(
      "Console setup applies at the machine's next start."
    )
    expect(orchestratorErrorMessage('open_machine_quota_exceeded', 'Limit 2')).toBe('Open machine limit reached.')
    expect(orchestratorErrorMessage('host_unavailable', 'ssh: kvm1.internal refused')).toBe('The host is unavailable.')
    expect(orchestratorErrorMessage('unsupported', 'Transient machine')).toBe(
      'The host or machine does not support that.'
    )
    expect(orchestratorErrorMessageKey('console_unreachable')).toBe('errors.orchestrator.console_unreachable')
  })

  it('recognizes only registered codes', () => {
    expect(isOrchestratorErrorCode('application_busy')).toBe(true)
    expect(isOrchestratorErrorCode('toString')).toBe(false)
  })
})
