import { expect, it } from 'vitest'
import { accessOfAccount, missingForRule, missingForShell, type AssistantAccount } from './assistant-account'

const account = (permissions: AssistantAccount['permissions'] = {}): AssistantAccount => ({
  isPlatformAdmin: false,
  permissions
})
const administrator: AssistantAccount = { isPlatformAdmin: true, permissions: {} }

it('names what the account lacks', () => {
  expect(missingForRule('vm.stop', account())).toEqual({
    state: 'permissions',
    permissions: ['virtual-machines:stop', 'virtual-machines:restart'],
    oneOf: true
  })
  expect(missingForRule('vm.stop', account({ 'virtual-machines:stop': true }))).toBeUndefined()
  expect(missingForRule('vm.stop', administrator)).toBeUndefined()
  expect(missingForRule('docker.read', account())).toEqual({ state: 'administrator' })
  // A permission that only the single actions ask for.
  expect(missingForRule('apk.review', account({ 'apks:review': true }))).toMatchObject({ permissions: ['apks:block'] })
})

it('gives an account as much as it can do itself', () => {
  expect(accessOfAccount(administrator)).toMatchObject({ shell: 'any', assistantRules: { 'docker.remove': true } })
  const viewer = accessOfAccount(account({ 'applications:view-logs': true }))
  expect(viewer.shell).toBe('off')
  expect(viewer.assistantRules).toMatchObject({ 'android.readLog': true, 'android.power': false, 'vm.read': false })
  expect(missingForShell(account({ 'automations:run-adb-shell': true }))).toBeUndefined()
})
