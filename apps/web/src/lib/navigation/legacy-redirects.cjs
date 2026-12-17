// The only place the pre-Machines page paths appear. `next.config.js` serves them as redirects; Next keeps
// the request's query string on a redirect. Order matters: the first matching rule wins.
const legacyRedirects = [
  { source: '/devices', destination: '/machines', permanent: true },
  { source: '/devices/new', destination: '/machines/new/android', permanent: true },
  { source: '/devices/external', destination: '/machines?source=external', permanent: true },
  { source: '/devices/external/:id', destination: '/machines/external/:id', permanent: true },
  { source: '/devices/:slug', destination: '/machines/android/:slug', permanent: true },
  { source: '/apks', destination: '/registry', permanent: true },
  { source: '/admin/apk-review', destination: '/registry?view=review', permanent: true },
  { source: '/apps', destination: '/machines', permanent: false },
  { source: '/apps/new', destination: '/machines/new/android?kind=managed', permanent: false },
  { source: '/apps/:slug', destination: '/machines/android/:slug', permanent: false },
  { source: '/viewer/devices/external/:id', destination: '/machines/external/:id', permanent: false }
]

module.exports = { legacyRedirects }
