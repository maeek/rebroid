import { createTranslator } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import { buildInspectTree, countInspectValues, filterInspectTree, inspectGroups } from './inspect-tree'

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
  it('lists plain values before groups and describes each group', () => {
    const tree = buildInspectTree(t, inspect)
    expect(tree.map(item => [item.kind, item.key])).toEqual([
      ['value', 'Id'],
      ['value', 'RepoDigests'],
      ['value', 'Comment'],
      ['value', 'Size'],
      ['value', 'Parent'],
      ['group', 'Config'],
      ['group', 'Mounts']
    ])
    expect(tree.find(item => item.key === 'Config')).toMatchObject({ summary: '3 fields' })
    expect(tree.find(item => item.key === 'Mounts')).toMatchObject({ summary: '2 items' })
  })

  it('marks placeholders as muted and leaves them uncopyable', () => {
    const tree = buildInspectTree(t, inspect)
    expect(tree.find(item => item.key === 'RepoDigests')).toMatchObject({ text: 'None', muted: true })
    expect(tree.find(item => item.key === 'Comment')).toMatchObject({ text: 'Empty', muted: true })
    expect(tree.find(item => item.key === 'Parent')).toMatchObject({ text: 'null', muted: true })
    expect(tree.find(item => item.key === 'Parent')).not.toHaveProperty('copyValue')
    expect(tree.find(item => item.key === 'Size')).toMatchObject({ text: '42', muted: false, copyValue: '42' })
  })

  it('reads env lists as keys and values and names list items', () => {
    const [config, mounts] = buildInspectTree(t, inspect).filter(item => item.kind === 'group')
    if (config?.kind !== 'group' || mounts?.kind !== 'group') throw new Error('Expected groups')
    const env = config.children.find(item => item.key === 'Env')
    expect(env?.kind === 'group' && env.children.map(item => [item.key, item.kind === 'value' && item.text])).toEqual([
      ['PATH', '/usr/bin'],
      ['EMPTY', 'Empty']
    ])
    const cmd = config.children.find(item => item.key === 'Cmd')
    expect(cmd?.kind === 'group' && cmd.children.map(item => item.key)).toEqual(['0', '1'])
    expect(mounts.children.map(item => item.key)).toEqual(['/data', 'Item 2'])
  })

  it('keeps matches by key or value along with the groups leading to them', () => {
    const tree = buildInspectTree(t, inspect)
    const byValue = filterInspectTree(tree, 'USR/BIN')
    expect(byValue.map(item => item.key)).toEqual(['Config'])
    expect(countInspectValues(byValue)).toBe(1)
    expect(countInspectValues(filterInspectTree(tree, 'config'))).toBe(5)
    expect(filterInspectTree(tree, 'missing')).toEqual([])
    expect(filterInspectTree(tree, '  ')).toBe(tree)
  })

  it('lists every group with its depth', () => {
    expect(inspectGroups(buildInspectTree(t, inspect)).map(group => [group.path, group.depth])).toEqual([
      ['$.Config', 0],
      ['$.Config.Env', 1],
      ['$.Config.ExposedPorts', 1],
      ['$.Config.Cmd', 1],
      ['$.Mounts', 0],
      ['$.Mounts[0]', 1],
      ['$.Mounts[1]', 1]
    ])
  })
})
