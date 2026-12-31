import { describe, expect, it } from 'vitest'
import { conversationBeforeTurn } from './ai-agent-conversation'

describe('AI agent conversation', () => {
  it('omits queued prompts from conversation history', () => {
    const turns = [
      { id: 'done', status: 'success', prompt: 'Open settings', events: [] },
      { id: 'queued', status: 'queued', prompt: 'Change brightness', events: [] }
    ] as const

    expect(conversationBeforeTurn('suggestions', turns)).toEqual([{ role: 'user', content: 'Open settings' }])
  })
})
