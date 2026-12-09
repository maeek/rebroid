import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Rebroid',
    short_name: 'Rebroid',
    description: 'Run isolated Android apps from the browser.',
    id: '/apps',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    // The default dark theme's page background, so the splash and title bar match the first screen.
    background_color: '#17191c',
    theme_color: '#17191c',
    icons: [
      {
        src: '/rebroid-icon.svg',
        sizes: 'any',
        type: 'image/svg+xml',
        purpose: 'any'
      },
      {
        src: '/rebroid-icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'maskable'
      },
      {
        src: '/rebroid-icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable'
      }
    ]
  }
}
