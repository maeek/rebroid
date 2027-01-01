import type {
  AutomationDefinition,
  AutomationDefinitionStep,
  WorkflowInputDeclaration,
} from '@rebroid/core/automation/definition';
import { workflowDataLoss } from '@rebroid/core/automation/workflow-data-loss';
import { describe, expect, it } from 'vitest';
import { commandRegistry } from '../testing/command-registry';

const workflow = (
  steps: AutomationDefinitionStep[],
  inputs: WorkflowInputDeclaration[] = [],
): AutomationDefinition => ({
  apiVersion: 'rebroid.io/automation/v3',
  kind: 'Workflow',
  metadata: { name: 'Clean up' },
  spec: { inputs, steps },
});
const act = (
  id: string,
  uses: string,
  input: Record<string, unknown> = {},
) => ({ id, uses, with: input });
const phone: WorkflowInputDeclaration = {
  key: 'machine',
  type: 'android',
  required: true,
};

describe('what a workflow can lose', () => {
  const { losesDataOn } = commandRegistry();

  it('names each object once, the machine of the run and what only the run finds', () => {
    const definition = workflow(
      [
        act('pause', 'flow.delay', { ms: 1 }),
        act('clear', 'android.clearPackageData', { packageName: 'a' }),
        act('clear_again', 'android.clearPackageData', { packageName: 'b' }),
        act('remove', 'rebroid.vm.delete', {
          machine: {
            kind: 'virtual-machine',
            hostId: 'lab',
            uuid: '4c5c7c7c-5b5b-4b5b-8b5b-5b5b5b5b5b5b',
            label: 'Build 12',
          },
        }),
        act('remove_made', 'rebroid.vm.delete', {
          machine: {
            $ref: {
              source: 'stepOutput',
              stepId: 'make',
              outputKey: 'machine',
            },
          },
        }),
        {
          id: 'phones',
          type: 'machines',
          machineType: 'android',
          on: [{ kind: 'device', id: 'pixel', label: 'Pixel' }],
          steps: [act('wipe', 'android.deleteFile', { path: '/a' })],
        },
      ],
      [phone],
    );
    expect(workflowDataLoss(definition, losesDataOn, () => undefined)).toEqual([
      { uses: 'android.clearPackageData', machine: true },
      { uses: 'rebroid.vm.delete', object: 'Build 12' },
      { uses: 'rebroid.vm.delete' },
      { uses: 'android.deleteFile', object: 'Pixel' },
    ]);
  });

  it('counts what another workflow does on the machine that it is given, also when they run each other', () => {
    const run = (id: string) =>
      act('run', 'workflow.run', {
        workflow: { id },
        machine: { kind: 'device', id: 'pixel' },
      });
    const workflows: Record<string, AutomationDefinition> = {
      a: workflow([run('b')]),
      b: workflow([act('wipe', 'android.deleteFile'), run('a')], [phone]),
    };
    expect(
      workflowDataLoss(workflows.a, losesDataOn, (id) => workflows[id]),
    ).toEqual([{ uses: 'android.deleteFile', object: 'pixel' }]);
  });
});
