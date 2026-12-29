import { useTranslations } from 'next-intl'
import { Skeleton } from '@/components/ui/skeleton'
import { AppGalleryCard } from '@/shared/ui/app-icon/app-gallery-card'
import { AppGalleryGrid } from '@/shared/ui/app-icon/app-gallery-grid'

const listed = ['managed', 'external'] as const

/** Holds the place of the machines until the first of them are known. */
export const MachinePlaceholders = ({ gallery, source }: { gallery: boolean; source: string }) => {
  const t = useTranslations('machines')
  return (
    <div
      role='status'
      aria-label={t('loading')}
      className='grid min-w-0 gap-3'
    >
      {gallery ? (
        <section
          aria-label={t('title')}
          className='@container/gallery grid min-w-0 gap-3'
        >
          <AppGalleryGrid
            label={t('title')}
            placeholder
          >
            {/* Enough for the widest screen. The grid shows only the rows that they fill. */}
            {Array.from({ length: 14 }, (_, position) => (
              <AppGalleryCard
                key={position}
                launcher
              />
            ))}
          </AppGalleryGrid>
        </section>
      ) : (
        <div className='grid min-w-0 gap-7'>
          {listed
            .filter(kind => source === 'all' || source === kind)
            .map(kind => (
              <section
                key={kind}
                aria-label={t(`sections.${kind}`)}
                className='grid min-w-0 gap-3'
              >
                <h2 className='font-medium'>{t(`sections.${kind}`)}</h2>
                <Skeleton className='h-16' />
              </section>
            ))}
        </div>
      )}
    </div>
  )
}
