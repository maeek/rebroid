import { beforeEach, describe, expect, it } from 'vitest'
import { previewRunEvent } from '@/shared/testing/automation-preview'
import { buildTimelineItems } from './ai-agent-chat-event-utils'
import type { AutomationRunEvent } from '@/shared/contracts/automation'

let eventSequence = 0

const event = (type: string, override: Partial<AutomationRunEvent> = {}): AutomationRunEvent =>
  previewRunEvent({
    id: `event-${eventSequence++}`,
    runId: 'run',
    ownerUserId: 'owner',
    sequence: 0,
    type: type as AutomationRunEvent['type'],
    message: type,
    createdAt: '2020-01-01T00:00:00.000Z',
    ...override
  })

describe('buildTimelineItems', () => {
  beforeEach(() => {
    eventSequence = 0
  })

  it('gives a tool of an earlier conversation the name its step has now', () => {
    const events = [event('ai.tool.started', { data: { uses: 'android.tapNormalized' } })]
    expect(buildTimelineItems(events)).toMatchObject([{ type: 'tool', name: 'screen.tap' }])
  })

  it('coalesces matching ai tool events into a single tool item', () => {
    const events: AutomationRunEvent[] = [
      event('ai.tool.arguments', {
        id: 'a1',
        data: { uses: 'tool.one', arguments: { count: 1 } }
      }),
      event('ai.tool.completed', {
        id: 'a2',
        data: { uses: 'tool.one', output: { result: 'ok' } }
      }),
      event('ai.message.completed', { id: 'a3', message: 'done' })
    ]

    const timeline = buildTimelineItems(events)

    expect(timeline).toHaveLength(2)
    expect(timeline[0]).toMatchObject({
      type: 'tool',
      name: 'tool.one',
      status: 'used'
    })
    expect(timeline[0]).toHaveProperty('arguments.0.key', 'count')
    expect(timeline[1]).toMatchObject({
      type: 'event',
      event: {
        id: 'a3',
        type: 'ai.message.completed'
      }
    })
  })

  it('flushes a tool when a new one starts', () => {
    const events: AutomationRunEvent[] = [
      event('ai.tool.arguments', {
        id: 'a1',
        data: { uses: 'tool.one', arguments: { count: 1 } }
      }),
      event('ai.tool.arguments', {
        id: 'a2',
        data: { uses: 'tool.two', arguments: { size: 2 } }
      }),
      event('ai.tool.completed', {
        id: 'a3',
        data: { uses: 'tool.two', output: { ok: true } }
      })
    ]

    const timeline = buildTimelineItems(events)

    expect(timeline).toHaveLength(2)
    expect(timeline[0]).toMatchObject({
      type: 'tool',
      name: 'tool.one',
      status: 'using'
    })
    expect(timeline[1]).toMatchObject({
      type: 'tool',
      name: 'tool.two',
      status: 'used'
    })
  })

  it('keeps stdout/stderr rows as preformatted text', () => {
    const events: AutomationRunEvent[] = [
      event('ai.tool.arguments', {
        id: 'a1',
        data: {
          uses: 'android.adbShell',
          arguments: {
            command: 'echo hello'
          }
        }
      }),
      event('ai.tool.completed', {
        id: 'a2',
        data: {
          uses: 'android.adbShell',
          output: {
            stdout: 'line1\nline2\nline3',
            stderr: ''
          }
        }
      })
    ]

    const timeline = buildTimelineItems(events)
    const toolOutput = timeline[0]

    if (toolOutput.type !== 'tool') {
      throw new Error('Expected tool timeline item')
    }

    expect(toolOutput.output).toHaveLength(2)
    expect(toolOutput.output[0]).toMatchObject({
      key: 'stdout',
      format: 'pre'
    })
    expect(toolOutput.output[1]).toMatchObject({
      key: 'stderr',
      format: 'pre'
    })
  })
})
