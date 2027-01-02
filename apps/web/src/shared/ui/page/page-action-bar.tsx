'use client'

import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ElementType,
  type ReactNode,
  type Ref
} from 'react'
import { IconChevronLeft, IconLoader2 } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { createPortal } from 'react-dom'
import { useDesktopViewport } from '@/hooks/use-desktop-viewport'
import { cn } from '@/lib/utils'
import { appPage, pagesToReturnTo, type AppPath } from '@/shared/navigation/pages'
import takeover from './mobile-chrome-takeover.module.css'
import { destinationClassName, MobileNavigationLabel } from './mobile-navigation-label'
import { VisiblePages } from './visible-pages'
import type { Route } from 'next'

const PendingIcon = ({ className }: { className?: string }) => (
  <IconLoader2 className={cn(className, 'motion-safe:animate-spin')} />
)

/** One tool of the bar: an icon above a word or two. */
type PageBarButtonProps = {
  icon: ElementType<{ className?: string }>
  label: string
  /** What the tool is called in full, where the bar has room for less. It has to contain the label. */
  name?: string
  /** For what matters most, such as turning a machine on. */
  accent?: boolean
  pending?: boolean
  ref?: Ref<HTMLButtonElement>
} & Pick<ComponentProps<'button'>, 'aria-controls' | 'aria-pressed' | 'disabled' | 'form' | 'onClick' | 'title'>

export const PageBarButton = ({
  icon,
  label,
  name,
  accent = false,
  pending = false,
  disabled,
  ...props
}: PageBarButtonProps) => (
  <button
    {...props}
    type={props.form ? 'submit' : 'button'}
    aria-label={name}
    aria-busy={pending || undefined}
    disabled={disabled || pending}
    className={cn(destinationClassName, accent && 'text-primary hover:text-primary')}
  >
    <MobileNavigationLabel
      icon={pending ? PendingIcon : icon}
      label={label}
    />
  </button>
)

/** A tool that opens another page. */
export const PageBarLink = ({
  href,
  icon,
  label,
  name
}: Pick<PageBarButtonProps, 'icon' | 'label' | 'name'> & { href: Route }) => (
  <Link
    href={href}
    aria-label={name}
    className={destinationClassName}
  >
    <MobileNavigationLabel
      icon={icon}
      label={label}
    />
  </Link>
)

const ReturnLink = ({ page }: { page: AppPath }) => {
  const t = useTranslations('sharedUi.pageActionBar')
  const pageName = useTranslations('shell.navigation.pages')
  return (
    <VisiblePages>
      {isVisible => {
        const parent = pagesToReturnTo(page).find(isVisible) ?? '/machines'
        const label = pageName(appPage(parent).title)
        return (
          <PageBarLink
            href={parent as Route}
            icon={IconChevronLeft}
            label={label}
            name={t('backTo', { page: label })}
          />
        )
      }}
    </VisiblePages>
  )
}

/** The bar that was there last: when its tools began to slide in, and when it went away. */
let lastBar: { enteredAt: number; leftAt: number } | undefined

/** How long a view transition may hold back a bar that takes the place of another, in milliseconds. */
const handoverTime = 600

/**
 * Lets a bar that replaces another go on with its entrance instead of starting it again. The skeleton of a page has a
 * bar of its own, and the page that follows it brings a new one.
 */
const useContinuedEntrance = () => {
  const bar = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const now = performance.now()
    const enteredAt = lastBar && now - lastBar.leftAt < handoverTime ? lastBar.enteredAt : now
    bar.current?.style.setProperty('--takeover-entrance-delay', `${Math.round(enteredAt - now)}ms`)
    return () => {
      lastBar = { enteredAt, leftAt: performance.now() }
    }
  }, [])
  return bar
}

const PageToolbar = ({ label, children }: { label: string; children: ReactNode }) => (
  <div
    ref={useContinuedEntrance()}
    role='toolbar'
    aria-label={label}
    data-mobile-chrome-takeover='page'
    className={cn(takeover.dock, takeover.surface, takeover.page, 'grid auto-cols-fr grid-flow-col gap-1 p-1.5')}
  >
    {children}
  </div>
)

/**
 * The tools of a page in place of the mobile navigation, for as long as the page is open: the way back to the list it
 * belongs to, its tools, and the navigation's own More at the end. Bars that come and go, such as that of unsaved
 * changes, cover it. Above the mobile layout it renders nothing.
 */
export const PageActionBar = ({ page, label, children }: { page: AppPath; label?: string; children: ReactNode }) => {
  const t = useTranslations('sharedUi.pageActionBar')
  // What hands its actions over asks the same, so that no action is ever in neither place.
  if (useDesktopViewport() !== false) return null
  return createPortal(
    <PageToolbar label={label ?? t('label')}>
      <ReturnLink page={page} />
      {children}
    </PageToolbar>,
    document.body
  )
}

/** The places that a page keeps in its bar: for what its heading and its open section do, and for trying it out. */
type PageBarPlace = 'heading' | 'section' | 'test'
/** Null for a place that is about to be drawn. */
type PageBarPlaces = Partial<Record<PageBarPlace, HTMLElement | null>>

/** Null where the page has no bar, and everything stands where it is written. */
export const PageBarPlacesContext = createContext<PageBarPlaces | null>(null)

/** A place in the bar. Each tool in it gets a column of the bar, so it takes no room while it is empty. */
export const PageBarSlot = ({ ref }: { ref: Ref<HTMLDivElement> }) => (
  <div
    ref={ref}
    className={cn(takeover.place, 'contents')}
  />
)

/** A page whose tools stand in its bar on a phone: those of its heading, of its open section and for trying it out. */
export const PageWithBar = ({
  page,
  enabled = true,
  tools,
  children
}: {
  page: AppPath
  /** Without it the page keeps the tabs of the navigation, and its actions stay where they are written. */
  enabled?: boolean
  /** What only the bar has, after the rest. */
  tools?: ReactNode
  children: ReactNode
}) => {
  const inBar = useDesktopViewport() === false && enabled
  const [heading, setHeading] = useState<HTMLDivElement | null>(null)
  const [section, setSection] = useState<HTMLDivElement | null>(null)
  const [test, setTest] = useState<HTMLDivElement | null>(null)
  return (
    <PageBarPlacesContext value={inBar ? { heading, section, test } : null}>
      {children}
      {enabled ? (
        <PageActionBar page={page}>
          <PageBarSlot ref={setHeading} />
          <PageBarSlot ref={setSection} />
          <PageBarSlot ref={setTest} />
          {tools}
        </PageActionBar>
      ) : null}
    </PageBarPlacesContext>
  )
}

/** Whether the page has this place in a bar, and so leaves out what stands there. */
export const useInPageBar = (place: PageBarPlace) => useContext(PageBarPlacesContext)?.[place] !== undefined

/** Main actions of the page that belong together: in the bar on a phone, and everywhere else as the children. */
export const PageBarActions = ({
  place,
  tools,
  children
}: {
  place: PageBarPlace
  tools: readonly ({ id: string } & PageBarButtonProps)[]
  children?: ReactNode
}) => {
  const target = useContext(PageBarPlacesContext)?.[place]
  if (target === undefined) return children
  if (!target) return null
  return createPortal(
    tools.map(({ id, ...tool }) => (
      <PageBarButton
        key={id}
        {...tool}
      />
    )),
    target
  )
}

/** One of them. Without children the page has another way to it where there is no bar. */
export const PageBarAction = ({
  place,
  children,
  ...button
}: { place: PageBarPlace; children?: ReactNode } & PageBarButtonProps) => (
  <PageBarActions
    place={place}
    tools={[{ id: place, ...button }]}
  >
    {children}
  </PageBarActions>
)
