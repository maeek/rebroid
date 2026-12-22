import { getTranslations } from 'next-intl/server'
import { pagePath } from '@/shared/navigation/path'
import { StateView } from '@/shared/ui/state-view'

/** Unmatched URLs render outside the console shell, so this page centers the same not-found state on its own. */
export default async function NotFound() {
  const t = await getTranslations('shell.pageStates')
  return (
    <main className='grid min-h-dvh place-items-center px-(--page-inline-gutter) py-8'>
      <StateView
        scope='page'
        kind='not-found'
        title={t('notFoundTitle')}
        description={t('notFoundDescription')}
        actions={[{ label: t('backToDevices'), href: pagePath('/machines') }]}
      />
    </main>
  )
}
