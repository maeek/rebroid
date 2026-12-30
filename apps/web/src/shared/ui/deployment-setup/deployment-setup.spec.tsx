import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { composeSnippet } from '@/shared/model/deployment/compose-parts'
import { DeploymentSetupLinks } from './deployment-setup'

it('shows what to add to the Compose file, how to apply it and the guide', async () => {
  render(
    <DeploymentSetupLinks
      missing
      name='External devices'
      docs='deployment#external-android-devices'
      parts={['external-adb']}
    />
  )
  fireEvent.click(screen.getByRole('button', { name: 'Set up External devices' }))

  const dialog = within(await screen.findByRole('dialog', { name: 'Set up External devices' }))
  expect(dialog.getByRole('group', { name: 'compose.override.yaml' }).textContent).toBe(
    composeSnippet(['external-adb'])
  )
  expect(dialog.getByRole('group', { name: 'Apply the change' })).toHaveTextContent('docker compose up -d')
  expect(dialog.getByRole('button', { name: 'Copy compose.override.yaml' })).toBeVisible()
  expect(dialog.getByRole('link', { name: 'Documentation' })).toHaveAttribute(
    'href',
    'https://github.com/maeek/rebroid/blob/main/docs/deployment.md#external-android-devices'
  )
})

it('has only the guide for a feature that needs nothing in the Compose file', () => {
  render(
    <DeploymentSetupLinks
      name='AI'
      docs='operations#ai-providers'
      parts={[]}
    />
  )
  expect(screen.queryByRole('button')).toBeNull()
  expect(screen.getByRole('link', { name: 'Documentation for AI, on GitHub' })).toHaveAttribute('target', '_blank')
})
