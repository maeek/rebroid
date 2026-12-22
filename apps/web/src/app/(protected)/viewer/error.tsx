'use client'

import { useTranslations } from 'next-intl'
import { pagePath } from '@/shared/navigation/path'
import { StateView } from '@/shared/ui/state-view'

export default function ViewerErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations('shell.pageStates')
  return (
    <main className='flex min-h-dvh items-center justify-center overflow-hidden bg-black p-6'>
      <StateView
        scope='immersive'
        kind='error'
        title={t('viewerErrorTitle')}
        description={t('viewerErrorDescription')}
        requestId={error.digest}
        actions={[
          { label: t('retry'), onClick: reset, retry: true },
          { label: t('backToDevices'), href: pagePath('/machines'), variant: 'ghost' }
        ]}
      />
    </main>
  )
}
