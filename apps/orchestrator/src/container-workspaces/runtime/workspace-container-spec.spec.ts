import { describe, it, expect } from 'vitest';
import { workspaceContainerSpec } from '@rebroid/core/container-workspaces/container';
import { workspaceImageIds } from '@rebroid/core/contracts/container-workspace-values';
import {
  findWorkspaceImage,
  type StartImage,
  startImageOf,
  workspaceImages,
} from '../catalog/workspace-images';
import {
  isLockedDown,
  type WorkspaceContainerInput,
  workspaceContainerOf,
  type WorkspaceStartup,
} from './workspace-container-spec';

const specOf = (
  image: string | StartImage,
  startup: Partial<WorkspaceStartup> = {},
  workspace: Partial<WorkspaceContainerInput['workspace']> = {},
) =>
  workspaceContainerSpec(
    workspaceContainerOf({
      workspace: {
        id: 'workspace-1',
        networkName: 'rebroid-workspace-1',
        address: '10.213.0.18',
        homeVolume: 'rebroid-workspace-home-1',
        memoryMb: 2_048,
        cpus: 1.5,
        clipboard: true,
        uploads: true,
        downloads: true,
        allowInternet: true,
        allowCidrs: '[]',
        egressGatewayId: null,
        ...workspace,
      },
      image:
        typeof image === 'string'
          ? startImageOf(findWorkspaceImage(image)!)
          : image,
      startup: { appArguments: '', command: [], environment: [], ...startup },
      masterToken: 'master-token',
      inputToken: 'input-token',
      timeZone: 'Europe/Warsaw',
    }),
  );

it('gives the container exactly these rights, limits and settings', () => {
  expect(specOf('browser')).toEqual({
    owner: { kind: 'container-workspace', id: 'workspace-1' },
    name: 'rebroid-workspace-1',
    image:
      'linuxserver/chromium@sha256:0f5eaa917f8fbe5cfbf828f7e3951668babf4d9995aa851020d9cbeda31e8bfb',
    env: [
      'SELKIES_MASTER_TOKEN=master-token',
      'SELKIES_COMPUTER_USE_TOKEN=input-token',
      'CUSTOM_PORT=3000',
      'SELKIES_ALLOWED_ORIGINS=https://stream.rebroid.internal',
      'SELKIES_MODE=websockets',
      'SELKIES_ENABLE_DUAL_MODE=false',
      'SELKIES_ENABLE_BASIC_AUTH=false',
      'SELKIES_ENCODER=h264enc,jpeg',
      'SELKIES_RATE_CONTROL_MODE=cbr',
      'SELKIES_FILE_TRANSFERS=upload,download',
      'SELKIES_FILE_MANAGER_PATH=/config',
      'SELKIES_ENABLE_CLIPBOARD=true',
      'SELKIES_COMMAND_ENABLED=false|locked',
      'SELKIES_MICROPHONE_ENABLED=false|locked',
      'SELKIES_SECOND_SCREEN=false|locked',
      'SELKIES_PRINTING_ENABLED=false',
      'START_DOCKER=false',
      'DISABLE_SUDO=true',
      'NO_GAMEPAD=true',
      'NO_WEBCAM=true',
      'TZ=Europe/Warsaw',
    ],
    exposedTcpPorts: [3_000],
    network: { name: 'rebroid-workspace-1', ipv4: '10.213.0.18' },
    volumes: [{ name: 'rebroid-workspace-home-1', target: '/config' }],
    memoryBytes: 2_147_483_648,
    cpus: 1.5,
    disableIpv6: true,
    requiredDevices: [],
    optionalDevices: [],
    securityOptions: ['no-new-privileges'],
    shmBytes: 1_073_741_824,
    pidsLimit: 2_048,
    capDrop: ['ALL'],
    capAdd: [
      'CHOWN',
      'DAC_OVERRIDE',
      'FOWNER',
      'FSETID',
      'SETUID',
      'SETGID',
      'KILL',
    ],
    logLimit: { maxSize: '10m', maxFiles: 3 },
  });
});

describe('what a template adds', () => {
  it.each([
    'SELKIES_MASTER_TOKEN',
    'SELKIES_COMMAND_ENABLED',
    'CUSTOM_PORT',
    'START_DOCKER',
    'DISABLE_SUDO',
  ])('is never the variable %s', (name) => {
    expect(() =>
      specOf('browser', { environment: [{ name, value: 'secret-value' }] }),
    ).toThrow(`A template cannot set the variable ${name}.`);
  });

  it.each([
    ['behind a gateway', { egressGatewayId: 'vpn' }],
    // The engine would otherwise look names up past the firewall.
    ['for one that may connect to nothing', { allowInternet: false }],
  ])('is public DNS servers %s', (_what, network) => {
    expect(specOf('browser', {}, network).dnsServers).toEqual([
      '1.1.1.1',
      '9.9.9.9',
    ]);
  });

  it.each([
    ['with internet', {}],
    [
      'with local networks alone, one of which may have a DNS server',
      { allowInternet: false, allowCidrs: '["192.168.1.0/24"]' },
    ],
  ])('leaves the DNS servers of the host %s', (_what, network) => {
    expect(specOf('browser', {}, network)).not.toHaveProperty('dnsServers');
  });
});

it('lets only the code tools lock memory, for their keyring', () => {
  const locking = workspaceImages
    .filter(({ id }) => specOf(id).capAdd?.includes('IPC_LOCK'))
    .map(({ id }) => id);
  expect(locking).toEqual(['vscode', 'vscodium', 'github-desktop']);
});

it('names every image by its digest', () => {
  expect(new Set(workspaceImages.map(({ id }) => id)).size).toBe(
    workspaceImages.length,
  );
  expect(workspaceImages.map(({ id }) => id)).toEqual(workspaceImageIds);
  for (const { digest, selkiesVersion } of workspaceImages) {
    expect(digest).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(selkiesVersion).toBe('2.3.1');
  }
});

it.each([
  ['HARDEN_DESKTOP=true', true],
  ['HARDEN_OPENBOX=1', true],
  ['DISABLE_OPEN_TOOLS=true', true],
  ['DISABLE_TERMINALS=true', true],
  ['DISABLE_MOUSE_BUTTONS=true', true],
  ['HARDEN_DESKTOP=false', false],
  ['HARDEN_DESKTOP=', false],
  ['DISABLE_SUDO=true', false],
  ['MY_HARDEN_DESKTOP=true', false],
])('reads from %s whether the desktop is locked down', (entry, expected) => {
  expect(isLockedDown([...specOf('browser').env, entry])).toBe(expected);
});
