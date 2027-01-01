import { describe, expect, it } from 'vitest';
import type { ManagementAction } from '@rebroid/core/automation/management/action';
import type { AutomationValueRef } from '@rebroid/core/automation/definition';
import type { ValueScope } from '../condition/value-refs';
import {
  normalizeManagementInput,
  resolveManagementInput,
} from './management-input';

const fields: ManagementAction['fields'] = {
  machine: { type: 'resource', kind: 'virtual-machine', required: true },
  networks: { type: 'resource', kind: 'network', many: true },
  account: {
    type: 'object',
    fields: {
      name: { type: 'string', required: true },
      password: { type: 'string', secret: true },
    },
  },
  memory: { type: 'number', nullable: true },
  used: { type: 'boolean' },
  labels: { type: 'record' },
};
const vm = {
  kind: 'virtual-machine',
  hostId: 'local',
  uuid: '0b6d2c5e-5a0e-4c53-9d0b-3f1f6f0f8a11',
} as const;
const output = (outputKey: string) => ({
  $ref: { source: 'stepOutput', stepId: 'list', outputKey },
});
const known = { label: '', description: '' };
const scope: ValueScope = {
  outputs: new Map([
    [
      'list',
      [
        { ...known, key: 'count', type: 'number' },
        { ...known, key: 'name', type: 'string' },
        { ...known, key: 'networks', type: 'array', kind: 'network' },
      ],
    ],
  ]),
  inputs: [
    { key: 'password', type: 'secret' },
    { key: 'owner', type: 'text' },
    { key: 'picked', type: 'resource', kind: 'virtual-machine' },
  ],
  machineType: 'virtual-machine',
};
const normalize = (input: Record<string, unknown>) =>
  normalizeManagementInput(fields, { machine: vm, ...input }, scope, 'with');
const values: Record<string, unknown> = {
  password: 'hunter2',
  owner: 'Ada',
  picked: JSON.stringify(vm),
  networks: [{ id: 'web', name: 'Web', driver: 'bridge' }],
  name: JSON.stringify(vm),
  target: vm,
};
const read = (ref: AutomationValueRef) => {
  if (ref.source === 'literal') return ref.value;
  return values[ref.source === 'stepOutput' ? ref.outputKey : ref.key];
};
const resolve = (input: Record<string, unknown>) =>
  resolveManagementInput(fields, input, read);

it('reads a yes or no that a step holds as text', () => {
  expect(normalize({ used: 'false' })).toEqual({ machine: vm, used: false });
  expect(() => normalize({ used: 'no' })).toThrow(
    'with.used must be a boolean',
  );
});

it('takes values at any depth and resolves them without labels', () => {
  const input = {
    machine: { $ref: { source: 'runContext', key: 'target' } },
    networks: output('networks'),
    account: {
      name: { $text: '{inputs.owner} the first' },
      password: { $input: 'password' },
    },
    memory: null,
    labels: { team: 'qa' },
  };
  expect(normalize(input)).toEqual(input);
  expect(resolve(input)).toEqual({
    machine: vm,
    networks: [{ id: 'web' }],
    account: { name: 'Ada the first', password: 'hunter2' },
    memory: null,
    labels: { team: 'qa' },
  });
  expect(resolve({ machine: { ...vm, label: 'Build' } })).toEqual({
    machine: vm,
  });
  expect(resolve({ machine: { $input: 'picked' } })).toEqual({ machine: vm });
});

describe('refuses', () => {
  it.each<[string, Record<string, unknown>, string]>([
    ['an unknown field', { size: 1 }, 'with.size is not a field'],
    [
      'an unknown field inside',
      { account: { name: 'a', mail: 'b' } },
      'with.account.mail is not a field',
    ],
    [
      'a missing field inside',
      { account: {} },
      'with.account.name is required',
    ],
    ['another type', { memory: '4' }, 'with.memory must be a number'],
    [
      'an output of another type',
      { memory: output('name') },
      'with.memory needs a number. "list.name" is string.',
    ],
    [
      'a written password',
      { account: { name: 'a', password: 'hunter2' } },
      'with.account.password only takes a secret input',
    ],
    [
      'a password from a text input',
      { account: { name: 'a', password: { $input: 'owner' } } },
      'only takes a secret input',
    ],
    [
      'a secret anywhere else',
      { account: { name: { $input: 'password' } } },
      'is a secret',
    ],
    [
      'a secret inside a text',
      { account: { name: { $text: '{inputs.password}' } } },
      'is a secret',
    ],
    ['an id as text', { machine: vm.uuid }, 'must name an object of the kind'],
    [
      'an object named by a text',
      { machine: { $text: '{inputs.owner}' } },
      'does not accept text',
    ],
    [
      'an object named by an output that is text',
      { machine: output('name') },
      '"list.name" is string',
    ],
    [
      'values inside a record',
      { labels: { team: output('name') } },
      'with.labels.team does not accept a value from elsewhere',
    ],
  ])('%s', (_label, input, message) => {
    expect(() => normalize(input)).toThrow(message);
  });

  it('text that names an object when the step runs', () => {
    expect(() => resolve({ machine: output('name') })).toThrow(
      'does not name an object of the kind "virtual-machine"',
    );
  });

  it('a value that is missing when the step runs', () => {
    expect(() => resolve({ machine: output('gone') })).toThrow(
      'Input "machine" requires "list.gone", but the step returned no value.',
    );
    expect(resolve({ account: { name: { $input: 'gone' } } })).toEqual({
      account: {},
    });
  });
});
