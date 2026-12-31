import { describe, it, expect, vi } from 'vitest';
import { managedPorts } from '../../android-apps/testing/android-ports';
import { AiAutomationCommandsService } from '../commands/ai-automation-commands.service';
import { AutomationCommandRegistryService } from '../commands/automation-command-registry.service';
import { ContainerNetworkAutomationCommandsService } from '../commands/container-network-automation-commands.service';
import { GenericAutomationCommandsService } from '../commands/generic-automation-commands.service';
import { AutomationConditionService } from '../condition/automation-condition.service';
import { AutomationDefinitionNormalizerService } from './automation-definition-normalizer.service';
import { AutomationDefinitionService } from './automation-definition.service';

const createService = () => {
  const registry = new AutomationCommandRegistryService(
    new ContainerNetworkAutomationCommandsService(),
    new GenericAutomationCommandsService(),
    new AiAutomationCommandsService(),
    { privileged: true } as never,
  );
  registry.onModuleInit();
  const conditions = new AutomationConditionService();
  const normalizer = new AutomationDefinitionNormalizerService(
    registry,
    conditions,
  );
  return {
    registry,
    service: new AutomationDefinitionService(normalizer),
  };
};

describe('AutomationDefinitionService', () => {
  it('preserves typed input references and rejects unsafe secret destinations', () => {
    const { service } = createService();
    const yaml = `
apiVersion: rebroid.io/automation/v3
kind: Workflow
metadata: { name: Private assertion }
spec:
  inputs:
    - { key: machine, type: android, required: true }
    - { key: marker, type: secret, required: true }
  steps:
    - uses: android.assertTextExists
      with: { text: { $input: marker } }
`;
    const definition = service.parseYaml(yaml);
    expect(service.parseYaml(service.toYaml(definition))).toEqual(definition);
    expect(definition.spec.steps[0]).toMatchObject({
      with: { text: { $input: 'marker' } },
    });
    expect(() =>
      service.parseYaml(yaml.replace('$input: marker', '$input: missing')),
    ).toThrow('undeclared');
    expect(() =>
      service.parseYaml(
        yaml
          .replace('android.assertTextExists', 'debug.log')
          .replace('with: { text', 'with: { message'),
      ),
    ).toThrow('Secret inputs');
    expect(() =>
      service.parseYaml(
        yaml.replace('type: secret', 'type: secret, default: unsafe'),
      ),
    ).toThrow('Save secret values separately');
  });

  it('rejects unsupported commands', () => {
    const { service } = createService();

    expect(() =>
      service.parseYaml(`
apiVersion: rebroid.io/automation/v3
kind: Workflow
metadata:
  name: Bad command
spec:
  inputs:
    - { key: machine, type: android, required: true }
  steps:
    - uses: android.nope
      with: {}
`),
    ).toThrow('Unsupported automation command');
  });

  it('rejects malformed command inputs', () => {
    const { service } = createService();

    expect(() =>
      service.parseYaml(`
apiVersion: rebroid.io/automation/v3
kind: Workflow
metadata:
  name: Bad input
spec:
  inputs:
    - { key: machine, type: android, required: true }
  steps:
    - uses: android.network.allowCidr
      with:
        cidr: not-a-cidr
`),
    ).toThrow('Invalid input for android.network.allowCidr');
  });

  it.each([
    'Inspect the screen',
    '{ $ref: { source: stepOutput, stepId: note, outputKey: summary } }',
  ])(
    'reports unrecognized AI settings instead of dropping them from %s',
    (prompt) => {
      const { service } = createService();
      expect(() =>
        service.parseYaml(`
apiVersion: rebroid.io/automation/v3
kind: Workflow
metadata: { name: AI settings }
spec:
  inputs:
    - { key: machine, type: android, required: true }
  steps:
    - id: note
      uses: debug.log
      with: { message: Inspect the screen }
    - uses: ai.run
      with:
        prompt: ${prompt}
        rawShellPolciy: allowlisted
`),
      ).toThrow('rawShellPolciy');
    },
  );

  it('accepts type-compatible earlier outputs and rejects wrong types or authorization inputs', () => {
    const { service } = createService();
    const yaml = `
apiVersion: rebroid.io/automation/v3
kind: Workflow
metadata:
  name: Copy a file
spec:
  inputs:
    - { key: machine, type: android, required: true }
  steps:
    - id: source
      uses: android.pullFile
      with:
        path: /sdcard/source.txt
    - id: copy
      uses: android.pushFile
      with:
        path: /sdcard/copy.txt
        contentBase64:
          $ref: { source: stepOutput, stepId: source, outputKey: contentBase64 }
`;
    expect(service.parseYaml(yaml).spec.steps[1]).toMatchObject({
      with: {
        path: '/sdcard/copy.txt',
        contentBase64: {
          $ref: {
            source: 'stepOutput',
            stepId: 'source',
            outputKey: 'contentBase64',
          },
        },
      },
    });
    expect(() =>
      service.parseYaml(
        yaml.replace('outputKey: contentBase64', 'outputKey: sizeBytes'),
      ),
    ).toThrow('needs a string output');
    expect(() =>
      service.parseYaml(yaml.replace('stepId: source', 'stepId: copy')),
    ).toThrow('must reference an earlier step');
    expect(() =>
      service.parseYaml(
        yaml
          .replace('android.pushFile', 'ai.run')
          .replace('path: /sdcard/copy.txt', 'prompt: Inspect')
          .replace('contentBase64:\n', 'rawShellPolicy:\n'),
      ),
    ).toThrow('does not accept a step output');
  });

  it('publishes the outputs actually returned by Pull file', async () => {
    const { registry } = createService();
    const path = '/sdcard/source.txt';
    const data = { path, contentBase64: 'YQ==', sizeBytes: 1 };
    await expect(
      registry.execute(
        'android.pullFile',
        { path },
        managedPorts(
          {},
          { adb: { pullFile: vi.fn().mockResolvedValue(data) } },
        ),
      ),
    ).resolves.toMatchObject({ data });
    expect(
      registry.outputsFor('android.pullFile').map(({ key }) => key),
    ).toEqual([
      'summary',
      'commandOutcome',
      'contentBase64',
      'path',
      'sizeBytes',
    ]);
    const pushFile = vi.fn().mockResolvedValue({ pushed: true });
    await registry.execute(
      'android.pushFile',
      { path, contentBase64: '' },
      managedPorts({}, { adb: { pushFile } }),
    );
    expect(pushFile).toHaveBeenCalledWith({}, path, '', undefined);
  });
});
