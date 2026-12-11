const allowedDevOrigins = (process.env.NEXT_ALLOWED_DEV_ORIGINS || '')
  .split(',')
  .map(origin => origin.trim())
  .filter(Boolean)

/**
 * @type {import('next').NextConfig}
 */
const nextConfig = {
  reactCompiler: true,
  reactStrictMode: true,
  poweredByHeader: false,
  devIndicators: { position: 'bottom-right' },
  // Server Function traces include raw arguments such as login passwords.
  logging: { serverFunctions: false, incomingRequests: { ignore: [/^\/hooks\//] } },
  allowedDevOrigins,
  output: 'standalone',
  // Compile @rebroid/core from its TypeScript source; the web app needs no package build.
  transpilePackages: ['@rebroid/core'],
  webpack: config => {
    config.resolve.conditionNames = ['@rebroid/source', ...(config.resolve.conditionNames ?? ['...'])]
    return config
  },
  // The display sidecar serves the viewer directly. Keep slash normalization
  // disabled so same-origin viewer routes do not trigger redirect loops.
  skipTrailingSlashRedirect: true,
  experimental: {
    // Keep `next dev` from writing CLI upgrade instructions into AGENTS.md.
    agentUpgrade: false,
    proxyClientMaxBodySize: '4mb',
    serverActions: {
      bodySizeLimit: process.env.NEXT_SERVER_ACTIONS_BODY_SIZE_LIMIT || '4mb'
    }
  },
  headers: async () => [
    ...(process.env.NODE_ENV === 'production'
      ? [
          {
            source: '/illustrations/:file',
            headers: [{ key: 'Cache-Control', value: 'public, max-age=3600' }]
          }
        ]
      : []),
    {
      source: '/:path*',
      headers: [
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' }
      ]
    }
  ],
  redirects: async () => {
    return [
      {
        source: '/devices/external',
        destination: '/devices?source=external',
        permanent: false
      },
      { source: '/apps', destination: '/devices', permanent: false },
      { source: '/apps/new', destination: '/devices/new?kind=managed', permanent: false },
      { source: '/apps/:slug', destination: '/devices/:slug', permanent: false },
      {
        source: '/security/network-policies',
        destination: '/security/firewall',
        permanent: true
      },
      { source: '/system/resources', destination: '/platform/services', permanent: true },
      {
        source: '/platform/services/display-sessions',
        destination: '/platform/casting',
        permanent: true
      }
    ]
  }
}

module.exports = nextConfig
