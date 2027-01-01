import { describe, expect, it } from 'vitest'
import { assistantRuleIds, rulesOfPreset } from './assistant-rules'
import {
  checkAssistantRule,
  checkAssistantShell,
  summarizeTokenChecks,
  type AssistantToken
} from './assistant-token-check'

const allOn = () => false
const token = (change: Partial<AssistantToken> = {}, owner: Partial<AssistantToken['owner']> = {}): AssistantToken => ({
  id: 'token',
  name: 'Claude Code',
  scopes: ['machines:control'],
  expiresAt: 0,
  ...change,
  owner: { name: 'Anna', isPlatformAdmin: false, permissions: {}, usesTokens: true, ...owner }
})

describe('what a token can do of what is allowed', () => {
  it('names the scope first, then what the owner lacks', () => {
    expect(checkAssistantRule('vm.stop', token(), allOn)).toEqual({ state: 'token', scope: 'virtual-machines:use' })
    const scoped = { scopes: ['machines:control', 'virtual-machines:use'] as const }
    expect(checkAssistantRule('vm.stop', token(scoped), allOn)).toEqual({
      state: 'owner',
      permissions: ['virtual-machines:stop', 'virtual-machines:restart'],
      oneOf: true
    })
    const stop = { permissions: { 'virtual-machines:stop': true } }
    expect(checkAssistantRule('vm.stop', token(scoped, stop), allOn)).toEqual({ state: 'works' })
    expect(checkAssistantRule('vm.stop', token(scoped, { isPlatformAdmin: true }), allOn)).toEqual({ state: 'works' })
  })

  it('needs an administrator for Docker, and either of two scopes to look at it', () => {
    const scopes = ['machines:control', 'containers:use'] as const
    expect(checkAssistantRule('docker.read', token({ scopes }), allOn)).toEqual({ state: 'administrator' })
    expect(checkAssistantRule('docker.read', token({ scopes }, { isPlatformAdmin: true }), allOn).state).toBe('works')
    expect(checkAssistantRule('docker.write', token({ scopes }, { isPlatformAdmin: true }), allOn).state).toBe('token')
  })

  it('works for nobody while the feature is off or the account cannot use tokens', () => {
    const off = (key: string) => key === 'feature.android'
    expect(checkAssistantRule('android.read', token(), off).state).toBe('feature')
    expect(checkAssistantRule('screen.see', token(), off).state).toBe('owner')
    expect(checkAssistantRule('screen.see', token({}, { usesTokens: false }), allOn).state).toBe('account')
  })

  it('has shell commands only with the scope and the permission', () => {
    const scopes = ['machines:control', 'machines:shell'] as const
    expect(checkAssistantShell(token()).state).toBe('token')
    expect(checkAssistantShell(token({ scopes })).state).toBe('owner')
    expect(checkAssistantShell(token({ scopes }, { permissions: { 'automations:run-adb-shell': true } })).state).toBe(
      'works'
    )
  })

  it('counts only what the rules allow', () => {
    const rules = rulesOfPreset('look')
    const scoped = token(
      { scopes: ['machines:control', 'apks:read'] },
      { permissions: { 'applications:view-logs': true } }
    )
    expect(summarizeTokenChecks(assistantRuleIds, rules, id => checkAssistantRule(id, scoped, allOn))).toEqual({
      allowed: 10,
      works: 3,
      token: 4,
      owner: 3,
      feature: 0
    })
  })
})
