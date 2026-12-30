import type { PermissionId } from './permissions'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'

/** What to think about before granting: it can lose data, or it reaches beyond the machines of the account. */
type PermissionCaution = 'data' | 'reach'

export type PermissionRule = {
  id: PermissionId
  /** The lowest level that holds it. Without one only full access does. */
  level?: 'view' | 'standard'
  /** Without each of these it has no effect. */
  needs?: readonly PermissionId[]
  /** Without one of these it has no effect. The first is granted along with it. */
  needsOneOf?: readonly [PermissionId, ...PermissionId[]]
  /** Features that have to be on, when they are not the one of the area. */
  features?: readonly FeatureFlagKey[]
  caution?: PermissionCaution
}

const vmView = ['virtual-machines:view'] as const
const vmConsole = ['virtual-machines:open-console'] as const
const containerView = ['container-workspaces:view'] as const
const remoteDesktopView = ['remote-desktops:view'] as const
const images = ['applications:use-redroid-images', 'applications:use-custom-images'] as const

/**
 * Every permission once, by what people use, in the order the console shows them. The rules repeat what the checks in
 * this folder and on the server ask for; `access-areas.spec.ts` compares the two.
 */
const accessAreas = [
  {
    id: 'android',
    feature: 'feature.android',
    sections: [
      {
        id: 'devices',
        permissions: [
          { id: 'applications:create', level: 'standard', needsOneOf: images },
          { id: 'applications:start', level: 'standard' },
          { id: 'applications:stop', level: 'standard' },
          { id: 'applications:delete', level: 'standard', caution: 'data' },
          { id: 'applications:update-apk', level: 'standard' },
          { id: 'applications:switch-profile', level: 'standard' }
        ]
      },
      {
        id: 'screen',
        permissions: [
          { id: 'applications:capture-screenshot', level: 'view' },
          { id: 'applications:control-viewer', level: 'standard' },
          { id: 'applications:sync-clipboard', level: 'standard' },
          { id: 'applications:transfer-files', level: 'standard' },
          { id: 'applications:manage-files', needs: ['applications:transfer-files'], caution: 'data' }
        ]
      },
      {
        id: 'settings',
        permissions: [
          { id: 'applications:use-redroid-images', level: 'standard' },
          { id: 'applications:use-custom-images', caution: 'reach' },
          { id: 'applications:change-base-image', needsOneOf: images },
          { id: 'applications:change-resources' },
          { id: 'applications:change-session-limit' },
          { id: 'applications:change-container-args', caution: 'reach' }
        ]
      },
      {
        id: 'network',
        permissions: [
          { id: 'applications:configure-egress', features: ['feature.android', 'feature.firewall'] },
          { id: 'applications:use-internet', caution: 'reach' },
          {
            id: 'applications:use-egress-gateways',
            needs: ['applications:configure-egress'],
            features: ['feature.android', 'feature.egress-gateways']
          }
        ]
      },
      {
        id: 'diagnostics',
        permissions: [{ id: 'applications:view-logs', level: 'view' }, { id: 'applications:view-backend-details' }]
      },
      {
        id: 'external',
        permissions: [
          { id: 'devices:enroll-external', features: ['feature.external-devices'] },
          { id: 'devices:use-external', features: ['feature.external-devices'] }
        ]
      }
    ]
  },
  {
    id: 'apks',
    feature: 'feature.android',
    sections: [
      {
        permissions: [
          { id: 'applications:upload-apk', level: 'standard' },
          { id: 'apks:review', caution: 'reach' },
          { id: 'apks:delete', needs: ['apks:review'], caution: 'data' },
          { id: 'apks:block', needs: ['apks:review'], caution: 'reach' }
        ]
      }
    ]
  },
  {
    id: 'workflows',
    feature: 'feature.workflows',
    sections: [
      {
        permissions: [
          { id: 'automations:manage', level: 'standard' },
          { id: 'automations:run', level: 'standard' },
          {
            id: 'automations:run-ai',
            level: 'standard',
            // The device agent needs running, and drafting a workflow needs writing.
            needsOneOf: ['automations:run', 'automations:manage'],
            features: ['feature.ai']
          },
          { id: 'automations:run-adb-shell', needs: ['automations:run'], caution: 'reach' },
          {
            id: 'automations:manage-network',
            needs: ['automations:run', 'applications:configure-egress'],
            caution: 'reach'
          }
        ]
      }
    ]
  },
  {
    id: 'virtual-machines',
    feature: 'feature.virtual-machines',
    sections: [
      {
        permissions: [
          { id: 'virtual-machines:view', level: 'view' },
          { id: 'virtual-machines:start', level: 'standard', needs: vmView },
          { id: 'virtual-machines:stop', level: 'standard', needs: vmView },
          { id: 'virtual-machines:restart', level: 'standard', needs: vmView }
        ]
      },
      {
        id: 'console',
        permissions: [
          { id: 'virtual-machines:open-console', level: 'view', needs: vmView },
          { id: 'virtual-machines:control-console', level: 'standard', needs: vmConsole },
          { id: 'virtual-machines:sync-console-clipboard', level: 'standard', needs: vmConsole },
          { id: 'virtual-machines:configure-console', needs: vmView }
        ]
      },
      {
        id: 'changes',
        permissions: [
          { id: 'virtual-machines:create', needs: vmView },
          { id: 'virtual-machines:edit-details', needs: vmView, caution: 'data' },
          { id: 'virtual-machines:change-autostart', needs: vmView },
          { id: 'virtual-machines:manage-snapshots', needs: vmView, caution: 'data' },
          { id: 'virtual-machines:delete', needs: vmView, caution: 'data' },
          { id: 'virtual-machines:view-backend-details', needs: vmView }
        ]
      }
    ]
  },
  {
    id: 'containers',
    feature: 'feature.container-workspaces',
    sections: [
      {
        permissions: [
          { id: 'container-workspaces:view', level: 'view' },
          { id: 'container-workspaces:create', level: 'standard', needs: containerView },
          { id: 'container-workspaces:operate', level: 'standard', needs: containerView, caution: 'data' },
          { id: 'container-workspaces:open', level: 'view', needs: containerView },
          { id: 'container-workspaces:control', level: 'standard', needs: ['container-workspaces:open'] },
          { id: 'container-workspaces:change-idle-limit', needs: containerView }
        ]
      }
    ]
  },
  {
    id: 'remote-desktops',
    feature: 'feature.remote-desktops',
    sections: [
      {
        permissions: [
          { id: 'remote-desktops:view', level: 'view' },
          { id: 'remote-desktops:create', needs: remoteDesktopView, caution: 'reach' },
          { id: 'remote-desktops:open', needs: remoteDesktopView }
        ]
      }
    ]
  },
  { id: 'api-tokens', sections: [{ permissions: [{ id: 'api-tokens:manage', caution: 'reach' }] }] }
] as const satisfies readonly {
  id: string
  /** The feature that the area is about. It counts for each permission that names none itself. */
  feature?: FeatureFlagKey
  sections: readonly { id?: string; permissions: readonly PermissionRule[] }[]
}[]

export type AccessAreaId = (typeof accessAreas)[number]['id']

type SectionOf<Area> = Area extends { sections: readonly (infer Section)[] } ? Section : never
type AccessSectionId = Extract<SectionOf<(typeof accessAreas)[number]>, { id: string }>['id']

export type AccessArea = {
  id: AccessAreaId
  feature?: FeatureFlagKey
  sections: readonly { id?: AccessSectionId; permissions: readonly PermissionRule[] }[]
}

export const allAreas: readonly AccessArea[] = accessAreas

const places = new Map(
  allAreas.flatMap(area =>
    area.sections.flatMap(({ permissions }) => permissions.map(rule => [rule.id, { area, rule }] as const))
  )
)

const placeOf = (id: PermissionId) => {
  const place = places.get(id)
  if (!place) throw new Error(`Permission ${id} has no area.`)
  return place
}

export const areaOf = (id: PermissionId): AccessAreaId => placeOf(id).area.id

export const permissionRule = (id: PermissionId): PermissionRule => placeOf(id).rule

export const rulesOf = (area: AccessArea): readonly PermissionRule[] =>
  area.sections.flatMap(({ permissions }) => permissions)

/** The features that have to be on for the permission to do anything. */
export const featuresOf = (id: PermissionId): readonly FeatureFlagKey[] => {
  const { area, rule } = placeOf(id)
  return rule.features ?? (area.feature ? [area.feature] : [])
}
