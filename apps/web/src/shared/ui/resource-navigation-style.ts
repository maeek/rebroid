import motion from './resource-navigation-motion.module.css'

// A scroll container may otherwise shrink to nothing in a height-capped grid or flex column; min-h-min keeps its tabs.
export const resourceNavigationListClassName = [
  motion.navigation,
  // On touch the cut-off name already says that there is more, and the bar would flash below it on every page.
  'scrollbar-thin isolate flex min-h-min min-w-0 shrink-0 gap-1 overflow-x-auto py-1 touch:[scrollbar-width:none]!'
].join(' ')

export const resourceNavigationItemClassName =
  'touch-control relative z-10 shrink-0 min-h-9 rounded-control px-3 py-1.5 text-sm font-medium whitespace-nowrap text-foreground-muted'

export const resourceNavigationInteractiveClassName =
  'transition-colors duration-160 motion-reduce:transition-none hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring'

export const resourceNavigationActiveClassName = 'bg-surface-band text-foreground'
