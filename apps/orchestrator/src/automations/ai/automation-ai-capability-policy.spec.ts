import { describe, it, expect } from 'vitest';
import type { AutomationCommand } from '@rebroid/core/contracts/automations';
import {
  aiCapabilities,
  aiCapabilityEffect,
  isRoutedAiCapability,
} from '@rebroid/core/automation/ai-run';
import {
  capabilityPrompt,
  commandAllowedForRun,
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

describe('commandAllowedForRun', () => {
  it('allows only default capabilities when the run grants none explicitly', () => {
    expect(commandAllowedForRun({}, 'vision.observe')).toBe(true);
    expect(commandAllowedForRun({}, 'screen.tap')).toBe(true);
    expect(commandAllowedForRun({}, 'android.rotateDisplay')).toBe(false);
    expect(commandAllowedForRun({}, 'clipboard.read')).toBe(false);
  });

  it('honours an explicit grant list, including an empty one', () => {
    const input = { capabilities: ['android.rotateDisplay'] };
    expect(commandAllowedForRun(input, 'android.rotateDisplay')).toBe(true);
    expect(commandAllowedForRun(input, 'vision.observe')).toBe(false);
    expect(commandAllowedForRun({ capabilities: [] }, 'screen.tap')).toBe(
      false,
    );
  });

  it('never allows a capability outside the selectable set, even when granted', () => {
    expect(
      commandAllowedForRun(
        { capabilities: ['android.adbShell'] },
        'android.adbShell',
      ),
    ).toBe(false);
  });
});

describe('routeCapabilities', () => {
  it('offers every match, ordered by score and then name', () => {
    expect(
      route(
        [
          'vision.observe',
          'android.getSetting',
          'android.rotateDisplay',
          'clipboard.read',
          'android.listPackages',
          'vision.locate',
        ],
        'Open the app, find and tap rotate on screen settings clipboard',
        [
          'vision.observe',
          'android.getSetting',
          'android.rotateDisplay',
          'clipboard.read',
          'android.listPackages',
          'vision.locate',
        ],
      ),
    ).toEqual([
      'vision.locate',
      'android.listPackages',
      'android.getSetting',
      'android.rotateDisplay',
      'clipboard.read',
      'vision.observe',
    ]);
  });

  it('requires the capability context term before matching its verbs', () => {
    const uses = ['clipboard.write', 'android.getSetting'];
    expect(route(uses, 'Set the screen setting', uses)).toEqual([
      'android.getSetting',
    ]);
    expect(
      route(uses, 'Write hello to the clipboard and read the setting', uses),
    ).toEqual(['android.getSetting', 'clipboard.write']);
  });

  it('matches network policy verbs only with network context', () => {
    const uses = [
      'android.network.allowCidr',
      'android.network.setRestrictions',
      'vision.locate',
    ];
    expect(route(uses, 'Allow 10.0.0.0/8 through the firewall', uses)).toEqual([
      'android.network.allowCidr',
    ]);
    expect(route(uses, 'Allow notifications', uses)).toEqual(['vision.locate']);
    expect(
      route(
        ['android.network.setEgressGateway', 'vision.locate'],
        'Exit the game',
        ['android.network.setEgressGateway', 'vision.locate'],
      ),
    ).toEqual(['vision.locate']);
  });

  it('treats an absolute path in the goal as file context', () => {
    const uses = ['android.fileExists', 'android.listFiles'];
    expect(
      route(uses, 'Check that "/data/local/tmp/a.txt" exists', uses),
    ).toEqual(['android.fileExists']);
    expect(route(uses, 'Check that it exists', uses)).toEqual([]);
  });

  it.each([
    ['is unclear', 'Do something helpful'],
    ['is in another language', 'Elimina el archivo y restablece la red'],
  ])('offers exactly the defaults when the goal %s', (_case, goal) => {
    const all = [...optionalTools, ...defaultTools];
    expect(route(all, goal, all)).toEqual(defaultTools);
    expect(route(all, goal)).toEqual(defaultTools);
    expect(route(all, goal, optionalTools)).toEqual([]);
  });

  it.each([
    ['android.deleteFile', 'Delete the file', 'Usuń plik'],
    [
      'android.network.allowCidr',
      'Allow 10.0.0.0/8 through the firewall',
      'Dodaj 10.0.0.0/8 do zapory',
    ],
    [
      'android.network.removeAllowedCidr',
      'Revoke 10.0.0.0/8 in the firewall',
      'Usuń 10.0.0.0/8 z zapory',
    ],
    [
      'android.network.clearAllowedCidrs',
      'Clear the allowlist',
      'Wyczyść listę sieci',
    ],
    [
      'android.network.setRestrictions',
      'Block the internet',
      'Wyłącz dostęp do sieci',
    ],
    [
      'android.network.resetPolicy',
      'Reset the network policy',
      'Przywróć zasady sieci',
    ],
    [
      'android.network.setEgressGateway',
      'Route traffic through the VPN',
      'Zmień kraj bramy',
    ],
  ])(
    'offers %s only when it is chosen and the goal asks for it',
    (uses, english, polish) => {
      const all = [...optionalTools, ...defaultTools];
      for (const goal of [english, polish]) {
        expect(route(all, goal, [uses, ...defaultTools])).toContain(uses);
        expect(route(all, goal)).not.toContain(uses);
      }
      for (const goal of ['Open the app', 'Do something helpful'])
        expect(route(all, goal, all)).not.toContain(uses);
    },
  );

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

  it('does not offer unrelated optional grants when the goal pointed at a denied capability', () => {
    expect(
      route(
        [
          'android.rotateDisplay',
          'android.collapsePanels',
          'android.getSetting',
        ],
        'Rotate the device',
        ['android.collapsePanels', 'android.getSetting'],
      ),
    ).toEqual(['android.getSetting']);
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

  it('names a chosen tool that the goal does not ask for', () => {
    expect(
      withheld('Restablece la red', [
        'android.network.resetPolicy',
        'vision.locate',
      ]),
    ).toEqual({ unclear: ['android.network.resetPolicy'], notAllowed: [] });
  });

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

describe('capabilityPrompt', () => {
  it('describes each routed capability with its input schema', () => {
    expect(capabilityPrompt([])).toBe('Available capabilities: none.');
    expect(
      capabilityPrompt([
        command('android.getSetting', {
          description: 'Reads a setting',
          inputSchema: { type: 'object', required: ['key'] },
        }),
      ]),
    ).toBe(
      [
        'Available typed capabilities for invoke_capability:',
        '- android.getSetting: Reads a setting; input={"type":"object","required":["key"]}',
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
