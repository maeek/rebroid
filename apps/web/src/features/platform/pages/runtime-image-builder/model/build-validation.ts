import type { BuilderValues } from './builder-values'
import type { ResolvedContextReference } from './dockerfile-context-types'
import type { ContainerImageBuildContextFile } from '@/shared/contracts/platform'

/** A build check result. The page words it in the active language. */
export type BuildIssue =
  | { code: 'targetRequired' | 'targetDigest' | 'baseRequired' | 'fromRequired' }
  | { code: 'missingContextFiles' | 'unsupportedSources'; paths: string[] }
  | { code: 'directoryUploads'; count: number }
  | { code: 'signatureSpoofingRequired' | 'stockBaseSpoofing' }

export type BuildValidation<Issue = BuildIssue> = {
  errors: Issue[]
  warnings: Issue[]
}

const requiredMicrogContextPaths = ['apks/GmsCore.apk', 'permissions/privapp-permissions-microg.xml']

export const buildTargetImageError = (targetImage: string): BuildIssue | undefined => {
  if (!targetImage.trim()) return { code: 'targetRequired' }
  if (targetImage.includes('@')) return { code: 'targetDigest' }
  return undefined
}

export const buildValidation = (
  values: BuilderValues,
  contextFiles: ContainerImageBuildContextFile[],
  resolvedContextReferences: ResolvedContextReference[]
): BuildValidation => {
  const errors: BuildIssue[] = []
  const warnings: BuildIssue[] = []
  const targetError = buildTargetImageError(values.targetImage)
  if (targetError) errors.push(targetError)
  if (!values.baseImage.trim()) errors.push({ code: 'baseRequired' })
  if (!/^\s*FROM\s+\S+/im.test(values.dockerfile)) errors.push({ code: 'fromRequired' })

  const contextPaths = new Set(contextFiles.map(file => file.contextPath))
  for (const reference of resolvedContextReferences) {
    if (reference.status === 'selected' || reference.status === 'uploadable') {
      if (reference.contextPath) {
        contextPaths.add(reference.contextPath)
      }
      reference.uploadFiles.forEach(file => contextPaths.add(file.contextPath))
    }
  }
  const missingMicrogFiles =
    values.gmsMode === 'microg' ? requiredMicrogContextPaths.filter(path => !contextPaths.has(path)) : []
  const missingReferences = resolvedContextReferences.filter(reference => reference.status === 'missing')
  const missingPaths = [
    ...new Set([...missingMicrogFiles, ...missingReferences.map(reference => reference.reference.source)])
  ]
  if (missingPaths.length > 0) errors.push({ code: 'missingContextFiles', paths: missingPaths })
  const unsupportedReferences = resolvedContextReferences.filter(reference => reference.status === 'unsupported')
  if (unsupportedReferences.length > 0) {
    warnings.push({
      code: 'unsupportedSources',
      paths: unsupportedReferences.map(reference => reference.reference.source)
    })
  }
  const directoryUploadCount = resolvedContextReferences
    .filter(reference => reference.status === 'uploadable' && reference.uploadFiles.length > 1)
    .reduce((count, reference) => count + reference.uploadFiles.length, 0)
  if (directoryUploadCount > 0) {
    warnings.push({ code: 'directoryUploads', count: directoryUploadCount })
  }
  if (values.runtimeKind === 'redroid' && values.signatureSpoofing === 'external_required') {
    warnings.push({ code: 'signatureSpoofingRequired' })
  }
  if (
    /FROM\s+redroid\/redroid:/i.test(values.dockerfile) &&
    values.gmsMode === 'microg' &&
    values.signatureSpoofing !== 'external_required'
  ) {
    warnings.push({ code: 'stockBaseSpoofing' })
  }

  return { errors, warnings }
}
