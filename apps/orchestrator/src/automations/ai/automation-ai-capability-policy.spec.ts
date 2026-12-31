import { describe, it, expect } from 'vitest';
import type { AutomationCommand } from '@rebroid/core/contracts/automations';
import {
  aiCapabilities,
  aiCapabilityEffect,
  isRoutedAiCapability,
} from '@rebroid/core/automation/ai-run';
import {
  routeCapabilities,
  validatedEscalationCommand,
  withheldCapabilities,
  withheldPrompt,
} from './automation-ai-capability-policy';

const command = (
  uses: string,
  overrides: Partial<AutomationCommand> = {},
): AutomationCommand => ({
  uses,
  label: uses,
  description: '',
  requiredPermissions: [],
  administratorOnly: false,
  needs: ['android'],
  inputSchema: {},
  outputs: [],
  editor: { inputDefaults: {}, inputFieldOrder: [], yamlSnippetFields: [] },
  ...overrides,
});

const route = (
  uses: string[],
  goal: string,
  capabilities?: string[],
): string[] =>
  routeCapabilities({
    commands: uses.map((value) => command(value)),
    goal,
    input: capabilities ? { capabilities } : {},
  }).map(({ uses: value }) => value);

const defaultTools = [
  'vision.locate',
  'vision.observe',
  'android.listPackages',
  'android.getSetting',
];
const optionalTools = aiCapabilities.filter(
  (uses) => isRoutedAiCapability(uses) && !defaultTools.includes(uses),
);

describe('routeCapabilities', () => {
  it('treats an absolute path in the goal as file context', () => {
    const uses = ['android.fileExists', 'android.listFiles'];
    expect(
      route(uses, 'Check that "/data/local/tmp/a.txt" exists', uses),
    ).toEqual(['android.fileExists']);
    expect(route(uses, 'Check that it exists', uses)).toEqual([]);
  });

  it('covers every tool that deletes files or changes the network', () => {
    const goal = 'Open the app, find the text on the screen';
    const dangerous = aiCapabilities.filter((uses) =>
      ['files', 'network'].includes(aiCapabilityEffect(uses) ?? ''),
    );
    for (const uses of dangerous)
      expect(route([uses], goal, [uses])).toEqual([]);
  });

  it('falls back to the defaults when the matching capability is denied', () => {
    expect(
      route(
        [
          'android.rotateDisplay',
          'clipboard.read',
          'vision.observe',
          'android.getSetting',
        ],
        'Rotate the device',
      ),
    ).toEqual(['vision.observe', 'android.getSetting']);
  });

  it('ignores commands that are not routed AI capabilities', () => {
    expect(
      route(['screen.tap', 'flow.stop', 'android.adbShell'], 'Tap the button', [
        'screen.tap',
        'flow.stop',
        'android.adbShell',
      ]),
    ).toEqual([]);
  });
});

describe('withheldCapabilities', () => {
  const withheld = (goal: string, capabilities?: string[]) => {
    const request = {
      commands: [...optionalTools, ...defaultTools].map((uses) =>
        command(uses),
      ),
      goal,
      input: capabilities ? { capabilities } : {},
    };
    return withheldCapabilities(request, routeCapabilities(request));
  };

  it('does not call a tool unclear when a goal asks for many', () => {
    const goal =
      'Open the app, find the export file, read it, save a copy to the folder, then delete the file';
    const { unclear } = withheld(goal, [...optionalTools, ...defaultTools]);
    expect(unclear).not.toContain('android.pushFile');
    expect(unclear).not.toContain('android.deleteFile');
  });

  it('names a tool the goal asks for but the step does not allow', () => {
    expect(withheld('Read the clipboard')).toEqual({
      unclear: [],
      notAllowed: ['clipboard.read'],
    });
  });

  it('tells the agent the reason, and nothing when no tool is missing', () => {
    expect(withheldPrompt(withheld('Open the app'))).toBe('');
    expect(
      withheldPrompt({
        unclear: ['android.network.resetPolicy'],
        notAllowed: ['clipboard.read'],
      }),
    ).toBe(
      [
        'Capabilities that this run does not offer and that cannot be invoked:',
        '- The goal does not clearly ask for: android.network.resetPolicy',
        '- The step does not allow: clipboard.read',
        'If the goal cannot be reached without one of them, finish blocked and name it.',
      ].join('\n'),
    );
  });
});

describe('validatedEscalationCommand', () => {
  it.each([
    [
      'settings',
      ['get', 'global', 'airplane_mode_on'],
      'settings get global airplane_mode_on',
    ],
    ['getprop', [], 'getprop'],
    ['getprop', ['ro.build.version.sdk'], 'getprop ro.build.version.sdk'],
    ['dumpsys', ['battery'], 'dumpsys battery'],
  ])('allows the read-only command %s %j', (program, args, expected) => {
    expect(validatedEscalationCommand(program, args)).toBe(expected);
  });

  it.each([
    ['settings', ['put', 'global', 'airplane_mode_on', '1']],
    ['settings', ['get', 'global']],
    ['getprop', ['a', 'b']],
    ['dumpsys', []],
    ['dumpsys', ['battery', 'set']],
    ['pm', ['list', 'packages']],
    ['getprop', ['ro.secure;reboot']],
    ['getprop', ['$(id)']],
    ['getprop', ['two words']],
    ['dumpsys battery', []],
  ])('rejects %s %j', (program, args) => {
    expect(validatedEscalationCommand(program, args)).toBeNull();
  });
});
