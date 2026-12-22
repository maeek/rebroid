import type { Route } from 'next'

export type ShellNavigationHandler = (href: Route, label: string) => void

export const handleShellLink =
  (navigate: ShellNavigationHandler | undefined, href: Route, label: string) =>
  (event: { preventDefault: () => void }) => {
    if (!navigate) return
    event.preventDefault()
    navigate(href, label)
  }
