import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { YamlTokens } from './yaml-tokens'

const yaml = `services:
  agent:
    image: ghcr.io/example/agent:latest
    volumes:
      - /var/run/libvirt:/var/run/libvirt
`

describe('YamlTokens', () => {
  it('keeps the text as it is, so a selection copies the file', () => {
    const { container } = render(<YamlTokens value={yaml} />)
    expect(container.textContent).toBe(yaml)
  })

  it('colours keys apart from values, also when a value has colons', () => {
    render(<YamlTokens value={yaml} />)
    expect(screen.getByText('image')).toHaveClass('text-primary')
    expect(screen.getByText('ghcr.io/example/agent:latest')).toHaveClass('text-foreground')
    expect(screen.getByText('/var/run/libvirt:/var/run/libvirt')).toHaveClass('text-foreground')
  })
})
