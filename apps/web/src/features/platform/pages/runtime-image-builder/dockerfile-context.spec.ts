import { describe, expect, it } from 'vitest'
import { parseDockerfileContextReferences } from './model/dockerfile-context-parser'

describe('parseDockerfileContextReferences', () => {
  it('parses JSON COPY sources', () => {
    const references = parseDockerfileContextReferences('COPY ["apks/GmsCore.apk", "permissions/microg.xml", "/out/"]')

    expect(references.map(reference => reference.contextPath)).toEqual(['apks/GmsCore.apk', 'permissions/microg.xml'])
  })

  it('classifies stage, remote, absolute, traversal, root, and wildcard sources', () => {
    const references = parseDockerfileContextReferences(`
COPY --from=builder /out/app.apk /system/app/app.apk
ADD https://example.test/app.apk /tmp/app.apk
COPY /host/file /tmp/file
COPY ../outside /tmp/outside
COPY . /tmp/root
COPY apks/*.apk /tmp/apks/
VOLUME ["/data"]
`)

    expect(references).toHaveLength(6)
    expect(references.map(reference => reference.state)).toEqual([
      'ignored',
      'ignored',
      'ignored',
      'ignored',
      'unsupported',
      'unsupported'
    ])
  })
})
