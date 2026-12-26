'use client'

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { saveSignIn, savedSignInsQuery } from './saved-sign-ins-query'
import { newSignInDraft, readSignInDraft, signInFits, type SignInDraft } from './sign-in-draft'
import type { RemoteDesktopOptions } from '@/shared/contracts/remote-desktops'
import type { RemoteDesktopProtocol } from '@rebroid/core/contracts/remote-desktop-values'

/** How an account signs in to a connection, and the settings of its protocol. */
export type ConnectionAccess = { username: string; options: RemoteDesktopOptions; signInId: string | null }

/** `ask` and `new` are choices beside the ids of the saved sign-ins. */
export type ConnectionAccessDraft = {
  signIn: 'ask' | 'new' | (string & {})
  username: string
  /** The sign-in that is saved together with the connection. */
  fresh: SignInDraft
  options: RemoteDesktopOptions
}

export const defaultConnectionOptions: RemoteDesktopOptions = {
  command: '',
  viewOnly: false,
  exclusive: false,
  keyboardLayout: null,
  effects: 'standard'
}

const draftOf = (saved?: ConnectionAccess): ConnectionAccessDraft => ({
  signIn: saved?.signInId ?? 'ask',
  username: saved?.username ?? '',
  fresh: newSignInDraft,
  options: saved?.options ?? defaultConnectionOptions
})

/** The sign-in and the settings in the form of a connection to `protocol`, which is named `name`. */
export const useConnectionAccess = (
  saved: ConnectionAccess | undefined,
  { protocol, name }: { protocol: RemoteDesktopProtocol; name: string }
) => {
  const queryClient = useQueryClient()
  const { data } = useQuery(savedSignInsQuery)
  const [draft, setDraft] = useState(() => draftOf(saved))
  const change = (part: Partial<ConnectionAccessDraft>) => setDraft(current => ({ ...current, ...part }))

  const choices = data?.signIns.filter(signIn => signInFits(signIn, protocol))
  const isListed = draft.signIn === 'ask' || draft.signIn === 'new' || !choices
  // A sign-in that was deleted, or that the chosen protocol cannot use.
  const signIn = isListed || choices.some(({ id }) => id === draft.signIn) ? draft.signIn : 'ask'
  const fresh = readSignInDraft(draft.fresh, { protocol, fallbackName: name })

  return {
    draft: { ...draft, signIn },
    choices,
    change,
    invalid: signIn === 'new' ? fresh.invalid : [],
    /** Saves a new sign-in, and returns what to save with the connection. */
    save: async (): Promise<ConnectionAccess> => {
      const { options } = draft
      if (signIn === 'ask') return { username: draft.username.trim(), options, signInId: null }
      if (signIn !== 'new') return { username: '', options, signInId: signIn }
      const created = await saveSignIn(fresh.input)
      // Saving the connection can still fail, and must not save the sign-in once more then.
      change({ signIn: created.id, fresh: newSignInDraft })
      queryClient.setQueryData(savedSignInsQuery.queryKey, known => ({ signIns: [...(known?.signIns ?? []), created] }))
      return { username: '', options, signInId: created.id }
    }
  }
}

export type ConnectionAccessForm = ReturnType<typeof useConnectionAccess>

/** What the fields show while their page loads. */
export const loadingConnectionAccess: Pick<ConnectionAccessForm, 'draft' | 'choices' | 'change'> = {
  draft: draftOf(),
  choices: undefined,
  change: () => undefined
}
