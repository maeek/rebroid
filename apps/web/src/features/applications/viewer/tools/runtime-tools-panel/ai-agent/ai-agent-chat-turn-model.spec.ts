import { describe, expect, it } from 'vitest'
import { chatTurnStatusIsWorking } from './ai-agent-chat-turn-model'

describe('chatTurnStatusIsWorking', () => {
  it.each([
    ['starting', true],
    ['running', true],
    ['canceling', true],
    ['waiting-for-history', false],
    ['queued', false],
    ['success', false],
    ['failed', false],
    ['canceled', false],
    ['blocked', false],
    ['completed', false]
  ] as const)('treats %s as working: %s', (status, expected) => {
    expect(chatTurnStatusIsWorking(status)).toBe(expected)
  })
})
