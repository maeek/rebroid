import { useCallback } from 'react'
import { useTranslations } from 'next-intl'
import type { BuildIssue } from '../model/build-validation'

/** Words a build check result in the active language. */
export const useBuildIssueText = () => {
  const t = useTranslations('platformImageBuilder.validation.issues')
  return useCallback(
    (issue: BuildIssue): string => {
      switch (issue.code) {
        case 'missingContextFiles':
          return t('missingContextFiles', { paths: issue.paths.join(', ') })
        case 'unsupportedSources':
          return t('unsupportedSources', { paths: issue.paths.join(', ') })
        case 'directoryUploads':
          return t('directoryUploads', { count: issue.count })
        default:
          return t(issue.code)
      }
    },
    [t]
  )
}
