import {
  capabilityPrompt,
  commandAllowedForRun,
  routeCapabilities,
  validatedEscalationCommand,
} from './automation-ai-capability-policy';
import type { AutomationCommandDto } from '../dto/automation-command.dto';

const command = (
  uses: string,
  overrides: Partial<AutomationCommandDto> = {},
): AutomationCommandDto => ({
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

describe('commandAllowedForRun', () => {
  it('allows only default capabilities when the run grants none explicitly', () => {
    expect(commandAllowedForRun({}, 'vision.observe')).toBe(true);
    expect(commandAllowedForRun({}, 'android.tapNormalized')).toBe(true);
    expect(commandAllowedForRun({}, 'android.rotateDisplay')).toBe(false);
  });

  it('honours an explicit grant list, including an empty one', () => {
    const input = { capabilities: ['android.rotateDisplay'] };
    expect(commandAllowedForRun(input, 'android.rotateDisplay')).toBe(true);
    expect(commandAllowedForRun(input, 'vision.observe')).toBe(false);
    expect(
      commandAllowedForRun({ capabilities: [] }, 'android.tapNormalized'),
    ).toBe(false);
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
  it('keeps the five best matches, ordered by score and then name', () => {
    expect(
      route(
        [
          'vision.observe',
          'android.getSetting',
          'android.rotateDisplay',
          'android.getClipboard',
          'android.listPackages',
          'vision.locate',
        ],
        'Open the app, find and tap rotate on screen settings clipboard',
        [
          'vision.observe',
          'android.getSetting',
          'android.rotateDisplay',
          'android.getClipboard',
          'android.listPackages',
          'vision.locate',
        ],
      ),
    ).toEqual([
      'vision.locate',
      'android.listPackages',
      'android.getClipboard',
      'android.getSetting',
      'android.rotateDisplay',
    ]);
  });

  it('requires the capability context term before matching its verbs', () => {
    const uses = ['android.setClipboard', 'android.getSetting'];
    expect(route(uses, 'Set the screen setting', uses)).toEqual([
      'android.getSetting',
    ]);
    expect(
      route(uses, 'Write hello to the clipboard and read the setting', uses),
    ).toEqual(['android.getSetting', 'android.setClipboard']);
  });

  it('matches network policy verbs only with network context, else offers every grant', () => {
    const uses = [
      'container.network.allowCidr',
      'container.network.setRestrictions',
      'vision.locate',
    ];
    expect(route(uses, 'Allow 10.0.0.0/8 through the firewall', uses)).toEqual([
      'container.network.allowCidr',
    ]);
    expect(route(uses, 'Allow notifications', uses)).toEqual([
      'container.network.allowCidr',
      'container.network.setRestrictions',
      'vision.locate',
    ]);
  });

  it('treats an absolute path in the goal as file context', () => {
    const uses = ['android.fileExists', 'android.listFiles'];
    expect(
      route(uses, 'Check that "/data/local/tmp/a.txt" exists', uses),
    ).toEqual(['android.fileExists']);
    expect(route(uses, 'Check that it exists', uses)).toEqual(uses);
  });

  it('offers granted optional capabilities before defaults when nothing matches', () => {
    expect(
      route(
        ['vision.observe', 'android.rotateDisplay', 'android.getSetting'],
        'Do something helpful',
        ['vision.observe', 'android.rotateDisplay', 'android.getSetting'],
      ),
    ).toEqual([
      'android.rotateDisplay',
      'vision.observe',
      'android.getSetting',
    ]);
  });

  it('falls back to discovery tools when the matching capability is denied', () => {
    expect(
      route(
        [
          'android.rotateDisplay',
          'android.getClipboard',
          'vision.observe',
          'android.getSetting',
        ],
        'Rotate the device',
      ),
    ).toEqual(['vision.observe']);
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
      route(
        ['android.tapNormalized', 'flow.stop', 'android.adbShell'],
        'Tap the button',
        ['android.tapNormalized', 'flow.stop', 'android.adbShell'],
      ),
    ).toEqual([]);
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
