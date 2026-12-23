/**
 * Every machine-readable code an orchestrator error response can carry.
 *
 * The web console maps each code to its own copy, so adding a code here is an
 * API change: regenerate the contracts and add a presenter in the web catalog.
 */

/** Codes derived from the HTTP status when a throw site supplies none. */
export const statusErrorCodes = [
  'validation',
  'unauthenticated',
  'forbidden',
  'not_found',
  'method_not_allowed',
  'conflict',
  'payload_too_large',
  'rate_limited',
  'bad_request',
  'upstream_error',
  'unavailable',
  'upstream_timeout',
  'internal',
] as const;

/** Managed devices: lifecycle, configuration and runtime state. */
const applicationErrorCodes = [
  'application_busy',
  'application_removing',
  'application_not_running',
  'application_state_changed',
  'application_name_taken',
  'application_image_forbidden',
  'application_container_args_forbidden',
  'apk_unavailable',
  'apk_blocked',
  'apk_package_unavailable',
  'open_app_quota_exceeded',
  'runtime_file_exists',
  'runtime_file_scope',
  'network_egress_forbidden',
  'control_rejected',
  'control_not_dispatched',
  'control_outcome_unknown',
] as const;

/** Virtual machines. */
const machineErrorCodes = [
  'open_machine_quota_exceeded',
  'scope_forbidden',
  'console_unavailable_state',
  'console_setup_required',
  'console_restart_required',
  'console_unreachable',
  'console_session_limit',
  'console_forwarding_refused',
  'definition_invalid',
  'definition_conflict',
  'pending_reserved_hardware',
  'disk_chain_changed',
  'snapshot_exists',
  'snapshot_reserved_hardware',
  'machine_exists',
  'volume_exists',
  'machine_running',
  'invalid_recipe',
  'invalid_template',
  'template_limit_reached',
  'clone_source_in_use',
  'volume_not_deletable',
] as const;

/** Container engine and platform services. */
const platformErrorCodes = [
  'container_engine_unavailable',
  'display_sidecar_unavailable',
  'display_sidecar_invalid_response',
  'volume_helper_unavailable',
] as const;

/** External ADB devices. */
const externalDeviceErrorCodes = [
  'external_adb_already_registered',
  'external_adb_attachment_changed',
  'external_adb_attempt_conflict',
  'external_adb_broker_outdated',
  'external_adb_broker_unavailable',
  'external_adb_endpoint_forbidden',
  'external_desktop_unavailable',
  'external_device_trust_disabled',
] as const;

/** Feature flags. */
const featureErrorCodes = [
  'feature_disabled',
  'feature_unsupported',
  'feature_read_only',
  'feature_revision_conflict',
  'feature_dependency_conflict',
  'unknown_feature',
  'usage_selection_empty',
  'usage_setup_completed',
] as const;

/** AI providers and their sealed API keys. */
const aiProviderErrorCodes = ['ai_key_unavailable'] as const;

/** Workflows, webhooks and their keys. */
const workflowErrorCodes = [
  'workflow_inputs_changed',
  'workflow_machine_busy',
  'webhook_workflow_changed',
  'webhook_method_not_allowed',
  'webhook_key_unavailable',
] as const;

/** Backups and restores. */
const backupErrorCodes = [
  'restore_in_progress',
  'backup_in_progress',
  'backup_file_invalid',
  'backup_helper_unavailable',
  'backup_setup_ineligible',
  'insufficient_space',
  'restore_preflight_unavailable',
  'restore_requires_supervisor',
] as const;

/** Egress gateways and the devices routed through them. */
const egressGatewayErrorCodes = [
  'egress_gateway_in_use',
  'egress_gateways_in_use',
] as const;

/** Libvirt hosts: the adapter's closed error kinds, `host_busy` for a request that waited and never ran, and the failure to seal a host's key. */
const libvirtErrorCodes = [
  'invalid_state',
  'unsupported',
  'connection_lost',
  'timeout',
  'host_unavailable',
  'host_busy',
  'denied',
  'failed',
  'host_key_unavailable',
] as const;

export const orchestratorErrorCodes = [
  ...statusErrorCodes,
  ...applicationErrorCodes,
  ...platformErrorCodes,
  ...externalDeviceErrorCodes,
  ...featureErrorCodes,
  ...aiProviderErrorCodes,
  ...workflowErrorCodes,
  ...backupErrorCodes,
  ...egressGatewayErrorCodes,
  ...machineErrorCodes,
  ...libvirtErrorCodes,
] as const;

export type OrchestratorErrorCode = (typeof orchestratorErrorCodes)[number];

const knownCodes = new Set<string>(orchestratorErrorCodes);

export const isOrchestratorErrorCode = (
  value: unknown,
): value is OrchestratorErrorCode =>
  typeof value === 'string' && knownCodes.has(value);

export const statusErrorCode = (
  status: number,
): (typeof statusErrorCodes)[number] => {
  if (status === 400 || status === 422) return 'validation';
  if (status === 401) return 'unauthenticated';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not_found';
  if (status === 405) return 'method_not_allowed';
  if (status === 409) return 'conflict';
  if (status === 413) return 'payload_too_large';
  if (status === 429) return 'rate_limited';
  if (status === 502) return 'upstream_error';
  if (status === 503) return 'unavailable';
  if (status === 504) return 'upstream_timeout';
  if (status >= 400 && status < 500) return 'bad_request';
  return 'internal';
};
