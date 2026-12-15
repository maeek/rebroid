import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ActionResultError, type ActionError } from '@/shared/actions/action-result'
import { renderWithLocale } from '@/test/i18n'
import { useFailureText } from './use-failure-text'

function InlineFailure({ error, fallback }: { error: unknown; fallback?: string }) {
  const failureText = useFailureText()
  return <p role='alert'>{failureText.message(error, fallback)}</p>
}

const actionFailure = (failure: Partial<ActionError>) =>
  new ActionResultError({ code: 'not_found', message: 'Device abc no longer exists.', requestId: 'req-7', ...failure })

describe('failure text', () => {
  it('leads with the kind of failure, then the server message as received and the reference', () => {
    render(<InlineFailure error={actionFailure({})} />)
    expect(screen.getByRole('alert')).toHaveTextContent(
      'It could not be found. Device abc no longer exists. Reference: req-7'
    )
  })

  it('translates the lead line and the reference label but never the server message', () => {
    renderWithLocale(<InlineFailure error={actionFailure({})} />, 'pl')
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Nie znaleziono. Device abc no longer exists. Identyfikator żądania: req-7'
    )
  })

  it('translates a message the web app wrote when the failure names its key', () => {
    const error = actionFailure({
      code: 'validation',
      message: 'Password must be at least 12 characters.',
      messageKey: 'errors.password.tooShort',
      messageValues: { minimum: 12 },
      requestId: 'local'
    })
    renderWithLocale(<InlineFailure error={error} />, 'pl')
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Niektóre wartości są nieprawidłowe. Hasło musi mieć co najmniej 12 znaków.'
    )
  })

  it('shows the English message when the key is unknown to this build', () => {
    const error = actionFailure({
      message: 'Gone.',
      messageKey: 'errors.retired.key' as ActionError['messageKey'],
      requestId: 'local'
    })
    render(<InlineFailure error={error} />)
    expect(screen.getByRole('alert')).toHaveTextContent('It could not be found. Gone.')
  })

  it('says the server could not be reached when the request never got an answer', () => {
    renderWithLocale(<InlineFailure error={new TypeError('Failed to fetch')} />, 'pl')
    expect(screen.getByRole('alert')).toHaveTextContent('Nie udało się połączyć z serwerem.')
  })

  it('keeps a failure without a code as written, and explains a failure without a message', () => {
    const { unmount } = render(<InlineFailure error={new Error('Choose a device first.')} />)
    expect(screen.getByRole('alert')).toHaveTextContent(/^Choose a device first\.$/)
    unmount()

    renderWithLocale(<InlineFailure error={{}} />, 'pl')
    expect(screen.getByRole('alert')).toHaveTextContent('Serwer nie podał szczegółów tego błędu.')
  })

  it('uses the caller fallback when the server hid its message', () => {
    render(
      <InlineFailure
        error={new Error('')}
        fallback='Could not load devices.'
      />
    )
    expect(screen.getByRole('alert')).toHaveTextContent(/^Could not load devices\.$/)
  })
})
