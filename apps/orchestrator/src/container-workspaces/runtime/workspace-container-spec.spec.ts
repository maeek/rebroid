import { workspaceImageIds } from '@rebroid/core/contracts/container-workspace-values';
import {
  findWorkspaceImage,
  workspaceImages,
} from '../catalog/workspace-images';
import {
  masterTokenOf,
  workspaceContainerSpec,
} from './workspace-container-spec';

const specOf = (imageId: string) =>
  workspaceContainerSpec({
    workspace: {
      id: 'workspace-1',
      networkName: 'rebroid-workspace-1',
      address: '10.213.0.18',
      homeVolume: 'rebroid-workspace-home-1',
      memoryMb: 2_048,
      cpus: 1.5,
    },
    image: findWorkspaceImage(imageId)!,
    masterToken: 'master-token',
    timeZone: 'Europe/Warsaw',
  });

it('gives the container exactly these rights, limits and settings', () => {
  expect(specOf('browser')).toEqual({
    owner: { kind: 'container-workspace', id: 'workspace-1' },
    name: 'rebroid-workspace-1',
    image:
      'linuxserver/chromium@sha256:0f5eaa917f8fbe5cfbf828f7e3951668babf4d9995aa851020d9cbeda31e8bfb',
    env: [
      'SELKIES_MASTER_TOKEN=master-token',
      'CUSTOM_PORT=3000',
      'SELKIES_ALLOWED_ORIGINS=https://stream.rebroid.internal',
      'SELKIES_MODE=websockets',
      'SELKIES_ENABLE_DUAL_MODE=false',
      'SELKIES_ENABLE_BASIC_AUTH=false',
      'SELKIES_ENCODER=h264enc,jpeg',
      'SELKIES_RATE_CONTROL_MODE=cbr',
      'SELKIES_FILE_TRANSFERS=upload',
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

it('differs between the images in the image alone', () => {
  const { image, ...desktop } = specOf('desktop');
  const { image: _, ...browser } = specOf('browser');
  expect(image).toBe(
    'linuxserver/webtop@sha256:d4b36ba29240d24191821d9a45adb44dbed7a6130df3c7a599b38c729adb07a5',
  );
  expect(desktop).toEqual(browser);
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

describe('the master token', () => {
  it('is read back from the environment of the container', () => {
    expect(masterTokenOf(specOf('browser').env)).toBe('master-token');
    expect(masterTokenOf(['A=1', 'SELKIES_MASTER_TOKEN=a=b='])).toBe('a=b=');
  });

  it('is missing where the environment does not have it', () => {
    expect(masterTokenOf([])).toBeNull();
    expect(masterTokenOf(['SELKIES_MASTER_TOKEN='])).toBeNull();
    expect(masterTokenOf(['MY_SELKIES_MASTER_TOKEN=x'])).toBeNull();
  });
});
