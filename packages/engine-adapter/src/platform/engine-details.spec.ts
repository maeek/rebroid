import { describe, it, expect } from 'vitest';
import { engineDetailsOf } from './engine-details';

describe('engineDetailsOf', () => {
  it('reads the setup of an engine', () => {
    expect(
      engineDetailsOf({
        Containers: 24,
        ContainersRunning: 20,
        ContainersPaused: 1,
        ContainersStopped: 3,
        Images: 61,
        LoggingDriver: 'json-file',
        CgroupDriver: 'systemd',
        CgroupVersion: '2',
        DefaultRuntime: 'runc',
        Runtimes: { runc: {}, nvidia: {} },
        LiveRestoreEnabled: false,
        SecurityOptions: [
          'name=apparmor',
          'name=seccomp,profile=builtin',
          'rootless',
        ],
        RegistryConfig: {
          Mirrors: [
            'https://mirror.example.com/',
            'https://ada:secret@cache.example.com/',
          ],
          InsecureRegistryCIDRs: ['127.0.0.0/8', '::1/128', '10.0.0.0/8'],
          IndexConfigs: {
            'docker.io': { Name: 'docker.io', Secure: true },
            'lab:5000': { Name: 'lab:5000', Secure: false },
          },
        },
        HttpProxy: 'http://ada:secret@proxy.example.com:3128',
        Warnings: ['WARNING: No swap limit support'],
      }),
    ).toEqual({
      containers: { total: 24, running: 20, paused: 1, stopped: 3 },
      images: 61,
      loggingDriver: 'json-file',
      cgroupDriver: 'systemd',
      cgroupVersion: '2',
      defaultRuntime: 'runc',
      runtimes: ['nvidia', 'runc'],
      liveRestore: false,
      securityOptions: ['apparmor', 'seccomp', 'rootless'],
      registryMirrors: [
        'https://mirror.example.com/',
        'https://cache.example.com/',
      ],
      insecureRegistries: ['lab:5000', '10.0.0.0/8'],
      usesProxy: true,
      warnings: ['No swap limit support'],
    });
  });

  it('never repeats the password of a proxy or a mirror', () => {
    const details = engineDetailsOf({
      HttpsProxy: 'http://ada:secret@proxy',
      RegistryConfig: { Mirrors: ['ada:secret@cache:5000'] },
    });
    expect(JSON.stringify(details)).not.toContain('secret');
  });

  it('leaves open what an engine does not say', () => {
    expect(engineDetailsOf({ Runtimes: null, Warnings: null })).toEqual({
      containers: { total: null, running: null, paused: null, stopped: null },
      images: null,
      loggingDriver: null,
      cgroupDriver: null,
      cgroupVersion: null,
      defaultRuntime: null,
      runtimes: [],
      liveRestore: null,
      securityOptions: [],
      registryMirrors: [],
      insecureRegistries: [],
      usesProxy: false,
      warnings: [],
    });
  });
});
