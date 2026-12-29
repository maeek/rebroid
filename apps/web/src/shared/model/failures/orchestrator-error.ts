import type { MessageKey } from '@/i18n/message-key'
import type { OrchestratorErrorCode } from '@/shared/contracts/orchestrator-error'

/**
 * How the console words each orchestrator error code.
 *
 * - `passthrough`: the orchestrator message is authored for operators and safe to show.
 * - a string: the console's own copy replaces the orchestrator message.
 * - `fallback`: the code says too little; the caller's fallback describes the outcome.
 *
 * The record is exhaustive, so a new orchestrator code fails the type check until it has an entry.
 */
const passthrough = Symbol('passthrough')
const fallback = Symbol('fallback')
type CatalogEntry = typeof passthrough | typeof fallback | string

const serviceUnavailable =
  'A platform service is unavailable. Try again, or ask a platform administrator to check service health.'

const orchestratorErrors: Record<OrchestratorErrorCode, CatalogEntry> = {
  validation: fallback,
  unauthenticated:
    'The web service could not authenticate with the orchestrator. Ask a platform administrator to check the shared secret.',
  forbidden: 'You do not have permission to do that.',
  not_found: 'This item no longer exists. Refresh the page to see the current state.',
  method_not_allowed: fallback,
  conflict: fallback,
  payload_too_large: 'The upload is larger than the platform allows.',
  rate_limited: 'Too many requests. Wait a moment, then try again.',
  bad_request: fallback,
  upstream_error: serviceUnavailable,
  unavailable: serviceUnavailable,
  upstream_timeout: 'A platform service took too long to respond. Try again.',
  internal: fallback,
  application_busy: passthrough,
  application_removing: passthrough,
  application_not_running: passthrough,
  application_state_changed: passthrough,
  application_name_taken: 'This owner already has an app with that name. Enter a different name.',
  application_image_forbidden: 'You do not have permission to use this runtime image.',
  application_container_args_forbidden:
    'Only administrators can change container arguments other than display settings while devices can reach the host.',
  apk_unavailable: 'The selected APK is unavailable for this app.',
  apk_blocked: passthrough,
  apk_package_unavailable: passthrough,
  open_app_quota_exceeded: passthrough,
  runtime_file_exists: passthrough,
  runtime_file_scope:
    'Only administrators can change files outside shared storage (/data/media/0) while devices can reach the host.',
  network_egress_forbidden: passthrough,
  control_rejected: 'The device did not accept that control. Try again.',
  control_not_dispatched: 'The control was not sent to the device. Try again.',
  control_outcome_unknown:
    'Rebroid could not confirm whether the device received that control. Check the screen before retrying.',
  container_engine_unavailable:
    'The container engine is unavailable. Ask a platform administrator to check the Docker or Podman connection, then try again.',
  docker_change_failed: passthrough,
  display_sidecar_unavailable:
    'The display service is unavailable. Ask a platform administrator to check the display sidecar, then try again.',
  display_sidecar_invalid_response:
    'The display service returned an unexpected response. Ask a platform administrator to check the display sidecar.',
  volume_helper_unavailable:
    'Volume sizes cannot be measured because the orchestrator has no helper image. Run the orchestrator in its container, or set BACKUP_HELPER_IMAGE and restart it.',
  host_disk_low: passthrough,
  external_adb_already_registered: passthrough,
  external_adb_attachment_changed: 'The device connection changed. Reconnect the device, then try again.',
  external_adb_attempt_conflict: passthrough,
  external_adb_broker_outdated:
    'The external device broker is older than this console. Ask a platform administrator to update the display sidecar image.',
  external_adb_broker_unavailable:
    'External ADB is unavailable. Ask a platform administrator to check the ADB broker, then try again.',
  external_adb_endpoint_forbidden: passthrough,
  external_desktop_unavailable: 'This device cannot open that display. Open the phone screen instead.',
  external_device_trust_disabled: 'An administrator turned off remembered devices. Verify without remembering.',
  feature_disabled: 'This feature is turned off. Ask a platform administrator to turn it on.',
  feature_unsupported: 'This deployment does not support that feature.',
  feature_revision_conflict: 'Feature settings changed since you loaded them. Reload and try again.',
  usage_selection_empty: 'Select at least one option.',
  usage_setup_completed: 'The usage setup is already done. Change features on the Features page in Administration.',
  feature_dependency_conflict: fallback,
  unknown_feature: fallback,
  alert_destination_limit_reached: 'There is no room for another destination. Remove one first.',
  alert_key_unavailable:
    'The encryption keyring is unavailable or was replaced, so the addresses that alerts are sent to cannot be read or stored. Check the orchestrator keyring, then enter the address again.',
  ai_key_unavailable:
    'The encryption keyring is unavailable or was replaced, so AI provider keys cannot be read or stored. Check the orchestrator keyring, or enter the API key again.',
  workflow_inputs_changed:
    'Review the current workflow inputs and supply their inputRevision before starting a new run.',
  workflow_machine_busy: 'Another workflow run is using this machine.',
  webhook_workflow_changed: 'Workflow changed. Reload and review its inputs before saving the listener.',
  webhook_method_not_allowed: 'This webhook does not accept that HTTP method.',
  webhook_key_unavailable:
    'The webhook encryption key is unavailable. Check the orchestrator workflow keyring and try again.',
  restore_in_progress: 'A restore is in progress. Try again after Rebroid restarts.',
  backup_in_progress: 'Another backup or restore is running. Wait for it to finish, then try again.',
  backup_file_invalid: 'The file is not a Rebroid backup or is damaged.',
  backup_helper_unavailable:
    'Device data cannot be backed up because the volume helper is unavailable. Ask a platform administrator to check the orchestrator.',
  backup_setup_ineligible:
    'This instance already has devices or other state, so a backup cannot be restored from setup.',
  insufficient_space: 'There is not enough free space in the backups directory.',
  restore_preflight_unavailable:
    'This restore check has expired or was already used. Check the backup again, then restore.',
  restore_requires_supervisor:
    'This deployment cannot restore from the console. Use the command-line restore against a stopped stack.',
  egress_gateway_in_use: passthrough,
  egress_gateways_in_use: passthrough,
  open_machine_quota_exceeded: 'Open machine limit reached.',
  scope_forbidden: 'That machine is outside the access of this account.',
  console_unavailable_state: "The console is not available in the machine's current state.",
  console_setup_required: 'The machine needs console setup before its console can open.',
  console_restart_required: 'Console setup applies when the machine is shut down and started.',
  console_unreachable: 'The console could not be reached on the host.',
  console_forwarding_refused: 'The host refused to forward the console connection.',
  definition_invalid: fallback,
  pending_reserved_hardware: 'Only an administrator can discard these waiting changes.',
  definition_conflict: 'The machine changed since you loaded it. Reload its hardware and apply your changes again.',
  disk_chain_changed: 'The images of the disk changed since you loaded them. Choose them again.',
  snapshot_exists: 'The machine already has a snapshot with this name. Choose another name.',
  snapshot_reserved_hardware: 'The snapshot has hardware settings that only an administrator can bring back.',
  console_session_limit: 'The machine has reached its limit of open consoles.',
  machine_exists: 'The host already has a machine with this name. Choose another name.',
  volume_exists: 'The storage already has a disk with this name. Choose another name.',
  machine_running: 'The machine is running. Turn it off first, or choose to turn it off and delete it.',
  template_limit_reached:
    'You already have as many machines from this template as it allows. Delete one to create another.',
  volume_not_deletable: 'One of the chosen disks cannot be deleted with this machine.',
  invalid_recipe: passthrough,
  invalid_template: passthrough,
  clone_source_in_use: passthrough,
  disk_image_unsafe:
    'This disk image cannot be used safely. It may refer to other files of its host, or its machine uses it in another format.',
  invalid_state: 'The machine is not in a state that allows that.',
  unsupported: 'The host or machine does not support that.',
  connection_lost: 'The connection to the host was lost.',
  timeout: 'The host did not answer in time.',
  host_unavailable: 'The host is unavailable.',
  denied: 'The host refused that request.',
  failed: 'The host could not complete that.',
  host_busy: 'The request waited for other work on the host and was not run.',
  host_key_unavailable: 'The encryption keyring is unavailable, so the host key cannot be read or stored.',
  agent_outdated: 'The agent of this host is too old for this. Update it first.',
  rdp_needs_full_access: 'Connecting needs permission to control the machine and use its clipboard.',
  rdp_blocked_by_workflow: 'A workflow is using this machine and blocks input.',
  rdp_workflow_active: 'A workflow is using this machine.',
  rdp_address_changed: 'The address of the machine was changed. Try again.',
  rdp_address_unknown: 'The network address of the machine is not known.',
  rdp_certificate_not_offered: 'The machine has not offered this certificate recently. Connect again.',
  workspace_needs_firewall: 'This container only runs behind the firewall service, which is not available.',
  workspace_relay_unavailable: 'The stream relay is not available.',
  workspace_not_running: 'The container is not running.',
  workspace_session_limit: 'Too many screens of this container are open. Close one and try again.',
  workspace_count_reached: 'You have as many containers as your account can have.',
  workspace_limit_reached:
    'Your running containers already use all the memory or CPUs your account can have. Stop one to start this one.',
  workspace_host_memory: 'The server does not have enough free memory to start this container.',
  workspace_network_unavailable: 'No free network address range is left for this container.',
  workspace_template_unavailable: 'This workspace is no longer available to you.',
  workspace_template_unfit:
    'This server cannot provide what the workspace needs. An administrator has to change its settings.',
  workspace_key_unavailable:
    'Environment variables could not be saved because the encryption keyring is unavailable. Nothing was saved.',
  workspace_image_unsupported: 'Rebroid cannot show the screen of this image.',
  workspace_registry_unavailable: 'Rebroid could not read the file behind the link.',
  workspace_registry_invalid: 'The file is not a valid image registry.',
  egress_gateway_down: 'The egress gateway is not connected, so the container has no internet.',
  remote_target_not_allowed: 'Rebroid cannot connect to this address.',
  remote_target_unreachable: 'The computer did not answer.',
  remote_desktop_limit_reached: 'You have as many remote desktops as your account can have.',
  remote_desktop_session_limit: 'Too many remote desktops are open. Close one and try again.',
  remote_desktop_unavailable: 'Remote desktops need the stream-relay service, which is not available.',
  remote_identity_not_offered:
    'The computer did not offer this key or certificate in the last 10 minutes. Connect again.',
  remote_session_not_open: 'The connection is not open. Connect again.',
  remote_files_unsupported: 'The SSH server does not offer file transfer (SFTP).',
  remote_file_not_found: 'The file or folder is no longer on the computer.',
  remote_file_refused: 'The account on the computer does not have access to this file or folder.',
  machine_connection_limit_reached: 'The machine has the most remote connections it can.',
  machine_connection_duplicate: 'The console of this machine already offers RDP at the address its host finds.',
  saved_sign_in_limit_reached: 'You have as many saved sign-ins as your account can have.',
  saved_sign_in_missing: 'The chosen sign-in was deleted. Choose another one.',
  saved_sign_in_key_invalid: 'This private key is damaged or of a type that Rebroid does not support.',
  saved_sign_in_key_passphrase: 'The passphrase does not open this private key.',
  saved_sign_in_unavailable: 'The sign-in could not be saved because the encryption keyring is unavailable.'
}

const knownCodes = new Set<string>(Object.keys(orchestratorErrors))

export const isOrchestratorErrorCode = (value: unknown): value is OrchestratorErrorCode =>
  typeof value === 'string' && knownCodes.has(value)

/**
 * The `errors.orchestrator.<code>` message that words a replaced code in the active language. Null when the
 * orchestrator message passes through as written, or when the caller's fallback describes the outcome.
 */
export const orchestratorErrorMessageKey = (code: unknown): MessageKey | null => {
  if (!isOrchestratorErrorCode(code) || typeof orchestratorErrors[code] !== 'string') return null
  return `errors.orchestrator.${code}` as MessageKey
}

/** Codes whose orchestrator message the console shows as written. */
export const passthroughOrchestratorErrorCodes = (Object.keys(orchestratorErrors) as OrchestratorErrorCode[]).filter(
  code => orchestratorErrors[code] === passthrough
)

/**
 * The message to show for an orchestrator error, or null when the caller's
 * fallback should describe the outcome instead.
 */
export const orchestratorErrorMessage = (code: unknown, orchestratorMessage: string) => {
  if (!isOrchestratorErrorCode(code)) return null
  const entry = orchestratorErrors[code]
  if (entry === fallback) return null
  if (entry === passthrough) return orchestratorMessage.trim() || null
  return entry
}
