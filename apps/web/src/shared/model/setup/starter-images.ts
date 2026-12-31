import type { WorkspaceImageId } from '@rebroid/core/contracts/container-workspace-values'

/** The apps that the first setup offers to begin with, by the name of the product. */
export const starterImages = [
  { id: 'firefox', name: 'Firefox', chosen: true },
  { id: 'desktop', name: 'Debian Xfce', chosen: true },
  { id: 'browser', name: 'Chromium', chosen: false },
  { id: 'libreoffice', name: 'LibreOffice', chosen: false }
] as const satisfies readonly { id: WorkspaceImageId; name: string; chosen: boolean }[]

export type StarterImageId = (typeof starterImages)[number]['id']
