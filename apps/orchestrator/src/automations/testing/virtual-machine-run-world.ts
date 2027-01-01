import { vi } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import type { AutomationDefinitionStep } from '@rebroid/core/automation/definition';
import { runFailures } from '@rebroid/core/automation/run-failures';
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types';
import { SerialQueue } from '../../common/serial-queue';
import type { FeatureFlagKey } from '../../feature-flags/feature-flag.registry';
import { FeatureDisabledException } from '../../feature-flags/feature-flags.service';
import { InstanceAdmissionService } from '../../instance-admission/instance-admission.service';
import { MetricsService } from '../../metrics/metrics.service';
import {
  type MachinePowerPort,
  type MachineSnapshotPort,
  type MachineStatePort,
} from '../../workflow-targets/contracts/machine-ports';
import type {
  AdmitTarget,
  VirtualMachineTarget,
} from '../../workflow-targets/contracts/workflow-targets.port';
import { AutomationConditionService } from '../condition/automation-condition.service';
import { readStoredAutomationDefinition } from '../definition/stored-automation-definition';
import { Automation } from '../entities/automation.entity';
import type { ManagementGateway } from '../management/management-gateway';
import { MachineClaims } from '../management/machine-claims';
import { ManagementStepsService } from '../management/management-steps.service';
import { NoMachineTargetProvider } from '../../workflow-targets/no-machine-target.provider';
import { AutomationTrigger } from '../entities/automation-trigger.entity';
import { AutomationRunEvent } from '../entities/automation-run-event.entity';
import {
  AutomationRun,
  AutomationRunTrigger,
} from '../entities/automation-run.entity';
import { AutomationRunEventBus } from '../events/automation-run-event-bus.service';
import { AutomationRunEventsRepository } from '../persistence/automation-run-events.repository';
import { AutomationRunsRepository } from '../persistence/automation-runs.repository';
import { AutomationRunRequestsService } from '../services/automation-run-requests.service';
import { AutomationsDtoMapper } from '../services/automations-dto-mapper.service';
import { androidWorkflowTargets } from '../../android-apps/testing/android-workflow-targets';
import { commandRegistry } from './command-registry';
import { storedDefinitionJson } from './stored-definition-json';
import { AutomationRunAdmissionService } from '../runner/automation-run-admission.service';
import type { AutomationRunTargetOptions } from '../runner/automation-runner-options';
import { AutomationRunExecutionService } from '../runner/automation-run-execution.service';
import { AutomationRunnerRecorderService } from '../runner/automation-runner-recorder.service';
import { AutomationRunnerService } from '../runner/automation-runner.service';
import type { AutomationStepResult } from '../runner/automation-runner.types';
import { ChildRunStepsService } from '../runner/child-run-steps.service';
import { AutomationStepExecutorService } from '../runner/automation-step-executor.service';
import { openTestDatabase } from '../../database/testing/open-test-database';

/** The machine that the scripted target has, on two hosts. */
export const machine = {
  kind: 'virtual-machine',
  hostId: 'host-a',
  uuid: 'a0000000-0000-4000-8000-000000000001',
} as const satisfies VirtualMachineTarget;

/** Two more machines on the same host. */
export const otherMachines = [2, 3].map((number) => ({
  ...machine,
  uuid: `a0000000-0000-4000-8000-00000000000${number}`,
}));

const machineUuids = new Set(
  [machine, ...otherMachines].map(({ uuid }) => uuid),
);

export const step = (
  uses: string,
  fields: Partial<AutomationDefinitionStep> = {},
): AutomationDefinitionStep =>
  ({ id: uses.replace('.', '-'), uses, with: {}, ...fields }) as never;

/** The engine over a real database, with a scripted virtual machine as its target. */
export const openVirtualMachineRunWorld = async () => {
  const db = await openTestDatabase([
    Automation,
    AutomationRun,
    AutomationRunEvent,
    AutomationTrigger,
  ]);
  const queue = new SerialQueue();
  const runs = new AutomationRunsRepository(
    db.getRepository(AutomationRun),
    queue,
  );
  const metrics = new MetricsService();
  const events = new AutomationRunEventBus(
    new AutomationRunEventsRepository(
      db.getRepository(AutomationRunEvent),
      db,
      metrics,
      androidWorkflowTargets(),
      queue,
    ),
    { publish: () => undefined },
  );
  const off = new Set<FeatureFlagKey>();
  const features = {
    isEnabled: (key: FeatureFlagKey) => !off.has(key),
    assertEnabled: (key: FeatureFlagKey) => {
      if (off.has(key))
        throw new FeatureDisabledException(key, `${key} is turned off.`);
    },
  };
  const power = {
    start: vi.fn(async () => ({ alreadyRunning: false })),
    shutdown: vi.fn(async () => 'requested' as const),
    forceOff: vi.fn(async () => 'off' as const),
    restart: vi.fn(async () => 'requested' as const),
    pause: vi.fn(async () => ({ alreadyPaused: false })),
    resume: vi.fn(async () => ({ alreadyRunning: false })),
  } satisfies MachinePowerPort;
  const state = {
    read: vi.fn(async () => ({
      state: 'running' as const,
      health: null,
    })),
    waitFor: vi.fn<
      (...args: Parameters<MachineStatePort['waitFor']>) => Promise<void>
    >(async () => undefined),
  };
  const snapshots = {
    create: vi.fn<
      (...args: Parameters<MachineSnapshotPort['create']>) => Promise<void>
    >(async () => undefined),
    revert: vi.fn<
      (...args: Parameters<MachineSnapshotPort['revert']>) => Promise<void>
    >(async () => undefined),
    delete: vi.fn<
      (...args: Parameters<MachineSnapshotPort['delete']>) => Promise<void>
    >(async () => undefined),
  };
  const reauthorize = vi.fn<
    (...args: [AbortSignal?, string?]) => Promise<void>
  >(async () => undefined);
  /** The account of the run no longer has the machine. */
  const machineLost = { value: false };
  const assertHeld = () => {
    if (machineLost.value)
      throw new NotFoundException('Virtual machine was not found.');
  };
  /** Sees every use of a machine by a step, and fails or holds the step when a test makes it. */
  const use = vi.fn<(target: VirtualMachineTarget) => Promise<void>>(
    async () => undefined,
  );
  /** Sees every request for the machine, and refuses it when a test makes it throw. */
  const admit = vi.fn<(...args: [AdmitTarget]) => void>();
  /** Sees every machine that a run takes, and keeps it from the run when a test makes it throw. */
  const prepare = vi.fn<() => void>();
  const targets = androidWorkflowTargets({}, features);
  targets.register({
    kind: 'virtual-machine',
    feature: 'feature.virtual-machines',
    featureOffMessage: 'Virtual machines are off.',
    busyMessage: runFailures.virtualMachineBusy,
    admit: async (request) => {
      admit(request);
      const { target } = request;
      if (target.kind !== 'virtual-machine' || !machineUuids.has(target.uuid))
        throw new NotFoundException('Virtual machine was not found.');
      return { targetKind: target.kind, targetHostId: target.hostId };
    },
    prepare: async ({ target }) => {
      prepare();
      if (target.kind !== 'virtual-machine')
        throw new Error('The run has another kind of target.');
      return {
        grant: { canUseInternet: false },
        binding: { targetProfileMode: null, targetProfileName: null },
        conditionValues: () => {
          assertHeld();
          return { target: { name: 'web' } };
        },
        adapters: () => ({ power, state, snapshots }),
        reauthorize,
        holdsDuring: () => true,
        confirm: async () => assertHeld(),
        use: async (_grant, _signal, operation) => {
          features.assertEnabled('feature.virtual-machines');
          assertHeld();
          await use(target);
          return operation({ power, state, snapshots });
        },
      };
    },
  });
  new NoMachineTargetProvider(targets, features as never);
  /** Web, which does the management steps. */
  const act = vi.fn<ManagementGateway['act']>(async () => ({
    state: 'done',
    outputs: {},
    text: 'Done.',
  }));
  const gateway: ManagementGateway = {
    act: (...request) => act(...request),
  };
  const commands = commandRegistry();
  /** The web service, which knows the account of a run. */
  const authorization = {
    assertAllowed: vi.fn(async () => ({ canUseInternet: false })),
  };
  /** The workflow as it is stored now, which a queued run reads again. */
  const saved = { workflow: new Automation() };
  /** Other workflows of the account, for steps that run them. */
  const workflows = new Map<string, Automation>();
  const egress = {
    restoreRun: async () => true,
    restorePending: async () => true,
    assertRunRoutesAvailable: async () => undefined,
  };
  const ephemeral = { delete: () => undefined };
  const conditions = new AutomationConditionService();
  const claims = new MachineClaims();
  const execution = new AutomationRunExecutionService(
    runs,
    events,
    {
      resolve: async () => ({
        entity: saved.workflow,
        definition: readStoredAutomationDefinition(
          saved.workflow.definitionJson,
        ),
        ephemeral: false,
      }),
    } as never,
    new AutomationStepExecutorService(
      commands,
      {} as never,
      new AutomationRunnerRecorderService(events),
      conditions,
      new ManagementStepsService(gateway, runs, events, targets, claims),
      new ChildRunStepsService(
        conditions,
        {
          findByOwnerAndId: async (_owner: string, id: string) =>
            workflows.get(id) ?? null,
        } as never,
        targets,
      ),
    ),
    targets,
    ephemeral as never,
    metrics,
    features as never,
    egress as never,
    authorization as never,
    commands,
  );
  const starts = new AutomationRunAdmissionService(
    features as never,
    commands,
    {} as never,
    targets,
    authorization as never,
  );
  const runner = new AutomationRunnerService(
    runs,
    events,
    ephemeral as never,
    execution,
    metrics,
    features as never,
    starts,
    new InstanceAdmissionService(),
    egress as never,
    targets,
    claims,
  );
  const named = (
    id: string,
    name: string,
    steps: AutomationDefinitionStep[],
    type: WorkflowMachineType | null,
    inputs: object[],
  ) =>
    Object.assign(new Automation(), {
      id,
      ownerUserId: 'owner',
      name,
      definitionJson: storedDefinitionJson(
        {
          spec: {
            inputs: [
              ...(type ? [{ key: 'machine', type, required: true }] : []),
              ...inputs,
            ],
            steps,
          },
        },
        { withoutMachine: type === null },
      ),
    });
  const workflowOf = (
    steps: AutomationDefinitionStep[],
    type: WorkflowMachineType | null = 'virtual-machine',
    inputs: object[] = [],
  ) => (saved.workflow = named('workflow', 'Nightly', steps, type, inputs));
  const finished = async (id: string) => {
    for (;;) {
      const run = await runs.findById(id);
      if (run?.completedAt) return run;
      await new Promise((resolve) => setImmediate(resolve));
    }
  };
  return {
    db,
    runs,
    runner,
    starts,
    targets,
    admit,
    prepare,
    features,
    off,
    machineLost,
    power,
    state,
    snapshots,
    reauthorize,
    authorization,
    act,
    finished,
    use,
    edit: workflowOf,
    /** Saves another workflow, which is known by its name. */
    saveOther: (
      name: string,
      steps: AutomationDefinitionStep[],
      type: WorkflowMachineType | null = null,
      inputs: object[] = [],
    ) => workflows.set(name, named(name, name, steps, type, inputs)),
    start: (
      steps: AutomationDefinitionStep[],
      target: VirtualMachineTarget = machine,
    ) =>
      runner.enqueue(workflowOf(steps), AutomationRunTrigger.Manual, {
        targetKind: target.kind,
        targetHostId: target.hostId,
        targetDeviceId: target.uuid,
      }),
    /** Starts the workflow without a machine. */
    startAlone: (
      steps: AutomationDefinitionStep[],
      trigger: AutomationRunTrigger = AutomationRunTrigger.Manual,
      options: AutomationRunTargetOptions = {},
    ) => runner.enqueue(workflowOf(steps, null), trigger, options),
    /** Requests a run as the controller does. */
    request: new AutomationRunRequestsService(
      runs,
      runner,
      new AutomationsDtoMapper({} as never),
      {
        getEntity: async () =>
          saved.workflow.id
            ? saved.workflow
            : workflowOf([step('machine.shutdown')]),
      } as never,
      { assertOwnerAccess: async () => ({}) } as never,
      {} as never,
    ),
    results: async (runId: string) =>
      (
        await db.query<{ resultJson: string }[]>(
          'SELECT resultJson FROM automation_run_step_results WHERE runId = ? ORDER BY sequence',
          [runId],
        )
      ).map(({ resultJson }) => JSON.parse(resultJson) as AutomationStepResult),
  };
};
