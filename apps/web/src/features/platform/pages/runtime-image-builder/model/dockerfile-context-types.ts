import type { ContainerImageBuildContextFile } from '@/shared/contracts/platform'

export type DockerfileContextInstruction = 'ADD' | 'COPY'
type DockerfileContextReferenceState = 'local' | 'ignored' | 'unsupported'
/** Why a COPY or ADD source is not imported from the local build context. */
export type DockerfileContextReason =
  | 'stageCopy'
  | 'jsonShape'
  | 'jsonParse'
  | 'heredoc'
  | 'remote'
  | 'wildcard'
  | 'variable'
  | 'absolute'
  | 'traversal'
  | 'wholeRoot'
export type ResolvedContextReferenceStatus = 'selected' | 'uploadable' | 'missing' | 'unsupported' | 'ignored'

export interface DockerfileContextReference {
  id: string
  instruction: DockerfileContextInstruction
  lineNumber: number
  source: string
  state: DockerfileContextReferenceState
  contextPath: string | null
  directoryHint: boolean
  reason: DockerfileContextReason | null
}

export interface LocalBuildContextFile {
  contextPath: string
  file: File
}

export interface ResolvedContextReference {
  reference: DockerfileContextReference
  status: ResolvedContextReferenceStatus
  contextPath: string | null
  existingFileIds: string[]
  uploadFiles: LocalBuildContextFile[]
}

export interface UploadResolvedContextResult {
  selectedIds: Set<string>
  uploadedFiles: ContainerImageBuildContextFile[]
}

export type UploadProgress = {
  completed: number
  total: number
}
