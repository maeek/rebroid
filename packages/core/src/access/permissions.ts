/**
 * Every account permission id, in the order the console lists them. The web
 * console owns names, descriptions and defaults; the orchestrator uses the ids
 * to declare what each automation command requires.
 */
export const permissionIds = [
  "api-tokens:manage",
  "devices:enroll-external",
  "devices:use-external",
  "applications:create",
  "applications:start",
  "applications:stop",
  "applications:delete",
  "applications:update-apk",
  "applications:upload-apk",
  "apks:review",
  "apks:delete",
  "apks:block",
  "applications:change-base-image",
  "applications:use-redroid-images",
  "applications:use-custom-images",
  "applications:change-resources",
  "applications:change-session-limit",
  "applications:change-container-args",
  "applications:configure-egress",
  "applications:use-internet",
  "applications:use-egress-gateways",
  "applications:switch-profile",
  "applications:view-logs",
  "applications:transfer-files",
  "applications:manage-files",
  "applications:sync-clipboard",
  "applications:control-viewer",
  "applications:capture-screenshot",
  "applications:view-backend-details",
  "automations:manage",
  "automations:run",
  "automations:run-adb-shell",
  "automations:manage-network",
  "automations:run-ai",
  "virtual-machines:open-console",
  "virtual-machines:control-console",
  "virtual-machines:sync-console-clipboard",
] as const;

export type PermissionId = (typeof permissionIds)[number];
