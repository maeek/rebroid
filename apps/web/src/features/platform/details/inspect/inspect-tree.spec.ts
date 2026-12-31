import { createTranslator } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import {
  buildInspectTree,
  countInspectValues,
  filterInspectTree,
  hasInspectSecrets,
  maskInspect,
  type InspectNode
} from './inspect-tree'

const inspect = {
  Config: {
    Env: ['PATH=/usr/bin', 'EMPTY='],
    ExposedPorts: { '8000/tcp': {} },
    Cmd: ['node', 'server.js']
  },
  Id: 'sha256:abc',
  RepoDigests: [],
  Mounts: [{ Destination: '/data', RW: true }, { RW: false }],
  Comment: '',
  Size: 42,
  Parent: null
}

const t = createTranslator({ locale: 'en', messages: loadMessages('en'), namespace: 'platformDetails.inspect.tree' })

describe('inspect tree', () => {
  it('marks placeholders as muted and leaves them uncopyable', () => {
    const tree = buildInspectTree(t, inspect)
    expect(tree.find(item => item.key === 'RepoDigests')).toMatchObject({ text: 'None', muted: true })
    expect(tree.find(item => item.key === 'Comment')).toMatchObject({ text: 'Empty', muted: true })
    expect(tree.find(item => item.key === 'Parent')).toMatchObject({ text: 'null', muted: true })
    expect(tree.find(item => item.key === 'Parent')).not.toHaveProperty('copyValue')
    expect(tree.find(item => item.key === 'Size')).toMatchObject({ text: '42', muted: false, copyValue: '42' })
  })

  it('marks secrets by name, by content and after their option', () => {
    const document = {
      Config: {
        Env: ['DB_PASSWORD=hunter2', 'URL=redis://:hunter2@cache', 'TOKEN=(hidden)', 'TZ=UTC'],
        Cmd: ['serve', '--api-key', 'hunter2', '--password=hunter2', '--port', '80']
      },
      NetworkSettings: { SandboxKey: '/var/run/docker/netns/1' }
    }
    const tree = buildInspectTree(t, document)
    const values = (nodes: InspectNode[]): Extract<InspectNode, { kind: 'value' }>[] =>
      nodes.flatMap(item => (item.kind === 'value' ? [item] : values(item.children)))
    expect(values(tree).flatMap(item => (item.secret ? [item.text] : []))).toEqual([
      'hunter2',
      'redis://:hunter2@cache',
      'hunter2',
      '--password=hunter2'
    ])
    expect(values(tree).find(item => item.key === 'TOKEN')).toMatchObject({ withheld: true, secret: false })
    expect(values(tree).find(item => item.key === 'TOKEN')).not.toHaveProperty('copyValue')
    expect(hasInspectSecrets(tree)).toBe(true)
    expect(hasInspectSecrets(buildInspectTree(t, inspect))).toBe(false)

    expect(filterInspectTree(tree, 'hunter2')).toEqual([])
    expect(filterInspectTree(tree, 'hidden', true)).toEqual([])
    expect(countInspectValues(filterInspectTree(tree, 'hunter2', true))).toBe(4)
    expect(countInspectValues(filterInspectTree(tree, 'db_password'))).toBe(1)

    expect(JSON.stringify(maskInspect(document))).not.toContain('hunter2')
    expect(maskInspect(document)).toEqual({
      Config: {
        Env: ['DB_PASSWORD=••••••••', 'URL=redis://:••••••••@cache', 'TOKEN=(hidden)', 'TZ=UTC'],
        Cmd: ['serve', '--api-key', '••••••••', '--password=••••••••', '--port', '80']
      },
      NetworkSettings: { SandboxKey: '/var/run/docker/netns/1' }
    })
    expect(maskInspect(inspect)).toEqual(inspect)
  })
})
