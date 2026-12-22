import { getTranslations } from 'next-intl/server'
import { appPage, type AppPath } from './pages'
import type { Metadata } from 'next'

/** Names the browser tab after a page: `export const generateMetadata = pageMetadata('/its/own/path')`. */
export const pageMetadata = (path: AppPath) => async (): Promise<Metadata> => ({
  title: (await getTranslations('shell.navigation.pages'))(appPage(path).title)
})
