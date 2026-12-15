import { render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle
} from './responsive-dialog'

const setDesktop = (matches: boolean) =>
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn()
    }))
  )

afterEach(() => vi.unstubAllGlobals())

const renderDialog = () =>
  render(
    <ResponsiveDialog
      open
      onOpenChange={() => undefined}
    >
      <ResponsiveDialogContent>
        <ResponsiveDialogTitle>Event details</ResponsiveDialogTitle>
        <ResponsiveDialogDescription>Recorded details.</ResponsiveDialogDescription>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )

it('opens a centred dialog on desktop', async () => {
  setDesktop(true)
  renderDialog()

  const dialog = await screen.findByRole('dialog', { name: 'Event details' })
  expect(dialog).toHaveAttribute('data-slot', 'dialog-content')
})

it('opens a bottom drawer on mobile', async () => {
  setDesktop(false)
  renderDialog()

  const dialog = await screen.findByRole('dialog', { name: 'Event details' })
  expect(dialog).not.toHaveAttribute('data-slot', 'dialog-content')
})
