import { describe, it, expect } from 'vitest';
import { ConflictException } from '@nestjs/common';
import type { WorkflowTargetProvider } from './contracts/workflow-targets.port';
import { WorkflowTargets } from './workflow-targets';

const provider = { kind: 'device' } as WorkflowTargetProvider;

describe('WorkflowTargets', () => {
  it('finds the provider of a kind', () => {
    const targets = new WorkflowTargets();
    targets.register(provider);

    expect(targets.providerOf('device')).toBe(provider);
  });

  it('refuses a second provider of a kind', () => {
    const targets = new WorkflowTargets();
    targets.register(provider);

    expect(() => targets.register(provider)).toThrow(
      'Workflow target "device" is already registered.',
    );
  });

  it('answers a kind nobody registered with a conflict', () => {
    expect(() => new WorkflowTargets().providerOf('device')).toThrow(
      ConflictException,
    );
  });
});
