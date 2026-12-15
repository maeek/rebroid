import { describe, expect, it } from 'vitest'
import { buildUserUpdateInput, type UserDraft } from './user-edit-page-model'

const baseDraft: UserDraft = {
  username: 'ada',
  name: 'Ada Lovelace',
  password: '',
  groupIds: ['operators'],
  disabled: false,
  avatarDataUrl: null,
  locale: 'en'
}

describe('user edit page model', () => {
  it('omits blank passwords from update input', () => {
    expect(buildUserUpdateInput(baseDraft)).toMatchObject({
      username: 'ada',
      password: undefined,
      groupIds: ['operators']
    })
  })

  it('keeps a non-empty password in update input', () => {
    expect(buildUserUpdateInput({ ...baseDraft, password: 'new-password' }).password).toBe('new-password')
  })
})
