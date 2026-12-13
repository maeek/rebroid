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
    const operation = jest.fn(() => Promise.resolve('done'));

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
});
