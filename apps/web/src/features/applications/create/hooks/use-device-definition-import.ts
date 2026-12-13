import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useEgressRouteApi } from '@/features/applications/components/egress-route/egress-route-api'
import { findDefinitionApk } from '@/features/applications/definition/find-definition-apk'
import {
  readDeviceDefinitionFile,
  takeImportDraft,
  type DeviceDefinitionFileResult
} from '@/features/applications/definition/import-draft'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { runtimeKindForImageReference } from '@/shared/model/runtime-image/runtime-image-metadata'
import { useOrchestratorUiSettings } from '@/shared/model/settings/use-orchestrator-ui-settings'
import { hasPermission, type PermissionMap } from '@/shared/permissions/permissions'
import { getInitialCreateAppFormValues } from '../create-app-form-model'
import type { CreateAppFormValues } from '../create-app-form.types'
import type { CreateAppImport } from '../create-app-import-notice'
import type { DeviceDefinition } from '@/features/applications/definition/device-definition'
import type { UploadedApk } from '@/shared/contracts/application'
import type { EgressGatewayOption } from '@/shared/contracts/egress-gateways'
import type { PlatformImage } from '@/shared/contracts/platform'
import type { OrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'

type ImportedDefinition = { values: CreateAppFormValues; notice: CreateAppImport; apk: UploadedApk | null }
type ReadDefinition = { fileName: string; definition: DeviceDefinition }

const missingDraft: DeviceDefinitionFileResult = {
  ok: false,
  error: 'The imported file is no longer available. Import it again.'
}

const removeImportKeyFromUrl = () => {
  const url = new URL(window.location.href)
  if (!url.searchParams.has('import')) return
  url.searchParams.delete('import')
  window.history.replaceState(window.history.state, '', url)
}

/**
 * Turns a device definition into create form values for this user. Locked fields keep their defaults, and
 * the file's APK is selected only when the user can already see the same APK. The YAML parser loads only
 * when a file is imported, so the form itself stays light.
 */
export const useDeviceDefinitionImport = ({
  importKey,
  images,
  initialSettings,
  permissions,
  onImported
}: {
  importKey?: string
  images: PlatformImage[]
  initialSettings: OrchestratorUiSettings
  permissions: PermissionMap
  onImported: () => void
}) => {
  const settings = useOrchestratorUiSettings(initialSettings)
  const { isFeatureEnabled } = useFeatureFlags()
  const egressRouteApi = useEgressRouteApi()
  const [imported, setImported] = useState<ImportedDefinition | null>(null)
  const [error, setError] = useState<string>()
  const [pending, setPending] = useState(false)
  /** A valid file that waits for the person to agree to replace what they entered. */
  const [awaitingReplace, setAwaitingReplace] = useState<ReadDefinition | null>(null)
  const draftRead = useRef(false)
  const busy = useRef(false)

  const egressGatewaysEnabled = isFeatureEnabled('feature.egress-gateways')
  const canUseEgressGateways =
    hasPermission(permissions, 'applications:configure-egress') &&
    hasPermission(permissions, 'applications:use-egress-gateways')

  /** The gateways a file's name is matched against: read only when the file names one and it could apply. */
  const loadEgressGateways = async (definition: DeviceDefinition): Promise<EgressGatewayOption[] | null> => {
    if (!definition.network?.egressGateway || !egressGatewaysEnabled || !canUseEgressGateways) return []
    const result = await egressRouteApi.listOptions().catch(() => null)
    return result?.ok ? result.data : null
  }

  const applyDefinition = async ({ fileName, definition }: ReadDefinition) => {
    const { apk: expected } = definition
    // The lookups and the mapping code are independent, so they load together.
    const [egressGateways, apk, { toCreateFormValues }] = await Promise.all([
      loadEgressGateways(definition),
      expected?.sha256 ? findDefinitionApk(expected.sha256) : null,
      import('@/features/applications/definition/device-definition')
    ])
    const { values, notApplied, applied } = toCreateFormValues(definition, {
      defaults: getInitialCreateAppFormValues(settings),
      access: {
        canChangeBaseImage: hasPermission(permissions, 'applications:change-base-image'),
        canChangeContainerArgs: hasPermission(permissions, 'applications:change-container-args'),
        canChangeResources: hasPermission(permissions, 'applications:change-resources'),
        canChangeSessionLimit: hasPermission(permissions, 'applications:change-session-limit'),
        firewallEnabled: isFeatureEnabled('feature.firewall'),
        canConfigureEgress: hasPermission(permissions, 'applications:configure-egress'),
        canUseInternet: hasPermission(permissions, 'applications:use-internet'),
        egressGatewaysEnabled,
        canUseEgressGateways: hasPermission(permissions, 'applications:use-egress-gateways'),
        egressGateways
      },
      isRedroidImage: image => runtimeKindForImageReference(images, image) === 'redroid'
    })
    const expectsApk = Boolean(expected?.sha256 || expected?.fileName || expected?.package)
    setImported({
      values,
      apk,
      notice: {
        fileName,
        applied: apk ? [...applied, 'APK'] : applied,
        notApplied,
        ...(expected && expectsApk && !apk ? { missingApk: expected } : {})
      }
    })
    setError(undefined)
    onImported()
  }

  /** Reads a file or draft; a valid one is applied now, or held for confirmation when `confirm` is set. */
  const importFrom = async (read: () => Promise<DeviceDefinitionFileResult>, confirm = false) => {
    if (busy.current) return
    busy.current = true
    setPending(true)
    try {
      const result = await read()
      if (!result.ok) setError(result.error)
      else if (confirm) {
        setError(undefined)
        setAwaitingReplace(result)
      } else await applyDefinition(result)
    } catch {
      setError('The file could not be read.')
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  const importDraft = useEffectEvent((key: string) =>
    importFrom(async () => {
      const draft = takeImportDraft(key)
      if (!draft) return missingDraft
      const { parseDeviceDefinition } = await import('@/features/applications/definition/device-definition')
      const parsed = parseDeviceDefinition(draft.text)
      return parsed.ok ? { ...parsed, ...draft } : parsed
    })
  )

  // The draft is read once, on the first render that names it.
  useEffect(() => {
    if (!importKey || draftRead.current) return
    draftRead.current = true
    removeImportKeyFromUrl()
    void importDraft(importKey)
  }, [importKey])

  return {
    imported,
    error,
    pending,
    /** The file waiting for the person to confirm that it replaces what they entered. */
    awaitingReplace: awaitingReplace?.fileName ?? null,
    /** Imports a picked file. With `confirmReplace`, a valid file waits for `replace()` before it applies. */
    importFile: (file: File, { confirmReplace = false } = {}) =>
      importFrom(() => readDeviceDefinitionFile(file), confirmReplace),
    replace: () => {
      const waiting = awaitingReplace
      setAwaitingReplace(null)
      if (waiting) return importFrom(() => Promise.resolve({ ok: true, text: '', ...waiting }))
      return Promise.resolve()
    },
    keepEntered: () => setAwaitingReplace(null),
    clear: () => {
      setImported(null)
      setError(undefined)
    }
  }
}
