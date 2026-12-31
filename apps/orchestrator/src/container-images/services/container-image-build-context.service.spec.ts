import { it, expect, vi } from 'vitest';
import { InstanceAdmissionService } from '../../instance-admission/instance-admission.service';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { MultipartUploadRequest } from '../../common/http-upload';
import { ContainerImageBuildContextService } from './container-image-build-context.service';

it('keeps the context record until its file is gone and allows retry', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'rebroid-build-context-'));
  const files = {
    findOneBy: vi.fn().mockResolvedValue({ storedPath: directory }),
    delete: vi.fn(),
  };
  const service = new ContainerImageBuildContextService(
    files as never,
    {} as never,
    new InstanceAdmissionService(),
  );
  try {
    await expect(service.removeFile('context')).rejects.toThrow();
    expect(files.delete).not.toHaveBeenCalled();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
  await expect(service.removeFile('context')).resolves.toEqual({
    id: 'context',
    removed: true,
  });
  expect(files.delete).toHaveBeenCalledWith('context');
});

it('removes the uploaded context file when saving its record fails', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'rebroid-build-context-'));
  try {
    const files = {
      create: vi.fn((value: unknown) => value),
      save: vi.fn().mockRejectedValue(new Error('save failed')),
    };
    const service = new ContainerImageBuildContextService(
      files as never,
      { getOrThrow: () => directory } as never,
      new InstanceAdmissionService(),
    );
    const request = Readable.from([
      '--boundary\r\nContent-Disposition: form-data; name="file"; filename="test.txt"\r\n\r\ncontents\r\n--boundary--\r\n',
    ]) as MultipartUploadRequest;
    request.headers = {
      'content-type': 'multipart/form-data; boundary=boundary',
    };
    await expect(service.consumeUpload(request, 'test.txt')).rejects.toThrow(
      'save failed',
    );
    expect(await readdir(join(directory, 'image-build-context'))).toEqual([]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it('refuses a build context upload with the restore conflict once admission closes', async () => {
  const files = { create: vi.fn(), save: vi.fn() };
  const admission = new InstanceAdmissionService();
  const service = new ContainerImageBuildContextService(
    files as never,
    { getOrThrow: () => tmpdir() } as never,
    admission,
  );
  await admission.close();

  await expect(
    service.consumeUpload({} as MultipartUploadRequest, 'test.txt'),
  ).rejects.toEqual(
    expect.objectContaining({
      response: expect.objectContaining({ code: 'restore_in_progress' }),
    }),
  );
  expect(files.save).not.toHaveBeenCalled();
});
