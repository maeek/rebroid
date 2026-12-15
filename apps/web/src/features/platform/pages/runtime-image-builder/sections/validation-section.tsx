import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { Skeleton } from '@/components/ui/skeleton'
import { PlatformResourceSection } from '@/shared/ui/platform/platform-resource-section'
import type { BuildValidation } from '../model/build-validation'

export const ValidationSection = ({
  validation,
  loading = false
}: {
  validation: BuildValidation<string>
  loading?: boolean
}) => {
  const t = useTranslations('platformImageBuilder.validation')
  return (
    <PlatformResourceSection
      surface='plain'
      title={t('title')}
      contentClassName='gap-4'
    >
      {loading ? (
        <Skeleton className='h-24 w-full' />
      ) : (
        <>
          {validation.errors.length > 0 ? (
            <Notice
              tone='danger'
              title={t('errorsTitle')}
            >
              <ul className='grid gap-2'>
                {validation.errors.map(message => (
                  <li
                    className='[overflow-wrap:anywhere]'
                    key={message}
                  >
                    {message}
                  </li>
                ))}
              </ul>
            </Notice>
          ) : (
            <Notice
              tone='success'
              title={t('readyTitle')}
              description={t('readyDescription')}
            />
          )}
          {validation.warnings.length > 0 ? (
            <Notice
              tone='warning'
              title={t('warningsTitle')}
            >
              <ul className='grid gap-2'>
                {validation.warnings.map(message => (
                  <li
                    className='[overflow-wrap:anywhere]'
                    key={message}
                  >
                    {message}
                  </li>
                ))}
              </ul>
            </Notice>
          ) : null}
        </>
      )}
    </PlatformResourceSection>
  )
}
