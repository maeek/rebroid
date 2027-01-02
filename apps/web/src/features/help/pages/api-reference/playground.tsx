'use client'

import { useEffect, useRef } from 'react'
import dynamic from 'next/dynamic'
import { useTranslations } from 'next-intl'
import { useTheme } from 'next-themes'
import { Skeleton } from '@/components/ui/skeleton'
import { isDarkTheme } from '@/shared/model/theme/app-themes'
import { useWorkspaceSearchScope } from '@/shared/ui/workspace-search/search-context'
import { apiOperationResults, type PlaygroundSystem } from './operation-search'
import './playground.css'

const SwaggerUI = dynamic(() => import('swagger-ui-react'), {
  ssr: false,
  loading: () => <PlaygroundSkeleton />
})

export function PlaygroundSkeleton() {
  const t = useTranslations('help.apiReference')
  return (
    <Skeleton
      className='h-80 w-full'
      aria-label={t('loading')}
    />
  )
}

export function ApiPlayground() {
  const t = useTranslations('help.apiReference')
  const { resolvedTheme } = useTheme()
  const system = useRef<PlaygroundSystem | null>(null)
  const { anchorRef } = useWorkspaceSearchScope({
    label: t('title'),
    value: '',
    items: query => (system.current ? apiOperationResults(system.current, query) : [])
  })
  useEffect(() => {
    document.documentElement.classList.toggle('dark-mode', isDarkTheme(resolvedTheme))
    return () => document.documentElement.classList.remove('dark-mode')
  }, [resolvedTheme])

  return (
    <div
      ref={anchorRef}
      role='region'
      aria-label={t('playground')}
      className='api-playground min-w-0'
    >
      <SwaggerUI
        url='/api/public/v1/openapi.json'
        docExpansion='none'
        defaultModelsExpandDepth={-1}
        onComplete={(loaded: PlaygroundSystem) => {
          system.current = loaded
        }}
        deepLinking
        persistAuthorization={false}
        requestInterceptor={request => {
          if (typeof request.url !== 'string') throw new Error('Missing request URL.')
          const url = new URL(request.url, window.location.origin)
          if (
            url.origin !== window.location.origin ||
            !(url.pathname.startsWith('/api/public/v1/') || /^\/hooks\/[A-Za-z0-9_-]{43}$/.test(url.pathname))
          ) {
            throw new Error(t('foreignOperation'))
          }
          request.credentials = 'omit'
          request.redirect = 'error'
          return request
        }}
      />
    </div>
  )
}
