import { StateIllustration } from '@/shared/ui/state-illustration'

/** Stands below a search field that found nothing. */
export const NoMatch = ({ text }: { text: string }) => (
  <div className='grid justify-items-center gap-3 py-12 text-center'>
    <StateIllustration
      kind='inventory'
      size='page'
    />
    <p
      role='status'
      className='text-sm text-foreground-muted'
    >
      {text}
    </p>
  </div>
)
