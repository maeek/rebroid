/**
 * Every machine-readable code an orchestrator error response can carry.
 *
 * The web console maps each code to its own copy, so adding a code here is an
 * API change: regenerate the contracts and add an entry in the web catalog with
 * its text in every language.
 */

/** Codes derived from the HTTP status when a throw site supplies none. */
const statusErrorCodes = [
  "validation",
  "unauthenticated",
  "forbidden",
  "not_found",
  "method_not_allowed",
  "conflict",
  "payload_too_large",
  "rate_limited",
  "bad_request",
  "upstream_error",
  "unavailable",
  "upstream_timeout",
  "internal",
] as const;

/** Managed devices: lifecycle, configuration and runtime state. */
const applicationErrorCodes = [
  "application_busy",
  "application_removing",
  "application_not_running",
  "application_state_changed",
  "application_name_taken",
  "application_image_forbidden",
  "application_container_args_forbidden",
  "apk_unavailable",
  "apk_blocked",
  "apk_package_unavailable",
  "open_app_quota_exceeded",
  "runtime_file_exists",
  "runtime_file_scope",
  "network_egress_forbidden",
  "control_rejected",
  "control_not_dispatched",
  "control_outcome_unknown",
] as const;

/** Virtual machines. */
const machineErrorCodes = [
  "open_machine_quota_exceeded",
  "scope_forbidden",
  "console_unavailable_state",
  "console_setup_required",
  "console_restart_required",
  "console_unreachable",
  "console_session_limit",
  "console_forwarding_refused",
  "definition_invalid",
  "definition_conflict",
  "pending_reserved_hardware",
  "disk_chain_changed",
  "snapshot_exists",
  "snapshot_reserved_hardware",
  "machine_exists",
  "import_unreadable",
  "import_foreign",
  "import_refused",
  "volume_exists",
  "machine_running",
  "invalid_recipe",
  "invalid_template",
  "template_limit_reached",
  "clone_source_in_use",
  "disk_image_unsafe",
  "volume_not_deletable",
  "media_locked",
  "guest_tools_replaces_disc",
  "guest_tools_link_unavailable",
  "guest_tools_not_a_disc",
] as const;

/** Remote Desktop sessions of virtual machines. */
const remoteDesktopErrorCodes = [
  "rdp_needs_full_access",
  "rdp_blocked_by_workflow",
  "rdp_workflow_active",
  "rdp_address_changed",
  "rdp_address_unknown",
  "rdp_certificate_not_offered",
] as const;

/** Container engine and platform services. */
const platformErrorCodes = [
  "container_engine_unavailable",
  "docker_change_failed",
  "display_sidecar_unavailable",
  "display_sidecar_invalid_response",
  "volume_helper_unavailable",
  "agent_container_unknown",
  "host_disk_low",
] as const;

/** External ADB devices. */
const externalDeviceErrorCodes = [
  "external_adb_already_registered",
  "external_adb_attachment_changed",
  "external_adb_attempt_conflict",
  "external_adb_broker_outdated",
  "external_adb_broker_unavailable",
  "external_adb_endpoint_forbidden",
  "external_desktop_unavailable",
  "external_device_trust_disabled",
] as const;

/** Which agents an account may use. */
const zoneErrorCodes = [
  "agent_not_allowed",
  "zone_not_found",
  "zone_name_taken",
  "zone_limit_reached",
  "zone_is_default",
] as const;

/** Where alerts are sent to. */
const alertErrorCodes = [
  "alert_destination_limit_reached",
  "alert_key_unavailable",
] as const;

/** Feature flags. */
const featureErrorCodes = [
  "feature_disabled",
  "feature_unsupported",
  "feature_revision_conflict",
  "feature_dependency_conflict",
  "unknown_feature",
  "usage_selection_empty",
  "usage_setup_completed",
] as const;

/** AI providers and their sealed API keys. */
const aiProviderErrorCodes = ["ai_key_required", "ai_key_unavailable"] as const;

/** Workflows, webhooks and their keys. */
const workflowErrorCodes = [
  "workflow_inputs_changed",
  "workflow_machine_busy",
  "webhook_workflow_changed",
  "webhook_method_not_allowed",
  "webhook_key_unavailable",
] as const;

/** Backups and restores. */
const backupErrorCodes = [
  "restore_in_progress",
  "backup_in_progress",
  "backup_file_invalid",
  "backup_passphrase_wrong",
  "backup_helper_unavailable",
  "backup_setup_ineligible",
  "insufficient_space",
  "restore_preflight_unavailable",
  "restore_requires_supervisor",
] as const;

/** Egress gateways and the devices routed through them. */
const egressGatewayErrorCodes = [
  "egress_gateway_in_use",
  "egress_gateways_in_use",
] as const;

/** Libvirt hosts: the adapter's closed error kinds, `host_busy` for a request that waited and never ran, the failure to seal a host's key, and `agent_outdated` for an agent from before the operation. */
const libvirtErrorCodes = [
  "invalid_state",
  "unsupported",
  "connection_lost",
  "timeout",
  "host_unavailable",
  "host_busy",
  "denied",
  "failed",
  "host_key_unavailable",
  "agent_outdated",
] as const;

/** Container workspaces and the relay of their screens. */
const workspaceErrorCodes = [
  "workspace_needs_firewall",
  "workspace_relay_unavailable",
  "workspace_not_running",
  "workspace_session_limit",
  "workspace_count_reached",
  "workspace_limit_reached",
  "workspace_host_memory",
  "workspace_agent_unavailable",
  "workspace_server_removed",
  "workspace_network_unavailable",
  "workspace_template_unavailable",
  "workspace_template_unfit",
  "workspace_key_unavailable",
  "workspace_image_unsupported",
  "workspace_registry_unavailable",
  "workspace_registry_invalid",
  "egress_gateway_down",
] as const;

/** Remote desktops, and those linked to a virtual machine. */
const userDesktopErrorCodes = [
  "remote_target_not_allowed",
  "remote_target_unreachable",
  "remote_desktop_limit_reached",
  "remote_desktop_session_limit",
  "remote_desktop_unavailable",
  "remote_desktop_agent_unavailable",
  "remote_identity_not_offered",
  "remote_session_not_open",
  "remote_files_unsupported",
  "remote_file_not_found",
  "remote_file_refused",
  "saved_sign_in_limit_reached",
  "saved_sign_in_missing",
  "saved_sign_in_key_invalid",
  "saved_sign_in_key_passphrase",
  "saved_sign_in_certificate_invalid",
  "saved_sign_in_certificate_expired",
  "saved_sign_in_unavailable",
  "machine_connection_limit_reached",
  "machine_connection_duplicate",
] as const;

export const orchestratorErrorCodes = [
  ...statusErrorCodes,
  ...applicationErrorCodes,
  ...platformErrorCodes,
  ...externalDeviceErrorCodes,
  ...featureErrorCodes,
  ...aiProviderErrorCodes,
  ...zoneErrorCodes,
  ...alertErrorCodes,
  ...workflowErrorCodes,
  ...backupErrorCodes,
  ...egressGatewayErrorCodes,
  ...machineErrorCodes,
  ...remoteDesktopErrorCodes,
  ...libvirtErrorCodes,
  ...workspaceErrorCodes,
  ...userDesktopErrorCodes,
] as const;

export type OrchestratorErrorCode = (typeof orchestratorErrorCodes)[number];
