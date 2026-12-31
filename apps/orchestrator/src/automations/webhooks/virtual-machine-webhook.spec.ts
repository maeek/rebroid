import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  updateWebhookListenerSchema,
  createWebhookListenerSchema,
  type UpdateWebhookListener,
  type CreateWebhookListener,
} from '@rebroid/core/contracts/workflow-webhooks';
import { ConflictException, NotFoundException } from '@nestjs/common';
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

  it('takes the same UUID on two hosts for two machines, and one machine for one run', async () => {
    let finish = () => {};
    world.power.shutdown.mockReturnValue(
      new Promise<'requested'>(
        (resolve) => (finish = () => resolve('requested')),
      ),
    );
    await world.listen();
    await world.listen({ target: onOtherHost });
    await world.listen();
    await world.deliver();
    expect(await world.outcomes()).toMatchObject([
      { status: 'queued', target: machine },
      { status: 'queued', target: onOtherHost },
      { status: 'target_busy', target: machine },
    ]);
    const runs = await world.runs();
    expect(runs.map(({ targetHostId }) => targetHostId)).toEqual([
      'host-a',
      'host-b',
    ]);
    finish();
    await Promise.all(runs.map(({ id }) => world.finished(id)));
  });

  it('never takes the machine, its host or its type from the payload', async () => {
    await expect(
      world.listen({ mappings: { machine: '/machine' } }),
    ).rejects.toThrow('"machine" is the machine of the run.');
    await world.listen();
    await world.deliver({
      tag: 'v1',
      machine: onOtherHost.uuid,
      target: onOtherHost,
      hostId: 'host-b',
      targetKind: 'container',
    });
    const [run] = await world.runs();
    expect(run).toMatchObject({
      targetKind: 'virtual-machine',
      targetHostId: 'host-a',
      targetDeviceId: machine.uuid,
    });
    await world.finished(run.id);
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

  it('saves a listener while the host of its machine is away, but none on a machine of somebody else', async () => {
    refuseMachine(runFailures.hostAway)();
    await expect(world.listen()).resolves.toMatchObject({
      listeners: [{ target: machine }],
    });
    world.admit.mockImplementation(() => {
      throw new NotFoundException('Virtual machine was not found.');
    });
    await expect(world.listen()).rejects.toMatchObject({ status: 404 });
    world.off.add('feature.virtual-machines');
    await expect(world.listen()).rejects.toMatchObject({
      response: { code: 'feature_disabled' },
    });
  });

  it('replaces the machine of a listener as a whole, and keeps it when the edit names none', async () => {
    const { listeners } = await world.listen();
    const { id } = listeners[0];
    await world.update(id, { mappings: {} });
    expect(await world.rows()).toEqual([
      {
        targetKind: 'virtual-machine',
        targetHostId: 'host-a',
        targetDeviceId: machine.uuid,
        revision: 2,
      },
    ]);
    const moved = await world.update(id, { revision: 2, target: onOtherHost });
    expect(moved.listeners).toMatchObject([
      { target: onOtherHost, revision: 3, mappings: {} },
    ]);
    expect(await world.rows()).toEqual([
      {
        targetKind: 'virtual-machine',
        targetHostId: 'host-b',
        targetDeviceId: machine.uuid,
        revision: 3,
      },
    ]);
    // Somebody still has the form open that showed the first machine.
    await expect(
      world.update(id, { revision: 2, target: machine }),
    ).rejects.toMatchObject({ status: 409 });
    expect(await world.rows()).toMatchObject([{ targetHostId: 'host-b' }]);
  });

  it('moves a listener from a device to a virtual machine without what it kept about the device', async () => {
    const { listeners } = await world.listen();
    await world.db.query(
      `UPDATE workflow_webhook_listeners SET targetKind = NULL, targetHostId = '', targetDeviceId = 'phone',
         configJson = json_set(configJson, '$.targetDeviceId', 'phone', '$.profileMode', 'persistent', '$.profileName', 'till', '$.startPolicy', 'start-if-needed')`,
    );
    const { listeners: moved } = await world.update(listeners[0].id, {
      target: machine,
    });
    expect(moved).toMatchObject([
      {
        target: machine,
        targetDeviceId: machine.uuid,
        startPolicy: 'require-running',
      },
    ]);
    expect(moved[0].profileMode).toBeUndefined();
    expect(moved[0].profileName).toBeUndefined();
  });
});

describe('the machine in a listener request', () => {
  const request = { workflowRevision: 0, workflowId: 'workflow', mappings: {} };
  const patch = { workflowRevision: 0, revision: 1 };
  const running = { startPolicy: 'require-running' };
  const device = { target: { kind: 'device', id: 'phone' } };

  it.each([
    { targetDeviceId: 'phone', ...running },
    { targetDeviceId: 'phone', startPolicy: 'start-if-needed' },
    { ...device, ...running, profileMode: 'persistent', profileName: 'till' },
    { target: machine },
    { target: machine, ...running },
    // Refused later, with a text of its own.
    { target: container },
  ])('accepts %j', (fields) => {
    expect(
      createWebhookListenerSchema.safeParse({ ...request, ...fields }).success,
    ).toBe(true);
    expect(
      updateWebhookListenerSchema.safeParse({ ...patch, ...fields }).success,
    ).toBe(true);
  });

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

  it('needs a machine for a new listener only', () => {
    expect(createWebhookListenerSchema.safeParse(request).success).toBe(false);
    expect(updateWebhookListenerSchema.safeParse(patch).success).toBe(true);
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
