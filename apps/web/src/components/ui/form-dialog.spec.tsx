import { useState } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useAction } from '@/hooks/use-action'
import { ActionResultError } from '@/shared/actions/action-result'
import { DialogForm, FormDialog } from './form-dialog'

vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }))

/** Sets the width, and answers how to change it while the page is open. */
const setDesktop = (initial: boolean) => {
  let matches = initial
  const listeners = new Set<() => void>()
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      get matches() {
        return matches
      },
      media: query,
      addEventListener: (_: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_: string, listener: () => void) => listeners.delete(listener)
    }))
  )
  return (next: boolean) =>
    act(() => {
      matches = next
      for (const listener of listeners) listener()
    })
}

afterEach(() => vi.unstubAllGlobals())

const NameForm = ({ save, close }: { save: (name: string) => Promise<void>; close: () => void }) => {
  const [name, setName] = useState('')
  const { run, pending, failure } = useAction()
  return (
    <DialogForm
      submitLabel='Save'
      pendingLabel='Saving'
      pending={pending}
      failure={failure}
      onSubmit={() =>
        void run(async () => {
          await save(name)
          close()
        })
      }
    >
      <input
        aria-label='Name'
        value={name}
        onChange={event => setName(event.target.value)}
      />
    </DialogForm>
  )
}

const NameDialog = ({ save, onClosed }: { save: (name: string) => Promise<void>; onClosed?: () => void }) => {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type='button'
        onClick={() => setOpen(true)}
      >
        Rename
      </button>
      <FormDialog
        open={open}
        onOpenChange={setOpen}
        onClosed={onClosed}
        title='Rename the machine'
        description='Everyone sees the name.'
      >
        <NameForm
          save={save}
          close={() => setOpen(false)}
        />
      </FormDialog>
    </>
  )
}

const openDialog = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Rename' }))
  return screen.findByRole('dialog', { name: 'Rename the machine' })
}
const typeName = (value: string) => fireEvent.change(screen.getByLabelText('Name'), { target: { value } })
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

describe.each([
  ['dialog', true],
  ['drawer', false]
])('a form in a %s', (_, desktop) => {
  it('stays open and disables its fields until the request has ended', async () => {
    setDesktop(desktop)
    let finish!: () => void
    const save = vi.fn(() => new Promise<void>(resolve => (finish = resolve)))
    const onClosed = vi.fn()
    render(
      <NameDialog
        save={save}
        onClosed={onClosed}
      />
    )
    const dialog = await openDialog()
    expect(screen.queryByRole('group')).toBeNull()
    typeName('mail')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.getByLabelText('Name')).toBeDisabled())
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(screen.getByRole('dialog')).toBeVisible()
    expect(onClosed).not.toHaveBeenCalled()

    finish()
    await closed()
    expect(save).toHaveBeenCalledExactlyOnceWith('mail')
    await waitFor(() => expect(onClosed).toHaveBeenCalledOnce())
  })

  it('shows why it failed, lets the person try again, and starts afresh the next time', async () => {
    setDesktop(desktop)
    const save = vi
      .fn<(name: string) => Promise<void>>()
      .mockRejectedValueOnce(
        new ActionResultError({ message: 'The name is taken.', code: 'conflict', requestId: 'r-1' })
      )
      .mockResolvedValue(undefined)
    render(<NameDialog save={save} />)
    await openDialog()
    typeName('mail')
    fireEvent.submit(screen.getByLabelText('Name'))
    expect(await screen.findByRole('alert')).toHaveTextContent(/The name is taken\..*r-1/)
    expect(screen.getByLabelText('Name')).toBeEnabled()
    expect(screen.getByLabelText('Name')).toHaveValue('mail')

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await closed()
    await openDialog()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByLabelText('Name')).toHaveValue('')
  })
})

it('keeps what was typed and the running request when the window crosses the breakpoint', async () => {
  const resize = setDesktop(true)
  let finish!: () => void
  const save = vi.fn(() => new Promise<void>(resolve => (finish = resolve)))
  render(<NameDialog save={save} />)
  await openDialog()
  typeName('mail')
  resize(false)
  expect(screen.getByLabelText('Name')).toHaveValue('mail')
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(screen.getByLabelText('Name')).toBeDisabled())
  resize(true)
  resize(false)
  expect(screen.getByLabelText('Name')).toBeDisabled()
  finish()
  await closed()

  // Only the next opening follows the new width.
  expect(await openDialog()).not.toHaveAttribute('data-slot', 'dialog-content')
})

it('does not submit the form that the dialog was opened from', async () => {
  setDesktop(true)
  const outer = vi.fn((event: React.FormEvent) => event.preventDefault())
  const inner = vi.fn()
  render(
    <form onSubmit={outer}>
      <FormDialog
        open
        onOpenChange={() => undefined}
        title='Add a gateway'
      >
        <DialogForm
          submitLabel='Add'
          onSubmit={inner}
        />
      </FormDialog>
    </form>
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Add' }))
  expect(inner).toHaveBeenCalledOnce()
  expect(outer).not.toHaveBeenCalled()
})
