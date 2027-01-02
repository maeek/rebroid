import { assistantSource } from '@rebroid/core/access/headers';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  updateWebhookListenerSchema,
  createWebhookListenerSchema,
  type UpdateWebhookListener,
  type CreateWebhookListener,
} from '@rebroid/core/contracts/workflow-webhooks';
import { ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  runFailures,
  stepRefusedMessage,
} from '@rebroid/core/automation/run-failures';
import { SerialQueue } from '../../common/serial-queue';
import { InstanceAdmissionService } from '../../instance-admission/instance-admission.service';
import { Automation } from '../entities/automation.entity';
import { AutomationRunEvent } from '../entities/automation-run-event.entity';
import { AutomationRunEventBus } from '../events/automation-run-event-bus.service';
import { AutomationRunEventsRepository } from '../persistence/automation-run-events.repository';
import { AutomationsRepository } from '../persistence/automations.repository';
import { WorkflowWebhooksRepository } from '../persistence/workflow-webhooks.repository';
import { AutomationAuthorizationError } from '../runner/automation-run-authorization.service';
import { storedDefinitionJson } from '../testing/stored-definition-json';
import {
  machine,
  openVirtualMachineRunWorld,
  step,
} from '../testing/virtual-machine-run-world';
import { WorkflowWebhooksService } from './workflow-webhooks.service';
import { requestFingerprint } from './workflow-webhook';
import { setWorkflowKeyring } from '../../database/workflow-keyring';

const onOtherHost = { ...machine, hostId: 'host-b' };
const container = { kind: 'container', name: 'web' } as const;

const open = async () => {
  const world = await openVirtualMachineRunWorld();
  const { db } = world;
  const repo = new WorkflowWebhooksRepository(db, new SerialQueue());
  const writer = new AutomationRunEventsRepository(
    db.getRepository(AutomationRunEvent),
    db,
    {} as never,
    world.targets,
    new SerialQueue(),
  );
  const service = new WorkflowWebhooksService(
    repo,
    new AutomationsRepository(db.getRepository(Automation)),
    world.features as never,
    writer,
    new AutomationRunEventBus(writer, { publish: () => undefined }),
    world.starts,
    world.runner,
    new ConfigService({ app: { sharedSecret: 'test-key' } }),
    new InstanceAdmissionService(),
    world.targets,
  );
  const workflow = world.edit([step('machine.shutdown')]);
  workflow.definitionJson = storedDefinitionJson({
    spec: {
      inputs: [
        { key: 'machine', type: 'virtual-machine', required: true },
        { key: 'tag', type: 'text', default: 'none' },
      ],
      steps: [step('machine.shutdown')],
    },
  });
  Object.assign(workflow, await db.getRepository(Automation).save(workflow));
  const { endpoint, capability } = await repo.create('owner', 'Release');
  const listener = (
    fields: Partial<CreateWebhookListener> = {},
  ): CreateWebhookListener => ({
    workflowRevision: workflow.inputRevision!,
    workflowId: workflow.id,
    target: machine,
    mappings: { tag: '/tag' },
    ...fields,
  });
  const listen = (fields: Partial<CreateWebhookListener> = {}) =>
    service.addListener('owner', endpoint.id, listener(fields));
  const update = (listenerId: string, fields: Partial<UpdateWebhookListener>) =>
    service.updateListener('owner', endpoint.id, listenerId, {
      workflowRevision: workflow.inputRevision!,
      revision: 1,
      ...fields,
    });
  const rows = () =>
    db.query(
      'SELECT targetKind, targetHostId, targetDeviceId, revision FROM workflow_webhook_listeners ORDER BY rowid',
    );
  const outcomes = async () =>
    (await repo.deliveries('owner', endpoint.id))[0].outcomes;
  const runs = () =>
    db.query<{ id: string; targetHostId: string }[]>(
      'SELECT id, targetKind, targetHostId, targetDeviceId, trigger FROM automation_runs ORDER BY rowid',
    );
  return {
    ...world,
    repo,
    service,
    workflow,
    endpoint,
    listener,
    listen,
    update,
    rows,
    outcomes,
    runs,
    deliver: (body: object = {}, key?: string) =>
      service.deliver(capability, JSON.stringify(body), key),
  };
};

const refusedStep = {
  uses: 'machine.shutdown',
  permission: 'virtual-machines:stop',
} as const;

describe('webhooks on virtual machines', () => {
  let world: Awaited<ReturnType<typeof open>>;
  beforeEach(async () => {
    setWorkflowKeyring('02'.repeat(32));
    world = await open();
  });
  afterEach(async () => {
    await world.db.destroy();
    setWorkflowKeyring(null);
  });

  it('runs the workflow on the machine of the listener, as its owner, and no other step repeats it', async () => {
    const { listeners } = await world.listen();
    expect(listeners).toMatchObject([
      {
        target: machine,
        targetDeviceId: machine.uuid,
        startPolicy: 'require-running',
      },
    ]);
    const first = await world.deliver({ tag: 'v1' }, 'one');
    const [run] = await world.runs();
    expect(run).toMatchObject({
      targetKind: 'virtual-machine',
      targetHostId: 'host-a',
      targetDeviceId: machine.uuid,
      trigger: 'webhook',
    });
    expect(await world.finished(run.id)).toMatchObject({ status: 'success' });
    expect(world.power.shutdown).toHaveBeenCalledTimes(1);
    expect(world.authorization.assertAllowed).toHaveBeenLastCalledWith(
      'owner',
      expect.anything(),
      machine,
      { webhook: true, operation: 'attach' },
    );

    // The key is remembered after the run is over, and also once the listener names another machine.
    await world.update(listeners[0].id, { target: onOtherHost });
    await expect(world.deliver({ tag: 'v1' }, 'one')).resolves.toEqual(first);
    await expect(world.deliver({ tag: 'v2' }, 'one')).rejects.toThrow(
      'different payload',
    );
    expect(await world.runs()).toHaveLength(1);
    expect(world.power.shutdown).toHaveBeenCalledTimes(1);
  });

  const refuseMachine = (message: string) => () =>
    world.admit.mockImplementation(({ unattended }) => {
      if (unattended) throw new ConflictException(message);
    });
  const refusals: [string, () => unknown, string | undefined][] = [
    [
      'a machine that is gone',
      refuseMachine(runFailures.virtualMachineLost),
      runFailures.virtualMachineLost,
    ],
    [
      'a host that was removed',
      refuseMachine(runFailures.hostRemoved),
      runFailures.hostRemoved,
    ],
    [
      'a host that is away',
      refuseMachine(runFailures.hostAway),
      runFailures.hostAway,
    ],
    [
      'virtual machines that are off',
      () => world.off.add('feature.virtual-machines'),
      'Virtual machines are off.',
    ],
    [
      'an account without the permission',
      () =>
        world.authorization.assertAllowed.mockRejectedValue(
          new AutomationAuthorizationError(
            'Workflow authorization was rejected.',
            'request',
            'authorization_rejected',
            403,
          ),
        ),
      runFailures.accountNotAllowed,
    ],
    [
      'an account without the permission for one step',
      () =>
        world.authorization.assertAllowed.mockRejectedValue(
          new AutomationAuthorizationError(
            stepRefusedMessage(refusedStep),
            'request',
            'authorization_rejected',
            403,
          ),
        ),
      stepRefusedMessage(refusedStep),
    ],
    [
      'a web service that does not answer',
      () =>
        world.authorization.assertAllowed.mockRejectedValue(
          new AutomationAuthorizationError(
            'Workflow authorization timed out.',
            'request',
            'authorization_timeout',
          ),
        ),
      undefined,
    ],
    [
      'a failure with details of the host',
      refuseMachine('Could not reach qemu+ssh://10.0.0.4/system.'),
      undefined,
    ],
  ];
  it.each(refusals)(
    'keeps for the owner why it did not run on %s, and answers the sender as always',
    async (_, prepare, reason) => {
      await world.listen();
      prepare();
      await expect(world.deliver()).resolves.toEqual({
        deliveryId: expect.any(String),
      });
      const [outcome] = await world.outcomes();
      expect(outcome).toMatchObject({ status: 'unavailable', target: machine });
      expect(outcome.reason).toBe(reason);
      expect(await world.runs()).toEqual([]);
      expect(world.power.shutdown).not.toHaveBeenCalled();
    },
  );

  it('does the steps at the end when the machine is away or busy, and links their run', async () => {
    const waits = step('flow.wait', { with: { durationMs: 60_000 } });
    const atEnd = step('debug.log', { id: 'log', with: { message: 'End.' } });
    world.workflow.definitionJson = storedDefinitionJson({
      spec: {
        inputs: [{ key: 'machine', type: 'virtual-machine', required: true }],
        steps: [waits, { id: 'end', type: 'always', steps: [atEnd] }],
      },
    });
    await world.db.getRepository(Automation).save(world.workflow);
    await world.listen({ mappings: {} });

    const busy = await world.start([waits]);
    await world.db.query(
      `UPDATE automation_runs SET automationId = 'other' WHERE id = ?`,
      [busy.id],
    );
    world.admit.mockImplementationOnce(() => {
      throw new ConflictException(runFailures.hostAway);
    });
    for (const [status, error] of [
      ['unavailable', runFailures.hostAway],
      ['target_busy', runFailures.virtualMachineBusy],
    ]) {
      await world.deliver();
      const outcome = (await world.outcomes())[0];
      expect(outcome).toMatchObject({ status });
      expect(await world.finished(outcome.runId!)).toMatchObject({
        targetKind: 'none',
        status: 'failed',
        error,
      });
      expect(await world.results(outcome.runId!)).toMatchObject([
        { stepId: 'log', status: 'success' },
        { stepId: 'end' },
      ]);
    }
    await world.runner.cancel('owner', busy.id);
  });

  it('keeps the reason of a workflow for another type of machine, even when its text was reviewed', async () => {
    await world.listen();
    await world.db.query(
      `UPDATE workflow_webhook_listeners SET targetKind = NULL, targetHostId = '', targetDeviceId = 'phone'`,
    );
    await world.deliver();
    const [outcome] = await world.outcomes();
    expect(outcome).toMatchObject({
      status: 'unavailable',
      reason:
        'This workflow is for virtual machines and cannot run on a device.',
    });
    expect(outcome).not.toHaveProperty('target');
  });

  it('refuses a webhook on a container, also one that is in the database', async () => {
    const { listeners } = await world.listen();
    const refused = 'Webhooks cannot start workflows for Docker containers.';
    await expect(world.listen({ target: container })).rejects.toThrow(refused);
    await expect(
      world.update(listeners[0].id, { target: container }),
    ).rejects.toThrow(refused);
    await world.db.query(
      `UPDATE workflow_webhook_listeners SET targetKind = 'container', targetHostId = 'container-engine', targetDeviceId = 'web'`,
    );
    await world.deliver();
    expect(await world.outcomes()).toMatchObject([
      { status: 'unavailable', target: container },
    ]);
    expect(await world.runs()).toEqual([]);
  });
});

describe('webhooks of workflows without a machine', () => {
  let world: Awaited<ReturnType<typeof open>>;
  beforeEach(async () => {
    setWorkflowKeyring('02'.repeat(32));
    world = await open();
  });
  afterEach(async () => {
    await world.db.destroy();
    setWorkflowKeyring(null);
  });

  it('keep the object that was picked for them, and never take it from a delivery', async () => {
    const workflow = world.edit([step('debug.log')], null);
    const definition = JSON.parse(workflow.definitionJson) as {
      spec: { inputs?: unknown[] };
    };
    definition.spec.inputs = [
      {
        key: 'template',
        type: 'resource',
        kind: 'vm-template',
        required: true,
      },
    ];
    workflow.definitionJson = JSON.stringify(definition);
    await world.db.getRepository(Automation).save(workflow);
    const add = (bindings: { mappings?: object; values?: object }) =>
      world.service.addListener('owner', world.endpoint.id, {
        ...world.listener({ target: undefined, mappings: {} }),
        ...bindings,
      } as Parameters<typeof world.service.addListener>[2]);

    await expect(add({ mappings: { template: '/template' } })).rejects.toThrow(
      'must match declared',
    );
    await expect(add({ values: { template: 'ubuntu' } })).rejects.toThrow(
      'name an object',
    );
    const values = { template: JSON.stringify({ id: 'ubuntu' }) };
    await expect(add({ values })).resolves.toMatchObject({
      listeners: [{ values }],
    });
  });

  it('need none, name none, and say when an assistant set them up', async () => {
    await expect(world.listen({ target: undefined })).rejects.toThrow(
      'Choose a machine.',
    );
    const workflow = world.edit([step('debug.log')], null);
    await world.db.getRepository(Automation).save(workflow);
    const alone = world.listener({ target: undefined, mappings: {} });
    await expect(
      world.service.addListener('owner', world.endpoint.id, {
        ...alone,
        target: machine,
      }),
    ).rejects.toThrow('without a machine');

    const { listeners } = await world.service.addListener(
      'owner',
      world.endpoint.id,
      alone,
      assistantSource('codex'),
    );
    expect(listeners).toMatchObject([{ changedByAssistant: true }]);
    expect(listeners[0]).not.toHaveProperty('target');
    expect(listeners[0]).not.toHaveProperty('targetDeviceId');

    await world.deliver();
    const [run] = await world.runs();
    expect(run).toMatchObject({
      targetKind: 'none',
      targetDeviceId: 'workflow',
      trigger: 'webhook',
    });
    await world.finished(run.id);
    const [outcome] = await world.outcomes();
    expect(outcome).not.toHaveProperty('target');
    expect(world.authorization.assertAllowed).toHaveBeenCalledWith(
      'owner',
      expect.anything(),
      null,
      expect.objectContaining({ webhook: true, assistant: 'codex' }),
    );
  });
});

describe('the machine in a listener request', () => {
  const request = { workflowRevision: 0, workflowId: 'workflow', mappings: {} };
  const patch = { workflowRevision: 0, revision: 1 };
  const running = { startPolicy: 'require-running' };
  const device = { target: { kind: 'device', id: 'phone' } };

  it.each([
    { targetDeviceId: 'phone' },
    device,
    { target: machine, targetDeviceId: machine.uuid },
    { target: machine, startPolicy: 'start-if-needed' },
    { target: machine, profileMode: 'temporary' },
    { target: machine, profileName: 'till' },
    { target: { ...machine, hostId: '' } },
    running,
    { profileMode: 'temporary' },
    { profileName: 'till' },
  ])('refuses %j', (fields) => {
    expect(
      createWebhookListenerSchema.safeParse({ ...request, ...fields }).success,
    ).toBe(false);
    expect(
      updateWebhookListenerSchema.safeParse({ ...patch, ...fields }).success,
    ).toBe(false);
  });
});

it('keeps the fingerprint by which older deliveries are recognized', () => {
  expect(requestFingerprint('test-key', '{"tag":"v1"}', 'POST')).toBe(
    '74d151a7b3e63c9f55d897f3c5e1868bf52e8355be06065a9fd15af9890559d5',
  );
  expect(requestFingerprint('test-key', '{"tag":"v1"}', 'PUT')).toBe(
    'b15f0be05dd421d9988ea51e8457f4f33c29ff443a65c4b963aacc4e2427b265',
  );
});
