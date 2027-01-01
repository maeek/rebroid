import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { aiCapabilities } from '@rebroid/core/automation/ai-run';
import { acceptsWorkflowInput } from '@rebroid/core/automation/command-registry';
import { renamedSteps } from '@rebroid/core/automation/definition-upgrade';
import { stepOn } from '@rebroid/core/automation/step-on';
import {
  offersAll,
  permissionsFor,
  workflowTargetKinds,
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
  'android.launchActivity',
  'android.launchPackage',
  'android.listFiles',
  'android.listPackages',
  'android.network.allowCidr',
  'android.network.clearAllowedCidrs',
  'android.network.removeAllowedCidr',
  'android.network.resetPolicy',
  'android.network.setEgressGateway',
  'android.network.setRestrictions',
  'android.openLink',
  'android.openSystemSettings',
  'android.pullFile',
  'android.readLog',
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
  'screen.readUi',
  'screen.swipe',
  'screen.tap',
  'screen.tapText',
  'screen.typeText',
  'screen.waitForText',
  'vision.locate',
  'vision.observe',
];

/**
 * Every step, with the kinds of target that describe it in words of their own. Web reads the file to find a step that
 * its editor does not know.
 */
it('are in the file of core that the editor is checked against', async () => {
  const lines = registry
    .listCommands()
    .map(({ uses, on = {} }) =>
      [
        uses,
        ...workflowTargetKinds.filter((kind) => on[kind]?.description),
      ].join(' '),
    )
    .sort();
  await expect(`${lines.join('\n')}\n`).toMatchFileSnapshot(
    join(
      __dirname,
      '../../../../../packages/core/src/automation/native-steps.txt',
    ),
  );
});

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
  'android.launchActivity': [control],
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
  'android.openLink': [control],
  'android.openSystemSettings': [shell],
  'android.pullFile': [files],
  'android.pushFile': [files],
  'android.readLog': ['applications:view-logs'],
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
  'screen.readUi': [screenshot],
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

  it('keeps these steps from connected devices, and no others', () => {
    expect(
      registered.filter((uses) => {
        const needs = registry.needsOf(uses);
        return (
          offersAll('device', needs) && !offersAll('external-device', needs)
        );
      }),
    ).toEqual([
      'android.assertTextExists',
      'android.assertTextMissing',
      'android.network.allowCidr',
      'android.network.clearAllowedCidrs',
      'android.network.removeAllowedCidr',
      'android.network.resetPolicy',
      'android.network.setEgressGateway',
      'android.network.setRestrictions',
      'android.rotateDisplay',
      'android.tapText',
      'android.waitForText',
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
