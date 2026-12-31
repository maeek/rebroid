import { describe, it, expect, vi } from 'vitest';
import type { AutomationDefinition } from '@rebroid/core/automation/definition';
import { androidWorkflowTargets } from '../../android-apps/testing/android-workflow-targets';
import { FeatureDisabledException } from '../../feature-flags/feature-flags.service';
import type { AdmitTarget } from '../../workflow-targets/contracts/workflow-targets.port';
import { WorkflowInputsError } from '../definition/workflow-inputs';
import { Automation } from '../entities/automation.entity';
import { AutomationRunTrigger } from '../entities/automation-run.entity';
import { commandRegistry } from '../testing/command-registry';
import { storedDefinitionJson } from '../testing/stored-definition-json';
import { AutomationRunAdmissionService } from './automation-run-admission.service';
import {
  AutomationRunStartPolicy,
  type AutomationRunTargetOptions,
} from './automation-runner-options';

const { Manual, Api, Schedule, Webhook } = AutomationRunTrigger;
const phone = { targetDeviceId: 'phone' };
const workspace = {
  targetKind: 'container-workspace',
  targetDeviceId: 'ws',
} as const;
const container = { targetKind: 'container', targetDeviceId: 'web' } as const;

const world = ({
  device = {},
  type = 'android',
  inputs = [] as object[],
  steps = [] as object[],
} = {}) => {
  const off = new Set<string>();
  const features = {
    assertEnabled: (feature: string) => {
      if (off.has(feature))
        throw new FeatureDisabledException(feature as never, `${feature} off`);
    },
  };
  const targets = androidWorkflowTargets(
    {
      getAutomationDevice: async (id: string) => ({
        id,
        kind: 'managed',
        ownerUserId: 'owner',
        ...device,
      }),
    },
    features,
  );
  const admit = vi.fn(async (_request: AdmitTarget) => ({}));
  for (const kind of ['container-workspace', 'container'] as const)
    targets.register({
      kind,
      feature: 'feature.docker',
      featureOffMessage: 'Off.',
      admit,
      prepare: () => Promise.reject(new Error('Not in these tests.')),
    });
  const assertAllowed = vi.fn(async (..._request: unknown[]) => ({}));
  const service = new AutomationRunAdmissionService(
    features as never,
    commandRegistry(),
    { findByOwnerAndId: async () => null } as never,
    targets,
    { assertAllowed } as never,
  );
  const workflow = Object.assign(new Automation(), {
    id: 'workflow',
    ownerUserId: 'owner',
    definitionJson: storedDefinitionJson({
      spec: {
        inputs: [{ key: 'machine', type, required: true }, ...inputs],
        steps,
      },
    }),
  });
  return {
    off,
    admit,
    assertAllowed,
    service,
    workflow,
    definition: JSON.parse(workflow.definitionJson) as AutomationDefinition,
    start: (
      trigger: AutomationRunTrigger,
      options: AutomationRunTargetOptions = phone,
    ) => service.admit(workflow, trigger, options),
  };
};

describe('AutomationRunAdmissionService', () => {
  it('answers with what the run stores, without the values of its inputs', async () => {
    const { start } = world({ inputs: [{ key: 'tag', type: 'text' }] });
    const { record, options, runnable } = await start(Manual, {
      ...phone,
      inputs: { tag: 'v1' },
      targetProfileMode: 'persistent',
      targetProfileName: 'till',
    });
    expect(record).toEqual({
      automationId: 'workflow',
      automationTriggerId: null,
      ownerUserId: 'owner',
      targetDeviceId: 'phone',
      targetProfileMode: 'persistent',
      targetProfileName: 'till',
      trigger: Manual,
    });
    expect(options.inputs).toEqual({ tag: 'v1' });
    expect(runnable.ephemeral).toBe(false);
  });

  it.each(['feature.workflows', 'feature.ai', 'feature.android'])(
    'refuses every way to start while %s is off',
    async (feature) => {
      const { off, start, service, definition } = world({
        steps: [{ id: 'ai', uses: 'ai.run', with: { prompt: 'Look' } }],
      });
      off.add(feature);
      for (const trigger of [Manual, Api, Schedule, Webhook])
        await expect(start(trigger)).rejects.toThrow(`${feature} off`);
      await expect(
        service.assertListener('owner', definition, phone),
      ).rejects.toThrow(`${feature} off`);
    },
  );

  it('lets only a person start raw shell access of the AI', async () => {
    const { start, service, definition } = world({
      steps: [
        { id: 'ai', uses: 'ai.run', with: { rawShellPolicy: 'allowlisted' } },
      ],
    });
    await expect(start(Manual)).resolves.toBeDefined();
    const refused = 'Raw AI shell access requires an interactive run.';
    for (const trigger of [Api, Schedule, Webhook])
      await expect(start(trigger)).rejects.toThrow(refused);
    await expect(
      service.assertListener('owner', definition, phone),
    ).rejects.toThrow(refused);
  });

  it('never starts a container from a webhook, and does not ask about it', async () => {
    const { start, service, definition, admit, assertAllowed } = world({
      type: 'docker',
    });
    const refused = 'Webhooks cannot start workflows for Docker containers.';
    await expect(start(Webhook, container)).rejects.toThrow(refused);
    await expect(
      service.assertListener('owner', definition, container),
    ).rejects.toThrow(refused);
    expect(admit).not.toHaveBeenCalled();
    expect(assertAllowed).not.toHaveBeenCalled();
    await expect(start(Schedule, container)).resolves.toBeDefined();
  });

  it('says when nobody waits for the answer', async () => {
    const { start, service, definition, admit } = world({
      type: 'container-workspace',
    });
    for (const trigger of [Manual, Api, Schedule, Webhook])
      await start(trigger, workspace);
    // A listener may be saved while its machine is away.
    await service.assertListener('owner', definition, workspace);
    expect(admit.mock.calls.map(([{ unattended }]) => unattended)).toEqual([
      undefined,
      undefined,
      true,
      true,
      undefined,
    ]);
  });

  it('tells a wrong input from a machine that cannot run', async () => {
    const { start } = world({
      inputs: [{ key: 'tag', type: 'text', required: true, default: 'v0' }],
    });
    await expect(
      start(Webhook, { ...phone, inputs: { other: 'x' } }),
    ).rejects.toThrow(WorkflowInputsError);
    await expect(start(Webhook)).resolves.toMatchObject({
      options: { inputs: { tag: 'v0' } },
    });
    // The payload should have had it, so its default does not stand in.
    await expect(
      start(Webhook, {
        ...phone,
        inputs: {},
        inputsWithoutDefault: new Set(['tag']),
      }),
    ).rejects.toThrow(WorkflowInputsError);
  });

  it('refuses a workflow for another type of machine before it asks for the account', async () => {
    const { start, assertAllowed } = world({ type: 'virtual-machine' });
    for (const trigger of [Manual, Api, Schedule, Webhook])
      await expect(start(trigger)).rejects.toThrow('cannot run on a device.');
    expect(assertAllowed).not.toHaveBeenCalled();
  });

  const startIfNeeded = {
    ...phone,
    startPolicy: AutomationRunStartPolicy.StartIfNeeded,
  };
  const external = (
    attachmentId: string | null,
    unattendedConnect = false,
  ) => ({
    kind: 'external',
    attachmentId,
    unattendedConnect,
  });
  it.each([
    ['a device', {}, phone, { operation: 'attach' }],
    ['a device to start', {}, startIfNeeded, { operation: 'start' }],
    [
      'a connected device',
      external('usb-1'),
      phone,
      { operation: 'attach', attachmentId: 'usb-1' },
    ],
    [
      'a remembered device',
      external(null, true),
      phone,
      { operation: 'connect' },
    ],
  ])(
    'asks for the account of a webhook on %s, and of nothing else yet',
    async (_, device, options, asked) => {
      const { start, assertAllowed, definition } = world({ device });
      for (const trigger of [Manual, Api, Schedule])
        await start(trigger, options);
      expect(assertAllowed).not.toHaveBeenCalled();
      const { record } = await start(Webhook, options);
      expect(assertAllowed).toHaveBeenCalledTimes(1);
      expect(assertAllowed).toHaveBeenCalledWith(
        'owner',
        definition,
        'phone',
        expect.objectContaining({ webhook: true, ...asked }),
      );
      expect(record.targetAttachmentId).toBe(
        'attachmentId' in asked ? asked.attachmentId : undefined,
      );
    },
  );

  it.each([
    ['of somebody else', { ownerUserId: 'other' }, 'was not found'],
    ['that is not connected', external(null), 'External device is unavailable'],
  ])('refuses a webhook on a device %s', async (_, device, message) => {
    const { start, assertAllowed } = world({ device });
    await expect(start(Webhook)).rejects.toThrow(message);
    expect(assertAllowed).not.toHaveBeenCalled();
  });
});
