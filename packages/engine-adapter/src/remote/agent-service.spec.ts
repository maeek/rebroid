import { describe, it, expect } from 'vitest';
import { silentLog } from '@rebroid/agent-protocol/testing';
import type { LocalEngine } from '../engine/local-engine';
import { fakeEnginePorts } from '../testing';
import { engineAgentService } from './agent-service';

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

describe(engineAgentService.name, () => {
  it('calls an answer the link could not send too large', () => {
    const { service } = setup();
    expect(
      service.encodeError(new Error('over the limits'), 'engine.images.list'),
    ).toMatchObject({ kind: 'too-large' });
  });
});
