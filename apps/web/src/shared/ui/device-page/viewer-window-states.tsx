import { getTranslations } from 'next-intl/server'
import { pagePath } from '@/shared/navigation/path'
import { StateView } from '@/shared/ui/state-view'

/** A viewer window whose machine could not be read. */
export const ViewerWindowFailure = async ({ requestId }: { requestId?: string }) => {
  const t = await getTranslations('shell.pageStates')
  return (
    <main className='flex min-h-dvh items-center justify-center overflow-hidden bg-black p-6'>
      <StateView
        scope='immersive'
        kind='unavailable'
        title={t('viewerErrorTitle')}
        description={t('viewerErrorDescription')}
        requestId={requestId}
        actions={[{ label: t('backToDevices'), href: pagePath('/machines'), variant: 'ghost' }]}
      />
    </main>
  )
}
