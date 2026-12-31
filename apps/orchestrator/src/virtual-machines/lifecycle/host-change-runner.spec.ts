import { describe, it, expect, beforeEach, vi } from 'vitest';
import { InstanceAdmissionService } from '../../instance-admission/instance-admission.service';
import { HostChangeRunner } from './host-change-runner';

const network = { kind: 'network', hostId: 'a', uuid: 'AB' } as const;
const settle = () => new Promise((resolve) => setImmediate(resolve));

describe('HostChangeRunner', () => {
  let admission: InstanceAdmissionService;
  let runner: HostChangeRunner;
  let log: string[];

  /** Work that logs its start and end and ends when released. */
  const blocked = (name: string) => {
    let release: () => void = () => undefined;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    return {
      release,
      work: async () => {
        log.push(`${name} started`);
        await released;
        log.push(`${name} ended`);
      },
    };
  };

  beforeEach(() => {
    admission = new InstanceAdmissionService();
    runner = new HostChangeRunner(admission);
    log = [];
  });

  it('runs changes of one object one at a time, whatever the case of its UUID', async () => {
    const first = blocked('first');
    const second = blocked('second');
    const running = [
      runner.run(network, first.work),
      runner.run({ ...network, uuid: 'ab' }, second.work),
    ];
    await settle();
    expect(log).toEqual(['first started']);

    first.release();
    second.release();
    await Promise.all(running);
    expect(log).toEqual([
      'first started',
      'first ended',
      'second started',
      'second ended',
    ]);
  });

  it('does not make other objects wait', async () => {
    const first = blocked('first');
    const running = runner.run(network, first.work);
    await runner.run({ ...network, kind: 'pool' }, () => Promise.resolve());
    await runner.run({ ...network, hostId: 'b' }, () => Promise.resolve());

    first.release();
    await running;
  });

  it('runs a change at once beside the queue, unless a restore holds the gate', async () => {
    const first = blocked('first');
    const running = runner.run(network, first.work);
    await expect(runner.runAtOnce(() => Promise.resolve('done'))).resolves.toBe(
      'done',
    );
    first.release();
    await running;

    await admission.close();
    const work = vi.fn();
    await expect(runner.runAtOnce(work)).rejects.toMatchObject({
      response: { code: 'restore_in_progress' },
    });
    expect(work).not.toHaveBeenCalled();
  });

  it('goes on after a change that failed', async () => {
    await expect(
      runner.run(network, () => Promise.reject(new Error('no'))),
    ).rejects.toThrow('no');
    await expect(
      runner.run(network, () => Promise.resolve('yes')),
    ).resolves.toBe('yes');
  });

  it('refuses a change while a restore holds the gate', async () => {
    await admission.close();
    const work = vi.fn();

    await expect(runner.run(network, work)).rejects.toMatchObject({
      response: { code: 'restore_in_progress' },
    });
    expect(work).not.toHaveBeenCalled();
  });

  it('makes a restore wait for running work and its steps on other objects', async () => {
    const step = blocked('step');
    const running = runner.run(
      { kind: 'machine', hostId: 'a', uuid: 'ab' },
      async () => {
        await settle();
        await runner.runAdmitted(network, step.work);
      },
    );
    const closed = admission.close().then(() => log.push('closed'));
    await settle();
    await settle();
    expect(log).toEqual(['step started']);

    step.release();
    await Promise.all([running, closed]);
    expect(log).toEqual(['step started', 'step ended', 'closed']);
  });
});
