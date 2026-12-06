import motion from './resource-navigation-motion.module.css'

export const resourceNavigationListClassName = [
  motion.navigation,
  'scrollbar-thin isolate flex min-w-0 gap-1 overflow-x-auto py-1'
].join(' ')

export const resourceNavigationItemClassName =
  'touch-control relative z-10 shrink-0 min-h-9 rounded-control px-3 py-1.5 text-sm font-medium whitespace-nowrap text-foreground-muted'

export const resourceNavigationInteractiveClassName =
  'transition-colors duration-160 motion-reduce:transition-none hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring'

export const resourceNavigationActiveClassName = 'bg-surface-band text-foreground'
