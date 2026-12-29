import { renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { unconfirmedImagePull, useImagePullFailure } from './runtime-image-pull-notice'
import type { ActionError } from '@/shared/actions/action-result'

const describeFailure = (failure: ActionError) => renderHook(useImagePullFailure).result.current(failure)

describe('useImagePullFailure', () => {
  it('says the pull is unconfirmed only for the local sentinel', () => {
    expect(describeFailure(unconfirmedImagePull)).toEqual({
      unconfirmed: true,
      title: 'Image pull could not be confirmed',
      description: 'Refresh the image list before retrying. The pull may still be running.'
    })
  })

  it('shows the message of a real upstream failure instead of the unconfirmed text', () => {
    expect(
      describeFailure({
        message: 'The registry rejected the credentials.',
        code: 'upstream_unavailable',
        requestId: 'request-1'
      })
    ).toMatchObject({ unconfirmed: false, description: 'The registry rejected the credentials.' })
  })
})
