import { describe, it, expect } from 'vitest';
import { dockerConnectionOptions } from './docker-connection';

describe('dockerConnectionOptions', () => {
  it('does not apply destructive modem timers to local socket clients', () => {
    expect(
      dockerConnectionOptions(undefined, '/var/run/docker.sock', 60_000),
    ).toEqual({
      options: { socketPath: '/var/run/docker.sock' },
      transport: 'local-socket',
    });
  });

  it('applies the request timeout only to remote control clients', () => {
    expect(
      dockerConnectionOptions('tcp://docker.example:2375', '', 60_000),
    ).toEqual({
      options: {
        protocol: 'http',
        host: 'docker.example',
        port: 2375,
        timeout: 60_000,
      },
      transport: 'remote',
    });
    expect(
      dockerConnectionOptions('tcp://docker.example:2375', '', 60_000, true),
    ).toEqual({
      options: {
        protocol: 'http',
        host: 'docker.example',
        port: 2375,
      },
      transport: 'remote',
    });
  });
});
