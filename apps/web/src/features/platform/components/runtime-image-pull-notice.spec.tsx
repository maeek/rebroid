import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { RuntimeImagePullNotice, unconfirmedImagePull } from './runtime-image-pull-notice'

describe('RuntimeImagePullNotice', () => {
  it('says the pull is unconfirmed only for the local sentinel', () => {
    render(<RuntimeImagePullNotice failure={{ ...unconfirmedImagePull, requestId: '' }} />)

    expect(screen.getByText('Refresh the image list before retrying. The pull may still be running.')).toBeVisible()
  })

  it('shows the message of a real upstream failure instead of the unconfirmed text', () => {
    render(
      <RuntimeImagePullNotice
        failure={{
          message: 'The registry rejected the credentials.',
          code: 'upstream_unavailable',
          requestId: 'request-1'
        }}
      />
    )

    expect(screen.getByText('The registry rejected the credentials.')).toBeVisible()
    expect(screen.queryByText(/The pull may still be running/)).not.toBeInTheDocument()
  })
})
