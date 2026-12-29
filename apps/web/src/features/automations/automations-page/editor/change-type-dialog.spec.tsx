import { fireEvent, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { renderWithLocale } from '@/test/i18n'
import { ChangeTypeDialog } from './change-type-dialog'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

const none = { device: 0, 'virtual-machine': 0, 'container-workspace': 0, container: 0 }

const choose = (locale: 'en' | 'pl', current: WorkflowMachineType, option: RegExp) => {
  renderWithLocale(
    <ChangeTypeDialog
      current={current}
      types={['android', 'virtual-machine', 'container-workspace', 'docker']}
      unsupportedOn={() => []}
      starts={{ schedules: none, listeners: { ...none, device: 2, 'virtual-machine': 1 } }}
      onChange={() => undefined}
      returnFocus={() => null}
      onClose={() => undefined}
    />,
    locale
  )
  fireEvent.click(screen.getByRole('radio', { name: option }))
}

it('counts the listeners on machines of another type', () => {
  choose('en', 'docker', /^Virtual machine/)
  expect(screen.getByText('2 webhook listeners do not run until they have a virtual machine.')).toBeVisible()
  fireEvent.click(screen.getByRole('radio', { name: /^Android/ }))
  expect(screen.getByText('1 webhook listener does not run until it has a device.')).toBeVisible()
})

it('counts them for a workflow on an app or desktop', () => {
  choose('en', 'docker', /^App or desktop/)
  expect(screen.getByText('3 webhook listeners do not run until they have an app or desktop.')).toBeVisible()
})

it('stops every listener of a workflow for containers', () => {
  choose('en', 'android', /^Docker/)
  expect(
    screen.getByText(
      '3 webhook listeners stop running this workflow. Webhooks do not start workflows for Docker containers.'
    )
  ).toBeVisible()
})

it('has the Polish plural forms', () => {
  choose('pl', 'docker', /^Maszyna wirtualna/)
  expect(
    screen.getByText('2 odbiorniki webhooków nie zadziałają, dopóki nie otrzymają maszyny wirtualnej.')
  ).toBeVisible()
})
