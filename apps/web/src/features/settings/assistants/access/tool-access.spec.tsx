import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import en from '@/i18n/messages/en/settingsAssistants.json'
import pl from '@/i18n/messages/pl/settingsAssistants.json'
import zh from '@/i18n/messages/zh/settingsAssistants.json'
import { saveAccessRulesAction } from '@/server/users/actions/access-rules-actions'
import { saveOwnAssistantLimitsAction } from '@/server/users/actions/own-assistant-limits-actions'
import { actionOk } from '@/shared/actions/action-result'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { defaultAccessRules } from '@/shared/model/settings/access-rules'
import {
  assistantAreas,
  assistantRuleIds,
  rulesOfPreset,
  withAssistantLevel
} from '@/shared/model/settings/assistant-rules'
import { unlimitedOwnAssistants, type OwnAssistantLimits } from '@/shared/model/settings/own-assistant-limits'
import { previewFeature } from '@/shared/testing/preview-features'
import { pageAreas } from './assistant-areas-model'
import { ToolAccess, type AllowedRules } from './tool-access'
import type { FeatureFlagManifest, FeatureFlagState } from '@/shared/contracts/feature-flags'
import type { AssistantToken } from '@/shared/model/settings/assistant-token-check'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/automations/mcp/access',
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('@/server/users/actions/access-rules-actions', () => ({ saveAccessRulesAction: vi.fn() }))
vi.mock('@/server/users/actions/own-assistant-limits-actions', () => ({ saveOwnAssistantLimitsAction: vi.fn() }))

const saved = { ...defaultAccessRules, androidCommands: ['getprop'] }
const tokens: AssistantToken[] = [
  {
    id: 'codex',
    name: 'Codex',
    scopes: ['machines:control', 'virtual-machines:use'],
    expiresAt: Date.UTC(2027, 5, 1),
    owner: {
      name: 'Anna',
      isPlatformAdmin: false,
      usesTokens: true,
      permissions: { 'virtual-machines:view': true, 'virtual-machines:start': true }
    }
  }
]

const off = (feature: FeatureFlagState) => ({ ...feature, enabled: false, effective: false })
const manifestOf = (...features: FeatureFlagState[]) => ({ revision: 3, features }) as FeatureFlagManifest

const show = (manifest: FeatureFlagManifest | null = null) =>
  render(
    <FeatureFlagsProvider manifest={manifest}>
      <ToolAccess
        rules={saved}
        own={null}
        ownTokens={[]}
        tokens={tokens}
      />
    </FeatureFlagsProvider>
  )

const area = (name: string) => within(screen.getByRole('region', { name }))
const open = (name: string) => fireEvent.click(area(name).getByRole('button', { name: new RegExp(`^${name}`) }))
const level = (name: string, option: string) =>
  within(area(name).getByRole('radiogroup', { name: `Access to ${name}` })).getByRole('radio', { name: option })
const preset = (name: string) =>
  within(screen.getByRole('radiogroup', { name: 'Starting point' })).getByRole('radio', { name })
const save = () => fireEvent.click(screen.getByRole('button', { name: /^Save/ }))

const checkToken = async () => {
  const select = screen.getByRole('combobox', { name: 'Check a token' })
  fireEvent.keyDown(select, { key: 'ArrowDown' })
  const option = await screen.findByRole('option', { name: 'Codex · Anna' })
  fireEvent.keyDown(option, { key: 'End' })
  await waitFor(() => expect(option).toHaveFocus())
  fireEvent.keyDown(option, { key: 'Enter' })
  await screen.findByText(/allowed actions work with this token\./)
}

describe('the rules for AI assistants', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(saveAccessRulesAction).mockImplementation(
      ({ assistantRules, scheduleRules: _schedule, webhookRules: _webhook, ...fields }) =>
        Promise.resolve(
          actionOk({ ...saved, ...fields, assistantRules: { ...saved.assistantRules, ...assistantRules } })
        )
    )
  })

  it('starts from a preset, which also sets the shell commands, and saves nothing else', async () => {
    show()
    expect(preset('Manage machines')).toBeChecked()
    fireEvent.click(preset('Everything'))
    expect(level('Docker', 'Full')).toBeChecked()
    expect(level('Shell commands', 'All')).toBeChecked()
    save()
    const opened = assistantAreas.filter(({ id }) => ['docker', 'host', 'admin'].includes(id))
    await waitFor(() =>
      expect(saveAccessRulesAction).toHaveBeenCalledWith({
        assistantRules: Object.fromEntries(opened.flatMap(({ rules }) => rules.map(({ id }) => [id, true]))),
        shell: 'any'
      })
    )
  })

  it('sets an area by its level and then one action, which is neither a level nor a preset', () => {
    show()
    fireEvent.click(level('Virtual machines', 'View'))
    open('Virtual machines')
    const action = (name: string) => area('Virtual machines').getByRole('switch', { name: new RegExp(`^${name}`) })
    expect(action('Start and resume')).not.toBeChecked()
    fireEvent.click(action('Delete machines and their disks'))
    expect(action('Delete machines and their disks')).toHaveAccessibleDescription('Can lose data')
    for (const option of ['Off', 'View', 'Standard', 'Full'])
      expect(level('Virtual machines', option)).not.toBeChecked()
    expect(area('Virtual machines').getByText(/^Custom, 2 of 11 actions/)).toBeVisible()
    expect(preset('Manage machines')).not.toBeChecked()
  })

  it('says which allowed actions work with a token, and why the others do not', async () => {
    show(
      manifestOf(
        off(previewFeature('feature.remote-desktops', 'remote-desktops')),
        previewFeature('feature.virtual-machines', 'libvirt' as never)
      )
    )
    await checkToken()
    open('Virtual machines')
    const action = (name: string) => area('Virtual machines').getByRole('switch', { name })
    expect(action('Start and resume')).toHaveAccessibleDescription('')
    expect(action('Create machines')).toHaveAccessibleDescription('The token lacks the scope virtual-machines:write.')
    expect(action('Take snapshots')).toHaveAccessibleDescription(/^Anna lacks the permission Virtual machines: /)
    expect(area('Virtual machines').getByText('2 of 11 allowed actions work with this token')).toBeVisible()
    expect(area('Shell commands').getByText('The token lacks the scope machines:shell.')).toBeVisible()
    expect(area('Remote desktops').getByText('Feature is off')).toBeVisible()
    expect(level('Remote desktops', 'Off')).toBeEnabled()
  })

  it('finds an action in its area, also a listed command', () => {
    show()
    const search = (value: string) =>
      fireEvent.change(screen.getByRole('searchbox', { name: 'Search actions' }), { target: { value } })
    const regions = () => screen.getAllByRole('region').flatMap(region => region.getAttribute('aria-label') ?? [])
    search('webhooks')
    expect(regions()).toEqual(['Workflows'])
    expect(area('Workflows').getAllByRole('switch')).toHaveLength(1)
    search('getprop')
    expect(regions()).toEqual(['Shell commands'])
    fireEvent.click(area('Shell commands').getByRole('button', { name: /^Shell commands/ }))
    expect(area('Shell commands').queryByText('getprop')).toBeNull()
    search('getpro')
    expect(area('Shell commands').getByText('getprop')).toBeVisible()
    search('nothing like this')
    expect(screen.getByText('No action matches this search.')).toBeVisible()
  })

  describe('a person’s own limits', () => {
    const allowed: AllowedRules = {
      assistantRules: withAssistantLevel(
        assistantAreas.find(({ id }) => id === 'vm')!,
        defaultAccessRules.assistantRules,
        'standard'
      ),
      shell: 'listed'
    }
    const showOwn = (own: OwnAssistantLimits | null = null) =>
      render(
        <FeatureFlagsProvider manifest={null}>
          <ToolAccess
            rules={allowed}
            own={own}
            ownTokens={[]}
            tokens={null}
          />
        </FeatureFlagsProvider>
      )

    it('sends only what the person turned off, and nothing that the administrator did', async () => {
      vi.mocked(saveOwnAssistantLimitsAction).mockImplementation(change =>
        Promise.resolve(
          actionOk({
            ...unlimitedOwnAssistants,
            assistantRules: { ...unlimitedOwnAssistants.assistantRules, ...change.assistantRules }
          })
        )
      )
      showOwn()
      expect(screen.queryByRole('radiogroup', { name: 'Applies to' })).toBeNull()
      expect(preset('Everything allowed')).toBeChecked()
      open('Virtual machines')
      const snapshots = area('Virtual machines').getByRole('switch', { name: 'Take snapshots' })
      fireEvent.click(snapshots)
      expect(screen.getByText(/1 unsaved change/i)).toBeInTheDocument()
      fireEvent.click(snapshots)
      expect(screen.queryByText(/unsaved change/i)).toBeNull()
      fireEvent.click(snapshots)
      save()
      await waitFor(() =>
        expect(saveOwnAssistantLimitsAction).toHaveBeenCalledWith({ assistantRules: { 'vm.snapshot': false } })
      )
      expect(saveAccessRulesAction).not.toHaveBeenCalled()
    })

    it('counts no change where a person comes back to what held, whatever the administrator turned off', () => {
      showOwn()
      fireEvent.click(level('Virtual machines', 'View'))
      expect(screen.getByText(/unsaved changes/i)).toBeInTheDocument()
      fireEvent.click(level('Virtual machines', 'Standard'))
      fireEvent.click(level('Shell commands', 'None'))
      fireEvent.click(level('Shell commands', 'Listed'))
      expect(screen.queryByText(/unsaved change/i)).toBeNull()
    })

    it('blocks what the administrator turned off and says why', () => {
      showOwn()
      expect(level('Virtual machines', 'Standard')).toBeChecked()
      expect(level('Virtual machines', 'Full')).toHaveAttribute('aria-disabled', 'true')
      expect(
        area('Virtual machines').getByRole('radiogroup', { name: 'Access to Virtual machines' })
      ).toHaveAccessibleDescription(/^The administrator allows \d+ of 11 actions$/)
      open('Virtual machines')
      const remove = area('Virtual machines').getByRole('switch', { name: 'Delete machines and their disks' })
      expect(remove).toHaveAttribute('aria-disabled', 'true')
      expect(remove).toHaveAccessibleDescription('Can lose data The administrator turned this off.')
      open('Docker')
      for (const action of area('Docker').getAllByRole('switch')) {
        expect(action).toHaveAttribute('aria-disabled', 'true')
        expect(action).toHaveAccessibleDescription(/The administrator turned off every action here\.$/)
      }
      expect(level('Shell commands', 'All')).toHaveAttribute('aria-disabled', 'true')
      open('Shell commands')
      expect(screen.queryByRole('button', { name: /^Edit commands/ })).toBeNull()
    })

    it('keeps a wider choice than the administrator allows, and turns only what was off on with everything allowed', async () => {
      vi.mocked(saveOwnAssistantLimitsAction).mockResolvedValue(actionOk(null))
      showOwn({ assistantRules: rulesOfPreset('manage'), shell: 'listed' })
      expect(preset('Manage machines')).toBeChecked()
      expect(level('Virtual machines', 'Standard')).toBeChecked()
      fireEvent.click(preset('Everything allowed'))
      save()
      const opened = assistantAreas.filter(({ id }) => ['docker', 'host', 'admin'].includes(id))
      await waitFor(() =>
        expect(saveOwnAssistantLimitsAction).toHaveBeenCalledWith({
          assistantRules: Object.fromEntries(opened.flatMap(({ rules }) => rules.map(({ id }) => [id, true]))),
          shell: 'any'
        })
      )
      await waitFor(() => expect(screen.queryByText(/unsaved change/i)).toBeNull())
    })
  })

  it('keeps the changes for everyone and one’s own apart while an administrator goes between them', async () => {
    show()
    const scope = (name: RegExp) =>
      within(screen.getByRole('radiogroup', { name: 'Applies to' })).getByRole('radio', { name })
    fireEvent.click(level('Docker', 'View'))
    fireEvent.click(scope(/^Only me/))
    expect(screen.queryByRole('button', { name: /^Save/ })).toBeNull()
    expect(scope(/^Everyone/)).toHaveAccessibleName(/unsaved/)
    // What is not saved for everyone does not bound anybody yet.
    expect(level('Docker', 'View')).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(level('Virtual machines', 'Off'))
    fireEvent.click(scope(/^Everyone/))
    expect(level('Docker', 'View')).toBeChecked()
    expect(level('Virtual machines', 'Full')).toBeChecked()
    save()
    await waitFor(() => expect(saveAccessRulesAction).toHaveBeenCalledWith({ assistantRules: { 'docker.read': true } }))
    expect(saveOwnAssistantLimitsAction).not.toHaveBeenCalled()
    fireEvent.click(scope(/^Only me/))
    expect(level('Virtual machines', 'Off')).toBeChecked()
    expect(level('Docker', 'View')).not.toHaveAttribute('aria-disabled', 'true')
  })

  describe('the dialog of a list', () => {
    const openList = () => {
      show()
      open('Shell commands')
      fireEvent.click(screen.getByRole('button', { name: 'Edit commands: On Android devices' }))
      return screen.getByRole('textbox', { name: 'Command' })
    }
    const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } })

    it('saves the list alone, with what is still in the field', async () => {
      const field = openList()
      type(field, 'df')
      fireEvent.keyDown(field, { key: 'Enter' })
      expect(field).toHaveValue('')
      fireEvent.click(screen.getByRole('button', { name: 'Remove getprop' }))
      type(field, 'uptime')
      fireEvent.click(screen.getByRole('button', { name: 'Save commands' }))
      await waitFor(() => expect(saveAccessRulesAction).toHaveBeenLastCalledWith({ androidCommands: ['df', 'uptime'] }))
      await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Command' })).toBeNull())
    })

    it('leaves the other changes of the page unsaved, and takes over what somebody else saved', async () => {
      show()
      vi.mocked(saveAccessRulesAction).mockResolvedValueOnce(
        actionOk({ ...saved, assistantRules: { ...saved.assistantRules, 'vm.delete': false } })
      )
      fireEvent.click(level('Docker', 'View'))
      open('Shell commands')
      fireEvent.click(screen.getByRole('button', { name: 'Edit commands: On Android devices' }))
      fireEvent.click(screen.getByRole('button', { name: 'Save commands' }))
      await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Command' })).toBeNull())
      expect(screen.getByText(/1 unsaved change/i)).toBeInTheDocument()
      expect(level('Docker', 'View')).toBeChecked()
      expect(level('Virtual machines', 'Full')).not.toBeChecked()
      save()
      await waitFor(() =>
        expect(saveAccessRulesAction).toHaveBeenLastCalledWith({ assistantRules: { 'docker.read': true } })
      )
    })

    it('takes several lines at once, or none when one is not a command', () => {
      const field = openList()
      const paste = (text: string) => fireEvent.paste(field, { clipboardData: { getData: () => text } })
      paste('df\nls; reboot')
      expect(field).toHaveValue('ls; reboot')
      expect(screen.queryByRole('button', { name: 'Remove df' })).toBeNull()
      paste('df\nls\n')
      expect(screen.getByRole('button', { name: 'Remove df' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Remove ls' })).toBeInTheDocument()
    })
  })
})

const idsOf = (tree: object, path = ''): string[] =>
  Object.entries(tree).flatMap(([key, value]: [string, unknown]) =>
    typeof value === 'string' ? [path + key] : idsOf(value as object, `${path}${key}.`)
  )

it.each([
  ['English', en],
  ['Polish', pl],
  ['Chinese', zh]
])('has texts in %s for every area and rule, and for nothing else', (_language, messages) => {
  expect(idsOf(messages.rule).toSorted()).toEqual(assistantRuleIds.toSorted())
  expect(Object.keys(messages.area).toSorted()).toEqual(pageAreas.map(({ id }) => id).toSorted())
})
