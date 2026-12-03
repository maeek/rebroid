import { normalizeBuildContextPath } from './dockerfile-context-path'
import type {
  DockerfileContextReference,
  LocalBuildContextFile,
  ResolvedContextReference,
  ResolvedContextReferenceStatus
} from './dockerfile-context-types'
import type { ContainerImageBuildContextFile } from '@/shared/contracts/platform'

const append = <T>(groups: Map<string, T[]>, path: string, value: T) => {
  const group = groups.get(path)
  if (group) group.push(value)
  else groups.set(path, [value])
}

const indexDirectories = <T>(byPath: Map<string, T>) => {
  const directories = new Map<string, T[]>()
  for (const [path, value] of byPath) {
    for (let slash = path.indexOf('/'); slash !== -1; slash = path.indexOf('/', slash + 1)) {
      append(directories, path.slice(0, slash), value)
    }
  }
  return directories
}

export const indexBuildContextFiles = (
  contextFiles: ContainerImageBuildContextFile[],
  localFiles: LocalBuildContextFile[]
) => {
  const uploads = new Map<string, ContainerImageBuildContextFile[]>()
  for (const file of contextFiles) {
    const path = normalizeBuildContextPath(file.contextPath)
    if (path) append(uploads, path, file)
  }
  const locals = new Map<string, LocalBuildContextFile>()
  for (const { contextPath, file } of localFiles) {
    const path = normalizeBuildContextPath(contextPath)
    if (path && !locals.has(path)) locals.set(path, { contextPath: path, file })
  }
  // Directory results follow first-seen path order, with duplicate uploads grouped together.
  return { uploads, locals, uploadedChildren: indexDirectories(uploads), localChildren: indexDirectories(locals) }
}

export const resolveDockerfileContextReferences = ({
  index,
  references,
  selectedContextFileIds
}: {
  index: ReturnType<typeof indexBuildContextFiles>
  references: DockerfileContextReference[]
  selectedContextFileIds: Set<string>
}): ResolvedContextReference[] => {
  return references.map(reference => {
    if (reference.state === 'ignored') {
      return resolved(reference, 'ignored', reference.reason ?? 'Ignored by Dockerfile context import.', [], [])
    }
    if (reference.state === 'unsupported' || !reference.contextPath) {
      return resolved(reference, 'unsupported', reference.reason ?? 'Unsupported Dockerfile source.', [], [])
    }

    const path = reference.contextPath
    const exactUploads = index.uploads.get(path) ?? []
    const uploadedMatches =
      exactUploads.length && !reference.directoryHint
        ? exactUploads
        : exactUploads.concat((index.uploadedChildren.get(path) ?? []).flat())
    const existingFileIds = uploadedMatches.filter(file => !selectedContextFileIds.has(file.id)).map(file => file.id)
    const uploadedPaths = new Set(uploadedMatches.map(file => file.contextPath))
    const exactLocal = index.locals.get(path)
    const localMatches =
      exactLocal && !reference.directoryHint && !uploadedPaths.has(path)
        ? [exactLocal]
        : (index.localChildren.get(path) ?? []).filter(file => !uploadedPaths.has(file.contextPath))

    if (uploadedMatches.length > 0 && existingFileIds.length === 0 && localMatches.length === 0) {
      return resolved(
        reference,
        'selected',
        uploadedMatches.length === 1 ? 'Selected' : `${uploadedMatches.length} uploaded files selected`,
        uploadedMatches.map(file => file.id),
        []
      )
    }

    if (existingFileIds.length > 0 || localMatches.length > 0) {
      const uploadFiles = localMatches.map(file => ({ contextPath: file.contextPath, file: file.file }))
      const parts: string[] = []
      if (existingFileIds.length > 0) {
        parts.push(`${existingFileIds.length} uploaded`)
      }
      if (uploadFiles.length > 0) {
        parts.push(`${uploadFiles.length} local`)
      }
      return resolved(reference, 'uploadable', parts.join(', '), existingFileIds, uploadFiles)
    }

    return resolved(reference, 'missing', 'Missing from selected context and local files', [], [])
  })
}

const resolved = (
  reference: DockerfileContextReference,
  status: ResolvedContextReferenceStatus,
  message: string,
  existingFileIds: string[],
  uploadFiles: LocalBuildContextFile[]
): ResolvedContextReference => ({
  contextPath: reference.contextPath,
  existingFileIds,
  message,
  reference,
  status,
  uploadFiles
})
