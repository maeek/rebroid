import { aiCapabilities } from '@rebroid/core/automation/ai-run';
import { acceptsWorkflowInput } from '@rebroid/core/automation/command-registry';
import { renamedSteps } from '@rebroid/core/automation/definition-upgrade';
import { externalDeviceSteps } from '@rebroid/core/automation/device-capabilities';
import {
  permittedActionPrompt,
  resolveActionCommand,
} from '../ai/automation-ai-action-policy';
import type { DeviceAgentAction } from '../ai/core/device-decision';
import { setEgressGatewayCommand } from '../egress/automation-egress-routes.service';
import { commandRegistry } from '../testing/command-registry';
import { VisionAutomationCommandsService } from './vision-automation-commands.service';

const registry = commandRegistry();
registry.register(
  new VisionAutomationCommandsService({} as never, {} as never).list(),
);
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

// A list with a name that no command has is wrong without any error.
describe('step names', () => {
  it('has a command for every name the shared lists use', () => {
    expect(registered).toEqual(
      expect.arrayContaining([
        ...aiCapabilities,
        ...externalDeviceSteps,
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
});
