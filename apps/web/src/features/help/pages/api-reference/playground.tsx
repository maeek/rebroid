'use client'

import { useEffect } from 'react'
import dynamic from 'next/dynamic'
import { useTheme } from 'next-themes'
import { Skeleton } from '@/components/ui/skeleton'
import './playground.css'

const SwaggerUI = dynamic(() => import('swagger-ui-react'), {
  ssr: false,
  loading: () => (
    <Skeleton
      className='h-80 w-full'
      aria-label='Loading API playground…'
    />
  )
})

export function ApiPlayground() {
  const { resolvedTheme } = useTheme()
  useEffect(() => {
    document.documentElement.classList.toggle('dark-mode', resolvedTheme === 'dark' || resolvedTheme === 'oled')
    return () => document.documentElement.classList.remove('dark-mode')
  }, [resolvedTheme])

  return (
    <section
      aria-label='API playground'
      className='api-playground min-w-0'
    >
      <SwaggerUI
        url='/api/public/v1/openapi.json'
        docExpansion='none'
        defaultModelsExpandDepth={-1}
        filter
        deepLinking
        persistAuthorization={false}
        requestInterceptor={request => {
          if (typeof request.url !== 'string') throw new Error('Missing request URL.')
          const url = new URL(request.url, window.location.origin)
          if (
            url.origin !== window.location.origin ||
            !(url.pathname.startsWith('/api/public/v1/') || /^\/hooks\/[A-Za-z0-9_-]{43}$/.test(url.pathname))
          ) {
            throw new Error('Choose a Rebroid public operation on this installation.')
          }
          request.credentials = 'omit'
          request.redirect = 'error'
          return request
        }}
      />
    </section>
  )
}
