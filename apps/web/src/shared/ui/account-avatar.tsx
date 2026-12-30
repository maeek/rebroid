import { cutText } from '@rebroid/core/text/cut-text'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { getHslColorFromCharCode, getHslColorFromCharCodeForeground } from '@/lib/hsl-from-text'

/** The photo of an account, or its initials on the color of its name. */
export const AccountAvatar = ({
  name,
  src,
  alt,
  className
}: {
  name: string
  src: string | null
  /** Left out where the name stands beside it. */
  alt?: string
  className?: string
}) => (
  <Avatar className={className}>
    <AvatarImage
      src={src ?? ''}
      alt={alt}
    />
    <AvatarFallback
      style={{ backgroundColor: getHslColorFromCharCode(name), color: getHslColorFromCharCodeForeground(name) }}
    >
      {cutText(name, 2).toUpperCase() || '?'}
    </AvatarFallback>
  </Avatar>
)
