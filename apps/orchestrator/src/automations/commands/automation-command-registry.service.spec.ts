import { aiCapabilities } from '@rebroid/core/automation/ai-run';
import { acceptsWorkflowInput } from '@rebroid/core/automation/command-registry';
import { renamedSteps } from '@rebroid/core/automation/definition-upgrade';
import { offersAll } from '@rebroid/core/automation/target-capabilities';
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

/** Every step, by whether what it changes can be gone for good. A new step has to be put in one of the two. */
const losesData = [
  'android.adbShell',
  'android.clearPackageData',
  'android.deleteFile',
  'android.pushFile',
  'android.uninstallPackage',
  'container.exec',
  'machine.deleteSnapshot',
  'machine.forceOff',
  'machine.reset',
  'machine.revertSnapshot',
];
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
  'machine.restart',
  'machine.resume',
  'machine.shutdown',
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
  it('says for every step whether it can', () => {
    const listed = registry.listCommands();
    const names = (loses: boolean) =>
      listed
        .filter((command) => Boolean(command.losesData) === loses)
        .map(({ uses }) => uses)
        .sort();
    expect(names(true)).toEqual([...losesData].sort());
    expect(names(false)).toEqual([...losesNothing].sort());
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
