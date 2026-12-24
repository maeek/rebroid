import 'server-only'
import { orchestratorApkUploadsClient } from '@/server/orchestrator/applications/apk-client'
import { readWhileOn } from '@/server/orchestrator/features'
import { apkSearchArtwork } from '@/shared/contracts/workspace-search'
import { pagePath } from '@/shared/navigation/path'
import { canBrowseApks } from '@/shared/permissions/applications'
import type { WorkspaceSearchSource } from '../source'

export const apksSource: WorkspaceSearchSource = {
  area: 'APK library',
  allowed: user => canBrowseApks(user.permissions),
  read: async (user, text) => {
    const choices = await readWhileOn(
      'feature.android',
      () => orchestratorApkUploadsClient.listChoices(user.ownerUserId),
      []
    )
    return choices.map(apk => ({
      area: 'APK library',
      id: apk.id,
      artwork: apkSearchArtwork(apk.id),
      title: apk.displayName ?? apk.originalName,
      href: pagePath('/registry/apks/[id]', { id: apk.id }),
      detail: apk.packageName ?? apk.originalName,
      fields: [
        [text.t('fields.file'), apk.originalName],
        [text.t('fields.package'), apk.packageName],
        [text.t('fields.sha256'), apk.sha256]
      ]
    }))
  }
}
