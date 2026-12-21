const fs = require('node:fs')
const path = require('node:path')
const createNextIntlPlugin = require('next-intl/plugin')
const { devEdgeRewrites } = require('./src/lib/dev-edge-rewrites.cjs')
const { legacyRedirects } = require('./src/lib/navigation/legacy-redirects.cjs')

// Typed ICU arguments (experimental): next-intl writes a git-ignored `*.d.json.ts` beside each English namespace.
const englishMessages = path.join('src', 'i18n', 'messages', 'en')
const withNextIntl = createNextIntlPlugin({
  requestConfig: './src/i18n/request.ts',
  experimental: {
    createMessagesDeclaration: fs
      .readdirSync(path.join(__dirname, englishMessages))
      .filter(file => file.endsWith('.json'))
      .map(file => `./${englishMessages}/${file}`)
  }
})

const allowedDevOrigins = (process.env.NEXT_ALLOWED_DEV_ORIGINS || '')
  .split(',')
  .map(origin => origin.trim())
  .filter(Boolean)

// The skeleton contract route (`app/skeleton-contract-test/page.e2e.tsx`) renders test fixtures for the
// Playwright suite. Only builds made with ENABLE_SKELETON_CONTRACT_ROUTE=1 compile it, so production
// builds ship neither the route nor the fixtures it imports.
const includeTestRoutes = process.env.ENABLE_SKELETON_CONTRACT_ROUTE === '1'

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
  pageExtensions: [...(includeTestRoutes ? ['e2e.tsx'] : []), 'tsx', 'ts', 'jsx', 'js'],
  // Compile @rebroid/core from its TypeScript source through the `@rebroid/source` export
  // condition, so the web app needs no package build. Turbopack cannot add export
  // conditions, so `next build` and `next dev` (see dev.sh) both run with --webpack.
  transpilePackages: ['@rebroid/core'],
  webpack: (config, { isServer }) => {
    config.resolve.conditionNames = ['@rebroid/source', ...(config.resolve.conditionNames ?? ['...'])]
    // Editors load Monaco in an effect, which never runs on the server, but webpack would still compile its 70 MB
    // into every server bundle that reaches an editor. The server gets an empty module instead.
    if (isServer) config.resolve.alias = { ...config.resolve.alias, 'monaco-editor': false }
    return config
  },
  // Each machine and network tab is its own route. Keep fewer compiled routes in memory while developing.
  onDemandEntries: { maxInactiveAge: 30 * 1000, pagesBufferLength: 3 },
  // The display sidecar serves the viewer directly. Keep slash normalization
  // disabled so same-origin viewer routes do not trigger redirect loops.
  skipTrailingSlashRedirect: true,
  experimental: {
    // Keep `next dev` from writing CLI upgrade instructions into AGENTS.md.
    agentUpgrade: false,
    // Lowers webpack's peak memory in `next dev` and `next build` for slightly slower compiles.
    webpackMemoryOptimizations: true,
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
  // Production routes these at the edge.
  rewrites: async () => ({
    beforeFiles: process.env.NODE_ENV === 'development' ? devEdgeRewrites(process.env.ORCHESTRATOR_API_URL) : [],
    afterFiles: [],
    fallback: []
  }),
  redirects: async () => {
    return [
      ...legacyRedirects,
      // The machine page's Hardware and Edit subpages became Devices.
      {
        source: '/machines/vm/:hostId/:uuid/hardware',
        destination: '/machines/vm/:hostId/:uuid/devices',
        permanent: false
      },
      {
        source: '/machines/vm/:hostId/:uuid/edit',
        destination: '/machines/vm/:hostId/:uuid/devices',
        permanent: false
      },
      { source: '/platform/apks', destination: '/registry?view=review', permanent: false },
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

module.exports = withNextIntl(nextConfig)
