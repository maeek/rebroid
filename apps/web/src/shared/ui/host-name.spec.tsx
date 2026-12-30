import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { HostColorsProvider } from '@/shared/model/hosts/host-colors-context'
import { HostName } from './host-name'

const show = (props: Partial<Parameters<typeof HostName>[0]>, openable: string[] = ['attic']) =>
  render(
    <HostColorsProvider
      colors={{ local: 'blue', attic: 'blue' }}
      openable={openable}
    >
      <HostName
        hostId='attic'
        name='Attic'
        {...props}
      />
    </HostColorsProvider>
  )

describe('the name of an agent', () => {
  it("opens the agent's page where it is linked", () => {
    const onFollow = vi.fn<() => void>()
    show({ linked: true, onFollow })
    const link = screen.getByRole('link', { name: 'Attic' })
    expect(link).toHaveAttribute('href', '/admin/hosts/attic')
    fireEvent.click(link)
    expect(onFollow).toHaveBeenCalledOnce()
  })

  it.each([
    ['it only names the agent', {}, ['attic']],
    ['the account may open no agent', { linked: true }, []],
    ["Rebroid's own agent has no page", { linked: true, hostId: 'local' }, ['attic']],
    ['the agent is not known', { linked: true, hostId: null }, ['attic']]
  ])('is no link while %s', (_, props, openable) => {
    show(props, openable)
    expect(screen.getByTitle('Attic')).toBeVisible()
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('has the same colour with and without the link', () => {
    const inkOf = (linked: boolean) => {
      const { unmount } = show({ linked })
      const ink = screen.getByTitle('Attic').style.getPropertyValue('--host-ink')
      unmount()
      return ink
    }
    expect(inkOf(true)).not.toBe('')
    expect(inkOf(true)).toBe(inkOf(false))
  })
})
