import { orchestratorErrorCodes } from '@rebroid/core/contracts/error-codes'
import { describe, expect, it } from 'vitest'
import en from '@/i18n/messages/en/errors.json'
import pl from '@/i18n/messages/pl/errors.json'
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
      'clone_source_in_use',
      'docker_change_failed',
      'egress_gateway_in_use',
      'egress_gateways_in_use',
      'external_adb_already_registered',
      'external_adb_attempt_conflict',
      'external_adb_endpoint_forbidden',
      'guest_tools_link_unavailable',
      'host_disk_low',
      'invalid_recipe',
      'invalid_template',
      'network_egress_forbidden',
      'open_app_quota_exceeded',
      'runtime_file_exists'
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
      'Console setup applies when the machine is shut down and started.'
    )
    expect(orchestratorErrorMessage('open_machine_quota_exceeded', 'Limit 2')).toBe(
      en.orchestrator.open_machine_quota_exceeded
    )
    expect(orchestratorErrorMessage('host_unavailable', 'agent on kvm1.internal refused')).toBe(
      'The host is unavailable.'
    )
    expect(orchestratorErrorMessage('unsupported', 'Transient machine')).toBe(
      'The host or machine does not support that.'
    )
    expect(orchestratorErrorMessageKey('console_unreachable')).toBe('errors.orchestrator.console_unreachable')
  })

  it('has an entry for every code', () => {
    expect(orchestratorErrorCodes.filter(code => !isOrchestratorErrorCode(code))).toEqual([])
  })

  it('words the replaced codes, and only those, in every language', () => {
    const replaced = orchestratorErrorCodes.filter(code => orchestratorErrorMessageKey(code) !== null).toSorted()
    expect(replaced).toContain('workspace_not_running')
    expect(Object.keys(en.orchestrator).toSorted()).toEqual(replaced)
    expect(Object.keys(pl.orchestrator).toSorted()).toEqual(replaced)
  })

  it('recognizes only registered codes', () => {
    expect(isOrchestratorErrorCode('application_busy')).toBe(true)
    expect(isOrchestratorErrorCode('toString')).toBe(false)
  })
})
