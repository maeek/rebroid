import type { ManagedContainerSpec } from '../../docker/contracts/managed-containers.port';
import {
  imageReference,
  type WorkspaceImage,
} from '../catalog/workspace-images';
import type { ContainerWorkspace } from '../persistence/container-workspace.entity';
import { workspaceOwner } from '../workspace-kind';

const masterTokenVariable = 'SELKIES_MASTER_TOKEN';

/** The port of Selkies' web server, which only the stream relay connects to. */
const streamPort = 3_000;

export interface WorkspaceContainerInput {
  workspace: Pick<
    ContainerWorkspace,
    'address' | 'cpus' | 'homeVolume' | 'id' | 'memoryMb' | 'networkName'
  >;
  image: WorkspaceImage;
  /** Lets its holder admit viewers. It lives in the container's environment and nowhere else. */
  masterToken: string;
  timeZone: string;
}

/**
 * The container of a workspace. Its user can become root inside, so everything
 * here that limits it is enforced by the engine; the Selkies settings only
 * switch off what Rebroid does not offer.
 */
export const workspaceContainerSpec = ({
  workspace,
  image,
  masterToken,
  timeZone,
}: WorkspaceContainerInput): ManagedContainerSpec => ({
  owner: workspaceOwner(workspace.id),
  name: workspace.networkName,
  image: imageReference(image),
  env: [
    `${masterTokenVariable}=${masterToken}`,
    // The image of calibre sets another one.
    `CUSTOM_PORT=${streamPort}`,
    // The relay sends this origin. No page has it.
    'SELKIES_ALLOWED_ORIGINS=https://stream.rebroid.internal',
    // WebRTC would use a TURN server on the internet.
    'SELKIES_MODE=websockets',
    'SELKIES_ENABLE_DUAL_MODE=false',
    'SELKIES_ENABLE_BASIC_AUTH=false',
    // The first is the default. A browser that cannot decode it asks for the second.
    'SELKIES_ENCODER=h264enc,jpeg',
    // Constant quality, the default of the images, follows the speed of the link
    // only with some encoders.
    'SELKIES_RATE_CONTROL_MODE=cbr',
    'SELKIES_FILE_TRANSFERS=upload',
    'SELKIES_COMMAND_ENABLED=false|locked',
    'SELKIES_MICROPHONE_ENABLED=false|locked',
    'SELKIES_SECOND_SCREEN=false|locked',
    // No page can change this one, and the image's start-up knows only a plain `false`.
    'SELKIES_PRINTING_ENABLED=false',
    'START_DOCKER=false',
    'DISABLE_SUDO=true',
    'NO_GAMEPAD=true',
    'NO_WEBCAM=true',
    `TZ=${timeZone}`,
  ],
  exposedTcpPorts: [streamPort],
  network: { name: workspace.networkName, ipv4: workspace.address },
  volumes: [{ name: workspace.homeVolume, target: '/config' }],
  memoryBytes: workspace.memoryMb * 1024 ** 2,
  cpus: workspace.cpus,
  disableIpv6: true,
  requiredDevices: [],
  optionalDevices: [],
  securityOptions: ['no-new-privileges'],
  shmBytes: 1024 ** 3,
  pidsLimit: 2_048,
  capDrop: ['ALL'],
  // What the image's start-up needs to prepare the home folder and drop to its user.
  capAdd: [
    'CHOWN',
    'DAC_OVERRIDE',
    'FOWNER',
    'FSETID',
    'SETUID',
    'SETGID',
    'KILL',
    ...(image.locksMemory ? ['IPC_LOCK'] : []),
  ],
  logLimit: { maxSize: '10m', maxFiles: 3 },
});

/** The master token of a running container, from the environment that an inspect returns. */
export const masterTokenOf = (env: readonly string[]) =>
  env
    .find((entry) => entry.startsWith(`${masterTokenVariable}=`))
    ?.slice(masterTokenVariable.length + 1) || null;
