import type { ReactNode } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import {
  describeNotApplied,
  type DefinitionSetting,
  type NotAppliedValue
} from '@/features/applications/definition/device-definition'

/** What a device definition did to the create form. */
export type CreateAppImport = {
  fileName: string
  /** The settings the file filled, in form order. */
  applied: DefinitionSetting[]
  notApplied: NotAppliedValue[]
  /** The file's APK, when it named one that is not available to the user. */
  missingApk?: { fileName?: string; package?: string; sha256?: string }
}

const strong = (chunks: ReactNode) => <span className='font-medium'>{chunks}</span>

export const CreateAppImportNotice = ({ notice }: { notice: CreateAppImport }) => {
  const t = useTranslations('applications.create.importNotice')
  const tDefinition = useTranslations('applications.definition')
  const format = useFormatter()

  const describeApk = ({ fileName, package: packageName, sha256 }: NonNullable<CreateAppImport['missingApk']>) => {
    if (fileName && packageName) return t('apkWithPackage', { file: fileName, package: packageName })
    return fileName ?? packageName ?? t('apkByHash', { hash: sha256?.slice(0, 12) ?? '' })
  }
  const applied =
    notice.applied.length > 0
      ? t('applied', {
          settings: format.list(
            notice.applied.map(setting => tDefinition(`setting.${setting}`)),
            { type: 'conjunction' }
          )
        })
      : t('nothingApplied')

  return (
    <Notice
      title={t('title', { file: notice.fileName })}
      description={`${applied} ${t('reviewHint')}`}
    >
      {notice.missingApk ? (
        <p className='text-foreground'>{t.rich('missingApk', { strong, apk: describeApk(notice.missingApk) })}</p>
      ) : null}
      {notice.notApplied.length > 0 ? (
        <div className='grid gap-1 text-foreground'>
          <p>{t.rich('notApplied', { strong })}</p>
          <ul className='list-disc pl-5'>
            {notice.notApplied.map(item => (
              <li key={item.setting}>
                <span className='font-mono text-xs [overflow-wrap:anywhere]'>
                  {t('notAppliedValue', { setting: item.setting, value: item.value })}
                </span>
                {/* A colon in every language joins the file value to its reason. */}
                {`: ${describeNotApplied(tDefinition, item)}`}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Notice>
  )
}
