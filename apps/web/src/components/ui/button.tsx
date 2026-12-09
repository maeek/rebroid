import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { PrimitiveSlot } from '@/components/ui/primitive-slot'
import { controlHoverClassName, controlSurfaceClassName, focusRingClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'

const buttonVariants = cva(
  "touch-control inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full border text-sm font-medium transition-[color,background-color,border-color,box-shadow,opacity,scale] duration-150 ease-out motion-safe:active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 shrink-0 [&_svg]:shrink-0 outline-none aria-invalid:ring-danger/20 dark:aria-invalid:ring-danger/40 aria-invalid:border-danger cursor-pointer",
  {
    variants: {
      variant: {
        primary: 'border-primary/30 bg-primary text-primary-foreground shadow-none hover:bg-primary/90',
        danger: 'border-danger/30 bg-danger text-danger-foreground shadow-none hover:bg-danger/88',
        'danger-ghost':
          'border-transparent bg-transparent text-danger shadow-none hover:bg-danger/10 hover:text-danger',
        outline: cn(controlSurfaceClassName, controlHoverClassName, 'hover:text-foreground'),
        secondary:
          'border-transparent bg-surface-band text-foreground shadow-none hover:bg-control-hover hover:text-foreground',
        ghost: 'border-transparent shadow-none hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent/60',
        link: 'text-primary underline-offset-4 hover:underline border-none',
        bare: 'border-transparent bg-transparent p-0 text-current shadow-none hover:text-primary'
      },
      size: {
        md: 'h-9 px-4 py-2 has-[>svg]:px-3 has-[[data-sizes-control]>svg]:px-3',
        sm: 'h-8 gap-1.5 px-3 has-[>svg]:px-2.5 has-[[data-sizes-control]>svg]:px-2.5',
        lg: 'h-10 px-6 has-[>svg]:px-4 has-[[data-sizes-control]>svg]:px-4',
        'icon-sm': 'size-8 p-0',
        'icon-md': 'size-9 p-0',
        // 2.25rem to the eye like every header control; touch screens extend the hit area to 44px. `relative` anchors
        // that area and yields to a positioned className through tailwind-merge.
        'icon-header':
          "relative size-(--page-header-control-visual-size) p-0 touch:min-h-0 touch:min-w-0 touch:after:absolute touch:after:-inset-1 touch:after:content-['']"
      }
    },
    compoundVariants: [{ size: ['sm', 'md', 'lg'], class: 'smooth-corners' }],
    defaultVariants: {
      variant: 'primary',
      size: 'md'
    }
  }
)

function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: React.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? PrimitiveSlot : 'button'

  return (
    <Comp
      data-slot='button'
      data-icon-only={size === 'icon-sm' || size === 'icon-md' || size === 'icon-header' || undefined}
      className={cn(focusRingClassName, buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
