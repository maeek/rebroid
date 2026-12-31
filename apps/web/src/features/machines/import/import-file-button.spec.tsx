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

beforeEach(() => {
  openXml.mockResolvedValue()
  openDefinition.mockResolvedValue()
})

describe('importing a machine from a file', () => {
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
