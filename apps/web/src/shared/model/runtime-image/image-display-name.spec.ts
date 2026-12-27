import { describe, expect, it } from 'vitest'
import { shortImageReference } from './image-display-name'

const hex = '4f2a91c07b1e'.padEnd(64, '0')

describe('shortImageReference', () => {
  it.each([
    ['a tag as it is', 'linuxserver/vscode:latest', 'linuxserver/vscode:latest'],
    ['a digest in short', `linuxserver/vscode@sha256:${hex}`, 'linuxserver/vscode@sha256:4f2a91c07b1e'],
    ['a tag without its digest', `ghcr.io/a/b:1.2@sha256:${hex}`, 'ghcr.io/a/b:1.2'],
    ['a registry port, which is no tag', `localhost:5000/b@sha256:${hex}`, 'localhost:5000/b@sha256:4f2a91c07b1e'],
    ['an ID in short', `sha256:${hex}`, 'sha256:4f2a91c07b1e'],
    ['anything else as it is', 'nginx@sha256:short', 'nginx@sha256:short']
  ])('shows %s', (_, reference, shown) => {
    expect(shortImageReference(reference)).toBe(shown)
  })
})
