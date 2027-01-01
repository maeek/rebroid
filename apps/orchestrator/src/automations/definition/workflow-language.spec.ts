import { describe, expect, it } from 'vitest';
import type {
  AutomationActionStep,
  AutomationConditionStep,
  AutomationDefinition,
  AutomationRefStep,
  AutomationRepeatStep,
  AutomationSwitchStep,
} from '@rebroid/core/automation/definition';
import { AutomationConditionService } from '../condition/automation-condition.service';
import { commandRegistry } from '../testing/command-registry';
import { AutomationDefinitionNormalizerService } from './automation-definition-normalizer.service';
import { AutomationDefinitionService } from './automation-definition.service';

const service = new AutomationDefinitionService(
  new AutomationDefinitionNormalizerService(
    commandRegistry(),
    new AutomationConditionService(),
  ),
);

const android = { key: 'machine', type: 'android', required: true };
const workflow = (steps: unknown[], inputs: unknown[] = []) => ({
  apiVersion: 'rebroid.io/automation/v3',
  kind: 'Workflow',
  metadata: { name: 'Check' },
  spec: { inputs, steps },
});
const stepsOf = (steps: unknown[], inputs?: unknown[]) =>
  service.normalize(workflow(steps, inputs)).spec.steps;
const refused = (steps: unknown[], inputs?: unknown[]) =>
  expect(() => service.normalize(workflow(steps, inputs)));

const log = (id: string, message: unknown = 'hello') => ({
  id,
  uses: 'debug.log',
  with: { message },
});
const output = (stepId: string, outputKey: string) => ({
  source: 'stepOutput',
  stepId,
  outputKey,
});
const when = (value: unknown, operator: string, compare?: unknown) => ({
  groups: [
    {
      conditions: [
        {
          value,
          operator,
          ...(compare !== undefined && {
            compare: { source: 'literal', value: compare },
          }),
        },
      ],
    },
  ],
});
const create = {
  id: 'create',
  uses: 'rebroid.vm.createFromTemplate',
  with: { template: { id: 'debian', label: 'Debian 13' }, start: true },
};
const remove = {
  id: 'remove',
  uses: 'rebroid.vm.delete',
  with: { machine: { $ref: output('create', 'machine') }, disks: 'own' },
};
const phones = [
  { kind: 'device', id: 'one', label: 'Pixel 8' },
  { kind: 'device', id: 'two' },
];
const onPhones = (steps: unknown[], more: object = {}) => ({
  id: 'phones',
  type: 'machines',
  machineType: 'android',
  on: phones,
  steps,
  ...more,
});
const end = (steps: unknown[]) => ({ id: 'end', type: 'always', steps });

it('keeps a workflow that makes a machine, works on it and always deletes it', () => {
  const definition = service.parseYaml(`
apiVersion: rebroid.io/automation/v3
kind: Workflow
metadata:
  name: Fresh VM check
spec:
  steps:
    - id: create
      name: Create the test machine
      uses: rebroid.vm.createFromTemplate
      with:
        template: { id: 8a4f0c1d-7b2e-4f55-9a61-2d9f0e7b3c10, label: Debian 13 }
        displayName: { $text: "nightly-{run.date}" }
        start: true
      timeoutMs: 1200000
    - id: check
      type: machines
      machineType: virtual-machine
      on: { source: stepOutput, stepId: create, outputKey: machine }
      steps:
        - id: desktop
          uses: screen.waitForText
          with: { text: Activities }
          timeoutMs: 300000
        - { id: proof, uses: screen.capture, with: {} }
    - id: end
      type: always
      steps:
        - id: failed
          type: condition
          condition:
            groups:
              - conditions:
                  - { value: { source: runContext, key: run.failed }, operator: isTrue }
          then:
            - { id: note, uses: debug.log, with: { message: { $text: "{steps.check.failedNames}: {run.error}" } } }
        - id: remove
          uses: rebroid.vm.delete
          with:
            machine: { $ref: { source: stepOutput, stepId: create, outputKey: machine } }
            disks: own
            forceOff: true
`);
  expect(definition.spec.inputs).toEqual([]);
  expect(definition.spec.steps).toMatchObject([
    {
      name: 'Create the test machine',
      with: {
        template: { label: 'Debian 13' },
        displayName: { $text: 'nightly-{run.date}' },
      },
    },
    { type: 'machines', on: { outputKey: 'machine' } },
    { type: 'always', steps: [{ id: 'failed' }, { id: 'remove' }] },
  ]);
  expect(service.parseYaml(service.toYaml(definition))).toEqual(definition);
});

describe('what v1.0.0 does with new keys', () => {
  /**
   * Format v3 is the one of v1.0.0, which drops a key it does not know. So a new key is either one that makes the step
   * unreadable there ("refused"), or only a label. A key that changes what a step does needs a new format or a new type
   * of step.
   */
  type Fate = 'known' | 'refused' | 'label';
  const keys = {
    spec: { inputs: 'known', steps: 'known' },
    action: {
      id: 'known',
      name: 'label',
      keep: 'label',
      uses: 'known',
      with: 'known',
      timeoutMs: 'known',
      onSuccess: 'known',
      onFailure: 'known',
      onTimeout: 'known',
    },
    condition: {
      id: 'known',
      type: 'known',
      name: 'label',
      condition: 'known',
      then: 'known',
      else: 'known',
    },
    switch: {
      id: 'known',
      type: 'known',
      name: 'label',
      value: 'known',
      cases: 'known',
      default: 'known',
    },
    repeat: {
      id: 'known',
      type: 'known',
      name: 'label',
      count: 'known',
      while: 'known',
      forEach: 'refused',
      maxIterations: 'known',
      steps: 'known',
    },
    ref: {
      id: 'known',
      type: 'known',
      name: 'label',
      target: 'known',
      maxJumps: 'known',
    },
  } satisfies {
    spec: Record<keyof AutomationDefinition['spec'], Fate>;
    action: Record<keyof AutomationActionStep, Fate>;
    condition: Record<keyof AutomationConditionStep, Fate>;
    switch: Record<keyof AutomationSwitchStep, Fate>;
    repeat: Record<keyof AutomationRepeatStep, Fate>;
    ref: Record<keyof AutomationRefStep, Fate>;
  };

  it('loses only labels', () => {
    const labels = Object.values(keys).flatMap((fates: Record<string, Fate>) =>
      Object.keys(fates).filter((key) => fates[key] === 'label'),
    );
    expect(new Set(labels)).toEqual(new Set(['name', 'keep']));
    // It reads a repeat without count and while as an error, so For each never stands beside one of them.
    for (const mode of [
      { count: 2 },
      { while: when(output('a', 'b'), 'exists') },
    ])
      refused([
        {
          id: 'loop',
          type: 'repeat',
          ...mode,
          forEach: { items: ['a'] },
          maxIterations: 2,
          steps: [log('body')],
        },
      ]).toThrow('can only define one of count, while and forEach');
  });
});

describe('texts', () => {
  it('leaves braces in a plain text as they are', () => {
    const text = '{run.date} {{x}} {steps.nope.nope} {"json": true}';
    expect(stepsOf([log('note', text)])).toEqual([log('note', text)]);
  });

  it('takes values that exist at this place and are text', () => {
    const text =
      '{{run.date} is {run.date}, {inputs.release}, {steps.first.summary}';
    const inputs = [
      { key: 'release', type: 'text' },
      { key: 'password', type: 'secret' },
    ];
    expect(
      stepsOf([log('first'), log('second', { $text: text })], inputs)[1],
    ).toEqual(log('second', { $text: text }));
    const refusedText = (written: string) =>
      refused([log('first', { $text: written })], inputs);
    refusedText('{run.dat}').toThrow(
      'has "{run.dat}", which is not a value of a workflow. Write "{{" for a brace.',
    );
    refusedText('{steps.later.summary}').toThrow('must reference an earlier');
    refusedText('{inputs.password}').toThrow('is a secret');
    refusedText('{target.name}').toThrow('about the machine of the run');
    refusedText('{run.error}').toThrow('only known in the steps that always');
  });

  it('refuses them where a text from outside is refused', () => {
    refused(
      [
        {
          id: 'shell',
          uses: 'android.adbShell',
          with: { command: { $text: 'echo {run.date}' } },
        },
      ],
      [android],
    ).toThrow('does not accept a text with values in it');
  });
});

describe('without a machine', () => {
  it('refuses steps that need one and says how to get one', () => {
    refused([{ id: 'tap', uses: 'android.tap', with: { x: 1, y: 1 } }]).toThrow(
      'This workflow runs without a machine. These steps do not work there: "tap" (android.tap). To run on a machine, add an input with the key "machine" and one of the types android, docker, virtual-machine, container-workspace.',
    );
  });
});

describe('machines', () => {
  it('checks the steps against the type of the block', () => {
    const tap = { id: 'tap', uses: 'android.tap', with: { x: 1, y: 1 } };
    const settings = {
      startIfNeeded: true,
      whenBusy: 'skip',
      onMachineFailure: 'ignore',
    };
    expect(stepsOf([onPhones([tap], settings)])).toMatchObject([
      onPhones([{ id: 'tap' }], settings),
    ]);
    refused(
      [
        onPhones([tap], {
          machineType: 'docker',
          on: [{ kind: 'container', name: 'web' }],
        }),
      ],
      [android],
    ).toThrow('"tap" (android.tap on Docker containers)');
  });

  it('names machines of its type, each once', () => {
    const refusedOn = (on: unknown, steps: unknown[] = []) =>
      refused([...steps, onPhones([log('note')], { on })]);
    refusedOn([]).toThrow('must name from 1 to 50 machines');
    refusedOn([{ kind: 'container', name: 'web' }]).toThrow(
      'spec.steps[0].on[0] must name a device.',
    );
    refusedOn([phones[1], { ...phones[1], label: 'Again' }]).toThrow(
      'on[1] is there twice',
    );
    refusedOn(output('create', 'machine'), [create]).toThrow(
      'must be a list of machines of the type android, or an output or input that names them',
    );
    refusedOn(output('create', 'name'), [create]).toThrow('must be a list');
    refused([onPhones([log('note')], { on: { source: 'literal' } })]).toThrow(
      'must be a list',
    );
  });

  it('starts only Android devices by itself and holds no other block', () => {
    refused([
      onPhones([log('note')], {
        machineType: 'docker',
        on: [{ kind: 'container', name: 'web' }],
        startIfNeeded: true,
      }),
    ]).toThrow('is for Android devices');
    refused([onPhones([{ ...onPhones([log('note')]), id: 'inner' }])]).toThrow(
      'Step "inner" cannot run on machines inside "phones"',
    );
  });

  it('shows the steps in it to nothing outside', () => {
    refused([
      onPhones([log('inside')]),
      log('after', { $text: '{steps.inside.summary}' }),
    ]).toThrow('must reference an earlier step');
    refused([
      onPhones([log('inside')]),
      end([log('note', { $text: '{steps.inside.summary}' })]),
    ]).toThrow('must reference an earlier step');
  });
});

it('runs another workflow on a machine that a step gave, with texts as its inputs', () => {
  const call = (input: object) => ({
    id: 'call',
    uses: 'workflow.run',
    with: { workflow: { id: 'tests', label: 'Tests' }, ...input },
  });
  const inputs = { branch: { $text: 'on {steps.create.name}' }, mode: 'fast' };
  const machine = { $ref: output('create', 'machine') };
  const steps = [create, call({ machine, inputs })];
  expect(stepsOf(steps)).toMatchObject(steps);
  expect(
    stepsOf([call({}), log('note', { $text: '{steps.call.status}' })]),
  ).toHaveLength(2);
  const refusedWith = (input: object) => refused([create, call(input)]);
  refusedWith({ workflow: undefined }).toThrow('with.workflow is required');
  refusedWith({ wait: false }).toThrow('with.wait is not a field');
  refusedWith({ machine: { kind: 'device' } }).toThrow(
    'with.machine must name a machine',
  );
  refusedWith({ machine: { $ref: output('create', 'name') } }).toThrow(
    'with.machine must name a machine',
  );
  // What a secret or an object goes into is known when the other workflow starts.
  const picked = [
    {
      ...call({ inputs: { where: { $ref: output('create', 'machine') } } }),
      id: 'again',
    },
  ];
  expect(stepsOf([create, ...picked])).toMatchObject([create, ...picked]);
  const secret = { key: 'password', type: 'secret' };
  const passed = [call({ inputs: { password: { $input: 'password' } } })];
  expect(stepsOf(passed, [secret])).toMatchObject(passed);
  refused(
    [call({ inputs: { note: { $text: 'It is {inputs.password}' } } })],
    [secret],
  ).toThrow('is a secret');
});

describe('always at the end', () => {
  it('is only the last step of the workflow or of a block on machines', () => {
    const atEnd = end([log('note')]);
    expect(stepsOf([log('first'), atEnd])).toHaveLength(2);
    expect(stepsOf([onPhones([log('first'), atEnd])])).toHaveLength(1);
    const message = 'must be the last step of the workflow';
    refused([atEnd, log('first')]).toThrow(message);
    refused([
      { id: 'loop', type: 'repeat', count: 2, steps: [log('a'), atEnd] },
    ]).toThrow(message);
    refused([end([{ ...atEnd, id: 'inner' }])]).toThrow(message);
  });

  it('reads every step before it, also one in a branch', () => {
    const branch = {
      id: 'maybe',
      type: 'condition',
      condition: when({ source: 'runContext', key: 'trigger' }, 'exists'),
      then: [create],
    };
    expect(stepsOf([branch, end([remove])])).toHaveLength(2);
    refused([branch, remove]).toThrow('must reference an earlier step');
  });
});

it.each([
  ['into', [onPhones([log('inside')])], 'inside'],
  ['into the end of', [onPhones([log('a'), end([log('inside')])])], 'inside'],
])('refuses a jump %s a block', (_label, steps, target) => {
  refused([...steps, { id: 'back', type: 'ref', target, maxJumps: 1 }]).toThrow(
    'must be an earlier step in its list or an enclosing block',
  );
});

it.each([
  ['machines', (steps: unknown[]) => onPhones(steps)],
  ['always', end],
])('refuses a jump out of %s and allows one inside', (_label, block) => {
  const back = (target: string) => ({
    id: 'back',
    type: 'ref',
    target,
    maxJumps: 1,
  });
  expect(
    stepsOf([log('before'), block([log('inside'), back('inside')])]),
  ).toHaveLength(2);
  for (const target of ['before', String(block([]).id)])
    refused([log('before'), block([log('inside'), back(target)])]).toThrow(
      'must be an earlier step in its list or an enclosing block',
    );
});

describe('repeat', () => {
  const loop = (more: object, steps: unknown[] = [log('body')]) => ({
    id: 'loop',
    type: 'repeat',
    steps,
    ...more,
  });

  it('asks while about the results of its own body', () => {
    const until = (stepId: string) =>
      loop({
        while: when(output(stepId, 'summary'), 'notEquals', 'done'),
        maxIterations: 5,
      });
    expect(stepsOf([until('body')])).toHaveLength(1);
    refused([until('other')]).toThrow('must reference an earlier step');
  });

  it('goes through a list and gives each entry to its steps', () => {
    const items = [{ id: 'a', label: 'First' }, { id: 'b' }];
    const forEach = {
      items,
      where: [{ key: 'label', operator: 'exists' }],
      skip: 0,
      limit: 3,
    };
    const each = {
      ...create,
      with: { template: { $ref: output('loop', 'item') }, start: false },
    };
    expect(stepsOf([loop({ forEach }, [each])])).toEqual([
      loop({ forEach, maxIterations: 3 }, [each]),
    ]);
    refused([loop({ forEach: { items } })]).toThrow('maxIterations must be');
    refused([
      log('a'),
      loop({ forEach: { items: output('a', 'summary') } }),
    ]).toThrow('must be a list, or an output that is one');
    refused([
      loop({
        forEach: { items: ['a'], where: [{ key: 'name', operator: 'exists' }] },
      }),
    ]).toThrow('must name one of item');
  });
});

describe('inputs that pick an object', () => {
  const template = { key: 'template', type: 'resource', kind: 'vm-template' };

  it('fill a field of their kind only', () => {
    const fromInput = (key: string) => ({
      ...create,
      with: { ...create.with, template: { $input: key } },
    });
    const inputs = [
      template,
      { key: 'host', type: 'resource', kind: 'host' },
      { key: 'text', type: 'text' },
    ];
    expect(stepsOf([fromInput('template')], inputs)).toEqual([
      fromInput('template'),
    ]);
    refused([fromInput('host')], inputs).toThrow('"host" is host.');
    refused([fromInput('text')], inputs).toThrow('"text" is string.');
    refused([log('note', { $input: 'template' })], inputs).toThrow(
      'takes text, and the input "template" picks an object',
    );
  });

  it('never choose what a step that loses data is about', () => {
    refused(
      [{ ...remove, with: { machine: { $input: 'vm' }, disks: 'own' } }],
      [{ key: 'vm', type: 'resource', kind: 'virtual-machine' }],
    ).toThrow(
      'spec.steps[0].with.machine can lose data, so the input "vm" cannot pick its object.',
    );
  });

  it('say what they pick', () => {
    for (const wrong of [{ kind: 'car' }, { default: '{}' }])
      refused([log('note')], [{ ...template, ...wrong }]).toThrow(
        'The input "template" picks an object.',
      );
  });
});

it('refuses a value that holds itself', () => {
  const items: unknown[] = [];
  items.push(items);
  refused([
    {
      id: 'loop',
      type: 'repeat',
      forEach: { items },
      maxIterations: 1,
      steps: [log('body')],
    },
  ]).toThrow('more than 500 levels deep');
});
