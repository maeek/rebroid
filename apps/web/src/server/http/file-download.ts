import 'server-only'

// RFC 5987 leaves these out of attr-char, which encodeURIComponent keeps.
const encodeHeaderValue = (value: string) =>
  encodeURIComponent(value.toWellFormed()).replace(
    /['()*]/g,
    char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`
  )

/** Has the browser save a response under a name, which may hold any character. */
export const attachmentDisposition = (name: string, fallback = 'file') => {
  const ascii = name
    .normalize('NFKD')
    .replace(/[^\w.-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/-+(?=\.)/g, '')
    .replace(/^[-.]+|[-.]+$/g, '')
  return `attachment; filename="${ascii || fallback}"; filename*=UTF-8''${encodeHeaderValue(name)}`
}

/** Passes a file of a machine on. Its content is never shown on this address, whatever type it claims. */
export const fileDownload = (upstream: Response, name: string) => {
  const length = upstream.headers.get('content-length')
  return new Response(upstream.body, {
    headers: {
      'cache-control': 'private, no-store',
      'content-disposition': attachmentDisposition(name),
      'content-type': 'application/octet-stream',
      'x-content-type-options': 'nosniff',
      ...(length && { 'content-length': length })
    }
  })
}
