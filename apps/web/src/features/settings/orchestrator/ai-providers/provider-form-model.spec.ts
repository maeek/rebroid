import { describe, expect, it } from 'vitest'
import {
  createProviderModelRows,
  createProviderDraft,
  normalizeProviderForm,
  setDefaultProviderModelAt,
  updateProviderModelAt,
  type ProviderFormState
} from './provider-form-model'

const provider: ProviderFormState = {
  id: ' local ',
  label: ' ',
  kind: 'ollama',
  protocol: 'openai-chat-completions',
  serverFlavor: 'auto',
  baseUrl: 'http://localhost:11434///',
  apiKey: ' secret ',
  enabled: true,
  models: [
    {
      id: ' qwen ',
      label: ' ',
      roles: ['planner'],
      settings: {},
      enabled: true,
      defaultFor: ['planner']
    }
  ]
}

describe('AI provider form model', () => {
  it('starts OpenAI with an available planning preset and generates unused provider IDs', () => {
    expect(createProviderDraft('openai', ['openai', 'openai-2'])).toMatchObject({
      id: 'openai-3',
      kind: 'openai',
      label: 'OpenAI',
      enabled: true,
      models: [{ id: 'gpt-5.6-luna', defaultFor: ['controller', 'planner'], enabled: true }]
    })
    expect(createProviderDraft('ollama')).toMatchObject({
      protocol: 'ollama-native-chat',
      baseUrl: 'http://localhost:11434',
      models: []
    })
  })

  it('creates stable rows and keeps one selected default per role', () => {
    const normalized = normalizeProviderForm(provider).models[0]
    expect(createProviderModelRows([normalized])[0].rowId).toBe('0:qwen')

    const models = [normalized, { ...normalized, id: 'other', defaultFor: [] }]
    expect(updateProviderModelAt(models, 1, { defaultFor: ['planner'] }).map(model => model.defaultFor)).toEqual([
      [],
      ['planner']
    ])
    expect(setDefaultProviderModelAt(models, 1, 'planner').map(model => model.defaultFor)).toEqual([[], ['planner']])
  })
})
