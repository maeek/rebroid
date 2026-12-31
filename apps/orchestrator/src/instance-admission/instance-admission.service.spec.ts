import { describe, it, expect, vi } from 'vitest';
import { ConflictException } from '@nestjs/common';
import {
  InstanceAdmissionDrainTimeoutError,
  InstanceAdmissionService,
} from './instance-admission.service';

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

const restoreConflict = expect.objectContaining({
  response: expect.objectContaining({
    code: 'restore_in_progress',
    retryable: true,
  }),
});

describe('InstanceAdmissionService', () => {
  it('refuses new work with the restore conflict once closed', async () => {
    const admission = new InstanceAdmissionService();
    const operation = vi.fn(() => Promise.resolve('done'));

    await admission.close();

    expect(admission.state).toBe('closed');
    expect(() => admission.assertOpen('device_start')).toThrow(
      ConflictException,
    );
    expect(() => admission.assertOpen('device_start')).toThrow(restoreConflict);
    await expect(admission.admit('workflow_run', operation)).rejects.toEqual(
      restoreConflict,
    );
    expect(operation).not.toHaveBeenCalled();
  });

  it('waits for admitted work to settle before close resolves', async () => {
    const admission = new InstanceAdmissionService();
    const started = deferred();
    const failing = deferred();
    const order: string[] = [];
    const start = admission.admit('device_start', async () => {
      await started.promise;
      order.push('start settled');
      return 'started';
    });
    const upload = admission.admit('upload', async () => {
      await failing.promise;
      order.push('upload settled');
      throw new Error('upload failed');
    });
    void upload.catch(() => undefined);

    const closed = admission.close().then(() => order.push('closed'));
    await Promise.resolve();
    expect(order).toEqual([]);

    failing.resolve();
    started.resolve();
    await closed;

    expect(order).toEqual(['upload settled', 'start settled', 'closed']);
    await expect(start).resolves.toBe('started');
    await expect(upload).rejects.toThrow('upload failed');
  });

  it('stays closed when admitted work outlasts the drain timeout', async () => {
    const admission = new InstanceAdmissionService();
    const stuck = deferred();
    const build = admission.admit('upload', () => stuck.promise);

    await expect(admission.close({ timeoutMs: 5 })).rejects.toThrow(
      InstanceAdmissionDrainTimeoutError,
    );

    expect(admission.state).toBe('closed');
    expect(() => admission.assertOpen('backup')).toThrow(restoreConflict);
    stuck.resolve();
    await build;
  });

  it('admits new work again after reopen', async () => {
    const admission = new InstanceAdmissionService();
    await admission.close();

    admission.reopen();

    expect(admission.state).toBe('open');
    await expect(
      admission.admit('device_change', () => Promise.resolve('changed')),
    ).resolves.toBe('changed');
    await admission.close();
  });

  it('waits for tracked work until it settles, including work tracked after close began', async () => {
    const admission = new InstanceAdmissionService();
    const run = deferred();
    const build = deferred();
    const order: string[] = [];
    admission.track(
      'workflow_run',
      'workflow run run-1 (Open settings)',
      run.promise.then(() => order.push('run settled')),
    );
    const queueing = deferred();
    const queued = admission.admit('upload', async () => {
      await queueing.promise;
      admission.track(
        'upload',
        'image build build-1 (local/custom:1)',
        build.promise.then(() => order.push('build settled')),
      );
    });

    const closed = admission.close().then(() => order.push('closed'));
    queueing.resolve();
    await queued;
    run.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(order).toEqual(['run settled']);

    build.resolve();
    await closed;
    expect(order).toEqual(['run settled', 'build settled', 'closed']);
  });

  it('names the work that outlasted the drain timeout', async () => {
    const admission = new InstanceAdmissionService();
    const run = deferred();
    admission.track(
      'workflow_run',
      'workflow run run-1 (Open settings)',
      run.promise,
    );
    const pull = deferred();
    admission.track(
      'upload',
      'image pull pull-1 (redroid/redroid:14)',
      pull.promise,
    );

    const closing = admission.close({ timeoutMs: 5 });

    await expect(closing).rejects.toBeInstanceOf(
      InstanceAdmissionDrainTimeoutError,
    );
    await expect(closing).rejects.toMatchObject({
      pending: [
        'workflow run run-1 (Open settings)',
        'image pull pull-1 (redroid/redroid:14)',
      ],
      message:
        'Still running: workflow run run-1 (Open settings), image pull pull-1 (redroid/redroid:14).',
    });
    run.resolve();
    pull.resolve();
  });

  it('tells listeners when admission reopens', async () => {
    const admission = new InstanceAdmissionService();
    const listener = vi.fn();
    admission.onReopen(listener);

    await admission.close();
    expect(listener).not.toHaveBeenCalled();
    admission.reopen();

    expect(listener).toHaveBeenCalledTimes(1);
  });
});
