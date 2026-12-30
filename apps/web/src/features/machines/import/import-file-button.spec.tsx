import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { startsLikeXml, type MachineFileImporter } from '@/shared/model/machines/machine-file-importer'
import { ImportFileButton } from './import-file-button'

vi.mock('@/hooks/use-toast', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/use-toast')>()),
  toast: vi.fn()
}))

const openXml = vi.fn<MachineFileImporter['open']>()
const openDefinition = vi.fn<MachineFileImporter['open']>()
const importers = ({ xml, definition }: { xml: boolean; definition: boolean }): MachineFileImporter[] => [
  { id: 'virtual-machine', allowed: xml, accept: '.xml', matches: startsLikeXml, open: openXml },
  {
    id: 'android',
    allowed: definition,
    accept: '.yaml',
    matches: start => !startsLikeXml(start),
    open: openDefinition
  }
]

const open = (allowed: { xml: boolean; definition: boolean }) => {
  render(<ImportFileButton importers={importers(allowed)} />)
  return screen.queryByLabelText('Machine file')
}
const pick = (input: HTMLElement | null, file: File) => {
  if (!input) throw new Error('There is no file input.')
  fireEvent.change(input, { target: { files: [file] } })
}

const domain = '\uFEFF<?xml version="1.0"?>\n<domain type="kvm"/>'
const definition = 'apiVersion: rebroid.io/device/v1\n'

beforeEach(() => {
  openXml.mockResolvedValue()
  openDefinition.mockResolvedValue()
})

describe('importing a machine from a file', () => {
  it('offers only the files of the kinds that the account may add', () => {
    expect(open({ xml: true, definition: true })).toHaveAttribute('accept', '.xml,.yaml')
  })

  it.each([
    [{ xml: false, definition: true }, '.yaml'],
    [{ xml: true, definition: false }, '.xml']
  ])('offers one kind for %o', (allowed, accept) => {
    expect(open(allowed)).toHaveAttribute('accept', accept)
  })

  it('is not there for an account that may add neither', () => {
    expect(open({ xml: false, definition: false })).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it.each([
    ['a domain XML', domain, openXml, openDefinition],
    ['a device definition', definition, openDefinition, openXml]
  ])('tells %s by what it holds, not by its ending', async (_, text, opened, other) => {
    const file = new File([text], 'machine.txt')
    pick(open({ xml: true, definition: true }), file)
    await waitFor(() => expect(opened).toHaveBeenCalledExactlyOnceWith(file))
    expect(other).not.toHaveBeenCalled()
  })

  it('says so when the account may not add the kind of the file', async () => {
    pick(open({ xml: false, definition: true }), new File([domain], 'web.xml'))
    await waitFor(() =>
      expect(toast).toHaveBeenCalledExactlyOnceWith({
        title: 'Could not import web.xml',
        description: 'This kind of machine cannot be added with your account.',
        variant: 'danger'
      })
    )
    expect(openXml).not.toHaveBeenCalled()
  })
})
