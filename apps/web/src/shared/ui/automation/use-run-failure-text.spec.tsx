import {
  deviceBusy,
  commandExitMessage,
  runFailureReasons,
  runFailures,
  stepRefusedMessage
} from '@rebroid/core/automation/run-failures'
import { screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import en from '@/i18n/messages/en/sharedUi.json'
import pl from '@/i18n/messages/pl/sharedUi.json'
import zh from '@/i18n/messages/zh/sharedUi.json'
import { renderWithLocale } from '@/test/i18n'
import { useRunFailureText } from './use-run-failure-text'

const Failure = ({ error }: { error: string }) => <p>{useRunFailureText()(error, null)}</p>

it('has words for every reason in every language', () => {
  for (const { runFailure } of [en, pl, zh])
    for (const reason of runFailureReasons) expect(runFailure.reason).toContain(` ${reason} {`)
})

it.each([
  [runFailures.hostAway, 'Host maszyny wirtualnej nie był połączony.'],
  [runFailures.containerPaused, 'Kontener jest wstrzymany.'],
  [deviceBusy('phone'), 'Na urządzeniu trwało inne uruchomienie.'],
  [commandExitMessage(1_137), 'Polecenie zakończyło się kodem wyjścia 1137.'],
  [
    stepRefusedMessage({ uses: 'android.deleteFile', permission: 'applications:manage-files' }),
    /^Twoje konto nie może wykonać kroku „(?!android).+”\. Brakuje uprawnienia „Urządzenia.*: (?!applications).+”\.$/
  ],
  ['Something else failed.', 'Something else failed.']
])('says what a run keeps in the active language: %s', (error, text) => {
  renderWithLocale(<Failure error={error} />, 'pl')
  expect(screen.getByText(text)).toBeVisible()
})
