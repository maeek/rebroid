import type { ComponentProps } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { Icon } from '@tabler/icons-react'

type PageHeaderActionButtonProps = Omit<ComponentProps<typeof Button>, 'asChild' | 'children'> & {
  icon: Icon
  label: string
  /** Replaces `icon` on phones, where the button shows only its icon. */
  phoneIcon?: Icon
}

/** A labelled header action that collapses to its icon on phones, where it shares the breadcrumb row. */
export function PageHeaderActionButton({
  icon: ActionIcon,
  phoneIcon: PhoneIcon,
  label,
  className,
  ...props
}: PageHeaderActionButtonProps) {
  return (
    <Button
      className={cn('max-sm:size-(--page-header-control-visual-size) max-sm:p-0 max-sm:has-[>svg]:px-0', className)}
      {...props}
    >
      {PhoneIcon ? (
        <span className='sm:hidden'>
          <PhoneIcon aria-hidden />
        </span>
      ) : null}
      <ActionIcon
        aria-hidden='true'
        className={cn('size-4', PhoneIcon && 'hidden sm:block')}
      />
      <span className='max-sm:sr-only'>{label}</span>
    </Button>
  )
}
