import { cn } from '@/lib/utils'
import styles from './skeleton.module.css'

function Skeleton({
  as: Component = 'div',
  className,
  ...props
}: React.HTMLAttributes<HTMLElement> & { as?: 'div' | 'span' }) {
  return (
    <Component
      aria-hidden='true'
      className={cn('rounded-control bg-control/60', styles.skeleton, className)}
      {...props}
    />
  )
}

export { Skeleton }
