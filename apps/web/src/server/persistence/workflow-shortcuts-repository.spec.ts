import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { machineShortcutInput, workflowShortcutInput } from '@/server/shortcuts/schemas'
import { getDatabase, resetDatabaseForTests } from './database'
import {
  deleteShortcuts,
  getShortcut,
  listShortcuts,
  saveMachineShortcut,
  saveShortcut
} from './workflow-shortcuts-repository'
import type {
  MachineShortcutInput,
  MachineShortcutTarget,
  WorkflowShortcutInput
} from '@/shared/contracts/workflow-shortcut'

const settings: WorkflowShortcutInput = {
  name: 'Show shop card',
  automationId: 'workflow',
  presentation: 'open-viewer-on-success',
  target: {
    kind: 'managed',
    targetDeviceId: 'selgros',
    startPolicy: 'start-if-needed',
    profile: { binding: 'current' }
  }
}
const labels = { targetName: 'Selgros', workflowName: 'Show shop card' }
let dir: string

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'rebroid-shortcuts-'))
  process.env.WEB_DATABASE_PATH = join(dir, 'web.sqlite')
  const insert = getDatabase().prepare(`INSERT INTO users (id, username, name, disabled, password_change_required,
    session_version, accent_color, password_hash, mfa_recovery_codes_json, created_at, updated_at)
    VALUES (?, ?, 'Test', 0, 0, 1, 'blue', '', '[]', '', '')`)
  for (const owner of ['first', 'second']) insert.run(owner, owner)
})

afterEach(async () => {
  resetDatabaseForTests()
  delete process.env.WEB_DATABASE_PATH
  await rm(dir, { recursive: true, force: true })
})

it('keeps shortcuts private, durable and ordered within the requested inventory', () => {
  const first = saveShortcut('first', settings, labels)
  const phone = saveShortcut('first', { ...settings, target: { kind: 'external', targetDeviceId: 'phone' } }, labels)
  saveShortcut('second', settings, labels)
  resetDatabaseForTests()
  expect(listShortcuts('first', 'managed', 3)).toEqual([first])
  expect(listShortcuts('first', 'external')).toEqual([phone])
  expect(listShortcuts('first', 'all', 1)).toHaveLength(1)
  for (const op of [
    () => getShortcut('second', first),
    () => deleteShortcuts('second', [first]),
    () => saveShortcut('second', settings, labels, first)
  ])
    expect(op).toThrow('changed or was removed')
  const updated = saveShortcut('first', { ...settings, name: 'Checkout' }, labels, first)
  expect(updated).toMatchObject({ id: first.id, createdAt: first.createdAt, revision: 2, name: 'Checkout' })
  expect(() => deleteShortcuts('first', [phone, first])).toThrow('changed or was removed')
  expect(() => saveShortcut('first', settings, labels, first)).toThrow('changed or was removed')
  expect(getShortcut('first', phone)).toEqual(phone)
  deleteShortcuts('first', [phone, updated])
  expect(listShortcuts('first', 'all')).toEqual([])
  getDatabase().prepare('DELETE FROM users WHERE id = ?').run('first')
  expect(listShortcuts('first', 'all')).toEqual([])
  expect(listShortcuts('second', 'all')).toHaveLength(1)
})

it('rejects forged ownership, unknown settings and managed controls on external targets', () => {
  const valid = (overrides: object) => workflowShortcutInput.safeParse({ ...settings, ...overrides }).success
  expect(valid({ ownerUserId: 'second' })).toBe(false)
  expect(valid({ name: '  ' })).toBe(false)
  expect(valid({ name: 'abc\nxyz' })).toBe(false)
  expect(valid({ target: { ...settings.target, kind: 'external' } })).toBe(false)
  expect(valid({ presentation: 'execute-shell' })).toBe(false)
  expect(workflowShortcutInput.parse({ ...settings, name: '  Checkout  ' }).name).toBe('Checkout')
})

it('interleaves machine and workflow shortcuts, locks their kinds and deletes mixed selections atomically', () => {
  const values: MachineShortcutInput = {
    kind: 'device',
    name: 'Stockroom phone',
    target: { kind: 'managed', targetDeviceId: 'phone' }
  }
  const workflow = saveShortcut('first', settings, labels)
  const device = saveMachineShortcut('first', values, 'Phone')
  getDatabase().prepare("UPDATE workflow_shortcuts SET created_at='2025-01-01' WHERE id=?").run(workflow.id)
  resetDatabaseForTests()
  expect(listShortcuts('first', 'all').map(item => item.id)).toEqual([workflow.id, device.id])
  expect(getShortcut('first', device)).toEqual(device)
  expect(device).not.toHaveProperty('automationId')
  expect(device).not.toHaveProperty('workflowName')
  expect(listShortcuts('second', 'all')).toEqual([])
  expect(() => saveShortcut('first', settings, labels, device)).toThrow('changed')
  expect(() => saveMachineShortcut('first', values, 'Phone', workflow)).toThrow('changed')
  expect(() => saveMachineShortcut('second', values, 'Phone', device)).toThrow('changed')
  const renamed = saveMachineShortcut('first', { ...values, name: 'My phone' }, 'Latest phone', device)
  expect(renamed).toMatchObject({ id: device.id, revision: 2, createdAt: device.createdAt, targetName: 'Latest phone' })
  expect(() => deleteShortcuts('first', [workflow, device])).toThrow('changed')
  expect(getShortcut('first', workflow).id).toBe(workflow.id)
  deleteShortcuts('first', [workflow, renamed])
  expect(listShortcuts('first', 'all')).toEqual([])
  expect(machineShortcutInput.safeParse({ ...values, automationId: 'workflow' }).success).toBe(false)
  expect(
    machineShortcutInput.safeParse({ ...values, target: { ...values.target, startPolicy: 'start-if-needed' } }).success
  ).toBe(false)
})

it('keeps virtual machines and containers out of the lists of devices', () => {
  const machine = saveShortcut(
    'first',
    {
      ...settings,
      target: { kind: 'virtual-machine', hostId: 'lab', uuid: 'a0000000-0000-4000-8000-000000000001' }
    },
    labels
  )
  const container = saveShortcut('first', { ...settings, target: { kind: 'container', name: 'web' } }, labels)
  // Both can be saved in one millisecond, and then their random ids decide the order.
  const listed = listShortcuts('first', 'all')
  expect(listed).toHaveLength(2)
  expect(listed).toEqual(expect.arrayContaining([machine, container]))
  expect(getShortcut('first', machine).target).toEqual({
    kind: 'virtual-machine',
    hostId: 'lab',
    uuid: 'a0000000-0000-4000-8000-000000000001'
  })
  expect(listShortcuts('first', 'managed')).toEqual([])
  expect(listShortcuts('first', 'external')).toEqual([])
  const moved = saveShortcut('first', settings, labels, machine)
  expect(listShortcuts('first', 'managed')).toEqual([moved])
  expect(() => saveShortcut('first', settings, labels, machine)).toThrow('changed or was removed')
})

describe('a shortcut that opens a machine', () => {
  const id = 'a0000000-0000-4000-8000-000000000001'
  const targets: MachineShortcutTarget[] = [
    { kind: 'managed', targetDeviceId: 'phone' },
    { kind: 'external', targetDeviceId: 'phone' },
    { kind: 'virtual-machine', hostId: 'lab', uuid: id },
    { kind: 'virtual-machine', hostId: 'attic', uuid: id },
    { kind: 'container-workspace', id },
    { kind: 'remote-desktop', id }
  ]

  it('keeps every kind, and a virtual machine with its host', () => {
    const saved = targets.map(target => saveMachineShortcut('first', { kind: 'device', name: 'Desk', target }, 'Desk'))
    resetDatabaseForTests()
    expect(saved.map(item => getShortcut('first', item).target)).toEqual(targets)
    expect(listShortcuts('first', 'all')).toHaveLength(targets.length)
    expect(listShortcuts('first', 'managed')).toEqual([saved[0]])
    expect(listShortcuts('first', 'external')).toEqual([saved[1]])
  })

  it.each([
    { kind: 'virtual-machine', uuid: id },
    { kind: 'virtual-machine', hostId: 'lab', uuid: 'build-server' },
    { kind: 'container-workspace', id: '../settings' },
    { kind: 'container-workspace', id, hostId: 'lab' },
    { kind: 'remote-desktop', targetDeviceId: id },
    { kind: 'container', name: 'web' }
  ])('refuses the target $kind when it does not say one machine', target => {
    expect(machineShortcutInput.safeParse({ kind: 'device', name: 'Desk', target }).success).toBe(false)
  })
})
