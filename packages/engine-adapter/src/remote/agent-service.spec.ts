import { describe, it, expect } from 'vitest';
import type { WireError } from '@rebroid/agent-protocol';
import { silentLog } from '@rebroid/agent-protocol/testing';
import { EngineError } from '../contracts/engine-error';
import type { LocalEngine } from '../engine/local-engine';
import { engineOperations } from '../operations/engine-operations';
import { fakeEnginePorts, fakeId } from '../testing';
import { engineAgentService } from './agent-service';
import { decodeEngineError, encodeEngineError } from './wire-errors';

const setup = () => {
  const fake = fakeEnginePorts({ hostId: 'h1' });
  const service = engineAgentService({
    hostId: 'h1',
    // Only the feed uses it.
    engine: {} as LocalEngine,
    ports: fake.ports,
    log: silentLog,
  });
  /** Calls an operation as the link does. */
  const run = async (name: string, ...args: unknown[]) => {
    const operation = service.operations[name];
    if (operation.kind !== 'read' && operation.kind !== 'change')
      throw new Error(`There is no call ${name}.`);
    return operation.run(
      operation.input.parse(args),
      new AbortController().signal,
    );
  };
  return { ...fake, service, run };
};

const failureOf = (work: Promise<unknown>) =>
  work.then(
    () => {
      throw new Error('It did not fail.');
    },
    (error: unknown) => error as Error,
  );

describe(engineAgentService.name, () => {
  it('serves every operation of the table and its feed, and nothing else', () => {
    const { service } = setup();
    const names = Object.entries(engineOperations).flatMap(([port, methods]) =>
      Object.keys(methods).map((method) => `engine.${port}.${method}`),
    );
    expect(service.name).toBe('engine');
    expect(Object.keys(service.operations).sort()).toEqual(
      ['engine.feed', ...names].sort(),
    );
  });

  it('takes no request for another host', () => {
    const { service } = setup();
    const { list, inspect } = {
      list: service.operations['engine.containers.list'],
      inspect: service.operations['engine.containers.inspect'],
    };
    if (list.kind !== 'read' || inspect.kind !== 'read') throw new Error();
    expect(list.input.safeParse(['h1']).success).toBe(true);
    expect(list.input.safeParse(['h2']).success).toBe(false);
    const ref = (hostId: string) => [{ hostId, id: 'db' }];
    expect(inspect.input.safeParse(ref('h1')).success).toBe(true);
    expect(inspect.input.safeParse(ref('h2')).success).toBe(false);
  });

  it('fails with an error that can be logged and one for the caller', async () => {
    const { service, run, fail } = setup();
    const cause = new Error('env SECRET=hunter2');
    fail(
      'containers.stop',
      new EngineError('conflict', 'db is busy.', { cause }),
    );
    const error = await failureOf(
      run('engine.containers.stop', { hostId: 'h1', id: 'db' }),
    );
    expect(error.message).toBe(
      'The container engine operation failed: conflict.',
    );
    expect(error.stack).not.toContain('db is busy');
    expect(error.cause).toBeUndefined();
    const wire = service.encodeError(error, 'engine.containers.stop');
    expect(wire).toEqual({
      type: 'engine',
      kind: 'conflict',
      message: 'db is busy.',
    });
  });

  it('calls an answer the link could not send too large', () => {
    const { service } = setup();
    expect(
      service.encodeError(new Error('over the limits'), 'engine.images.list'),
    ).toMatchObject({ kind: 'too-large' });
  });

  it('hides the environment of managed containers only', async () => {
    const { run, state } = setup();
    const Env = ['PASSWORD=hunter2=x', 'EMPTY=', 'BARE'];
    for (const name of ['db', 'machine'])
      Object.assign(state.container(name).Config, { Env });
    const inspected = async (id: string) =>
      (
        (await run('engine.containers.inspect', { hostId: 'h1', id })) as {
          inspect: { Id: string; Config: { Env: string[]; Image: string } };
        }
      ).inspect;
    expect((await inspected('db')).Config.Env).toEqual(Env);
    const managed = await inspected('machine');
    expect(managed).toMatchObject({
      Id: fakeId('machine'),
      Config: {
        Image: 'web:1',
        Env: ['PASSWORD=(hidden)', 'EMPTY=(hidden)', 'BARE=(hidden)'],
      },
    });
    expect(state.container('machine').Config.Env).toEqual(Env);
  });
});

describe('errors on the wire', () => {
  it('arrive as they left, without their causes', () => {
    const error = new EngineError('refused', 'Not this one.', {
      cause: new Error('secret'),
    });
    const wire = encodeEngineError(error);
    expect(JSON.stringify(wire)).not.toContain('secret');
    expect(decodeEngineError(wire)).toMatchObject({
      kind: 'refused',
      message: 'Not this one.',
    });
  });

  it('say nothing of an error that is not the adapter’s own', () => {
    expect(encodeEngineError(new Error('secret'))).toMatchObject({
      kind: 'failed',
      message: 'The container engine could not complete the operation.',
    });
  });

  it.each<[unknown, string, string]>([
    [{ type: 'engine', kind: 'exploded', message: 'a\nb' }, 'failed', 'a b'],
    [
      { type: 'libvirt', message: 'x' } satisfies WireError,
      'failed',
      'The container engine could not complete the operation.',
    ],
    [
      undefined,
      'failed',
      'The container engine could not complete the operation.',
    ],
  ])('are read from any agent: %j', (wire, kind, message) => {
    expect(decodeEngineError(wire)).toMatchObject({ kind, message });
  });
});
