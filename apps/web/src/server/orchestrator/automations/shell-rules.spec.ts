import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readAccessRules } from '@/server/persistence/access-rules-repository'
import { readOwnAssistantLimits } from '@/server/persistence/own-assistant-limits-repository'
import { defaultAccessRules, type AccessRules } from '@/shared/model/settings/access-rules'
import { unlimitedOwnAssistants } from '@/shared/model/settings/own-assistant-limits'
import { assertShellRules, mayUseShellStep } from './shell-rules'
import type { ApiTokenScope } from '@/shared/contracts/api-token'

vi.mock('@/server/persistence/access-rules-repository', () => ({ readAccessRules: vi.fn() }))
vi.mock('@/server/persistence/own-assistant-limits-repository', () => ({ readOwnAssistantLimits: vi.fn() }))

const adb = (command: unknown) => ({ uses: 'android.adbShell', with: { command } })
const exec = (command: unknown) => ({ uses: 'container.exec', with: { command } })
const agent = { uses: 'ai.run', with: { rawShellPolicy: 'allowlisted' } }

const rules = (changed: Partial<AccessRules>) =>
  vi.mocked(readAccessRules).mockReturnValue({ ...defaultAccessRules, ...changed })
const ownShell = (shell: AccessRules['shell']) =>
  vi.mocked(readOwnAssistantLimits).mockReturnValue({ ...unlimitedOwnAssistants, shell })
const withScopes = (...scopes: ApiTokenScope[]) => ({ ownerUserId: 'owner', scopes })
const assistant = withScopes('runs:start', 'machines:control', 'machines:shell')
const check = (step: Parameters<typeof assertShellRules>[1]) => () => assertShellRules(assistant, step)

beforeEach(() => {
  rules({})
  vi.mocked(readOwnAssistantLimits).mockReturnValue(null)
})

describe('the rules for shell commands of AI assistants', () => {
  it('leaves people and tokens that do not control machines alone', () => {
    rules({ shell: 'off' })
    for (const subject of [{ ownerUserId: 'owner' }, withScopes(), withScopes('runs:start')])
      expect(() => assertShellRules(subject, adb('reboot'))).not.toThrow()
  })

  it('needs a scope of its own for any shell command, and none for other steps', () => {
    rules({ shell: 'any' })
    for (const step of [adb('ls'), exec(['ls']), agent])
      expect(() => assertShellRules(withScopes('machines:control'), step)).toThrow(
        'This token needs the scope machines:shell.'
      )
    for (const step of [
      { uses: 'screen.tap', with: {} },
      { uses: 'ai.run', with: { rawShellPolicy: 'deny' } }
    ])
      expect(() => assertShellRules(withScopes('machines:control'), step)).not.toThrow()
  })

  it('allows what is listed, for each kind of machine by itself', () => {
    rules({ androidCommands: ['getprop'], containerCommands: ['df'] })
    expect(check(adb('getprop ro.product.model'))).not.toThrow()
    expect(check(exec(['df', '-h']))).not.toThrow()
    expect(check(agent)).not.toThrow()
    for (const step of [adb('df'), adb('getprop; reboot'), adb(undefined), exec(['getprop']), exec('df'), exec([1])])
      expect(check(step)).toThrow('not on the administrator’s list')
  })

  it('allows everything or nothing when the administrator says so', () => {
    rules({ shell: 'any' })
    expect(check(adb('reboot && ls'))).not.toThrow()
    rules({ shell: 'off' })
    for (const step of [adb('ls'), exec(['ls']), agent]) expect(check(step)).toThrow('turned shell commands off')
  })

  it('takes the tighter of the administrator’s rule and that of the person', () => {
    rules({ shell: 'any' })
    ownShell('listed')
    expect(check(adb('getprop'))).not.toThrow()
    expect(check(adb('reboot'))).toThrow('Your own limits allow only listed commands.')
    ownShell('off')
    expect(check(adb('getprop'))).toThrow('Your own limits turn shell commands off')
    expect(mayUseShellStep(assistant, 'android.adbShell')).toBe(false)
    rules({ shell: 'listed' })
    ownShell('any')
    expect(check(adb('reboot'))).toThrow('Administrators change the list')
  })
})
