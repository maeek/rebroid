import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderWithLocale } from '@/test/i18n'
import { AiModelPickerReadonlyChip, AiModelPickerTrigger } from './ai-model-picker-parts'

const provider = { id: 'p', label: 'Local', kind: 'openai-compatible', models: [] } as unknown as Parameters<
  typeof AiModelPickerReadonlyChip
>[0]['selectedProvider']

describe('AI model picker parts', () => {
  it('says when no model is chosen', () => {
    render(<AiModelPickerTrigger />)
    expect(screen.getByRole('button', { name: 'Agent settings: No model' })).toBeVisible()
  })

  it('names a missing model and the provider kind in the active language', () => {
    renderWithLocale(<AiModelPickerTrigger />, 'pl')
    expect(screen.getByRole('button', { name: 'Ustawienia agenta: Brak modelu' })).toBeVisible()

    renderWithLocale(<AiModelPickerReadonlyChip selectedProvider={provider} />, 'pl')
    expect(screen.getByText('Zgodny z OpenAI')).toBeVisible()
  })
})
