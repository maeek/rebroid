import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readAccessRules } from '@/server/persistence/access-rules-repository'
import { readLimitsOfAssistant } from '@/server/persistence/assistants-repository'
import { defaultAccessRules, type AccessRules } from '@/shared/model/settings/access-rules'
import { fullAssistantAccess } from '@/shared/model/settings/assistant-access'
import { assertShellRules, mayUseShellStep } from './shell-rules'

vi.mock('@/server/persistence/access-rules-repository', () => ({ readAccessRules: vi.fn() }))
vi.mock('@/server/persistence/assistants-repository', () => ({ readLimitsOfAssistant: vi.fn() }))

const adb = (command: unknown) => ({ uses: 'android.adbShell', with: { command } })
const exec = (command: unknown) => ({ uses: 'container.exec', with: { command } })
const agent = { uses: 'ai.run', with: { rawShellPolicy: 'allowlisted' } }

const rules = (changed: Partial<AccessRules>) =>
  vi.mocked(readAccessRules).mockReturnValue({ ...defaultAccessRules, ...changed })
const ownShell = (shell: AccessRules['shell']) =>
  vi.mocked(readLimitsOfAssistant).mockReturnValue({ name: 'Claude', access: { ...fullAssistantAccess, shell } })
const assistant = { ownerUserId: 'owner', assistant: 'claude' }
const check = (step: Parameters<typeof assertShellRules>[1]) => () => assertShellRules(assistant, step)

beforeEach(() => {
  rules({})
  vi.mocked(readLimitsOfAssistant).mockReturnValue({ name: 'Claude', access: null })
})

describe('the rules for shell commands of AI assistants', () => {
  it('leaves people and the tokens of scripts alone', () => {
    rules({ shell: 'off' })
    for (const subject of [{ ownerUserId: 'owner' }, { ownerUserId: 'owner', tokenId: 'script', scopes: [] }])
      expect(() => assertShellRules(subject, adb('reboot'))).not.toThrow()
  })

  it('asks nothing of steps without a shell', () => {
    rules({ shell: 'off' })
    for (const step of [
      { uses: 'screen.tap', with: {} },
      { uses: 'ai.run', with: { rawShellPolicy: 'deny' } }
    ])
      expect(check(step)).not.toThrow()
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
    expect(check(adb('reboot'))).toThrow('The assistant “Claude” may run only listed commands.')
    ownShell('off')
    expect(check(adb('getprop'))).toThrow(/The assistant “Claude”.*shell commands/)
    expect(mayUseShellStep(assistant, 'android.adbShell')).toBe(false)
    rules({ shell: 'listed' })
    ownShell('any')
    expect(check(adb('reboot'))).toThrow('Administrators change this')
  })
})
