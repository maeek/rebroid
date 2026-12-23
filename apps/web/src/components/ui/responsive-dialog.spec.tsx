import { useContext, useRef, useState } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { EditorFormContext } from './editor-form-context'
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle,
  ResponsiveDialogTrigger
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

const LayoutProbe = () => <p>{useContext(EditorFormContext) ? 'Editor layout' : 'Plain layout'}</p>

const EditorDialog = () => {
  const [open, setOpen] = useState(false)
  const second = useRef<HTMLInputElement>(null)
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={setOpen}
    >
      <ResponsiveDialogTrigger asChild>
        <button type='button'>Edit</button>
      </ResponsiveDialogTrigger>
      <ResponsiveDialogContent
        data-editor-dialog=''
        data-workflow-inputs=''
        initialFocus={second}
      >
        <ResponsiveDialogBody>
          <ResponsiveDialogTitle>Edit</ResponsiveDialogTitle>
          <input aria-label='First' />
          <input
            ref={second}
            aria-label='Second'
          />
          <LayoutProbe />
          <button
            type='button'
            onClick={() => setOpen(false)}
          >
            Done
          </button>
        </ResponsiveDialogBody>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}

it.each([true, false])(
  'keeps focus, data attributes and the editor layout in both forms: desktop %s',
  async desktop => {
    setDesktop(desktop)
    render(<EditorDialog />)
    const trigger = screen.getByRole('button', { name: 'Edit' })
    trigger.focus()
    fireEvent.click(trigger)

    const dialog = await screen.findByRole('dialog', { name: 'Edit' })
    expect(dialog).toHaveAttribute('data-editor-dialog')
    expect(dialog).toHaveAttribute('data-workflow-inputs')
    expect(screen.getByText('Editor layout')).toBeVisible()
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Second' })).toHaveFocus())

    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(trigger).toHaveFocus()
  }
)
