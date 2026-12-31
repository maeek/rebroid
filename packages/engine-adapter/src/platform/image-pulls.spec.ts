import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { ServerResponse } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { openFakeEngine, type FakeEngine } from '../testing';
import { ImagePulls } from './image-pulls';

describe(ImagePulls.name, () => {
  let fake: FakeEngine;
  let pulls: ImagePulls;
  let running: ServerResponse[];

  beforeEach(async () => {
    fake = await openFakeEngine();
    pulls = new ImagePulls(fake.engine);
    running = [];
  });

  afterEach(() => fake.close());

  /** Keeps every pull open until the test ends it. */
  const holdPulls = () =>
    fake.on(/^POST \/images\/create$/, (_request, response) => {
      response.writeHead(200);
      response.flushHeaders();
      running.push(response);
    });

  const until = async (condition: () => boolean) => {
    while (!condition()) await delay(5);
  };

  const ended = async (id: string) => {
    await until(() => ['pulled', 'failed'].includes(pulls.progress(id).phase));
    return pulls.progress(id);
  };

  it('joins a running pull of the same image and starts a new one after it', async () => {
    holdPulls();
    const first = pulls.start('redis:8');
    expect(pulls.start('redis:8')).toEqual(first);
    const other = pulls.start('redis:7');
    expect(other.id).not.toBe(first.id);
    await until(() => running.length === 2);
    expect(fake.changes()).toHaveLength(2);

    running.forEach((response) => response.end());
    await ended(first.id);
    expect(pulls.start('redis:8').id).not.toBe(first.id);
  });

  it('names the phase it is in', async () => {
    holdPulls();
    const { id } = pulls.start('redis:8');
    await until(() => running.length === 1);
    expect(pulls.progress(id).phase).toBe('contacting-registry');
    running[0].write(`${JSON.stringify({ status: 'Downloading' })}\n`);
    await until(() => pulls.progress(id).phase === 'transferring-layers');
    running[0].end();
    await expect(ended(id)).resolves.toMatchObject({
      phase: 'pulled',
      message: null,
    });
  });

  it('fails when the engine reports it in the stream, without its text', async () => {
    fake.on(/^POST \/images\/create$/, (_request, response) => {
      response.end(
        `${JSON.stringify({ error: 'Get "https://user:secret@registry": EOF' })}\n`,
      );
    });
    await expect(ended(pulls.start('redis:8').id)).resolves.toMatchObject({
      phase: 'failed',
      message: 'The engine could not pull this image.',
    });
  });

  it('says that the registry does not have the image', async () => {
    fake.on(/^POST \/images\/create$/, (_request, response) => {
      response.writeHead(404, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ message: 'manifest unknown' }));
    });
    const { message } = await ended(pulls.start('redis:none').id);
    expect(message).toContain('The registry does not have this image');
  });

  it('runs 32 pulls at most', () => {
    holdPulls();
    for (let index = 0; index < 32; index += 1) pulls.start(`image:${index}`);
    expect(() => pulls.start('image:32')).toThrow(
      expect.objectContaining({ kind: 'refused' }),
    );
    expect(() => pulls.start('image:0')).not.toThrow();
  });

  it('forgets the oldest of more than 128 finished pulls', async () => {
    const ids: string[] = [];
    for (let index = 0; index < 129; index += 1) {
      const { id } = pulls.start(`image:${index}`);
      ids.push(id);
      await ended(id);
    }
    expect(() => pulls.progress(ids[0])).toThrow(
      expect.objectContaining({ kind: 'not-found' }),
    );
    expect(pulls.progress(ids[1]).phase).toBe('pulled');
  });
});
