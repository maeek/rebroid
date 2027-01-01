import { posix } from 'node:path'
import { PublicActionError } from '@/server/errors/public-action-error'

type PathKind = 'directory' | 'file'

export const readRuntimeFilePath = (request: Request, kind: PathKind) =>
  runtimeFilePath(new URL(request.url).searchParams.get('path')?.trim() ?? (kind === 'directory' ? '/data' : ''), kind)

/** The path without detours, which has to stay inside the data of the device. */
export function runtimeFilePath(value: string, kind: PathKind) {
  const path = posix.normalize(value).replace(/\/$/, '')
  if (
    value.length <= 4096 &&
    !value.includes('\0') &&
    (value === '/data' || value.startsWith('/data/')) &&
    (path.startsWith('/data/') || (kind === 'directory' && path === '/data'))
  )
    return path
  throw new PublicActionError(
    kind === 'directory' ? 'Choose a directory inside /data.' : 'Choose a file inside /data.',
    {
      code: 'validation',
      status: 400
    }
  )
}
