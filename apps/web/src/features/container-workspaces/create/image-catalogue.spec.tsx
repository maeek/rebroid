import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { previewCatalog } from '../preview-data'
import { ImageCatalogue } from './image-catalogue'

const onChoose = vi.fn()
const show = (images = previewCatalog.images, onChooseOwn?: () => void) =>
  render(
    <TooltipProvider>
      <ImageCatalogue
        images={images}
        onChoose={onChoose}
        onChooseOwn={onChooseOwn}
      />
    </TooltipProvider>
  )

it('groups the apps, says what each is for and hands over the chosen one', () => {
  show()
  const chromium = within(screen.getByRole('region', { name: 'Browsers' })).getByRole('button', { name: 'Chromium' })
  expect(chromium).toHaveAccessibleDescription('The open-source browser behind Chrome')
  expect(within(screen.getByRole('region', { name: 'Desktops' })).getByText('Debian Xfce')).toBeInTheDocument()
  fireEvent.click(chromium)
  expect(onChoose).toHaveBeenCalledExactlyOnceWith(previewCatalog.images[0])
  expect(screen.queryByRole('button', { name: 'Your own image' })).toBeNull()
})

it('finds an app by its purpose, and still offers an own image when there is none', () => {
  const own = vi.fn()
  show(previewCatalog.images, own)
  const search = screen.getByRole('searchbox')
  fireEvent.change(search, { target: { value: 'linux DEBIAN' } })
  expect(screen.getByText('Debian Xfce')).toBeInTheDocument()
  expect(screen.queryByText('Chromium')).toBeNull()
  fireEvent.change(search, { target: { value: 'spreadsheet' } })
  expect(screen.getByRole('status')).toHaveTextContent('No app or desktop matches “spreadsheet”.')
  fireEvent.click(screen.getByRole('button', { name: 'Your own image' }))
  expect(own).toHaveBeenCalledOnce()
})

it('still offers an image and a group that a newer orchestrator added', () => {
  show([{ ...previewCatalog.images[0], id: 'later', name: 'Later', category: 'new-group' as never }])
  expect(within(screen.getByRole('region', { name: 'Other' })).getByRole('button', { name: 'Later' })).toBeEnabled()
})
