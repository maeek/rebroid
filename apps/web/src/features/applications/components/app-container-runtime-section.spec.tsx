import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { AppContainerRuntimeSection } from './app-container-runtime-section'

describe('AppContainerRuntimeSection', () => {
  it('shows a copyable image reference in readonly mode', () => {
    render(
      <AppContainerRuntimeSection
        title='Device'
        containerImage='image:readonly'
        containerImageMode='readonly'
        showContainerArgs={false}
      />
    )

    expect(screen.getByText('image:readonly')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Copy Image' })).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).toBeNull()
  })
})
