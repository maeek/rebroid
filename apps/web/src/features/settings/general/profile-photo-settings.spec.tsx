import { useState } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { actionOk } from '@/shared/actions/action-result'
import { ProfilePhotoSettings } from './profile-photo-settings'

const original = 'data:image/webp;base64,original'
const replacement = 'data:image/webp;base64,replacement'
vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn(), useRouter: () => ({ push: vi.fn() }) }))

const mocks = vi.hoisted(() => ({ prepare: vi.fn(), save: vi.fn(), saved: vi.fn(), toast: vi.fn() }))
vi.mock('@/shared/model/media/icon-metadata', () => ({ optimizeIconFile: mocks.prepare }))
vi.mock('@/server/users/actions/update-current-profile-action', () => ({ updateCurrentProfileAction: mocks.save }))
vi.mock('@/hooks/use-toast', () => ({ toast: mocks.toast }))

const Harness = () => {
  const [open, setOpen] = useState(true)
  return (
    <>
      <button onClick={() => setOpen(current => !current)}>{open ? 'Leave preferences' : 'Open preferences'}</button>
      {open ? (
        <ProfilePhotoSettings
          name='Ada'
          avatar={original}
          onSaved={mocks.saved}
        />
      ) : null}
    </>
  )
}

const choosePhoto = () =>
  fireEvent.change(screen.getByLabelText('Profile photo'), {
    target: { files: [new File(['photo'], 'replacement.png', { type: 'image/png' })] }
  })

describe('profile photo saving', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.prepare.mockResolvedValue(replacement)
  })

  it('previews locally and persists only when Save photo is pressed', async () => {
    mocks.save.mockResolvedValue(actionOk({ avatarDataUrl: replacement }))
    render(<Harness />)
    expect(screen.queryByRole('button', { name: 'Save photo' })).toBeNull()
    choosePhoto()
    await waitFor(() => expect(screen.getByText('replacement.png')).toBeVisible())
    expect(mocks.save).not.toHaveBeenCalled()
    expect(mocks.saved).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Save photo' }))
    await waitFor(() => expect(mocks.saved).toHaveBeenCalledOnce())
    expect(mocks.save).toHaveBeenCalledExactlyOnceWith({ avatarDataUrl: replacement })
    expect(screen.getByRole('button', { name: 'Saved' })).toBeDisabled()
  })
})
