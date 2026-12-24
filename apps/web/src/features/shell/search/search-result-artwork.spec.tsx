import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { virtualMachineSearchArtwork } from '@/shared/contracts/workspace-search'
import { SearchResultArtwork } from './search-result-artwork'

// eslint-disable-next-line testing-library/no-node-access -- The decorative icon is hidden from assistive technology.
const icon = (container: HTMLElement) => container.querySelector('svg')?.getAttribute('class') ?? ''

describe('SearchResultArtwork', () => {
  it('uses the icon of the scope the result belongs to, whatever the scope is called', () => {
    const { container } = render(
      <SearchResultArtwork
        item={{ key: 'a', title: 'Pixel', detail: '' }}
        scope={{ label: 'Urządzenia', category: 'devices' }}
      />
    )
    expect(icon(container)).toContain('tabler-icon-devices')
  })

  it("uses the icon of a workspace result's area", () => {
    const { container } = render(
      <SearchResultArtwork item={{ key: 'b', title: 'nightly', detail: '', area: 'Schedules' }} />
    )
    expect(icon(container)).toContain('tabler-icon-calendar-time')
  })

  it('has an icon for the area of virtual machines', () => {
    const { container } = render(
      <SearchResultArtwork item={{ key: 'e', title: 'build-02', detail: '', area: 'Virtual machines' }} />
    )
    expect(icon(container)).toContain('tabler-icon-device-desktop')
  })

  it('uses the icon of a page section by its category, not its heading text', () => {
    const { container } = render(
      <SearchResultArtwork item={{ key: 'c', title: 'Pliki', detail: '', navigation: 'section', category: 'files' }} />
    )
    expect(icon(container)).toContain('tabler-icon-folder')
  })

  it("shows a virtual machine's own icon, not the external device artwork", () => {
    const { container } = render(
      <SearchResultArtwork
        item={{ key: 'd', title: 'build-01', detail: '', artwork: virtualMachineSearchArtwork('ubuntu') }}
      />
    )
    // eslint-disable-next-line testing-library/no-node-access, testing-library/no-container -- The decorative icon is hidden from assistive technology.
    expect(container.querySelector('[data-machine-icon]')).toHaveAttribute('data-machine-icon', 'ubuntu')
  })
})
