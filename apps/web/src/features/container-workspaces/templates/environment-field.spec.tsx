import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { EnvironmentField } from './environment-field'
import type { WorkspaceVariable } from '@/shared/contracts/container-workspaces'

const Editor = ({ initial }: { initial: WorkspaceVariable[] }) => {
  const [environment, setEnvironment] = useState(initial)
  return (
    <EnvironmentField
      environment={environment}
      onChange={setEnvironment}
    />
  )
}

const value = (number: number) => screen.getByLabelText(`Value of variable ${number}`)

describe('EnvironmentField', () => {
  it('covers values that look like secrets and leaves the others readable', () => {
    render(
      <Editor
        initial={[
          { name: 'LANG', value: 'C' },
          { name: 'API_TOKEN', value: 'swordfish' }
        ]}
      />
    )
    expect(value(1)).toHaveAttribute('type', 'text')
    expect(value(2)).toHaveAttribute('type', 'password')

    fireEvent.click(screen.getByRole('button', { name: 'Show API_TOKEN' }))
    expect(value(2)).toHaveAttribute('type', 'text')
  })

  it('keeps the next secret covered when the one that shows is removed', () => {
    render(
      <Editor
        initial={[
          { name: 'API_TOKEN', value: 'swordfish' },
          { name: 'DB_PASSWORD', value: 'marlin' }
        ]}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Show API_TOKEN' }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove variable 1' }))
    expect(value(1)).toHaveValue('marlin')
    expect(value(1)).toHaveAttribute('type', 'password')
  })

  it('shows all of them with one switch, and only where there is one', () => {
    render(<Editor initial={[{ name: 'LANG', value: 'C' }]} />)
    expect(screen.queryByRole('switch')).toBeNull()

    fireEvent.change(screen.getByLabelText('Name of variable 1'), { target: { value: 'API_TOKEN' } })
    fireEvent.click(screen.getByRole('switch', { name: 'Show secrets' }))
    expect(value(1)).toHaveAttribute('type', 'text')
  })
})
