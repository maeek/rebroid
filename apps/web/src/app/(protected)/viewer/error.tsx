'use client'

import { StateView } from '@/shared/ui/state-view'

export default function ViewerErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className='flex min-h-screen items-center justify-center overflow-hidden bg-black p-6'>
      <StateView
        scope='immersive'
        kind='error'
        title='Viewer unavailable'
        description='The live display could not finish loading.'
        requestId={error.digest}
        actions={[
          { label: 'Try again', onClick: reset },
          { label: 'Back to devices', href: '/devices', variant: 'ghost' }
        ]}
      />
    </main>
  )
}
