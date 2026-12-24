import { CSSProperties } from 'react'
import localFont from 'next/font/local'
import { cookies, headers } from 'next/headers'
// oxlint-disable-next-line import-order/order
import Providers from './providers'
// oxlint-disable-next-line import-order/order
import type { Metadata, Viewport } from 'next'
import { NextIntlClientProvider } from 'next-intl'
import { getLocale, getTranslations } from 'next-intl/server'
import { ThemeProvider } from 'next-themes'
import NextTopLoader from 'nextjs-toploader'
import { Toaster } from '@/components/ui/toaster'
import { ClientMessagesProvider } from '@/i18n/client-messages-provider'
import { localeCookie, pseudoLocale } from '@/i18n/locales'
import { TimeZoneCookie } from '@/i18n/time-zone-cookie'
import { ZodErrorMap } from '@/i18n/zod-error-map'
import { getServerAuthSession } from '@/server/auth/auth'
import { defaultDocumentTitle, documentTitle } from '@/shared/model/document-title'
import { isViewerPlacement, viewerPlacementCookie } from '@/shared/model/settings/viewer-placement'
import { ViewerPlacementProvider } from '@/shared/model/settings/viewer-placement-context'
import { defaultAccentColor, getAccentColorDataAttribute } from '@/shared/model/theme/accent-color'
import { AccentFavicon } from '@/shared/ui/accent-favicon'
import { consoleHeightCookie, parseConsoleHeight } from '@/shared/ui/console-player/console-height'
import { ConsoleHeightProvider } from '@/shared/ui/console-player/console-height-provider'
import { ThemeColorMeta } from '@/shared/ui/theme-color-meta'
import './globals.css'

const ubuntu = localFont({
  src: [
    {
      path: '../styles/fonts/Ubuntu-Light.ttf',
      weight: '300'
    },
    {
      path: '../styles/fonts/Ubuntu-Regular.ttf',
      weight: '400'
    },
    {
      path: '../styles/fonts/Ubuntu-Medium.ttf',
      weight: '500'
    },
    {
      path: '../styles/fonts/Ubuntu-Bold.ttf',
      weight: '700'
    }
  ],
  fallback: ['system-ui', 'sans-serif']
})

export const generateMetadata = async (): Promise<Metadata> => ({
  title: { default: defaultDocumentTitle, template: documentTitle('%s') },
  description: (await getTranslations('shell.metadata'))('description'),
  manifest: '/manifest.webmanifest',
  icons: {
    apple: '/rebroid-icon-192.png'
  },
  appleWebApp: {
    capable: true,
    title: 'Rebroid',
    statusBarStyle: 'black-translucent'
  }
})

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  interactiveWidget: 'resizes-content',
  // Lets the shell draw under the notch and home indicator; components pad back with env(safe-area-inset-*).
  viewportFit: 'cover',
  // First-paint defaults for the browser chrome; ThemeColorMeta follows the chosen theme after hydration.
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#17191c' }
  ]
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [session, requestHeaders, requestCookies, locale] = await Promise.all([
    getServerAuthSession(),
    headers(),
    cookies(),
    getLocale()
  ])
  const user = session?.user
  const accentColor = user?.id ? (user.accentColor ?? defaultAccentColor) : null
  const nonce = requestHeaders.get('x-nonce') ?? undefined
  const pseudo = process.env.NODE_ENV === 'development' && requestCookies.get(localeCookie)?.value === pseudoLocale
  const viewerPlacement = requestCookies.get(viewerPlacementCookie)?.value

  return (
    <html
      lang={locale}
      dir='ltr'
      suppressHydrationWarning
      className={ubuntu.className}
      data-accent={getAccentColorDataAttribute(accentColor)}
      style={
        {
          '--font-ubuntu': ubuntu.style.fontFamily
        } as CSSProperties
      }
    >
      <body>
        <AccentFavicon initialAccentColor={accentColor} />
        <div className='root'>
          <ThemeProvider
            attribute='class'
            defaultTheme='dark'
            enableSystem
            themes={['light', 'dark', 'oled']}
            disableTransitionOnChange
            nonce={nonce}
          >
            <NextTopLoader
              color='hsl(var(--primary))'
              height={2}
              showSpinner={false}
              shadow={false}
              template='<div class="bar" role="bar"></div>'
              zIndex={9999}
            />
            <ThemeColorMeta />
            <div id='modal-root' />
            <NextIntlClientProvider messages={null}>
              <ClientMessagesProvider catalog={pseudo ? pseudoLocale : locale}>
                <TimeZoneCookie />
                <ZodErrorMap />
                <Providers>
                  <ViewerPlacementProvider
                    initialPlacement={isViewerPlacement(viewerPlacement) ? viewerPlacement : undefined}
                  >
                    <ConsoleHeightProvider
                      initialHeight={parseConsoleHeight(requestCookies.get(consoleHeightCookie)?.value)}
                    >
                      {children}
                    </ConsoleHeightProvider>
                  </ViewerPlacementProvider>
                </Providers>
                <Toaster />
              </ClientMessagesProvider>
            </NextIntlClientProvider>
          </ThemeProvider>
        </div>
      </body>
    </html>
  )
}
