import { StateView } from '@/shared/ui/state-view'

/** Unmatched URLs render outside the console shell, so this page centers the same not-found state on its own. */
export default function NotFound() {
  return (
    <main className='grid min-h-dvh place-items-center px-(--page-inline-gutter) py-8'>
      <StateView
        scope='page'
        kind='not-found'
        title='Page not found'
        description='This page may have moved, or the record may no longer exist.'
        actions={[{ label: 'Back to devices', href: '/devices' }]}
      />
    </main>
  )
}
