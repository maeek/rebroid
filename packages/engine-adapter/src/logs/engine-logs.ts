import { addAbortSignal, Readable } from 'node:stream';
import type { ContainerLogEntry } from '../contracts/platform';
import type { LocalEngine } from '../engine/local-engine';
import { DockerLogEntryDecoder, NewestLogEntries } from './docker-log-stream';

export interface EngineLogOptions {
  /** How many of the newest lines to start with. */
  tail: number;
  /** Unix time in seconds; older lines are left out. */
  since?: number;
  timestamps: boolean;
  /** Keeps the stream open for new lines until the signal ends it. */
  follow?: boolean;
}

export class EngineLogTooLargeError extends Error {
  constructor() {
    super('The container log exceeds the read limit.');
    this.name = 'EngineLogTooLargeError';
  }
}

/**
 * Opens a container's log as Docker sends it: in frames, or as plain text for a
 * container with a terminal. The signal also ends the stream it returns.
 */
export const openEngineLogs = (
  engine: Pick<LocalEngine, 'docker' | 'streamDocker'>,
  containerId: string,
  { tail, since, timestamps, follow = false }: EngineLogOptions,
  signal: AbortSignal,
): Promise<Readable> =>
  new Promise<Readable>((resolve, reject) => {
    // A followed log can stay silent for longer than a request may take.
    const docker = follow ? engine.streamDocker : engine.docker;
    // Dockerode buffers the entire response for non-following logs.
    docker.modem.dial(
      {
        path: `/containers/${encodeURIComponent(containerId)}/logs?`,
        method: 'GET',
        options: {
          stdout: true,
          stderr: true,
          timestamps,
          tail,
          ...(since === undefined ? {} : { since }),
          ...(follow ? { follow } : {}),
        },
        isStream: true,
        abortSignal: signal,
        statusCodes: {
          200: true,
          404: 'no such container',
          500: 'server error',
        },
      },
      (error, response) => {
        if (error) reject(error);
        else if (response instanceof Readable)
          resolve(addAbortSignal(signal, response));
        else reject(new Error('Expected a Docker log stream.'));
      },
    );
  });

/** Reads a whole log, undecoded. Past the limit it closes the stream and throws. */
export const readBoundedLogs = async (
  stream: Readable,
  maxBytes: number,
): Promise<Buffer> => {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > maxBytes) throw new EngineLogTooLargeError();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
};

/**
 * Decodes a log opened with timestamps and keeps the newest lines that fit in
 * `maxBytes` of text.
 */
export const readNewestLogs = async (
  stream: Readable,
  maxBytes: number,
): Promise<ContainerLogEntry[]> => {
  const decoder = new DockerLogEntryDecoder(true);
  const kept = new NewestLogEntries(maxBytes);
  for await (const chunk of stream as AsyncIterable<Buffer>) {
    kept.add(decoder.push(chunk));
  }
  kept.add(decoder.end());
  return kept.entries();
};
