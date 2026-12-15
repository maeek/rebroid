import { uploadFormDataWithProgress } from '@/lib/http/upload-form-data-with-progress'
import type { ContainerImageBuildContextFile } from '@/shared/contracts/platform'

export const uploadRuntimeImageContextFile = ({
  contextPath,
  file,
  onProgress,
  failureMessage
}: {
  contextPath: string
  file: File
  /** Shown when the upload fails without a reason from the server. */
  failureMessage: string
  onProgress?: (progress: number) => void
}) => {
  const body = new FormData()
  body.set('file', file)

  const query = new URLSearchParams({ contextPath })
  return uploadFormDataWithProgress<ContainerImageBuildContextFile>({
    body,
    failureMessage,
    onProgress,
    url: `/api/runtime-images/build-context/upload?${query.toString()}`
  })
}
