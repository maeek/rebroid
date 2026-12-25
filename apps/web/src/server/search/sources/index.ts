import 'server-only'
import { androidDevicesSource } from './android-devices'
import { apksSource } from './apks'
import { containerWorkspacesSource } from './container-workspaces'
import { dockerPagesSource } from './docker-pages'
import { externalDevicesSource } from './external-devices'
import { remoteDesktopsSource } from './remote-desktops'
import { virtualMachinesSource } from './virtual-machines'
import { workflowPagesSource } from './workflow-pages'
import { workflowsSource } from './workflows'
import type { PageSearchSource, WorkspaceSearchSource } from '../source'

/** A kind of machine without a source here is not searched. */
export const workspaceSearchSources: readonly WorkspaceSearchSource[] = [
  androidDevicesSource,
  externalDevicesSource,
  virtualMachinesSource,
  containerWorkspacesSource,
  remoteDesktopsSource,
  apksSource,
  workflowsSource
]

/** The first source that matches a page searches it. */
export const pageSearchSources: readonly PageSearchSource[] = [dockerPagesSource, workflowPagesSource]
