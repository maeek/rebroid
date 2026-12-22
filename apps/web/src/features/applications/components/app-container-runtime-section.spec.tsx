import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { AppContainerRuntimeSection } from './app-container-runtime-section'

it('edits the container arguments behind a disclosure', () => {
  const onChange = vi.fn()
  render(
    <AppContainerRuntimeSection
      label='Runtime arguments'
      description='Passed to the container.'
      placeholder='sleep infinity'
      value='--fps=30'
      modified={false}
      onChange={onChange}
    />
  )
  fireEvent.click(screen.getByText('Container arguments'))
  const field = screen.getByRole('textbox', { name: /Runtime arguments/ })
  expect(field).toHaveValue('--fps=30')
  fireEvent.change(field, { target: { value: '--fps=60' } })
  expect(onChange).toHaveBeenCalledExactlyOnceWith('--fps=60')
})
