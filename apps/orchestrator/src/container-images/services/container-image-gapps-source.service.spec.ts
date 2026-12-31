import { it, expect, vi } from 'vitest';
import { ContainerImageGappsSourceService } from './container-image-gapps-source.service';

const service = new ContainerImageGappsSourceService();

it('releases the unused response body when a source lookup fails', async () => {
  const cancel = vi.fn();
  vi.spyOn(global, 'fetch').mockResolvedValue(
    new Response(new ReadableStream({ cancel }), { status: 404 }),
  );

  await expect(
    service.resolveRevision('fixture', new AbortController().signal),
  ).rejects.toThrow('HTTP 404');
  expect(cancel).toHaveBeenCalledTimes(1);
});
