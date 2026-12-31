import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { aiCapabilities } from '@rebroid/core/automation/ai-run';
import { acceptsWorkflowInput } from '@rebroid/core/automation/command-registry';
import { renamedSteps } from '@rebroid/core/automation/definition-upgrade';
import { stepOn } from '@rebroid/core/automation/step-on';
import {
  offersAll,
  permissionsFor,
  workflowTargetKinds,
  type WorkflowTargetKind,
} from '@rebroid/core/automation/target-capabilities';
import {
  permittedActionPrompt,
  resolveActionCommand,
} from '../ai/automation-ai-action-policy';
import type { DeviceAgentAction } from '../ai/core/device-decision';
import { setEgressGatewayCommand } from '../egress/automation-egress-routes.service';
import { commandRegistry } from '../testing/command-registry';

const registry = commandRegistry();
const registered = registry.listCommands().map(({ uses }) => uses);

/** The messages of the console by the name of their step. */
const textsIn = (messages: object, path = ''): [string, string][] =>
  Object.entries(messages).flatMap(([key, value]: [string, string | object]) =>
    typeof value === 'string'
      ? [[path + key, value] as [string, string]]
      : textsIn(value, `${path}${key}.`),
  );

const point = { x: 0, y: 0 };
const agentActions: DeviceAgentAction[] = [
  { type: 'tap', point },
  { type: 'swipe', start: point, end: point },
  { type: 'input_text', text: 'a' },
  { type: 'key', key: 'HOME' },
  { type: 'launch_app', packageName: 'com.example' },
  { type: 'open_system_surface', surface: 'settings' },
  { type: 'open_system_surface', surface: 'quick_settings' },
  { type: 'open_system_surface', surface: 'home' },
  { type: 'wait', durationMs: 1 },
];

/**
 * Every step, by whether what it changes can be gone for good, and on which kinds of target. A new step has to be put
 * in one of the two.
 */
const hosted = ['container', 'container-workspace', 'virtual-machine'];
const losesData: Record<string, string[]> = {
  'android.adbShell': ['device'],
  'android.clearPackageData': ['device'],
  'android.deleteFile': ['device'],
  'android.pushFile': ['device'],
  'android.uninstallPackage': ['device'],
  'container.exec': ['container'],
  'machine.deleteSnapshot': ['virtual-machine'],
  'machine.forceOff': hosted,
  'machine.reset': ['virtual-machine'],
  'machine.restart': ['container-workspace'],
  'machine.revertSnapshot': ['virtual-machine'],
  'machine.shutdown': ['container', 'container-workspace'],
};
const losesNothing = [
  'ai.run',
  'android.assertTextExists',
  'android.assertTextMissing',
  'android.collapsePanels',
  'android.expandQuickSettings',
  'android.fileExists',
  'android.getSetting',
  'android.installApk',
  'android.key',
  'android.launchPackage',
  'android.listFiles',
  'android.listPackages',
  'android.network.allowCidr',
  'android.network.clearAllowedCidrs',
  'android.network.removeAllowedCidr',
  'android.network.resetPolicy',
  'android.network.setEgressGateway',
  'android.network.setRestrictions',
  'android.openSystemSettings',
  'android.pullFile',
  'android.rotateDisplay',
  'android.stopPackage',
  'android.swipe',
  'android.tap',
  'android.tapText',
  'android.viewerCommand',
  'android.waitForText',
  'assert.fileExists',
  'clipboard.read',
  'clipboard.write',
  'container.readLogs',
  'debug.log',
  'flow.fail',
  'flow.stop',
  'flow.wait',
  'keyboard.press',
  'machine.createSnapshot',
  'machine.pause',
  'machine.readState',
  'machine.resume',
  'machine.start',
  'machine.waitForState',
  'mouse.click',
  'mouse.scroll',
  'screen.capture',
  'screen.findText',
  'screen.readText',
  'screen.swipe',
  'screen.tap',
  'screen.tapText',
  'screen.typeText',
  'screen.waitForText',
  'vision.locate',
  'vision.observe',
];

// A list with a name that no command has is wrong without any error.
describe('steps that lose data', () => {
  it('says for every step where it can', () => {
    const lossy = registry.listCommands().map((command) => ({
      uses: command.uses,
      kinds: workflowTargetKinds
        .filter((kind) => offersAll(kind, command.needs))
        .filter((kind) => stepOn(command, kind).losesData)
        .sort(),
    }));
    expect(
      Object.fromEntries(
        lossy.flatMap(({ uses, kinds }) =>
          kinds.length > 0 ? [[uses, kinds]] : [],
        ),
      ),
    ).toEqual(losesData);
    expect(
      lossy
        .filter(({ kinds }) => kinds.length === 0)
        .map(({ uses }) => uses)
        .sort(),
    ).toEqual([...losesNothing].sort());
  });
});

const screenshot = 'applications:capture-screenshot';
const control = 'applications:control-viewer';
const files = 'applications:transfer-files';
const shell = 'automations:run-adb-shell';
const network = ['applications:configure-egress', 'automations:manage-network'];

/**
 * What an account needs for every step on a managed device: the same as for the action outside a workflow. A new step
 * has to be added here, with the permission that the device page asks for. Web adds the right to use AI when a step
 * names a model.
 */
const onManagedDevice: Record<string, string[]> = {
  'ai.run': [screenshot, 'automations:run-ai'],
  'android.adbShell': [shell],
  'android.assertTextExists': [screenshot],
  'android.assertTextMissing': [screenshot],
  'android.clearPackageData': [control],
  'android.collapsePanels': [control],
  'android.deleteFile': ['applications:manage-files', files],
  'android.expandQuickSettings': [control],
  'android.fileExists': [files],
  'android.getSetting': [shell],
  'android.installApk': ['applications:update-apk'],
  'android.key': [control],
  'android.launchPackage': [control],
  'android.listFiles': [files],
  'android.listPackages': [control],
  'android.network.allowCidr': network,
  'android.network.clearAllowedCidrs': network,
  'android.network.removeAllowedCidr': network,
  'android.network.resetPolicy': network,
  'android.network.setEgressGateway': [
    'applications:configure-egress',
    'applications:use-egress-gateways',
    'automations:manage-network',
  ],
  'android.network.setRestrictions': network,
  'android.openSystemSettings': [shell],
  'android.pullFile': [files],
  'android.pushFile': [files],
  'android.rotateDisplay': [control],
  'android.stopPackage': [control],
  'android.swipe': [control],
  'android.tap': [control],
  'android.tapText': [screenshot, control],
  'android.uninstallPackage': [control],
  'android.viewerCommand': [control],
  'android.waitForText': [screenshot],
  'assert.fileExists': [files],
  'clipboard.read': ['applications:sync-clipboard'],
  'clipboard.write': ['applications:sync-clipboard'],
  'debug.log': [],
  'flow.fail': [],
  'flow.stop': [],
  'flow.wait': [],
  'screen.capture': [screenshot],
  'screen.findText': [screenshot],
  'screen.readText': [screenshot],
  'screen.swipe': [control],
  'screen.tap': [control],
  'screen.tapText': [screenshot, control],
  'screen.typeText': [control],
  'screen.waitForText': [screenshot],
  'vision.locate': [screenshot],
  'vision.observe': [screenshot],
};

describe('permissions of steps on Android', () => {
  const needed = (
    on: 'device' | 'external-device',
    {
      needs,
      requiredPermissions,
    }: ReturnType<typeof registry.listCommands>[number],
  ) =>
    [...new Set([...permissionsFor(on, needs), ...requiredPermissions])]
      .filter((permission) => permission !== 'automations:run')
      .sort();

  it('says for every step what it needs on a managed device', () => {
    expect(
      Object.fromEntries(
        registry
          .listCommands()
          .filter(({ needs }) => offersAll('device', needs))
          .map((command) => [command.uses, needed('device', command)]),
      ),
    ).toEqual(onManagedDevice);
  });

  it('asks for the same on a connected device', () => {
    for (const command of registry.listCommands())
      if (offersAll('external-device', command.needs))
        expect([command.uses, needed('external-device', command)]).toEqual([
          command.uses,
          needed('device', command),
        ]);
  });
});

/** The kinds of target on which a power step does what its general text says. On the others it has a text of its own. */
const asInGeneral: Record<string, string[]> = {
  'machine.createSnapshot': ['virtual-machine'],
  'machine.deleteSnapshot': ['virtual-machine'],
  'machine.forceOff': ['virtual-machine'],
  'machine.pause': ['virtual-machine'],
  'machine.readState': ['virtual-machine'],
  'machine.reset': ['virtual-machine'],
  'machine.restart': ['virtual-machine'],
  'machine.resume': ['virtual-machine'],
  'machine.revertSnapshot': ['virtual-machine'],
  'machine.shutdown': ['virtual-machine'],
  'machine.start': ['virtual-machine'],
  'machine.waitForState': ['virtual-machine'],
};

describe('what steps do on a kind of target', () => {
  it('is asked of every power step for a new kind', () => {
    const general = registry
      .listCommands()
      .filter(({ uses }) => uses.startsWith('machine.'))
      .map(({ uses, needs, on }) => [
        uses,
        workflowTargetKinds.filter(
          (kind) => offersAll(kind, needs) && !on?.[kind]?.description,
        ),
      ]);
    expect(Object.fromEntries(general)).toEqual(asInGeneral);
  });

  it('is said only for kinds that can run the step', () => {
    for (const { uses, needs, on } of registry.listCommands())
      for (const kind of workflowTargetKinds)
        if (on?.[kind])
          expect([uses, offersAll(kind, needs)]).toEqual([uses, true]);
  });

  it('reads the same in the English texts of the console', () => {
    const catalog = JSON.parse(
      readFileSync(
        resolve(__dirname, '../../../../web/src/i18n/messages/en/catalog.json'),
        'utf8',
      ),
    ) as Record<string, object>;
    const shown = (key: string) => Object.fromEntries(textsIn(catalog[key]));
    const said = (kind: WorkflowTargetKind) =>
      Object.fromEntries(
        registry
          .listCommands()
          .flatMap(({ uses, on }) =>
            on?.[kind]?.description ? [[uses, on[kind].description]] : [],
          ),
      );
    expect(shown('actionDescription')).toEqual(
      Object.fromEntries(
        registry
          .listCommands()
          .map(({ uses, description }) => [uses, description]),
      ),
    );
    expect(shown('containerActionDescription')).toEqual(said('container'));
    expect(shown('virtualMachineActionDescription')).toEqual(
      said('virtual-machine'),
    );
    expect(shown('containerWorkspaceActionDescription')).toEqual(
      said('container-workspace'),
    );
    // The console has no texts for devices alone.
    expect(said('device')).toEqual({});
  });
});

describe('step names', () => {
  it('has a command for every name the shared lists use', () => {
    expect(registered).toEqual(
      expect.arrayContaining([
        ...aiCapabilities,
        ...renamedSteps.values(),
        setEgressGatewayCommand,
      ]),
    );
  });

  it('has a command for every action of the device agent', () => {
    const asked: string[] = [];
    permittedActionPrompt((uses) => {
      asked.push(uses);
      return true;
    });
    const resolved = agentActions.map(
      (action) => resolveActionCommand(action, { candidates: [] })?.uses,
    );
    expect(registered).toEqual(expect.arrayContaining([...asked, ...resolved]));
  });

  it('takes a secret only as the text of the two text assertions', () => {
    expect(
      registered.filter((uses) => acceptsWorkflowInput(uses, 'text', 'secret')),
    ).toEqual(['android.assertTextExists', 'android.assertTextMissing']);
  });

  it('knows no step by the name an older format gave it', () => {
    expect(registered.filter((uses) => renamedSteps.has(uses))).toEqual([]);
  });

  it('gives connected devices the steps that never needed a managed one', () => {
    expect(
      registered.filter((uses) =>
        offersAll('external-device', registry.needsOf(uses)),
      ),
    ).toEqual([
      'ai.run',
      'android.collapsePanels',
      'android.expandQuickSettings',
      'android.key',
      'android.launchPackage',
      'android.swipe',
      'android.tap',
      'android.viewerCommand',
      'clipboard.read',
      'clipboard.write',
      'debug.log',
      'flow.fail',
      'flow.stop',
      'flow.wait',
      'screen.capture',
      'screen.findText',
      'screen.readText',
      'screen.swipe',
      'screen.tap',
      'screen.tapText',
      'screen.typeText',
      'screen.waitForText',
      'vision.locate',
      'vision.observe',
    ]);
  });

  it('offers a command it does not know on managed devices only', () => {
    const needs = registry.needsOf('android.removedLongAgo');
    expect(offersAll('device', needs)).toBe(true);
    for (const other of [
      'external-device',
      'virtual-machine',
      'container',
    ] as const)
      expect(offersAll(other, needs)).toBe(false);
  });
});
