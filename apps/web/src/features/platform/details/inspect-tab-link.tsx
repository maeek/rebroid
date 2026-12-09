import Link from 'next/link'

/** Points from an overview to the full Docker JSON on the Inspect tab. */
export const InspectTabLink = ({ href }: { href: string }) => (
  <p className='text-sm text-foreground-muted'>
    <Link
      href={href}
      className='text-primary hover:underline'
    >
      Full Docker JSON in the Inspect tab →
    </Link>
  </p>
)
