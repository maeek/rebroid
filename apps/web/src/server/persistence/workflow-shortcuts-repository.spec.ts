import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { deviceShortcutInput, workflowShortcutInput } from '@/server/shortcuts/schemas'
import { getDatabase, resetDatabaseForTests } from './database'
import {
  deleteShortcuts,
  getShortcut,
  listShortcuts,
  saveDeviceShortcut,
  saveShortcut
} from './workflow-shortcuts-repository'
import type { DeviceShortcutInput, WorkflowShortcutInput } from '@/shared/contracts/workflow-shortcut'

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

it('interleaves device and workflow shortcuts, locks their kinds and deletes mixed selections atomically', () => {
  const values: DeviceShortcutInput = {
    kind: 'device',
    name: 'Stockroom phone',
    target: { kind: 'managed', targetDeviceId: 'phone' }
  }
  const workflow = saveShortcut('first', settings, labels)
  const device = saveDeviceShortcut('first', values, 'Phone')
  getDatabase().prepare("UPDATE workflow_shortcuts SET created_at='2025-01-01' WHERE id=?").run(workflow.id)
  resetDatabaseForTests()
  expect(listShortcuts('first', 'all').map(item => item.id)).toEqual([workflow.id, device.id])
  expect(getShortcut('first', device)).toEqual(device)
  expect(device).not.toHaveProperty('automationId')
  expect(device).not.toHaveProperty('workflowName')
  expect(listShortcuts('second', 'all')).toEqual([])
  expect(() => saveShortcut('first', settings, labels, device)).toThrow('changed')
  expect(() => saveDeviceShortcut('first', values, 'Phone', workflow)).toThrow('changed')
  expect(() => saveDeviceShortcut('second', values, 'Phone', device)).toThrow('changed')
  const renamed = saveDeviceShortcut('first', { ...values, name: 'My phone' }, 'Latest phone', device)
  expect(renamed).toMatchObject({ id: device.id, revision: 2, createdAt: device.createdAt, targetName: 'Latest phone' })
  expect(() => deleteShortcuts('first', [workflow, device])).toThrow('changed')
  expect(getShortcut('first', workflow).id).toBe(workflow.id)
  deleteShortcuts('first', [workflow, renamed])
  expect(listShortcuts('first', 'all')).toEqual([])
  expect(deviceShortcutInput.safeParse({ ...values, automationId: 'workflow' }).success).toBe(false)
  expect(
    deviceShortcutInput.safeParse({ ...values, target: { ...values.target, startPolicy: 'start-if-needed' } }).success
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
