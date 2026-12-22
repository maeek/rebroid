import { runContextOutputs } from '@rebroid/core/automation/metadata';
import { AutomationConditionService } from '../condition/automation-condition.service';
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
