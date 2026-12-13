import { Notice } from '@/components/ui/notice'
import type { NotAppliedValue } from '@/features/applications/definition/device-definition'

/** What a device definition did to the create form. */
export type CreateAppImport = {
  fileName: string
  notApplied: NotAppliedValue[]
  /** The file's APK, when it named one that is not available to the user. */
  missingApk?: { fileName?: string; package?: string; sha256?: string }
}

const describeApk = ({ fileName, package: packageName, sha256 }: NonNullable<CreateAppImport['missingApk']>) => {
  if (fileName && packageName) return `${fileName} (${packageName})`
  return fileName ?? packageName ?? `an APK with SHA-256 ${sha256?.slice(0, 12) ?? ''}…`
}

export const CreateAppImportNotice = ({ notice }: { notice: CreateAppImport }) => (
  <Notice
    title={`Filled from ${notice.fileName}`}
    description='Review the runtime arguments and network settings before you create the device.'
  >
    {notice.notApplied.length > 0 ? (
      <div className='grid gap-1'>
        <p>These values from the file were not applied:</p>
        <ul className='list-disc pl-5'>
          {notice.notApplied.map(item => (
            <li key={item.setting}>
              <span className='font-mono text-xs [overflow-wrap:anywhere]'>
                {item.setting} ({item.value})
              </span>
              : {item.reason}
            </li>
          ))}
        </ul>
      </div>
    ) : null}
    {notice.missingApk ? (
      <p>
        The file expects {describeApk(notice.missingApk)}, which is not in your APK library. Upload or choose it below,
        or create the device without it.
      </p>
    ) : null}
  </Notice>
)
