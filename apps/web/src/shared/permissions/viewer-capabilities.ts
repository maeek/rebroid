import { hasPermission, type PermissionMap } from './permissions'

export type ViewerCapabilities = { control: boolean; clipboard: boolean; screenshot: boolean }

export const viewerCapabilitiesFor = (permissions: PermissionMap): ViewerCapabilities => ({
  control: hasPermission(permissions, 'applications:control-viewer'),
  clipboard: hasPermission(permissions, 'applications:sync-clipboard'),
  screenshot: hasPermission(permissions, 'applications:capture-screenshot')
})

const noViewerCapabilities: ViewerCapabilities = { control: false, clipboard: false, screenshot: false }

/** An administrator viewing another person's device may not interact with it. */
export const ownedViewerCapabilities = (permissions: PermissionMap, isForeignOwnedApp: boolean) =>
  isForeignOwnedApp ? noViewerCapabilities : viewerCapabilitiesFor(permissions)

/** Whether a capability granted before is no longer held. */
export const viewerCapabilitiesLost = (before: ViewerCapabilities, after: ViewerCapabilities) =>
  (before.control && !after.control) ||
  (before.clipboard && !after.clipboard) ||
  (before.screenshot && !after.screenshot)
