import type { PermissionId } from '@rebroid/core/access/permissions'

export const permissionCategories = {
  integrations: 'Integrations',
  'application-lifecycle': 'Application lifecycle',
  'external-devices': 'External devices',
  'apk-management': 'APK management',
  'runtime-configuration': 'Runtime configuration',
  'network-access': 'Network access',
  'profiles-diagnostics': 'Profiles and diagnostics',
  'viewer-files': 'Viewer and files',
  automations: 'Automations',
  'virtual-machines': 'Virtual machines',
  'container-workspaces': 'Containers',
  'remote-desktops': 'Remote desktops'
} as const

export const permissionDefinitions = [
  {
    id: 'api-tokens:manage',
    category: 'integrations',
    name: 'Use personal API tokens',
    description: 'Issue personal tokens and access the public API with the account’s current permissions.'
  },
  {
    id: 'devices:enroll-external',
    category: 'external-devices',
    name: 'Enroll external devices',
    description: 'Discover approved USB devices and register and verify external Android devices for this account.'
  },
  {
    id: 'devices:use-external',
    category: 'external-devices',
    name: 'Use external devices',
    description:
      'Connect to external devices you own and use their viewer and automation tools with the required permissions.'
  },
  {
    id: 'applications:create',
    category: 'application-lifecycle',
    name: 'Create applications',
    description: 'Create managed application containers.'
  },
  {
    id: 'applications:start',
    category: 'application-lifecycle',
    name: 'Start applications',
    description: 'Start application containers and open runtime sessions.'
  },
  {
    id: 'applications:stop',
    category: 'application-lifecycle',
    name: 'Stop applications',
    description: 'Stop owned application containers.'
  },
  {
    id: 'applications:delete',
    category: 'application-lifecycle',
    name: 'Delete applications',
    description: 'Delete owned applications and their managed runtime resources.'
  },
  {
    id: 'applications:update-apk',
    category: 'apk-management',
    name: 'Update APK',
    description: 'Change the APK on a managed device you own.'
  },
  {
    id: 'applications:upload-apk',
    category: 'apk-management',
    name: 'Upload APK',
    description: 'Upload Android app packages to your account.'
  },
  {
    id: 'apks:review',
    category: 'apk-management',
    name: 'Review APKs across accounts',
    description: 'Review uploaded APKs and their inspection results across all accounts.'
  },
  {
    id: 'apks:delete',
    category: 'apk-management',
    name: 'Delete APK files',
    description: 'Delete unused APK files and their upload records. Requires Review APKs across accounts.'
  },
  {
    id: 'apks:block',
    category: 'apk-management',
    name: 'Manage APK blocks',
    description: 'Block or unblock APK uploads and installs across the platform. Requires Review APKs across accounts.'
  },
  {
    id: 'applications:change-base-image',
    category: 'runtime-configuration',
    name: 'Change base image',
    description: 'Choose a different base container image while creating apps.'
  },
  {
    id: 'applications:use-redroid-images',
    category: 'runtime-configuration',
    name: 'Use Redroid images',
    description: 'Run images whose name starts with redroid.'
  },
  {
    id: 'applications:use-custom-images',
    category: 'runtime-configuration',
    name: 'Use custom images',
    description: 'Run non-Redroid images such as custom Android or utility images.'
  },
  {
    id: 'applications:change-resources',
    category: 'runtime-configuration',
    name: 'Change resources',
    description: 'Set CPU and memory limits.'
  },
  {
    id: 'applications:change-session-limit',
    category: 'runtime-configuration',
    name: 'Change session limit',
    description: 'Change inactivity timeout and session length related settings.'
  },
  {
    id: 'applications:change-container-args',
    category: 'runtime-configuration',
    name: 'Change container arguments',
    description:
      'Override container command arguments. While devices can reach the host, only administrators can change arguments other than display settings.'
  },
  {
    id: 'applications:configure-egress',
    category: 'network-access',
    name: 'Configure egress',
    description: 'Edit per-application network allowlists.'
  },
  {
    id: 'applications:use-internet',
    category: 'network-access',
    name: 'Use internet egress',
    description: 'Allow broad outbound internet ranges such as 0.0.0.0/0.'
  },
  {
    id: 'applications:use-egress-gateways',
    category: 'network-access',
    name: 'Use egress gateways',
    description: 'Route devices you can configure through an egress gateway.'
  },
  {
    id: 'applications:switch-profile',
    category: 'profiles-diagnostics',
    name: 'Switch profiles',
    description: 'Run an app with another persistent or temporary profile.'
  },
  {
    id: 'applications:view-logs',
    category: 'profiles-diagnostics',
    name: 'View logs',
    description: 'Read container and ADB logs for owned applications.'
  },
  {
    id: 'applications:transfer-files',
    category: 'viewer-files',
    name: 'Transfer files',
    description:
      'Upload and download files through the live viewer workspace. While devices can reach the host, only administrators can change files outside shared storage.'
  },
  {
    id: 'applications:manage-files',
    category: 'viewer-files',
    name: 'Manage files',
    description:
      'Create folders, rename entries, and permanently delete files in live application storage. Requires Transfer files.'
  },
  {
    id: 'applications:sync-clipboard',
    category: 'viewer-files',
    name: 'Sync clipboard',
    description: 'Read and write the application clipboard from the browser.'
  },
  {
    id: 'applications:control-viewer',
    category: 'viewer-files',
    name: 'Control viewer',
    description: 'Send navigation, rotation, power, and volume commands to owned viewer sessions.'
  },
  {
    id: 'applications:capture-screenshot',
    category: 'viewer-files',
    name: 'Capture screenshots',
    description: 'Save screenshots from the live viewer workspace.'
  },
  {
    id: 'applications:view-backend-details',
    category: 'profiles-diagnostics',
    name: 'View backend details',
    description: 'See container IDs, names, network names, volume names, and ADB endpoints.'
  },
  {
    id: 'automations:manage',
    category: 'automations',
    name: 'Manage automations',
    description: 'Create, edit, import, export, and delete owned automations.'
  },
  {
    id: 'automations:run',
    category: 'automations',
    name: 'Run workflows',
    description: 'Run owned workflows against owned application containers.'
  },
  {
    id: 'automations:run-adb-shell',
    category: 'automations',
    name: 'Run ADB shell steps',
    description:
      'Allow automation steps that run Android shell commands. Only administrators can use them while devices can reach the host, because the root shell in Android can reach it too.'
  },
  {
    id: 'automations:manage-network',
    category: 'automations',
    name: 'Manage automation network policy',
    description: 'Allow automation steps that change app container network restrictions and allowlists.'
  },
  {
    id: 'automations:run-ai',
    category: 'automations',
    name: 'Run AI automations',
    description: 'Allow automation steps that use configured AI providers and tool calls.'
  },
  {
    id: 'virtual-machines:view',
    category: 'virtual-machines',
    name: 'View virtual machines',
    description:
      'See the virtual machines you own in Machines and open their pages. Every other virtual machine permission requires it.'
  },
  {
    id: 'virtual-machines:start',
    category: 'virtual-machines',
    name: 'Start virtual machines',
    description: 'Start and resume owned virtual machines. Requires View virtual machines.'
  },
  {
    id: 'virtual-machines:stop',
    category: 'virtual-machines',
    name: 'Stop virtual machines',
    description: 'Shut down, force off and pause owned virtual machines. Requires View virtual machines.'
  },
  {
    id: 'virtual-machines:restart',
    category: 'virtual-machines',
    name: 'Restart virtual machines',
    description: 'Reboot and reset owned virtual machines. Requires View virtual machines.'
  },
  {
    id: 'virtual-machines:change-autostart',
    category: 'virtual-machines',
    name: 'Change virtual machine autostart',
    description: 'Turn autostart on or off for owned virtual machines. Requires View virtual machines.'
  },
  {
    id: 'virtual-machines:edit-details',
    category: 'virtual-machines',
    name: 'Edit virtual machine details',
    description:
      'Change the display name, icon, tags, note, processors, memory and some device settings of owned virtual machines, and remove their disks, network interfaces and displays. Requires View virtual machines.'
  },
  {
    id: 'virtual-machines:configure-console',
    category: 'virtual-machines',
    name: 'Configure virtual machine consoles',
    description:
      'Set up the console and choose the keyboard layout of owned virtual machines. Requires View virtual machines.'
  },
  {
    id: 'virtual-machines:view-backend-details',
    category: 'virtual-machines',
    name: 'View virtual machine backend details',
    description:
      'See the disks, network interfaces, graphics devices and XML of owned virtual machines. Requires View virtual machines.'
  },
  {
    id: 'virtual-machines:manage-snapshots',
    category: 'virtual-machines',
    name: 'Manage virtual machine snapshots',
    description:
      'See, take, revert and delete snapshots of owned virtual machines. Reverting discards what happened since the snapshot. Requires View virtual machines.'
  },
  {
    id: 'virtual-machines:create',
    category: 'virtual-machines',
    name: 'Create virtual machines from templates',
    description:
      'Create virtual machines from the templates administrators make available, owned by the creator. Each template can limit how many one user has. Requires View virtual machines.'
  },
  {
    id: 'virtual-machines:delete',
    category: 'virtual-machines',
    name: 'Delete virtual machines',
    description:
      'Delete owned virtual machines, and the disks only they use. Deleted machines and disks cannot be brought back. Requires View virtual machines.'
  },
  {
    id: 'virtual-machines:open-console',
    category: 'virtual-machines',
    name: 'Open virtual machine consoles',
    description: 'Open the graphical console of a virtual machine you can see. Requires View virtual machines.'
  },
  {
    id: 'virtual-machines:control-console',
    category: 'virtual-machines',
    name: 'Control virtual machine consoles',
    description:
      'Send keyboard and pointer input from an open virtual machine console. Requires Open virtual machine consoles.'
  },
  {
    id: 'virtual-machines:sync-console-clipboard',
    category: 'virtual-machines',
    name: 'Sync virtual machine console clipboard',
    description:
      'Copy text between the browser and an open virtual machine console. Requires Open virtual machine consoles.'
  },
  {
    id: 'container-workspaces:view',
    category: 'container-workspaces',
    name: 'View containers',
    description:
      'See the containers you own in Machines and open their pages. Every other container permission requires it.'
  },
  {
    id: 'container-workspaces:create',
    category: 'container-workspaces',
    name: 'Create containers',
    description:
      'Start containers from the workspaces an administrator offers to you, and own them. Requires View containers.'
  },
  {
    id: 'container-workspaces:operate',
    category: 'container-workspaces',
    name: 'Start, stop and delete containers',
    description:
      'Start, stop and delete owned containers, and their home folders. Deleted home folders cannot be brought back. Requires View containers.'
  },
  {
    id: 'container-workspaces:open',
    category: 'container-workspaces',
    name: 'Open container screens',
    description: 'Open the screen of a container you can see. Requires View containers.'
  },
  {
    id: 'container-workspaces:control',
    category: 'container-workspaces',
    name: 'Control container screens',
    description:
      'Send keyboard and pointer input and files to an open container screen, and use its clipboard. Requires Open container screens.'
  },
  {
    id: 'container-workspaces:change-idle-limit',
    category: 'container-workspaces',
    name: 'Change when unused containers stop',
    description:
      'Set how long an owned container runs while its screen is closed, or keep it running without a limit. Requires View containers.'
  },
  {
    id: 'remote-desktops:view',
    category: 'remote-desktops',
    name: 'View remote desktops',
    description:
      'See the remote desktops you saved in Machines and open their pages. Every other remote desktop permission requires it.'
  },
  {
    id: 'remote-desktops:create',
    category: 'remote-desktops',
    name: 'Add remote desktops',
    description:
      'Save, change and delete remote desktops of your own, at any address that the server can reach, also on its local network. Also needed to enter an address for one that is linked to a virtual machine. Requires View remote desktops.'
  },
  {
    id: 'remote-desktops:open',
    category: 'remote-desktops',
    name: 'Open remote desktops',
    description:
      'Connect to a remote desktop you can see over RDP, VNC or SSH, and use its clipboard. Requires View remote desktops.'
  }
] as const satisfies readonly {
  id: PermissionId
  category: keyof typeof permissionCategories
  name: string
  description: string
}[]

export type { PermissionId }
export type PermissionMap = Partial<Record<PermissionId, boolean>>

export type ResourceQuota = {
  maxOpenApps: number | null
  maxSessionSeconds: number | null
  maxMemoryMb: number | null
  maxCpuCpus: number | null
}

export const allPermissionIds = permissionDefinitions.map(permission => permission.id)

export const fullPermissions = allPermissionIds.reduce<PermissionMap>((permissions, id) => {
  permissions[id] = true
  return permissions
}, {})

export const defaultUserPermissions: PermissionMap = {
  'applications:create': true,
  'applications:start': true,
  'applications:stop': true,
  'applications:delete': true,
  'applications:update-apk': true,
  'applications:upload-apk': true,
  'applications:use-redroid-images': true,
  'applications:switch-profile': true,
  'applications:view-logs': true,
  'applications:transfer-files': true,
  'applications:sync-clipboard': true,
  'applications:control-viewer': true,
  'applications:capture-screenshot': true,
  'automations:manage': true,
  'automations:run': true,
  'automations:run-ai': true
}

export const defaultUserQuota: ResourceQuota = {
  maxOpenApps: 2,
  maxSessionSeconds: 3600,
  maxMemoryMb: 2048,
  maxCpuCpus: 2
}

export const unlimitedQuota: ResourceQuota = {
  maxOpenApps: null,
  maxSessionSeconds: null,
  maxMemoryMb: null,
  maxCpuCpus: null
}

export const normalizeGroupQuota = ({
  maxOpenApps = defaultUserQuota.maxOpenApps,
  maxSessionSeconds = defaultUserQuota.maxSessionSeconds,
  maxMemoryMb = defaultUserQuota.maxMemoryMb,
  maxCpuCpus = defaultUserQuota.maxCpuCpus
}: Partial<ResourceQuota>): ResourceQuota => ({ maxOpenApps, maxSessionSeconds, maxMemoryMb, maxCpuCpus })

export const hasPermission = (permissions: PermissionMap, permission: PermissionId) => permissions[permission] === true
