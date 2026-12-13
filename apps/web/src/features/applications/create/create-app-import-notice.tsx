import { Notice } from '@/components/ui/notice'
import type { NotAppliedValue } from '@/features/applications/definition/device-definition'

/** What a device definition did to the create form. */
export type CreateAppImport = {
  fileName: string
  /** Plain names of the settings the file filled, such as "name" or "network access". */
  applied: string[]
  notApplied: NotAppliedValue[]
  /** The file's APK, when it named one that is not available to the user. */
  missingApk?: { fileName?: string; package?: string; sha256?: string }
}

const describeApk = ({ fileName, package: packageName, sha256 }: NonNullable<CreateAppImport['missingApk']>) => {
  if (fileName && packageName) return `${fileName} (${packageName})`
  return fileName ?? packageName ?? `an APK with SHA-256 ${sha256?.slice(0, 12) ?? ''}…`
}

const listFormat = new Intl.ListFormat('en', { type: 'conjunction' })

const describeApplied = (applied: string[]) =>
  applied.length > 0
    ? `The file set the ${listFormat.format(applied)}. Everything else keeps its default.`
    : 'The file had no values this form could use, so every field keeps its default.'

const reviewHint =
  'Review the runtime arguments and network settings, then create the device. Nothing is created until you do.'

export const CreateAppImportNotice = ({ notice }: { notice: CreateAppImport }) => (
  <Notice
    title={`Filled from ${notice.fileName}`}
    description={`${describeApplied(notice.applied)} ${reviewHint}`}
  >
    {notice.missingApk ? (
      <p className='text-foreground'>
        <span className='font-medium'>APK not found.</span> The file expects {describeApk(notice.missingApk)}, which is
        not in your APK library. Upload or choose it in the App section, or create the device without it.
      </p>
    ) : null}
    {notice.notApplied.length > 0 ? (
      <div className='grid gap-1 text-foreground'>
        <p>
          <span className='font-medium'>Not applied.</span> These values from the file keep the form&apos;s defaults:
        </p>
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
  </Notice>
)
