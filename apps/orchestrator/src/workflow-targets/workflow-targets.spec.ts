import { describe, it, expect } from 'vitest';
import { ConflictException } from '@nestjs/common';
import { WorkflowTargets } from './workflow-targets';

describe('WorkflowTargets', () => {
  it('answers a kind nobody registered with a conflict', () => {
    expect(() => new WorkflowTargets().providerOf('device')).toThrow(
      ConflictException,
    );
  });
});
