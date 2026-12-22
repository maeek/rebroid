import Link from 'next/link'
import { useTranslations } from 'next-intl'
import type { Route } from 'next'

/** Points from an overview to the full Docker JSON on the Inspect tab. */
export const InspectTabLink = ({ href }: { href: Route }) => {
  const t = useTranslations('platformDetails.inspect')

  return (
    <p className='text-sm text-foreground-muted'>
      <Link
        href={href}
        className='text-primary hover:underline'
      >
        {t('tabLink')}
      </Link>
    </p>
  )
}
