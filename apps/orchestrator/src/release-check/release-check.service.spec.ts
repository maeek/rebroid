import { it, expect, beforeEach, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { readLatestRelease } from './read-latest-release';
import { ReleaseCheckService } from './release-check.service';

vi.mock('./read-latest-release', () => ({ readLatestRelease: vi.fn() }));

const read = vi.mocked(readLatestRelease);
const release = (version: string) => ({
  version,
  url: `https://github.com/maeek/rebroid/releases/tag/${version}`,
  publishedAt: null,
});
const serviceOf = (version: string) =>
  new ReleaseCheckService(
    new ConfigService({ app: { rebroidVersion: version } }),
  );

beforeEach(() => read.mockReset());

it('knows nothing before the first check', () => {
  expect(serviceOf('v1.0.0').state()).toEqual({
    currentVersion: 'v1.0.0',
    latest: null,
    updateAvailable: false,
    checkedAt: null,
    failed: false,
  });
});

it('finds a newer release', async () => {
  read.mockResolvedValue(release('v1.1.0'));
  const service = serviceOf('v1.0.0');
  await service.checkOnSchedule();
  expect(service.state()).toMatchObject({
    latest: { version: 'v1.1.0' },
    updateAvailable: true,
    failed: false,
  });
});

it('keeps what it knew when a check fails, and fails the task', async () => {
  const service = serviceOf('v1.0.0');
  read.mockResolvedValueOnce(release('v1.1.0'));
  const { checkedAt } = await service.check();
  read.mockRejectedValueOnce(new Error('offline'));
  await expect(service.checkOnSchedule()).rejects.toThrow('GitHub did not say');
  expect(service.state()).toMatchObject({
    updateAvailable: true,
    checkedAt,
    failed: true,
  });
});

it('asks once for two checks at the same time', async () => {
  read.mockResolvedValue(release('v1.0.0'));
  const service = serviceOf('v1.0.0');
  await Promise.all([service.check(), service.check()]);
  expect(read).toHaveBeenCalledTimes(1);
  await service.check();
  expect(read).toHaveBeenCalledTimes(2);
});

it('does not ask on a schedule for a build from source', async () => {
  await serviceOf('dev').checkOnSchedule();
  expect(read).not.toHaveBeenCalled();
});
