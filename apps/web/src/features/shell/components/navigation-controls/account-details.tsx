import { cutText } from '@rebroid/core/text/cut-text'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import type { ShellUser } from '@/shared/contracts/shell-user'

export const AccountAvatar = ({ user }: { user: ShellUser }) => (
  <Avatar
    className='size-7'
    aria-hidden='true'
  >
    <AvatarImage src={user.avatarDataUrl ?? ''} />
    <AvatarFallback className='text-xs text-foreground-muted'>{cutText(user.name, 2).toUpperCase()}</AvatarFallback>
  </Avatar>
)
