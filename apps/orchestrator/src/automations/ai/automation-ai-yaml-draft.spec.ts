import { it, expect } from 'vitest';
import { runContextOutputs } from '@rebroid/core/automation/metadata';
import { AutomationConditionService } from '../condition/automation-condition.service';
import { commandRegistry } from '../testing/command-registry';
import { buildYamlDraftMessages } from './automation-ai-yaml-draft';

it('offers the model exactly the run context keys that validation accepts and a run resolves', () => {
  const [, user] = buildYamlDraftMessages({
    prompt: 'Check the device.',
    machineType: 'android',
    commands: [],
  });
  const line = String(user.content)
    .split('\n')
    .find((item) => item.startsWith('Available runContext keys'));
  const offered = JSON.parse(line!.slice(line!.indexOf('['))) as Array<{
    key: string;
  }>;

  expect(offered.map(({ key }) => key)).toEqual(
    runContextOutputs.map(({ key }) => key),
  );
  const conditions = new AutomationConditionService();
  for (const { key } of offered) {
    expect(() =>
      conditions.validateValueRef(
        { source: 'runContext', key },
        new Map(),
        'ref',
      ),
    ).not.toThrow();
  }
});

it('says how to write a command only to a draft for containers', () => {
  const system = (machineType: 'android' | 'docker' | 'virtual-machine') =>
    String(
      buildYamlDraftMessages({
        prompt: 'Back up.',
        machineType,
        commands: [],
      })[0].content,
    );
  expect(system('docker')).toContain('drafts for Docker containers');
  expect(system('docker')).toContain('type: docker, required: true');
  expect(system('docker')).toContain('container.exec takes the program');
  expect(system('docker')).not.toContain('android.adbShell');
  expect(system('virtual-machine')).not.toContain('container.exec');
  expect(system('android')).not.toContain('container.exec');
});

it('tells the model what a step does on the machine of the draft', () => {
  const shutdown = commandRegistry()
    .listCommands()
    .filter(({ uses }) => uses === 'machine.shutdown');
  const catalog = (machineType: 'virtual-machine' | 'container-workspace') =>
    String(
      buildYamlDraftMessages({
        prompt: 'Shut down.',
        machineType,
        commands: shutdown,
      })[1].content,
    );
  expect(catalog('virtual-machine')).toContain('Asks the guest to shut down');
  expect(catalog('container-workspace')).toContain(
    'Files that its workspace does not keep are deleted.',
  );
  expect(catalog('container-workspace')).not.toContain('Asks the guest');
});
